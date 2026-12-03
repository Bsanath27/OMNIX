"""TRELLIS 3D generation API endpoint with VRAM-aware GPU smart routing, multi-view input, Text-to-3D, and iterative 3D editing."""
import asyncio
import base64
import logging
import os
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional
import httpx
from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from backend.core.config import settings
from backend.core.llm import call_llm
from backend.services.gpu_router import decide_route, track_execution
from backend.tools.slides.image_service import fetch_from_ai_diffusion

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/tools/3d", tags=["3D Generation"])

STAGED_PREVIEW_DIR = settings.DATA_DIR / "staged_3d_previews"
STAGED_PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
STAGED_PREVIEW_TTL_SECONDS = int(os.getenv("STAGED_PREVIEW_TTL_SECONDS", "3600"))


def cleanup_staged_previews(max_age_seconds: int = STAGED_PREVIEW_TTL_SECONDS) -> int:
    """Remove staged 3D preview images older than `max_age_seconds` to prevent unbounded disk growth."""
    if not STAGED_PREVIEW_DIR.exists():
        return 0
    cutoff = time.time() - max(0, int(max_age_seconds))
    removed = 0
    for p in STAGED_PREVIEW_DIR.iterdir():
        if not p.is_file() or p.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp"):
            continue
        try:
            if p.stat().st_mtime < cutoff:
                p.unlink(missing_ok=True)
                removed += 1
        except Exception:
            continue
    return removed


cleanup_staged_previews()


async def _call_a40_flux_txt2img(prompt: str, seed: int = 42) -> Optional[bytes]:
    """Generate a studio 3D reference image directly on A40 FLUX.1-schnell (:9005)."""
    url = (getattr(settings, "GPU_FLUX_ENDPOINT_URL", "") or "").rstrip("/")
    if not url:
        return None
    try:
        async with track_execution("image", "FLUX.1-schnell txt2img (A40)", "gpu", "On-demand A40 FLUX studio render"):
            async with httpx.AsyncClient(timeout=120.0) as client:
                resp = await client.post(
                    f"{url}/txt2img",
                    data={"prompt": prompt, "width": 1024, "height": 1024, "steps": 4, "seed": seed},
                )
            if resp.status_code == 200 and len(resp.content) > 5000:
                return resp.content
            logger.warning(f"[A40 FLUX txt2img] HTTP {resp.status_code}: {resp.text[:200]}")
    except Exception as exc:
        logger.warning(f"[A40 FLUX txt2img] Unavailable: {exc}")
    return None


async def _call_a40_flux_img2img(
    image_bytes: bytes, prompt: str, strength: float = 0.88, seed: int = 42
) -> Optional[bytes]:
    """Edit an existing reference image on A40 FLUX.1-schnell (:9005) while preserving silhouette & pose."""
    url = (getattr(settings, "GPU_FLUX_ENDPOINT_URL", "") or "").rstrip("/")
    if not url:
        return None
    try:
        async with track_execution("image", "FLUX.1-schnell img2img (A40)", "gpu", "On-demand A40 FLUX image-to-image edit"):
            async with httpx.AsyncClient(timeout=240.0) as client:
                resp = await client.post(
                    f"{url}/img2img",
                    files={"file": ("source.png", image_bytes, "image/png")},
                    data={"prompt": prompt, "strength": strength, "steps": 8, "seed": seed},
                )
            if resp.status_code == 200 and len(resp.content) > 5000:
                return resp.content
            logger.warning(f"[A40 FLUX img2img] HTTP {resp.status_code}: {resp.text[:200]}")
    except Exception as exc:
        logger.warning(f"[A40 FLUX img2img] Unavailable: {exc}")
    return None


class TextTo3DRequest(BaseModel):
    prompt: str
    seed: int = 42
    simplify: float = 0.70
    texture_size: int = 1024
    ss_steps: int = 25
    slat_steps: int = 25
    segment_parts: bool = False
    num_parts: int = 4
    engine: str = "trellis"


class Edit3DRequest(BaseModel):
    edit_instruction: str
    previous_model_id: Optional[str] = None
    previous_prompt: Optional[str] = None
    seed: int = 42
    simplify: float = 0.70
    texture_size: int = 1024
    ss_steps: int = 25
    slat_steps: int = 25
    segment_parts: bool = False
    num_parts: int = 4


async def _edit_image_with_gemini(image_bytes: bytes, edit_instruction: str) -> Optional[bytes]:
    """Edit the previous 3D studio reference image in-place using Gemini Image Edit."""
    api_key = (settings.GOOGLE_API_KEY or "").strip()
    if not api_key:
        return None

    b64_img = base64.b64encode(image_bytes).decode("ascii")
    prompt = (
        f"Edit this 3D studio object render according to the instruction: '{edit_instruction}'. "
        f"Keep the exact same camera angle, proportions, centered single-object composition, "
        f"and pure solid white studio background with soft even lighting. No text or labels."
    )
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": "image/png", "data": b64_img}},
                ]
            }
        ],
        "generationConfig": {"responseModalities": ["IMAGE", "TEXT"]},
    }

    # Use configured live Gemini Image Edit models (avoiding deprecated preview IDs)
    candidates = []
    for m in (
        (getattr(settings, "GEMINI_IMAGE_MODEL", "") or "").replace("models/", "").strip(),
        "gemini-2.5-flash-image",
        "gemini-3.1-flash-image",
        "gemini-3.1-flash-lite-image",
    ):
        if m and m not in candidates:
            candidates.append(m)

    for model_id in candidates:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent?key={api_key}"
        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.post(url, json=payload)
            if resp.status_code != 200:
                logger.warning(f"[3D Edit] Gemini image edit ({model_id}) HTTP {resp.status_code}: {resp.text[:200]}")
                continue
            body = resp.json()
            for cand in body.get("candidates", []):
                for part in cand.get("content", {}).get("parts", []):
                    inline = part.get("inlineData") or part.get("inline_data")
                    if inline and inline.get("data"):
                        logger.info(f"[3D Edit] Gemini image edit succeeded via {model_id}")
                        return base64.b64decode(inline["data"])
        except Exception as exc:
            logger.warning(f"[3D Edit] Gemini image edit ({model_id}) failed: {exc}")
    return None


async def _describe_image_with_gemini(image_bytes: bytes) -> str:
    """Describe an uploaded 3D reference image via Gemini Vision so prompt-merge fallback never loses the subject."""
    api_key = (settings.GOOGLE_API_KEY or "").strip()
    if not api_key:
        return ""
    model_id = (settings.GOOGLE_MODEL or "gemini-2.5-flash-lite").replace("models/", "").strip()
    b64_img = base64.b64encode(image_bytes).decode("ascii")
    payload = {
        "contents": [
            {
                "parts": [
                    {
                        "text": (
                            "Describe the single main 3D object in this image in 10-18 words "
                            "(object type, shape, parts, color, material). Return ONLY the concise object description."
                        )
                    },
                    {"inline_data": {"mime_type": "image/png", "data": b64_img}},
                ]
            }
        ]
    }
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_id}:generateContent?key={api_key}"
    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(url, json=payload)
        if resp.status_code == 200:
            parts = resp.json().get("candidates", [{}])[0].get("content", {}).get("parts", [])
            txt = "".join(p.get("text", "") for p in parts).strip()
            if txt:
                logger.info(f"[3D Edit] Vision described uploaded object: {txt}")
                return txt
    except Exception as exc:
        logger.warning(f"[3D Edit] Vision description failed: {exc}")
    return ""


async def _merge_3d_prompt(previous_prompt: str, edit_instruction: str) -> str:
    """Merge previous 3D asset description + new edit instruction into one clean studio prompt."""
    prev = (previous_prompt or "").strip()
    edit = edit_instruction.strip()
    if not prev:
        return edit
    try:
        merged = await call_llm(
            messages=[
                {
                    "role": "system",
                    "content": (
                        "Merge the previous 3D object description with the user's requested edit into ONE concise, "
                        "vivid 3D object description (max 25 words). Preserve unchanged traits from the previous object "
                        "and apply only the requested changes. Return ONLY the merged description."
                    ),
                },
                {
                    "role": "user",
                    "content": f"Previous 3D object: {prev}\nRequested edit: {edit}",
                },
            ],
            temperature=0.2,
            max_tokens=80,
        )
        if merged and merged.strip():
            return merged.strip().strip('"').strip("'")
    except Exception:
        pass
    return f"{prev}, {edit}"


async def _dispatch_to_trellis(
    image_tuples: List[tuple],
    form_data: dict,
    model_label: str,
    engine: str = "trellis",
):
    use_hunyuan = (engine or "trellis").strip().lower() in ("hunyuan", "hunyuan3d", "hunyuan3d-2.1")
    decision = await decide_route("3d", force_refresh=True)
    if decision.target != "gpu":
        async with track_execution("3d", decision.model, "cloud", decision.reason):
            pass
        raise HTTPException(
            503,
            detail={
                "message": decision.reason,
                "route": decision.to_dict(),
                "hint": "Start the A40 SSH tunnel (./scripts/gpu_tunnel.sh start) or wait for A40 VRAM to free up.",
            },
        )

    worker_url = (settings.HUNYUAN3D_ENDPOINT_URL if use_hunyuan else decision.endpoint).rstrip("/")
    async with track_execution("3d", model_label or decision.model, "gpu", decision.reason):
        try:
            async with httpx.AsyncClient(timeout=300) as client:
                resp = await client.post(
                    f"{worker_url}/generate-3d",
                    files=image_tuples,
                    data=form_data,
                )
            resp.raise_for_status()
            data = resp.json()
            data["download_url"] = f"/api/tools/3d/download/{data['id']}"
            data["cutout_url"] = f"/api/tools/3d/preview/{data['id']}/cutout"
            if "zero123plus" in str(data.get("input_mode", "")):
                data["multiview_url"] = f"/api/tools/3d/preview/{data['id']}/multiview"
            data["route"] = decision.to_dict()
            return data
        except httpx.ConnectError:
            hint = (
                "Hunyuan3D worker not reachable on A40 :9009."
                if use_hunyuan
                else "TRELLIS GPU worker not reachable. Run ./scripts/gpu_tunnel.sh start and ensure trellis_server.py is running on A40 :9006."
            )
            raise HTTPException(503, hint)
        except httpx.HTTPStatusError as e:
            raise HTTPException(e.response.status_code, f"3D worker error: {e.response.text}")


@router.post("/generate")
async def generate_3d_model(
    files: Optional[List[UploadFile]] = File(default=None),
    file: Optional[UploadFile] = File(default=None),
    seed: int = Form(42),
    simplify: float = Form(0.70),
    texture_size: int = Form(1024),
    ss_steps: int = Form(25),
    slat_steps: int = Form(25),
    segment_parts: bool = Form(False),
    num_parts: int = Form(4),
    auto_multiview: bool = Form(False),
    engine: str = Form("trellis"),
):
    uploads: List[UploadFile] = []
    if files:
        uploads.extend(files)
    if file is not None:
        uploads.append(file)
    if not uploads:
        raise HTTPException(400, "Upload at least one image (up to 4 multi-view images).")

    image_tuples = []
    for idx, up in enumerate(uploads[:4]):
        raw = await up.read()
        image_tuples.append(
            ("files", (up.filename or f"view_{idx}.png", raw, up.content_type or "image/png"))
        )

    use_hunyuan = (engine or "trellis").strip().lower() in ("hunyuan", "hunyuan3d", "hunyuan3d-2.1")
    label = (
        f"Hunyuan3D-2.1 ({len(image_tuples)}v, A40)"
        if use_hunyuan
        else f"TRELLIS-image-large ({len(image_tuples)}v, A40)"
    )
    return await _dispatch_to_trellis(
        image_tuples=image_tuples,
        form_data={
            "seed": seed,
            "simplify": simplify,
            "texture_size": texture_size,
            "ss_steps": ss_steps,
            "slat_steps": slat_steps,
            "segment_parts": str(segment_parts).lower(),
            "num_parts": num_parts,
            "auto_multiview": str(auto_multiview).lower(),
        },
        model_label=label,
        engine=engine,
    )


@router.post("/text-to-3d")
async def generate_text_to_3d(req: TextTo3DRequest):
    """Generate a clean 3/4-view white-background studio reference image via Cloud FLUX, then convert to 3D on A40 TRELLIS."""
    clean_prompt = req.prompt.strip()
    if not clean_prompt:
        raise HTTPException(400, "Prompt cannot be empty.")

    studio_prompt = (
        f"3D studio product render of {clean_prompt}, single isolated centered object, "
        f"clean three-quarter front view, solid pure white background, soft even studio lighting, "
        f"sharp geometric detail, no text, no labels, no shadows on background, full object in frame"
    )
    img_bytes = await asyncio.to_thread(fetch_from_ai_diffusion, studio_prompt, 1024, 1024)
    if not img_bytes:
        raise HTTPException(
            503,
            "Cloud image generation unavailable (configure TOGETHER_API_KEY, FAL_KEY, or HF_TOKEN in .env) to run Text-to-3D.",
        )

    return await _dispatch_to_trellis(
        image_tuples=[("files", ("studio_ref.png", img_bytes, "image/png"))],
        form_data={
            "seed": req.seed,
            "simplify": req.simplify,
            "texture_size": req.texture_size,
            "ss_steps": req.ss_steps,
            "slat_steps": req.slat_steps,
            "segment_parts": str(req.segment_parts).lower(),
            "num_parts": req.num_parts,
            "auto_multiview": str(req.auto_multiview).lower(),
        },
        model_label="Cloud FLUX -> TRELLIS-image-large (A40)",
    )


async def _fetch_from_3d_workers(path: str, timeout: float = 60.0):
    endpoints = [
        (settings.TRELLIS_ENDPOINT_URL or "").rstrip("/"),
        (settings.HUNYUAN3D_ENDPOINT_URL or "").rstrip("/"),
    ]
    last_resp = None
    async with httpx.AsyncClient(timeout=timeout) as client:
        for base in [e for e in endpoints if e]:
            try:
                resp = await client.get(f"{base}{path}")
                if resp.status_code == 200:
                    return resp
                last_resp = resp
            except httpx.ConnectError:
                continue
    if last_resp is not None and last_resp.status_code == 404:
        return None
    if last_resp is not None:
        last_resp.raise_for_status()
    raise HTTPException(503, "3D GPU worker not reachable.")


@router.get("/download/{model_id}")
async def download_3d_model(model_id: str):
    resp = await _fetch_from_3d_workers(f"/download/{model_id}", timeout=60.0)
    if resp is None:
        raise HTTPException(404, "Model not found")
    return StreamingResponse(
        iter([resp.content]),
        media_type="model/gltf-binary",
        headers={"Content-Disposition": f"attachment; filename=model_{model_id}.glb"},
    )


@router.get("/preview/{model_id}/cutout")
async def preview_3d_cutout(model_id: str):
    resp = await _fetch_from_3d_workers(f"/preview/{model_id}/cutout", timeout=30.0)
    if resp is None:
        raise HTTPException(404, "Cutout not found")
    return StreamingResponse(iter([resp.content]), media_type="image/png")


@router.get("/preview/{model_id}/multiview")
async def preview_3d_multiview(model_id: str):
    trellis_url = (settings.TRELLIS_ENDPOINT_URL or "").rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.get(f"{trellis_url}/preview/{model_id}/multiview")
            if resp.status_code == 404:
                raise HTTPException(404, "Multi-view sheet not found")
            resp.raise_for_status()
    except httpx.ConnectError:
        raise HTTPException(503, "TRELLIS GPU worker not reachable.")
    return StreamingResponse(iter([resp.content]), media_type="image/png")


class PreviewReferenceRequest(BaseModel):
    prompt: str
    previous_model_id: Optional[str] = None
    previous_preview_id: Optional[str] = None
    previous_prompt: Optional[str] = None
    strength: float = 0.88
    seed: int = 42


class BuildFromPreviewRequest(BaseModel):
    preview_id: str
    seed: int = 42
    simplify: float = 0.70
    texture_size: int = 1024
    ss_steps: int = 25
    slat_steps: int = 25
    segment_parts: bool = False
    num_parts: int = 4
    auto_multiview: bool = False


@router.post("/preview-reference")
async def preview_3d_reference(req: PreviewReferenceRequest) -> Dict[str, Any]:
    """Stage 1 of 2-step 3D flow: generate or img2img-edit the 2D reference image for user approval BEFORE running TRELLIS."""
    instruction = req.prompt.strip()
    if not instruction:
        raise HTTPException(400, "Prompt cannot be empty.")

    source_bytes: Optional[bytes] = None
    if req.previous_preview_id:
        p = STAGED_PREVIEW_DIR / f"{req.previous_preview_id}.png"
        if p.is_file():
            source_bytes = p.read_bytes()
    elif req.previous_model_id:
        trellis_url = (settings.TRELLIS_ENDPOINT_URL or "").rstrip("/")
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                r = await client.get(f"{trellis_url}/preview/{req.previous_model_id}/input")
                if r.status_code != 200:
                    r = await client.get(f"{trellis_url}/preview/{req.previous_model_id}/cutout")
                if r.status_code == 200 and len(r.content) > 1000:
                    source_bytes = r.content
        except Exception:
            pass

    base_prompt = (req.previous_prompt or "").strip()
    if not base_prompt and source_bytes:
        base_prompt = await _describe_image_with_gemini(source_bytes)
    merged_prompt = await _merge_3d_prompt(base_prompt, instruction) if source_bytes or base_prompt else instruction

    studio_prompt = (
        f"3D studio product render of {merged_prompt}, single isolated centered object, "
        f"clean three-quarter front view, solid pure white background, soft even studio lighting, "
        f"sharp geometric detail, no text, no labels, full object in frame"
    )

    out_bytes: Optional[bytes] = None
    mode = "a40_flux_txt2img"

    if source_bytes:
        # Priority 1: Local A40 FLUX img2img (preserves exact silhouette & pose, $0, zero 429s)
        out_bytes = await _call_a40_flux_img2img(source_bytes, studio_prompt, strength=req.strength, seed=req.seed)
        if out_bytes:
            mode = "a40_flux_img2img"
        else:
            # Priority 2: Gemini Image Edit if quota available
            out_bytes = await _edit_image_with_gemini(source_bytes, instruction)
            if out_bytes:
                mode = "gemini_image_edit"

    if not out_bytes:
        out_bytes = await _call_a40_flux_txt2img(studio_prompt, seed=req.seed)
        if out_bytes:
            mode = "a40_flux_txt2img"
        else:
            out_bytes = await asyncio.to_thread(fetch_from_ai_diffusion, studio_prompt, 1024, 1024)
            mode = "cloud_fallback"

    if not out_bytes:
        raise HTTPException(503, "Could not generate preview image (check A40 FLUX tunnel :9005 or cloud keys).")

    cleanup_staged_previews()
    preview_id = uuid.uuid4().hex[:12]
    (STAGED_PREVIEW_DIR / f"{preview_id}.png").write_bytes(out_bytes)
    return {
        "preview_id": preview_id,
        "image_url": f"/api/tools/3d/staged-preview/{preview_id}",
        "prompt": merged_prompt,
        "mode": mode,
    }


@router.get("/staged-preview/{preview_id}")
async def get_staged_preview(preview_id: str):
    path = STAGED_PREVIEW_DIR / f"{preview_id}.png"
    if not path.is_file():
        raise HTTPException(404, "Staged preview not found")
    return FileResponse(str(path), media_type="image/png")


@router.post("/build-from-preview")
async def build_3d_from_preview(req: BuildFromPreviewRequest):
    """Stage 2 of 2-step 3D flow: send the user-approved 2D preview image straight to A40 TRELLIS."""
    path = STAGED_PREVIEW_DIR / f"{req.preview_id}.png"
    if not path.is_file():
        raise HTTPException(404, "Approved preview image not found")
    img_bytes = path.read_bytes()
    return await _dispatch_to_trellis(
        image_tuples=[("files", (f"{req.preview_id}.png", img_bytes, "image/png"))],
        form_data={
            "seed": req.seed,
            "simplify": req.simplify,
            "texture_size": req.texture_size,
            "ss_steps": req.ss_steps,
            "slat_steps": req.slat_steps,
            "segment_parts": str(req.segment_parts).lower(),
            "num_parts": req.num_parts,
            "auto_multiview": str(req.auto_multiview).lower(),
        },
        model_label="Approved FLUX Preview -> TRELLIS (A40)",
    )


@router.post("/edit")
async def edit_3d_model(req: Edit3DRequest):
    """Iteratively edit a previously generated 3D asset.
    Priority 1: Local A40 FLUX img2img on previous reference image (preserves silhouette, $0).
    Priority 2: Gemini Image Edit.
    Priority 3: A40 FLUX txt2img / Cloud fallback with Vision-merged prompt.
    """
    edit_text = req.edit_instruction.strip()
    if not edit_text:
        raise HTTPException(400, "edit_instruction cannot be empty.")

    prev_image_bytes: Optional[bytes] = None
    if req.previous_model_id:
        trellis_url = (settings.TRELLIS_ENDPOINT_URL or "").rstrip("/")
        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                prev_resp = await client.get(f"{trellis_url}/preview/{req.previous_model_id}/input")
                if prev_resp.status_code != 200:
                    prev_resp = await client.get(f"{trellis_url}/preview/{req.previous_model_id}/cutout")
                if prev_resp.status_code == 200 and len(prev_resp.content) > 1000:
                    prev_image_bytes = prev_resp.content
        except Exception as exc:
            logger.warning(f"[3D Edit] Could not fetch previous image ({req.previous_model_id}): {exc}")

    base_prompt = (req.previous_prompt or "").strip()
    if not base_prompt and prev_image_bytes:
        base_prompt = await _describe_image_with_gemini(prev_image_bytes)
    merged_prompt = await _merge_3d_prompt(base_prompt, edit_text)

    studio_prompt = (
        f"3D studio product render of {merged_prompt}, single isolated centered object, "
        f"clean three-quarter front view, solid pure white background, soft even studio lighting, "
        f"sharp geometric detail, no text, no labels, full object in frame"
    )

    edited_bytes: Optional[bytes] = None
    edit_mode = "merged_prompt"

    if prev_image_bytes:
        edited_bytes = await _call_a40_flux_img2img(prev_image_bytes, studio_prompt, strength=0.62, seed=req.seed)
        if edited_bytes:
            edit_mode = "a40_flux_img2img"
        else:
            edited_bytes = await _edit_image_with_gemini(prev_image_bytes, edit_text)
            if edited_bytes:
                edit_mode = "image_edit"

    if not edited_bytes:
        edited_bytes = await _call_a40_flux_txt2img(studio_prompt, seed=req.seed)
        if edited_bytes:
            edit_mode = "a40_flux_txt2img"
        else:
            edited_bytes = await asyncio.to_thread(fetch_from_ai_diffusion, studio_prompt, 1024, 1024)
            if not edited_bytes:
                raise HTTPException(
                    503,
                    "Could not synthesize edited reference image (check A40 FLUX :9005 or cloud keys).",
                )

    result = await _dispatch_to_trellis(
        image_tuples=[("files", ("edited_ref.png", edited_bytes, "image/png"))],
        form_data={
            "seed": req.seed,
            "simplify": req.simplify,
            "texture_size": req.texture_size,
            "ss_steps": req.ss_steps,
            "slat_steps": req.slat_steps,
            "segment_parts": str(req.segment_parts).lower(),
            "num_parts": req.num_parts,
            "auto_multiview": str(req.auto_multiview).lower(),
        },
        model_label=f"3D Edit ({edit_mode}) -> TRELLIS (A40)",
    )
    result["edit_mode"] = edit_mode
    result["merged_prompt"] = merged_prompt
    return result


@router.get("/recent", response_model=List[Dict[str, Any]])
async def list_recent_3d_models(limit: int = 8) -> List[Dict[str, Any]]:
    """Return recently generated 3D assets on A40 for the Home Visual Asset Gallery."""
    trellis_url = (settings.TRELLIS_ENDPOINT_URL or "").rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            resp = await client.get(f"{trellis_url}/list", params={"limit": limit})
            if resp.status_code != 200:
                return []
            models = resp.json().get("models", [])
            for m in models:
                mid = m["id"]
                m["download_url"] = f"/api/tools/3d/download/{mid}"
                m["thumbnail_url"] = (
                    f"/api/tools/3d/preview/{mid}/cutout" if m.get("has_cutout") else None
                )
            return models
    except Exception:
        return []


@router.get("/health")
async def trellis_health():
    decision = await decide_route("3d", force_refresh=True)
    return {
        "status": "ready" if decision.target == "gpu" else "offload_or_offline",
        "route": decision.to_dict(),
    }
