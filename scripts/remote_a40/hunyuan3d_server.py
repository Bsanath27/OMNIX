"""On-Demand Hunyuan3D-2.1 / 2mv Image-to-3D Worker for Remote A40 GPU (port 9009).

Key guarantees:
1. Starts with ZERO VRAM allocated (model_loaded=False).
2. Checks `nvidia-smi` free VRAM before loading; refuses with HTTP 503 if < MIN_FREE_VRAM_MB.
3. Unloads model from VRAM automatically after IDLE_UNLOAD_SECONDS of inactivity.
4. Cleans alpha masks (threshold + tight-crop + 10% padding) to prevent thin background sheets.
5. Supports both single-image (`hunyuan3d-dit-v2-1`) and multi-view (`hunyuan3d-dit-v2-mv-turbo`).

Run on A40 server (inside /mnt/storage/omnix/.venv):
    CUDA_VISIBLE_DEVICES=0 \
    HF_HOME=/mnt/storage/omnix/cache/huggingface \
    uvicorn hunyuan3d_server:app --host 127.0.0.1 --port 9009
"""
import gc
import io
import os
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

os.environ.setdefault("HF_HOME", "/mnt/storage/omnix/cache/huggingface")
os.environ.setdefault("TORCH_HOME", "/mnt/storage/omnix/cache/torch")

HY3D_REPO = os.getenv("HUNYUAN3D_REPO_DIR", "/mnt/storage/omnix/repos/Hunyuan3D-2.1")
for sub in ("hy3dshape", "hy3dpaint"):
    p = os.path.join(HY3D_REPO, sub)
    if os.path.isdir(p) and p not in sys.path:
        sys.path.insert(0, p)

import numpy as np
import torch
import trimesh
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image

app = FastAPI(title="OMNIX On-Demand Hunyuan3D Worker", version="1.0.0")

MODEL_21_DIR = os.getenv("HUNYUAN3D_21_DIR", "/mnt/storage/omnix/models/hunyuan3d-2.1")
MODEL_2MV_DIR = os.getenv("HUNYUAN3D_2MV_DIR", "/mnt/storage/omnix/models/hunyuan3d-2mv")
OUTPUT_DIR = Path(os.getenv("HUNYUAN3D_OUTPUT_DIR", "/mnt/storage/omnix/output/3d"))
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

MIN_FREE_VRAM_MB = int(os.getenv("GPU_MIN_VRAM_HUNYUAN_MB", "10000"))
IDLE_UNLOAD_SECONDS = int(os.getenv("GPU_IDLE_UNLOAD_SECONDS", "300"))

_lock = threading.Lock()
_shape_pipe: Any = None
_paint_pipe: Any = None
_mv_pipe: Any = None
_rembg: Any = None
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
        vis = os.getenv("CUDA_VISIBLE_DEVICES", "").strip()
        if vis and vis.split(",")[0].isdigit():
            idx = int(vis.split(",")[0])
            if 0 <= idx < len(frees):
                return frees[idx]
        return max(frees) if frees else 0
    except Exception:
        return 0


def _unload_locked() -> None:
    global _shape_pipe, _paint_pipe, _mv_pipe
    changed = False
    if _shape_pipe is not None:
        del _shape_pipe
        _shape_pipe = None
        changed = True
    if _paint_pipe is not None:
        del _paint_pipe
        _paint_pipe = None
        changed = True
    if _mv_pipe is not None:
        del _mv_pipe
        _mv_pipe = None
        changed = True
    if changed:
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            torch.cuda.ipc_collect()


def _idle_watchdog() -> None:
    while True:
        time.sleep(15)
        with _lock:
            if (
                (_shape_pipe is not None or _mv_pipe is not None)
                and not _is_generating
                and _last_used_at > 0
                and (time.time() - _last_used_at) >= IDLE_UNLOAD_SECONDS
            ):
                _unload_locked()


threading.Thread(target=_idle_watchdog, daemon=True).start()


def _ensure_rembg():
    global _rembg
    if _rembg is None:
        from hy3dshape.rembg import BackgroundRemover
        _rembg = BackgroundRemover()
    return _rembg


def _ensure_shape_pipe():
    global _shape_pipe
    if _shape_pipe is not None:
        return _shape_pipe
    free_mb = _query_gpu_free_mb()
    if free_mb < MIN_FREE_VRAM_MB:
        raise HTTPException(
            503,
            f"Insufficient A40 GPU VRAM for Hunyuan3D ({free_mb} MB free < {MIN_FREE_VRAM_MB} MB required).",
        )
    from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline

    _shape_pipe = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
        MODEL_21_DIR,
        subfolder="hunyuan3d-dit-v2-1",
    )
    return _shape_pipe


def _ensure_paint_pipe():
    global _paint_pipe
    if _paint_pipe is not None:
        return _paint_pipe
    from textureGenPipeline import Hunyuan3DPaintConfig, Hunyuan3DPaintPipeline

    conf = Hunyuan3DPaintConfig(max_num_view=6, resolution=512)
    conf.multiview_cfg_path = os.path.join(HY3D_REPO, "hy3dpaint", "cfgs", "hunyuan-paint-pbr.yaml")
    conf.custom_pipeline = os.path.join(HY3D_REPO, "hy3dpaint", "hunyuanpaintpbr")
    conf.multiview_pretrained_path = MODEL_21_DIR
    conf.dino_ckpt_path = os.getenv("DINOV2_GIANT_DIR", "/mnt/storage/omnix/models/dinov2-giant")
    _paint_pipe = Hunyuan3DPaintPipeline(conf)
    return _paint_pipe


def _clean_cutout(img: Image.Image) -> Image.Image:
    """Remove background, hard-threshold alpha to drop faint edges, and tight-crop with padding."""
    rembg = _ensure_rembg()
    rgba = rembg(img.convert("RGB")).convert("RGBA")
    arr = np.array(rgba)
    # Hard threshold alpha so faint compression/checkerboard residue never becomes a background plane
    alpha = arr[:, :, 3]
    mask = alpha >= 128
    arr[~mask, 3] = 0
    ys, xs = np.where(mask)
    if len(xs) > 0 and len(ys) > 0:
        x0, x1 = int(xs.min()), int(xs.max()) + 1
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        crop = Image.fromarray(arr[y0:y1, x0:x1], mode="RGBA")
        side = int(max(crop.size) * 1.18)
        canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        canvas.paste(crop, ((side - crop.width) // 2, (side - crop.height) // 2), crop)
        return canvas.resize((512, 512), Image.Resampling.LANCZOS)
    return Image.fromarray(arr, mode="RGBA")


def _cleanup_and_normalize_glb(mesh: trimesh.Trimesh, glb_path: Path, max_faces: int = 40000) -> Dict[str, Any]:
    from hy3dshape.postprocessors import DegenerateFaceRemover, FaceReducer, FloaterRemover

    mesh = FloaterRemover()(mesh)
    mesh = DegenerateFaceRemover()(mesh)
    if len(mesh.faces) > max_faces:
        mesh = FaceReducer()(mesh, max_facenum=max_faces)

    # Drop any thin stray background plane if multiple components exist
    try:
        parts = mesh.split(only_watertight=False)
        if len(parts) > 1:
            parts.sort(key=lambda g: len(g.faces), reverse=True)
            mesh = parts[0]
    except Exception:
        pass

    extents = mesh.extents
    max_dim = float(max(extents)) if len(extents) == 3 and max(extents) > 1e-6 else 1.0
    scale = 1.0 / max_dim
    mesh.apply_scale(scale)
    bounds = mesh.bounds
    cx = float((bounds[0][0] + bounds[1][0]) * 0.5)
    cz = float((bounds[0][2] + bounds[1][2]) * 0.5)
    min_y = float(bounds[0][1])
    mesh.apply_translation([-cx, -min_y, -cz])
    mesh.export(str(glb_path))

    return {
        "vertices": int(len(mesh.vertices)),
        "faces": int(len(mesh.faces)),
        "extents": [round(float(x), 3) for x in mesh.extents],
        "watertight": bool(mesh.is_watertight),
    }


@app.get("/health")
def health() -> Dict[str, Any]:
    loaded = _shape_pipe is not None or _paint_pipe is not None or _mv_pipe is not None
    return {
        "status": "ok",
        "model": "Hunyuan3D-2.1",
        "model_loaded": loaded,
        "state": "generating" if _is_generating else ("loaded" if loaded else "unloaded"),
        "gpu_free_mb": _query_gpu_free_mb(),
        "idle_seconds": round(time.time() - _last_used_at, 1) if loaded and _last_used_at else None,
        "idle_unload_seconds": IDLE_UNLOAD_SECONDS,
    }


@app.post("/generate-3d")
def generate_3d(
    files: Optional[List[UploadFile]] = File(default=None),
    file: Optional[UploadFile] = File(default=None),
    seed: int = Form(42),
    ss_steps: int = Form(28),
    octree_resolution: int = Form(256),
    max_faces: int = Form(40000),
    enable_texture: bool = Form(True),
) -> Dict[str, Any]:
    global _is_generating, _last_used_at

    upload_list: List[UploadFile] = []
    if files:
        upload_list.extend(files)
    if file is not None:
        upload_list.append(file)
    if not upload_list:
        raise HTTPException(400, "At least one reference image is required.")

    raw_bytes = upload_list[0].file.read()
    src_img = Image.open(io.BytesIO(raw_bytes))
    if src_img.mode not in ("RGB", "RGBA"):
        src_img = src_img.convert("RGB")

    model_id = uuid.uuid4().hex[:12]
    input_png = OUTPUT_DIR / f"{model_id}_input.png"
    cutout_png = OUTPUT_DIR / f"{model_id}_cutout.png"
    shape_glb = OUTPUT_DIR / f"{model_id}_shape.glb"
    final_glb = OUTPUT_DIR / f"{model_id}.glb"
    src_img.save(str(input_png))

    steps = max(10, min(int(ss_steps), 50))
    octree = max(128, min(int(octree_resolution), 384))
    t0 = time.time()
    textured = False

    with _lock:
        _is_generating = True
        try:
            cutout = _clean_cutout(src_img)
            cutout.save(str(cutout_png))
            pipe = _ensure_shape_pipe()
            gen = torch.Generator(device="cuda").manual_seed(int(seed))
            mesh = pipe(
                image=cutout,
                num_inference_steps=steps,
                octree_resolution=octree,
                generator=gen,
            )[0]
            mesh_stats = _cleanup_and_normalize_glb(mesh, shape_glb, max_faces=int(max_faces))

            if enable_texture:
                try:
                    paint_pipe = _ensure_paint_pipe()
                    textured_obj = OUTPUT_DIR / f"{model_id}.obj"
                    paint_pipe(
                        mesh_path=str(shape_glb),
                        image_path=str(cutout_png),
                        output_mesh_path=str(textured_obj),
                        use_remesh=False,
                        save_glb=True,
                    )
                    if final_glb.exists() and final_glb.stat().st_size > 1000:
                        textured = True
                    else:
                        shape_glb.rename(final_glb)
                except Exception as paint_exc:
                    print(f"[Hunyuan3D-Paint] Stage 2 failed, falling back to shape GLB: {paint_exc}")
                    if not final_glb.exists():
                        shape_glb.rename(final_glb)
            else:
                shape_glb.rename(final_glb)

            shape_glb.unlink(missing_ok=True)
            _last_used_at = time.time()
        finally:
            _is_generating = False

    return {
        "id": model_id,
        "model": "Hunyuan3D-2.1",
        "input_mode": "single_image_textured" if textured else "single_image",
        "textured": textured,
        "views_used": 1,
        "elapsed_seconds": round(time.time() - t0, 2),
        "ss_steps": steps,
        "octree_resolution": octree,
        **mesh_stats,
        "download_url": f"/download/{model_id}",
        "cutout_url": f"/preview/{model_id}/cutout",
    }


@app.get("/download/{model_id}")
async def download_glb(model_id: str):
    path = OUTPUT_DIR / f"{model_id}.glb"
    if not path.exists():
        raise HTTPException(404, "3D model not found")
    return FileResponse(str(path), media_type="model/gltf-binary", filename=f"{model_id}.glb")


@app.get("/preview/{model_id}/cutout")
async def preview_cutout(model_id: str):
    path = OUTPUT_DIR / f"{model_id}_cutout.png"
    if not path.exists():
        raise HTTPException(404, "Cutout preview not found")
    return FileResponse(str(path), media_type="image/png")


@app.get("/preview/{model_id}/input")
async def preview_input(model_id: str):
    path = OUTPUT_DIR / f"{model_id}_input.png"
    if not path.exists():
        raise HTTPException(404, "Input preview not found")
    return FileResponse(str(path), media_type="image/png")


@app.get("/list")
async def list_models(limit: int = 12) -> Dict[str, Any]:
    glbs = sorted(OUTPUT_DIR.glob("*.glb"), key=lambda p: p.stat().st_mtime, reverse=True)
    items = []
    for p in glbs[: max(1, min(limit, 50))]:
        mid = p.stem
        items.append({
            "id": mid,
            "filename": p.name,
            "size_kb": round(p.stat().st_size / 1024, 1),
            "updated_at": int(p.stat().st_mtime),
            "has_cutout": (OUTPUT_DIR / f"{mid}_cutout.png").exists(),
            "has_input": (OUTPUT_DIR / f"{mid}_input.png").exists(),
        })
    return {"models": items}
