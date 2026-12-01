"""
OMNIX Video Generation & Storyboard API
Implements Leap-style clean human-in-the-loop video generation:
1. Script Planning & Decomposition (Gemini API via call_llm)
2. Interactive Storyboard Card Generation (Confirm / Deny / Regenerate)
3. Batch Media Generation (Cloud LTX-Video DiT + Edge-TTS + FFmpeg Zero-Looping)
"""

import os
import uuid
import time
import shutil
import asyncio
import subprocess
import logging
from pathlib import Path
from typing import List, Optional, Dict, Any
from pydantic import BaseModel
from fastapi import APIRouter, HTTPException, BackgroundTasks
from PIL import Image, ImageDraw, ImageFont
import requests

from backend.core.config import settings
from backend.core.llm import call_llm, safe_json_loads
from backend.core.jobs import job_manager, JobStatus
from backend.core.models import Artifact, ArtifactStatus, ProjectManifest

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/video", tags=["video"])

# Video Output Storage
OUTPUT_DIR = settings.ROOT_DIR / "output" / "videos"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

# In-memory Job Tracker
JOBS: Dict[str, Dict[str, Any]] = {}


class SceneItem(BaseModel):
    id: int
    title: str
    narration: str
    visual_concept: str
    diffusion_prompt: str
    animation_type: str = "diffusion"  # "diffusion" or "manim"
    duration_seconds: float = 4.0
    status: str = "pending"  # "pending", "approved", "denied"
    image_url: Optional[str] = None
    video_url: Optional[str] = None


class GenerateSceneImageRequest(BaseModel):
    scene_id: int
    prompt: str
    title: Optional[str] = ""


class RenderSingleShotRequest(BaseModel):
    scene: SceneItem
    custom_image_url: Optional[str] = None
    include_captions: bool = True


class PlanScriptRequest(BaseModel):
    topic: str
    level: str = "normal"  # "ELI5", "normal", "advanced"
    style: str = "diffusion"  # "diffusion", "manim"
    target_duration: int = 60


class PlanScriptResponse(BaseModel):
    title: str
    summary: str
    target_duration: int
    scenes: List[SceneItem]


class RegenerateSceneRequest(BaseModel):
    scene: SceneItem
    feedback: Optional[str] = None


class BatchGenerateRequest(BaseModel):
    title: str
    scenes: List[SceneItem]
    project_id: Optional[str] = None
    include_captions: bool = True


def make_caption_image(text: str, out_path: Path, width=704, height=512):
    """Render a styled lower-third caption banner overlay."""
    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    banner_h = 56
    banner_y = height - banner_h - 16
    draw.rectangle(
        [(25, banner_y), (width - 25, banner_y + banner_h)],
        fill=(10, 15, 28, 230),
    )
    draw.rectangle(
        [(25, banner_y), (width - 25, banner_y + 3)],
        fill=(59, 130, 246, 255),
    )
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 21)
    except Exception:
        font = ImageFont.load_default()

    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (width - tw) // 2
    ty = banner_y + (banner_h - th) // 2 - 2

    draw.text((tx + 1, ty + 1), text, fill=(0, 0, 0, 255), font=font)
    draw.text((tx, ty), text, fill=(255, 255, 255, 255), font=font)
    overlay.save(out_path)
    return out_path


async def synthesize_speech(text: str, out_wav: Path):
    """Synthesize speech with Edge-TTS."""
    import edge_tts
    temp_mp3 = out_wav.with_suffix(".mp3")
    communicate = edge_tts.Communicate(text, "en-US-ChristopherNeural", rate="+6%")
    await communicate.save(str(temp_mp3))
    subprocess.run(
        ["ffmpeg", "-y", "-i", str(temp_mp3), "-ar", "44100", "-ac", "2", str(out_wav)],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if temp_mp3.exists():
        temp_mp3.unlink()


def get_duration(file_path: Path) -> float:
    """Return media duration in seconds via ffprobe."""
    res = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(file_path),
        ]
    )
    return float(res.decode().strip())


def _generate_fallback_storyboard(topic: str, target_duration: int, level: str = "normal", style: str = "diffusion") -> Dict[str, Any]:
    """Provide a reliable structured pedagogical storyboard when upstream LLMs are unreachable or timing out."""
    clean_topic = topic.strip().title()
    num_scenes = max(4, min(10, int(target_duration / 6)))
    beat_duration = round(float(target_duration) / float(num_scenes), 1)

    beats_template = [
        ("The Big Question", f"Have you ever wondered how {clean_topic} works in the real world?", f"Cinematic wide establishing shot introducing {clean_topic} in a striking educational visualization."),
        ("Fundamental Foundation", f"At its foundation, {clean_topic} revolves around a simple yet powerful rule.", f"Close-up detailed macro visual highlighting the central elements and conditions of {clean_topic}."),
        ("The Core Mechanism", f"When these components interact, energy and information transfer in a precise sequence.", f"Dynamic visual breakdown showing internal mechanics and moving parts of {clean_topic}."),
        ("Step-by-Step Chain Reaction", f"Each step builds upon the previous one, maintaining steady dynamic equilibrium.", f"Smooth camera tracking revealing the progressive reaction of {clean_topic}."),
        ("Real-World Impact", f"This fundamental principle drives everyday phenomena and modern scientific discoveries.", f"Vibrant split-screen visualization contrasting practical applications of {clean_topic}."),
        ("Key Takeaway & Summary", f"Understanding {clean_topic} reveals how interconnected and elegant our universe truly is.", f"Sweeping inspirational pull-back shot with clear visual summary graphics for {clean_topic}."),
    ]

    scenes = []
    for i in range(num_scenes):
        tmpl_idx = min(i, len(beats_template) - 1) if num_scenes <= len(beats_template) else i % len(beats_template)
        title, narration, visual = beats_template[tmpl_idx]
        scenes.append({
            "id": i + 1,
            "title": f"{title} (Beat {i + 1})",
            "narration": narration,
            "visual_concept": visual,
            "diffusion_prompt": f"8k cinematic educational visual, professional lighting, photorealistic: {visual}",
            "duration_seconds": beat_duration,
        })

    return {
        "title": f"Exploring {clean_topic}",
        "summary": f"A comprehensive visual walkthrough explaining the mechanisms and significance of {clean_topic}.",
        "scenes": scenes,
    }


@router.post("/plan", response_model=PlanScriptResponse)
async def plan_video_script(req: PlanScriptRequest):
    """Step 1 & 2: Generate pedagogical script and storyboard breakdown from user prompt."""
    topic = req.topic.strip()
    if not topic:
        raise HTTPException(status_code=400, detail="Topic prompt is required")

    level_instruction = {
        "ELI5": "Explain for a 5-year old with simple words, fun metaphors, and colorful comparisons.",
        "normal": "Explain at a high-school level with clear terminology, mechanisms, and intuitive real-world examples.",
        "advanced": "Explain at an advanced undergraduate level with technical precision, equations, and mathematical rigor.",
    }.get(req.level, "Explain clearly with intuitive terminology.")

    # Optimal pacing: 5-7 focused scene beats for smooth pedagogical flow and reliable generation
    num_scenes = max(4, min(7, int(req.target_duration / 9.0)))
    beat_sec = round(float(req.target_duration) / float(num_scenes), 1)

    system_prompt = (
        "You are an expert educational video director and animator (like 3Blue1Brown and Veritasium).\n"
        f"Target audience level: {level_instruction}\n"
        f"Decompose the topic into exactly {num_scenes} sequential visual storyboard scenes that tell a continuous story.\n\n"
        "Output ONLY a JSON object with this schema:\n"
        "{\n"
        '  "title": "Clear educational title",\n'
        '  "summary": "Brief 1-2 sentence concept overview",\n'
        '  "scenes": [\n'
        "    {\n"
        '      "id": 1,\n'
        '      "title": "Scene Beat Title",\n'
        f'      "narration": "1-2 punchy spoken sentences for voiceover (under {int(beat_sec * 3.5)} words).",\n'
        '      "visual_concept": "Description of what the viewer sees.",\n'
        '      "diffusion_prompt": "Cinematic visual diffusion prompt describing camera movement, lighting, subject.",\n'
        f'      "duration_seconds": {beat_sec}\n'
        "    }\n"
        "  ]\n"
        "}\n"
        "Rules:\n"
        "1. Every single scene must advance the explanation without repeating previous visual concepts.\n"
        "2. Diffusion prompts must describe purely visual imagery with NO text, NO labels, NO words, and NO captions inside the image.\n"
        "3. Output strictly valid JSON."
    )

    user_msg = f"Topic to explain: '{topic}'. Total video target: {req.target_duration} seconds."
    resp_str = await call_llm(
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_msg},
        ],
        json_mode=True,
        temperature=0.3,
        max_tokens=4096,
        retries=1,
    )

    data = None
    if resp_str:
        try:
            data = safe_json_loads(resp_str)
        except Exception as e:
            logger.warning(f"Could not parse script JSON from LLM: {e}")

    if not data or not isinstance(data, dict) or not data.get("scenes"):
        logger.warning(f"Using structured fallback storyboard for '{topic}'")
        data = _generate_fallback_storyboard(topic, req.target_duration, req.level, req.style)

    raw_scenes = data.get("scenes", [])
    scenes: List[SceneItem] = []

    for idx, s in enumerate(raw_scenes):
        s_title = s.get("title", f"Beat {idx+1}")
        s_prompt = s.get("diffusion_prompt", s.get("visual_concept", s_title))
        scenes.append(
            SceneItem(
                id=idx + 1,
                title=s_title,
                narration=s.get("narration", ""),
                visual_concept=s.get("visual_concept", ""),
                diffusion_prompt=s_prompt,
                animation_type=req.style,
                duration_seconds=float(s.get("duration_seconds", 4.5)),
                status="approved",
                image_url=None,
                video_url=None,
            )
        )

    return PlanScriptResponse(
        title=data.get("title", topic),
        summary=data.get("summary", ""),
        target_duration=req.target_duration,
        scenes=scenes,
    )


@router.post("/regenerate-scene", response_model=SceneItem)
async def regenerate_single_scene(req: RegenerateSceneRequest):
    """Step 3 action: Regenerate a single storyboard card prompt based on user feedback."""
    system_prompt = (
        "You are an educational video animator. Regenerate this specific scene beat.\n"
        "Return ONLY a JSON object with: title, narration, visual_concept, diffusion_prompt, duration_seconds."
    )
    user_msg = (
        f"Current scene: {req.scene.model_dump_json()}\n"
        f"User feedback/changes: {req.feedback or 'Create a fresh, alternative visual angle and crisper narration.'}"
    )

    resp_str = await call_llm(
        messages=[
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_msg},
        ],
        json_mode=True,
        temperature=0.6,
        max_tokens=2048,
    )

    data = None
    if resp_str:
        try:
            data = safe_json_loads(resp_str)
        except Exception as e:
            logger.warning(f"Could not parse regenerated scene JSON: {e}")

    from backend.tools.slides.image_service import resolve_image

    if not data or not isinstance(data, dict):
        new_prompt = f"Cinematic ultra-detailed educational render: {req.scene.visual_concept}, dynamic lighting, 8k"
        img_url = req.scene.image_url
        try:
            img_res = resolve_image(new_prompt, req.scene.title)
            img_url = img_res.get("url")
        except Exception:
            pass

        return SceneItem(
            id=req.scene.id,
            title=req.scene.title,
            narration=req.scene.narration,
            visual_concept=f"{req.scene.visual_concept} (Updated: {req.feedback})" if req.feedback else req.scene.visual_concept,
            diffusion_prompt=new_prompt,
            animation_type=req.scene.animation_type,
            duration_seconds=req.scene.duration_seconds,
            status="approved",
            image_url=img_url,
            video_url=None,
        )

    updated_prompt = data.get("diffusion_prompt", req.scene.diffusion_prompt)
    updated_title = data.get("title", req.scene.title)
    img_url = req.scene.image_url
    try:
        img_res = resolve_image(updated_prompt, updated_title)
        img_url = img_res.get("url")
    except Exception:
        pass

    return SceneItem(
        id=req.scene.id,
        title=updated_title,
        narration=data.get("narration", req.scene.narration),
        visual_concept=data.get("visual_concept", req.scene.visual_concept),
        diffusion_prompt=updated_prompt,
        animation_type=req.scene.animation_type,
        duration_seconds=float(data.get("duration_seconds", req.scene.duration_seconds)),
        status="approved",
        image_url=img_url,
        video_url=None,
    )


@router.post("/scene-image")
async def generate_scene_image(req: GenerateSceneImageRequest):
    """Generate or re-prompt a specific shot's thumbnail visual asset."""
    from backend.tools.slides.image_service import generate_ai_image_async
    prompt = req.prompt.strip()
    res = await generate_ai_image_async(
        prompt=prompt,
        style="scientific",
        title=req.title or f"Shot {req.scene_id}",
        width=704,
        height=512,
    )
    return {
        "scene_id": req.scene_id,
        "image_url": res["url"],
        "source": res.get("source", "ai_diffusion"),
    }


async def render_single_shot(scene: SceneItem, custom_image_url: Optional[str] = None) -> Dict[str, Any]:
    """Render a standalone video cut for a single scene beat for pre-render inspection."""
    single_id = f"shot_{scene.id}_{uuid.uuid4().hex[:6]}"
    single_dir = OUTPUT_DIR / "singles"
    single_dir.mkdir(parents=True, exist_ok=True)

    img_url = custom_image_url or scene.image_url
    img_path = None
    if img_url and "/static/images/" in img_url:
        cand_name = img_url.split("/static/images/")[-1].split("?")[0]
        cand = settings.ROOT_DIR / "output" / "image_cache" / cand_name
        if cand.exists():
            img_path = cand

    # If image does not exist yet, generate it now via FLUX.1 MLX / AI diffusion
    if not img_path:
        from backend.tools.slides.image_service import generate_ai_image_async
        res = await generate_ai_image_async(
            prompt=scene.diffusion_prompt or scene.visual_concept or scene.title,
            style="scientific",
            title=scene.title,
            width=704,
            height=512,
        )
        cand_name = res["url"].split("/static/images/")[-1].split("?")[0]
        cand = settings.ROOT_DIR / "output" / "image_cache" / cand_name
        if cand.exists():
            img_path = cand
            img_url = res["url"]

    # Voiceover
    audio_wav = single_dir / f"{single_id}_audio.wav"
    await synthesize_speech(scene.narration, audio_wav)
    audio_dur = get_duration(audio_wav)
    shot_dur = round(max(3.0, audio_dur + 0.35), 2)

    # Caption overlay
    cap_png = single_dir / f"{single_id}_cap.png"
    make_caption_image(scene.title, cap_png)

    out_mp4 = OUTPUT_DIR / f"{single_id}.mp4"
    fps = 25
    total_frames = int(shot_dur * fps)

    if img_path and img_path.exists():
        raw_vid = single_dir / f"{single_id}_raw.mp4"
        await asyncio.to_thread(
            _render_flux_kenburns_clip,
            img_path=img_path,
            raw_vid=raw_vid,
            scene_id=scene.id,
            duration=shot_dur,
            fps=fps,
            prompt=scene.diffusion_prompt or scene.visual_concept or scene.title,
        )
        cmd = [
            "ffmpeg", "-y",
            "-i", str(raw_vid),
            "-i", str(audio_wav),
            "-i", str(cap_png),
            "-filter_complex", f"[0:v][2:v]overlay=0:0[v];[1:a]apad=whole_dur={shot_dur}[a]",
            "-map", "[v]",
            "-map", "[a]",
            "-t", str(shot_dur),
            "-c:v", "libx264",
            "-preset", "fast",
            "-crf", "20",
            "-c:a", "aac",
            "-b:a", "192k",
            str(out_mp4)
        ]
    else:
        # Fallback dark background animation
        raw_vid = single_dir / f"{single_id}_raw.mp4"
        subprocess.run(
            ["ffmpeg", "-y", "-f", "lavfi", "-i", f"color=c=0x0f172a:s=704x512:d={shot_dur},fps={fps}", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(raw_vid)],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        cmd = [
            "ffmpeg", "-y",
            "-i", str(raw_vid),
            "-i", str(audio_wav),
            "-i", str(cap_png),
            "-filter_complex", f"[0:v][2:v]overlay=0:0[v];[1:a]apad=whole_dur={shot_dur}[a]",
            "-map", "[v]",
            "-map", "[a]",
            "-t", str(shot_dur),
            "-c:v", "libx264",
            "-c:a", "aac",
            str(out_mp4)
        ]

    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    return {
        "scene_id": scene.id,
        "video_url": f"/static/videos/{out_mp4.name}",
        "duration": shot_dur,
        "narration": scene.narration,
        "title": scene.title
    }


@router.post("/render-single-shot")
async def render_single_shot_endpoint(req: RenderSingleShotRequest):
    """Render a single scene video clip with audio narration & captions for pre-render inspection."""
    res = await render_single_shot(req.scene, custom_image_url=req.custom_image_url)
    return res


def _render_flux_kenburns_clip(
    img_path: Path,
    raw_vid: Path,
    scene_id: int,
    duration: float = 4.0,
    fps: int = 25,
    prompt: str = "",
) -> None:
    """Convert a keyframe image into a smooth Ken Burns motion video clip (no local Mac SVD/MLX execution)."""
    total_frames = max(25, int(duration * fps))
    motion_variant = scene_id % 3
    if motion_variant == 0:
        zp = f"z='min(zoom+0.0015,1.15)':d={total_frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
    elif motion_variant == 1:
        zp = f"z='1.12':d={total_frames}:x='(iw-iw/zoom)*on/{total_frames}':y='ih/2-(ih/zoom/2)'"
    else:
        zp = f"z='max(1.15-0.0015*on,1.0)':d={total_frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"

    subprocess.run(
        [
            "ffmpeg", "-y",
            "-loop", "1", "-i", str(img_path),
            "-filter_complex", f"scale=840:610,zoompan={zp}:s=704x512,fps={fps}",
            "-t", str(duration),
            "-c:v", "libx264",
            "-pix_fmt", "yuv420p",
            str(raw_vid),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


async def execute_batch_generation(
    job_id: str,
    title: str,
    scenes: List[SceneItem],
    project_id: Optional[str] = None,
    include_captions: bool = True,
):
    """Background pipeline: Cloud diffusion + Voiceover + Zero-loop assembly."""
    job_dir = OUTPUT_DIR / job_id
    raw_dir = job_dir / "raw"
    final_shots_dir = job_dir / "shots"
    for d in [job_dir, raw_dir, final_shots_dir]:
        d.mkdir(parents=True, exist_ok=True)

    hf_token = (settings.HF_TOKEN or os.getenv("HF_TOKEN") or "").strip()
    client = None
    if hf_token:
        try:
            from gradio_client import Client
            logger.info("Initializing Lightricks LTX Video Distilled cloud diffusion client...")
            client = Client("Lightricks/ltx-video-distilled", token=hf_token)
            logger.info("Cloud diffusion client ready.")
        except Exception as e:
            logger.warning(f"Cloud diffusion initialization warning: {e}")
            if job_id in JOBS:
                JOBS[job_id]["error"] = f"Cloud diffusion initialization: {e}"

    total_scenes = len(scenes)
    assembled_shots = []

    try:
        for idx, scene in enumerate(scenes):
            step_desc = f"Rendering shot {idx+1}/{total_scenes}: {scene.title}"
            prog = round((idx / total_scenes) * 80, 1)
            if job_id in JOBS:
                JOBS[job_id]["current_step"] = step_desc
                JOBS[job_id]["progress"] = prog
            job_manager.update_job(job_id, progress=prog, current_step=step_desc)

            # 1. Video Clip Generation via Cloud Diffusion (Fal.ai LTX-Video / Gradio)
            raw_vid = raw_dir / f"raw_shot_{scene.id:02d}.mp4"
            fal_key = (settings.FAL_KEY or os.getenv("FAL_KEY") or "").strip()

            # Priority 1: Fal.ai Cloud LTX-Video Diffusion
            if fal_key and not raw_vid.exists():
                try:
                    logger.info(f"Generating video for Shot {scene.id} via Fal.ai LTX-Video: {scene.diffusion_prompt[:60]}...")
                    fal_resp = requests.post(
                        "https://fal.run/fal-ai/ltx-video",
                        headers={
                            "Authorization": f"Key {fal_key}",
                            "Content-Type": "application/json",
                        },
                        json={
                            "prompt": scene.diffusion_prompt,
                            "negative_prompt": "worst quality, blurry, distorted, jittery, watermark",
                        },
                        timeout=35,
                    )
                    if fal_resp.status_code == 200:
                        fal_data = fal_resp.json()
                        vid_url = fal_data.get("video", {}).get("url") or fal_data.get("video_url")
                        if vid_url:
                            v_resp = requests.get(vid_url, timeout=30)
                            if v_resp.status_code == 200 and len(v_resp.content) > 5000:
                                with open(raw_vid, "wb") as f:
                                    f.write(v_resp.content)
                                logger.info(f"Shot {scene.id} Fal.ai video clip saved ({raw_vid.stat().st_size} bytes).")
                    else:
                        logger.warning(f"Fal.ai video notice (status {fal_resp.status_code}): {fal_resp.text[:120]}")
                except Exception as fe:
                    logger.warning(f"Fal.ai video call notice for Shot {scene.id}: {fe}")

            # Priority 2: Gradio LTX-Video Distilled (if available)
            if client and not raw_vid.exists():
                try:
                    logger.info(f"Generating diffusion video for Shot {scene.id}: {scene.diffusion_prompt[:60]}...")
                    res, _ = client.predict(
                        prompt=scene.diffusion_prompt,
                        negative_prompt="worst quality, blurry, distorted, jittery, watermark",
                        input_image_filepath=None,
                        input_video_filepath=None,
                        height_ui=512.0,
                        width_ui=704.0,
                        mode="text-to-video",
                        duration_ui=2.0,
                        ui_frames_to_use=9.0,
                        seed_ui=scene.id * 13 + 42,
                        randomize_seed=True,
                        ui_guidance_scale=1.0,
                        improve_texture_flag=True,
                        api_name="/text_to_video",
                    )
                    if isinstance(res, dict):
                        src = res.get("video")
                    elif isinstance(res, (list, tuple)) and len(res) > 0:
                        first = res[0]
                        src = first.get("video") if isinstance(first, dict) else first
                    else:
                        src = res

                    if src and Path(src).exists():
                        shutil.copy(src, raw_vid)
                        logger.info(f"Shot {scene.id} diffusion clip saved ({raw_vid.stat().st_size} bytes).")
                except Exception as e:
                    logger.warning(f"Diffusion API notice for Shot {scene.id}: {e}, using dynamic visual synthesis")

            # If raw_vid was not generated from cloud video API, generate/use FLUX.1 MLX keyframe + motion
            if not raw_vid.exists() or raw_vid.stat().st_size < 1000:
                img_path = None
                if scene.image_url and "/static/images/" in scene.image_url:
                    cand_name = scene.image_url.split("/static/images/")[-1].split("?")[0]
                    cand = settings.ROOT_DIR / "output" / "image_cache" / cand_name
                    if cand.exists():
                        img_path = cand

                if not img_path:
                    from backend.tools.slides.image_service import generate_ai_image_async
                    res = await generate_ai_image_async(
                        prompt=scene.diffusion_prompt or scene.visual_concept or scene.title,
                        style="no_text" if not include_captions else "scientific",
                        title=scene.title,
                        width=704,
                        height=512,
                    )
                    cand_name = res["url"].split("/static/images/")[-1].split("?")[0]
                    cand = settings.ROOT_DIR / "output" / "image_cache" / cand_name
                    if cand.exists():
                        img_path = cand

                if img_path and img_path.exists():
                    morph_prompt = scene.diffusion_prompt or scene.visual_concept or scene.title
                    if not include_captions:
                        morph_prompt = f"{morph_prompt}, pure visual illustration, strictly no text, no labels, no words, no letters"
                    await asyncio.to_thread(
                        _render_flux_kenburns_clip,
                        img_path=img_path,
                        raw_vid=raw_vid,
                        scene_id=scene.id,
                        duration=4.0,
                        fps=25,
                        prompt=morph_prompt,
                    )
                else:
                    subprocess.run(
                        [
                            "ffmpeg",
                            "-y",
                            "-f",
                            "lavfi",
                            "-i",
                            "color=c=0x0f172a:s=704x512:d=4.0,fps=25",
                            "-c:v",
                            "libx264",
                            "-pix_fmt",
                            "yuv420p",
                            str(raw_vid),
                        ],
                        check=True,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )

            raw_dur = get_duration(raw_vid) if raw_vid.exists() else 4.0

            # 2. Voiceover Synthesis
            audio_wav = job_dir / f"audio_{scene.id:02d}.wav"
            await synthesize_speech(scene.narration, audio_wav)
            audio_dur = get_duration(audio_wav)

            # 3. Exact shot duration: uncut speech + 0.35s breathing room (Zero Looping)
            shot_dur = round(max(raw_dur, audio_dur + 0.35), 2)
            pts_scale = shot_dur / raw_dur

            # 4 & 5. Optional Caption Overlay + FFmpeg Assembly (plays ONCE without looping)
            final_cut = final_shots_dir / f"shot_{scene.id:02d}_final.mp4"
            if include_captions:
                cap_png = job_dir / f"cap_{scene.id:02d}.png"
                make_caption_image(scene.title, cap_png)
                cmd = [
                    "ffmpeg",
                    "-y",
                    "-i",
                    str(raw_vid),
                    "-i",
                    str(audio_wav),
                    "-i",
                    str(cap_png),
                    "-filter_complex",
                    (
                        f"[0:v]scale=704:512,setsar=1,setpts={pts_scale:.4f}*PTS,fps=25[scaled];"
                        f"[scaled][2:v]overlay=0:0[v];"
                        f"[1:a]apad=whole_dur={shot_dur}[a]"
                    ),
                    "-map",
                    "[v]",
                    "-map",
                    "[a]",
                    "-t",
                    str(shot_dur),
                    "-c:v",
                    "libx264",
                    "-preset",
                    "fast",
                    "-crf",
                    "20",
                    "-c:a",
                    "aac",
                    "-b:a",
                    "192k",
                    str(final_cut),
                ]
            else:
                cmd = [
                    "ffmpeg",
                    "-y",
                    "-i",
                    str(raw_vid),
                    "-i",
                    str(audio_wav),
                    "-filter_complex",
                    (
                        f"[0:v]scale=704:512,setsar=1,setpts={pts_scale:.4f}*PTS,fps=25[v];"
                        f"[1:a]apad=whole_dur={shot_dur}[a]"
                    ),
                    "-map",
                    "[v]",
                    "-map",
                    "[a]",
                    "-t",
                    str(shot_dur),
                    "-c:v",
                    "libx264",
                    "-preset",
                    "fast",
                    "-crf",
                    "20",
                    "-c:a",
                    "aac",
                    "-b:a",
                    "192k",
                    str(final_cut),
                ]
            subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            assembled_shots.append(final_cut)

        # 6. Concatenate Master Video
        if job_id in JOBS:
            JOBS[job_id]["current_step"] = "Assembling Master Video..."
            JOBS[job_id]["progress"] = 90.0
        job_manager.update_job(job_id, progress=90.0, current_step="Assembling Master Video...")

        concat_list = job_dir / "concat_list.txt"
        lines = [f"file '{c.resolve()}'" for c in assembled_shots]
        concat_list.write_text("\n".join(lines))

        master_filename = f"video_{job_id}.mp4"
        master_path = OUTPUT_DIR / master_filename
        cmd = [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_list),
            "-c",
            "copy",
            str(master_path),
        ]
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        # Generate realistic poster thumbnail frame from master video at 1.0s
        thumb_filename = f"video_{job_id}_thumb.jpg"
        thumb_path = OUTPUT_DIR / thumb_filename
        try:
            cmd_thumb = [
                "ffmpeg",
                "-y",
                "-ss",
                "00:00:01",
                "-i",
                str(master_path),
                "-vframes",
                "1",
                "-q:v",
                "2",
                str(thumb_path),
            ]
            subprocess.run(cmd_thumb, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except Exception as e:
            print(f"Thumbnail extraction warning: {e}")

        total_dur = get_duration(master_path)
        video_url = f"/static/videos/{master_filename}"
        thumb_url = f"/static/videos/{thumb_filename}" if thumb_path.exists() else None

        if job_id in JOBS:
            JOBS[job_id]["status"] = "completed"
            JOBS[job_id]["progress"] = 100.0
            JOBS[job_id]["video_url"] = video_url
            JOBS[job_id]["thumbnail_url"] = thumb_url
            JOBS[job_id]["duration"] = total_dur
            JOBS[job_id]["shots_count"] = len(assembled_shots)

        # Register artifact to project manifest so it appears in the Library!
        if project_id:
            try:
                proj_dir = settings.PROJECTS_DIR / project_id
                manifest_path = proj_dir / "manifest.json"
                if manifest_path.exists():
                    with open(manifest_path, "r", encoding="utf-8") as fp:
                        m_data = json.load(fp)
                    manifest = ProjectManifest(**m_data)
                    art_id = f"art-video-{job_id}"
                    video_art = Artifact(
                        id=art_id,
                        tool_name="video",
                        project_id=project_id,
                        status=ArtifactStatus.NEEDS_REVIEW,
                        files=[f"output/videos/{master_filename}"],
                        source_data={
                            "video_url": video_url,
                            "thumbnail_url": thumb_url,
                            "title": title,
                            "duration": total_dur,
                            "shots_count": len(assembled_shots),
                            "scenes": [s.model_dump() for s in scenes]
                        }
                    )
                    manifest.artifacts[art_id] = video_art
                    with open(manifest_path, "w", encoding="utf-8") as fp:
                        json.dump(manifest.model_dump(mode="json"), fp, indent=2)
                    logger.info(f"Attached video artifact '{art_id}' to project '{project_id}'")
            except Exception as pe:
                logger.warning(f"Failed to record video artifact in project manifest: {pe}")

        job_manager.update_job(
            job_id,
            status="completed",
            progress=100.0,
            current_step="Master educational video ready!",
            result={
                "video_url": video_url,
                "thumbnail_url": thumb_url,
                "duration": total_dur,
                "shots_count": len(assembled_shots)
            }
        )

    except Exception as e:
        logger.error(f"Video execution error ({job_id}): {e}", exc_info=True)
        if job_id in JOBS:
            JOBS[job_id]["status"] = "failed"
            JOBS[job_id]["error"] = str(e)
        job_manager.update_job(
            job_id,
            status="failed",
            current_step=f"Error: {str(e)}",
            error=str(e)
        )


@router.post("/batch-generate")
async def start_batch_generation(req: BatchGenerateRequest, background_tasks: BackgroundTasks):
    """Step 4: Trigger batch generation of all approved storyboard shots."""
    approved_scenes = [s for s in req.scenes if s.status != "denied"]
    if not approved_scenes:
        raise HTTPException(status_code=400, detail="No approved scenes to generate")

    job_id = str(uuid.uuid4())[:8]
    job_dict = {
        "job_id": job_id,
        "title": req.title,
        "status": "processing",
        "progress": 0.0,
        "current_step": "Initializing video generation pipeline...",
        "video_url": None,
        "thumbnail_url": None,
        "error": None,
    }
    JOBS[job_id] = job_dict

    # Register in unified job manager for disk persistence
    job_manager.create_job(
        project_id=req.project_id or "",
        pipeline_type="video",
        title=req.title,
        initial_step="Initializing video generation pipeline..."
    )
    # Align job_id
    job_manager.update_job(job_id, status="processing", progress=5.0, current_step="Preparing scenes...")

    # Spawn async task
    job_manager.register_async_task(
        job_id,
        execute_batch_generation(
            job_id,
            req.title,
            approved_scenes,
            project_id=req.project_id,
            include_captions=req.include_captions,
        )
    )

    return {"job_id": job_id, "status": "processing"}


@router.get("/jobs/{job_id}")
async def get_job_status(job_id: str):
    """Poll job status for generation progress and final video URL."""
    # First check unified job manager (disk persistent)
    persistent_job = job_manager.get_job(job_id)
    if persistent_job:
        res = persistent_job.result or {}
        return {
            "job_id": persistent_job.job_id,
            "title": persistent_job.title,
            "status": persistent_job.status,
            "progress": persistent_job.progress,
            "current_step": persistent_job.current_step,
            "video_url": res.get("video_url") or (JOBS.get(job_id, {}).get("video_url")),
            "thumbnail_url": res.get("thumbnail_url") or (JOBS.get(job_id, {}).get("thumbnail_url")),
            "duration": res.get("duration") or (JOBS.get(job_id, {}).get("duration")),
            "shots_count": res.get("shots_count") or (JOBS.get(job_id, {}).get("shots_count")),
            "error": persistent_job.error or (JOBS.get(job_id, {}).get("error")),
        }

    if job_id not in JOBS:
        raise HTTPException(status_code=404, detail="Job not found")
    return JOBS[job_id]


@router.get("/list")
async def list_generated_videos():
    """List all user-generated master videos from output/videos with thumbnails."""
    videos = []
    if OUTPUT_DIR.exists():
        for f in sorted(OUTPUT_DIR.glob("*.mp4"), key=lambda p: p.stat().st_mtime, reverse=True):
            stat = f.stat()
            stem = f.stem
            if stem.startswith("video_"):
                clean_title = stem.replace("video_", "").replace("_", " ").title()
            else:
                clean_title = stem.replace("_", " ").title()

            # Ensure thumbnail frame exists
            thumb_name = f"{f.stem}_thumb.jpg"
            thumb_path = OUTPUT_DIR / thumb_name
            if not thumb_path.exists() or thumb_path.stat().st_size < 100:
                try:
                    subprocess.run(
                        [
                            "ffmpeg",
                            "-y",
                            "-ss",
                            "00:00:01",
                            "-i",
                            str(f),
                            "-vframes",
                            "1",
                            "-q:v",
                            "2",
                            str(thumb_path),
                        ],
                        check=True,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                except Exception:
                    pass

            dur = 0.0
            try:
                dur = get_duration(f)
            except Exception:
                dur = 0.0

            videos.append({
                "id": f.stem,
                "filename": f.name,
                "title": clean_title,
                "video_url": f"/static/videos/{f.name}",
                "thumbnail_url": f"/static/videos/{thumb_name}" if thumb_path.exists() else None,
                "size_bytes": stat.st_size,
                "duration_seconds": round(dur, 1),
                "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(stat.st_mtime)),
            })
    return videos


@router.delete("/{filename}")
async def delete_generated_video(filename: str):
    """Delete a generated video file and its associated thumbnail."""
    safe_name = Path(filename).name
    if not safe_name.endswith(".mp4"):
        raise HTTPException(status_code=400, detail="Invalid video filename")

    target = OUTPUT_DIR / safe_name
    if target.exists():
        target.unlink()
        thumb = OUTPUT_DIR / f"{target.stem}_thumb.jpg"
        if thumb.exists():
            thumb.unlink()
        return {"success": True, "deleted": safe_name}
    raise HTTPException(status_code=404, detail="Video not found")

