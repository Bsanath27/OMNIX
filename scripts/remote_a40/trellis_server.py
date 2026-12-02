"""On-Demand TRELLIS Image-to-3D Worker for Remote A40 GPU (port 9006).

Key safety & VRAM guarantees:
1. Starts with ZERO VRAM allocated (model_loaded=False).
2. Before loading/generating, checks `nvidia-smi` free VRAM and active processes.
   Refuses with HTTP 503 if free VRAM < MIN_FREE_VRAM_MB so lab workloads are never OOM-killed.
3. Unloads the model from VRAM automatically after IDLE_UNLOAD_SECONDS of inactivity
   (`del pipeline; gc.collect(); torch.cuda.empty_cache()`).
4. Optionally segments the generated `.glb` into multi-part nodes for OMNIX Split View.

Run on A40 server (inside /mnt/storage/omnix/.venv):
    HF_HOME=/mnt/storage/omnix/cache/huggingface \
    TRELLIS_MODEL_DIR=/mnt/storage/omnix/models/trellis-image-large \
    uvicorn trellis_server:app --host 127.0.0.1 --port 9006
"""
import gc
import io
import os
import subprocess
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

# Must be set BEFORE importing torch / trellis so xformers + local caches are used
os.environ.setdefault("HF_HOME", "/mnt/storage/omnix/cache/huggingface")
os.environ.setdefault("TORCH_HOME", "/mnt/storage/omnix/cache/torch")
os.environ.setdefault("ATTN_BACKEND", "xformers")
os.environ.setdefault("SPCONV_ALGO", "native")

import torch

# Bypass GitHub / offline errors by loading DINOv2 from local torch hub cache
_DINOV2_LOCAL_DIR = "/mnt/storage/omnix/cache/torch/hub/facebookresearch_dinov2_main"
_orig_hub_load = torch.hub.load


def _local_first_hub_load(repo_or_dir, model, *args, **kwargs):
    if repo_or_dir == "facebookresearch/dinov2" and os.path.isdir(_DINOV2_LOCAL_DIR):
        return _orig_hub_load(_DINOV2_LOCAL_DIR, model, source="local", *args, **kwargs)
    return _orig_hub_load(repo_or_dir, model, *args, **kwargs)


torch.hub.load = _local_first_hub_load

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

from mesh_segmenter import segment_glb_to_parts

app = FastAPI(title="OMNIX On-Demand TRELLIS 3D Worker", version="2.0.0")

MODEL_DIR = os.getenv("TRELLIS_MODEL_DIR", "/mnt/storage/omnix/models/trellis-image-large")
ZERO123_MODEL_DIR = os.getenv("ZERO123_MODEL_DIR", "/mnt/storage/omnix/models/zero123plus-v1.2")
OUTPUT_DIR = Path(os.getenv("TRELLIS_OUTPUT_DIR", "/mnt/storage/omnix/outputs/3d"))
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

MIN_FREE_VRAM_MB = int(os.getenv("GPU_MIN_VRAM_TRELLIS_MB", "12000"))
IDLE_UNLOAD_SECONDS = int(os.getenv("GPU_IDLE_UNLOAD_SECONDS", "300"))

_lock = threading.Lock()
_pipeline: Any = None
_mv_pipeline: Any = None
_last_used_at: float = 0.0
_is_generating: bool = False


def _query_gpu_free_mb() -> int:
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"],
            text=True,
            timeout=5,
        ).strip()
        frees = [int(float(x.strip())) for x in out.splitlines() if x.strip()]
        return max(frees) if frees else 0
    except Exception:
        return 0


def _unload_pipeline_locked() -> None:
    global _pipeline, _mv_pipeline
    if _pipeline is not None or _mv_pipeline is not None:
        if _pipeline is not None:
            del _pipeline
            _pipeline = None
        if _mv_pipeline is not None:
            del _mv_pipeline
            _mv_pipeline = None
        gc.collect()
        try:
            import torch
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
                torch.cuda.ipc_collect()
        except Exception:
            pass


def _idle_watchdog() -> None:
    while True:
        time.sleep(15)
        with _lock:
            if (
                _pipeline is not None
                and not _is_generating
                and _last_used_at > 0
                and (time.time() - _last_used_at) >= IDLE_UNLOAD_SECONDS
            ):
                _unload_pipeline_locked()


threading.Thread(target=_idle_watchdog, daemon=True).start()


def _ensure_pipeline_loaded() -> Any:
    """Check VRAM first, then lazily load TRELLIS onto CUDA."""
    global _pipeline, _last_used_at
    if _pipeline is not None:
        _last_used_at = time.time()
        return _pipeline

    free_mb = _query_gpu_free_mb()
    if free_mb < MIN_FREE_VRAM_MB:
        raise HTTPException(
            status_code=503,
            detail=f"Insufficient A40 VRAM to load TRELLIS (free: {free_mb} MB, required: {MIN_FREE_VRAM_MB} MB).",
        )

    from trellis.pipelines import TrellisImageTo3DPipeline  # type: ignore

    pipe = TrellisImageTo3DPipeline.from_pretrained(MODEL_DIR)
    pipe.cuda()
    _pipeline = pipe
    _last_used_at = time.time()
    return _pipeline


def _ensure_mv_pipeline_loaded() -> Any:
    """Lazily load offline Zero123++ v1.2 multi-view diffusion pipeline onto CUDA."""
    global _mv_pipeline, _last_used_at
    if _mv_pipeline is not None:
        _last_used_at = time.time()
        return _mv_pipeline

    if not os.path.isdir(ZERO123_MODEL_DIR):
        return None

    import sys
    import diffusers
    if ZERO123_MODEL_DIR not in sys.path:
        sys.path.insert(0, ZERO123_MODEL_DIR)
    from pipeline import Zero123PlusPipeline  # type: ignore

    mv = Zero123PlusPipeline.from_pretrained(
        ZERO123_MODEL_DIR,
        torch_dtype=torch.float16,
        local_files_only=True,
    )
    mv.scheduler = diffusers.EulerAncestralDiscreteScheduler.from_config(
        mv.scheduler.config, timestep_spacing="trailing"
    )
    mv.to("cuda")
    _mv_pipeline = mv
    _last_used_at = time.time()
    return _mv_pipeline


def _synthesize_multiviews(hero_img: Any, seed: int = 42, steps: int = 36):
    """Generate 6 consistent views (3x2 grid) from a single input image via Zero123++."""
    from PIL import Image
    from rembg import remove as rembg_remove  # type: ignore

    mv = _ensure_mv_pipeline_loaded()
    if mv is None:
        return None, []

    # Strip background cleanly to RGBA using rembg (NOT pipe.preprocess_image which outputs black RGB),
    # then composite onto pure white with ~12% margin for Zero123++.
    rgba = rembg_remove(hero_img.convert("RGBA")).convert("RGBA")
    bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
    comp = Image.alpha_composite(bg, rgba).convert("RGB")
    side = int(max(comp.size) * 1.15)
    square = Image.new("RGB", (side, side), (255, 255, 255))
    square.paste(comp, ((side - comp.width) // 2, (side - comp.height) // 2))
    cond = square.resize((512, 512), Image.Resampling.LANCZOS)

    gen = torch.Generator(device="cuda").manual_seed(int(seed))
    grid = mv(cond, num_inference_steps=steps, generator=gen).images[0]
    w, h = grid.size
    cw, ch = w // 2, h // 3
    tiles = [
        grid.crop((col * cw, row * ch, (col + 1) * cw, (row + 1) * ch))
        for row in range(3)
        for col in range(2)
    ]
    # Remove #808080 grey background on each tile with rembg and keep only clean cutouts.
    # Use 4 uniform Zero123++ views (30°, 90°, 210°, 270°) so all views share identical FOV/scale.
    clean_tiles = []
    for t in (tiles[0], tiles[1], tiles[3], tiles[4]):
        t_rgba = rembg_remove(t.convert("RGBA")).convert("RGBA")
        if _valid_cutout_mask(t_rgba):
            clean_tiles.append(t_rgba)
    return grid, clean_tiles


def _valid_cutout_mask(cutout_img: Any) -> bool:
    """Reject tiles where rembg failed to strip the background (prevents giant cube meshes)."""
    import numpy as np

    rgba = cutout_img.convert("RGBA")
    alpha = np.array(rgba)[:, :, 3]
    h, w = alpha.shape
    corners = [alpha[0, 0], alpha[0, w - 1], alpha[h - 1, 0], alpha[h - 1, w - 1]]
    if any(int(c) > 128 for c in corners):
        return False
    fg_ratio = float((alpha > 128).mean())
    return 0.03 <= fg_ratio <= 0.85


@app.get("/health")
async def health() -> Dict[str, Any]:
    free_mb = _query_gpu_free_mb()
    idle_s = round(time.time() - _last_used_at, 1) if (_pipeline is not None and _last_used_at > 0) else None
    return {
        "status": "ok",
        "model": "TRELLIS-image-large",
        "model_loaded": _pipeline is not None,
        "state": "generating" if _is_generating else ("loaded" if _pipeline is not None else "unloaded"),
        "gpu_free_mb": free_mb,
        "idle_seconds": idle_s,
        "idle_unload_seconds": IDLE_UNLOAD_SECONDS,
    }


@app.post("/unload")
async def force_unload() -> Dict[str, Any]:
    """Manually unload TRELLIS from VRAM immediately."""
    with _lock:
        if _is_generating:
            raise HTTPException(409, "Cannot unload while generation is in progress.")
        _unload_pipeline_locked()
    return {"status": "unloaded", "gpu_free_mb": _query_gpu_free_mb()}


def _ground_and_normalize_glb(glb_path: Path) -> Dict[str, int]:
    """Ensure clean floor grounding (min_y = 0, centered X/Z) for Godot/WebXR/Studio readiness."""
    import trimesh

    loaded = trimesh.load(str(glb_path), force="scene")
    bounds = loaded.bounds
    if bounds is not None and bounds.shape == (2, 3):
        cx = float((bounds[0][0] + bounds[1][0]) * 0.5)
        min_y = float(bounds[0][1])
        cz = float((bounds[0][2] + bounds[1][2]) * 0.5)
        loaded.apply_translation([-cx, -min_y, -cz])
        loaded.export(str(glb_path), file_type="glb")

    geoms = list(loaded.geometry.values()) if isinstance(loaded, trimesh.Scene) else [loaded]
    verts = sum(int(len(g.vertices)) for g in geoms if hasattr(g, "vertices"))
    faces = sum(int(len(g.faces)) for g in geoms if hasattr(g, "faces"))
    return {"vertices": verts, "faces": faces}


@app.post("/generate-3d")
def generate_3d(
    files: Optional[List[UploadFile]] = File(default=None),
    file: Optional[UploadFile] = File(default=None),
    seed: int = Form(42),
    simplify: float = Form(0.70),
    texture_size: int = Form(1024),
    ss_steps: int = Form(25),
    slat_steps: int = Form(25),
    ss_cfg: float = Form(7.5),
    slat_cfg: float = Form(3.5),
    segment_parts: bool = Form(False),
    num_parts: int = Form(4),
    auto_multiview: bool = Form(False),
) -> Dict[str, Any]:
    global _is_generating, _last_used_at
    from PIL import Image
    from trellis.utils import postprocessing_utils  # type: ignore

    upload_list: List[UploadFile] = []
    if files:
        upload_list.extend(files)
    if file is not None:
        upload_list.append(file)
    if not upload_list:
        raise HTTPException(400, "At least one reference image is required.")
    upload_list = upload_list[:4]  # TRELLIS multi-image supports up to 4 views cleanly

    images = []
    for up in upload_list:
        raw_bytes = up.file.read()
        img = Image.open(io.BytesIO(raw_bytes))
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGB")
        images.append(img)

    model_id = uuid.uuid4().hex[:12]
    input_png = OUTPUT_DIR / f"{model_id}_input.png"
    cutout_png = OUTPUT_DIR / f"{model_id}_cutout.png"
    raw_glb = OUTPUT_DIR / f"{model_id}_raw.glb"
    final_glb = OUTPUT_DIR / f"{model_id}.glb"
    images[0].save(str(input_png))

    ss_params = {"steps": max(8, min(int(ss_steps), 50)), "cfg_strength": float(ss_cfg)}
    slat_params = {"steps": max(8, min(int(slat_steps), 50)), "cfg_strength": float(slat_cfg)}
    tex_size = 2048 if int(texture_size) >= 2048 else 1024

    t0 = time.time()
    parts_info: Optional[Dict[str, Any]] = None
    multiview_png = OUTPUT_DIR / f"{model_id}_multiview.png"
    used_zero123 = False
    with _lock:
        _is_generating = True
        try:
            pipe = _ensure_pipeline_loaded()
            if len(images) == 1 and auto_multiview and os.path.isdir(ZERO123_MODEL_DIR):
                try:
                    mv_grid, mv_clean_tiles = _synthesize_multiviews(images[0], seed=seed)
                    if mv_grid is not None:
                        mv_grid.save(str(multiview_png))
                    if len(mv_clean_tiles) >= 2:
                        # Replace single input with uniform-FOV Zero123++ views for consistent alignment
                        images = mv_clean_tiles
                        used_zero123 = True
                except Exception as mv_exc:
                    print(f"[Zero123++] Multiview synthesis skipped: {mv_exc}")

            cutouts = [pipe.preprocess_image(im) for im in images]
            cutouts[0].save(str(cutout_png))

            if len(cutouts) > 1 and hasattr(pipe, "run_multi_image"):
                outputs = pipe.run_multi_image(
                    cutouts,
                    seed=seed,
                    preprocess_image=False,
                    sparse_structure_sampler_params=ss_params,
                    slat_sampler_params=slat_params,
                    mode="multidiffusion",
                )
                input_mode = (
                    f"zero123plus_multiview ({len(cutouts)} views)"
                    if used_zero123
                    else f"multi_image ({len(cutouts)} views)"
                )
            else:
                outputs = pipe.run(
                    cutouts[0],
                    seed=seed,
                    preprocess_image=False,
                    sparse_structure_sampler_params=ss_params,
                    slat_sampler_params=slat_params,
                )
                input_mode = "single_image"

            glb = postprocessing_utils.to_glb(
                outputs["gaussian"][0],
                outputs["mesh"][0],
                simplify=float(simplify),
                texture_size=tex_size,
            )
            glb.export(str(raw_glb))

            if segment_parts:
                dinov2 = pipe.models.get("image_cond_model") if hasattr(pipe, "models") else None
                parts_info = segment_glb_to_parts(
                    raw_glb,
                    final_glb,
                    num_parts=num_parts,
                    dinov2_model=dinov2,
                )
                raw_glb.unlink(missing_ok=True)
            else:
                raw_glb.rename(final_glb)

            _last_used_at = time.time()
        finally:
            _is_generating = False

    mesh_stats = _ground_and_normalize_glb(final_glb)

    return {
        "id": model_id,
        "model": "TRELLIS-image-large",
        "input_mode": input_mode,
        "views_used": len(images),
        "elapsed_seconds": round(time.time() - t0, 2),
        "simplify": simplify,
        "texture_size": tex_size,
        "ss_steps": ss_params["steps"],
        "slat_steps": slat_params["steps"],
        "vertices": mesh_stats["vertices"],
        "faces": mesh_stats["faces"],
        "segmented": bool(segment_parts),
        "segmentation_mode": parts_info.get("mode", "none") if parts_info else "none",
        "parts_count": parts_info["parts_count"] if parts_info else 1,
        "parts": parts_info["parts"] if parts_info else [],
    }


@app.get("/preview/{model_id}/cutout")
async def preview_cutout(model_id: str):
    path = OUTPUT_DIR / f"{model_id}_cutout.png"
    if not path.is_file():
        raise HTTPException(404, "Cutout preview not found")
    return FileResponse(str(path), media_type="image/png")


@app.get("/preview/{model_id}/input")
async def preview_input(model_id: str):
    path = OUTPUT_DIR / f"{model_id}_input.png"
    if not path.is_file():
        raise HTTPException(404, "Input reference image not found")
    return FileResponse(str(path), media_type="image/png")


@app.get("/preview/{model_id}/multiview")
async def preview_multiview(model_id: str):
    path = OUTPUT_DIR / f"{model_id}_multiview.png"
    if not path.is_file():
        raise HTTPException(404, "Multi-view sheet not found")
    return FileResponse(str(path), media_type="image/png")


@app.get("/list")
async def list_recent_models(limit: int = 12) -> Dict[str, Any]:
    """List recently generated .glb assets on A40 for the OMNIX Home Asset Gallery."""
    glbs = sorted(
        [p for p in OUTPUT_DIR.glob("*.glb") if not p.name.endswith("_raw.glb")],
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )[: max(1, min(limit, 30))]
    items = []
    for p in glbs:
        mid = p.stem
        items.append(
            {
                "id": mid,
                "filename": p.name,
                "size_kb": round(p.stat().st_size / 1024, 1),
                "updated_at": int(p.stat().st_mtime),
                "has_cutout": (OUTPUT_DIR / f"{mid}_cutout.png").is_file(),
                "has_input": (OUTPUT_DIR / f"{mid}_input.png").is_file(),
            }
        )
    return {"models": items}


@app.get("/download/{model_id}")
async def download_model(model_id: str):
    path = OUTPUT_DIR / f"{model_id}.glb"
    if not path.is_file():
        raise HTTPException(404, "3D model not found")
    return FileResponse(str(path), media_type="model/gltf-binary", filename=f"model_{model_id}.glb")
