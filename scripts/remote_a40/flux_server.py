"""On-Demand FLUX.1-schnell (Apache-2.0) Image & Image-to-Image Worker for Remote A40 (port 9005).

Safety & VRAM guarantees:
1. Starts with ZERO VRAM allocated (model_loaded=False).
2. Pre-call `nvidia-smi` VRAM check before loading; refuses with HTTP 503 if free VRAM < MIN_FREE_VRAM_MB.
3. Supports both:
   - POST /txt2img (prompt -> clean 3/4 white-background studio render in ~3s)
   - POST /img2img (previous image + edit prompt + strength -> edited studio image preserving silhouette!)
4. Auto-unloads from VRAM after IDLE_UNLOAD_SECONDS (default 300s) via gc.collect() + cuda.empty_cache().
"""
import gc
import io
import os
import subprocess
import threading
import time
from typing import Any, Dict, Optional

os.environ.setdefault("HF_HOME", "/mnt/storage/omnix/cache/huggingface")
os.environ.setdefault("TORCH_HOME", "/mnt/storage/omnix/cache/torch")

import torch
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from PIL import Image

app = FastAPI(title="OMNIX On-Demand A40 FLUX.1-schnell Worker", version="1.0.0")

MODEL_DIR = os.getenv("FLUX_MODEL_DIR", "/mnt/storage/omnix/models/flux-schnell-omnix")
MIN_FREE_VRAM_MB = int(os.getenv("GPU_MIN_VRAM_FLUX_MB", "24000"))
IDLE_UNLOAD_SECONDS = int(os.getenv("GPU_IDLE_UNLOAD_SECONDS", "300"))

_lock = threading.Lock()
_txt_pipe: Any = None
_i2i_pipe: Any = None
_last_used_at: float = 0.0
_is_generating: bool = False


def _query_gpu_free_mb() -> int:
    try:
        cmd = ["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"]
        vis = (os.getenv("CUDA_VISIBLE_DEVICES") or "").strip()
        if vis and "," not in vis:
            cmd.extend(["-i", vis])
        out = subprocess.check_output(cmd, text=True, timeout=5).strip()
        frees = [int(float(x.strip())) for x in out.splitlines() if x.strip()]
        return max(frees) if frees else 0
    except Exception:
        return 0


def _unload_locked() -> None:
    global _txt_pipe, _i2i_pipe
    if _txt_pipe is not None or _i2i_pipe is not None:
        del _txt_pipe
        del _i2i_pipe
        _txt_pipe = None
        _i2i_pipe = None
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            torch.cuda.ipc_collect()


def _idle_watchdog() -> None:
    while True:
        time.sleep(15)
        with _lock:
            if (
                _txt_pipe is not None
                and not _is_generating
                and _last_used_at > 0
                and (time.time() - _last_used_at) >= IDLE_UNLOAD_SECONDS
            ):
                _unload_locked()


threading.Thread(target=_idle_watchdog, daemon=True).start()


def _ensure_pipes_loaded():
    global _txt_pipe, _i2i_pipe, _last_used_at
    if _txt_pipe is not None and _i2i_pipe is not None:
        _last_used_at = time.time()
        return _txt_pipe, _i2i_pipe

    free_mb = _query_gpu_free_mb()
    if free_mb < MIN_FREE_VRAM_MB:
        raise HTTPException(
            status_code=503,
            detail=f"Insufficient A40 VRAM for FLUX.1-schnell (free: {free_mb} MB, required: {MIN_FREE_VRAM_MB} MB).",
        )

    from diffusers import FluxImg2ImgPipeline, FluxPipeline

    txt = FluxPipeline.from_pretrained(MODEL_DIR, torch_dtype=torch.bfloat16)
    if free_mb < 31000:
        # Coexist cleanly with Qwen (:9007) on GPU 1 without OOM
        txt.enable_model_cpu_offload()
    else:
        txt.to("cuda")
    # Share exact same weights in VRAM between txt2img and img2img (zero extra VRAM!)
    i2i = FluxImg2ImgPipeline.from_pipe(txt)
    _txt_pipe = txt
    _i2i_pipe = i2i
    _last_used_at = time.time()
    return _txt_pipe, _i2i_pipe


@app.get("/health")
async def health() -> Dict[str, Any]:
    free_mb = _query_gpu_free_mb()
    idle_s = round(time.time() - _last_used_at, 1) if (_txt_pipe is not None and _last_used_at > 0) else None
    return {
        "status": "ok",
        "model": "FLUX.1-schnell (Apache-2.0)",
        "model_loaded": _txt_pipe is not None,
        "state": "generating" if _is_generating else ("loaded" if _txt_pipe is not None else "unloaded"),
        "gpu_free_mb": free_mb,
        "idle_seconds": idle_s,
        "idle_unload_seconds": IDLE_UNLOAD_SECONDS,
    }


@app.post("/unload")
async def force_unload() -> Dict[str, Any]:
    with _lock:
        if _is_generating:
            raise HTTPException(409, "Cannot unload while FLUX is generating.")
        _unload_locked()
    return {"status": "unloaded", "gpu_free_mb": _query_gpu_free_mb()}


@app.post("/txt2img")
def txt2img(
    prompt: str = Form(...),
    width: int = Form(1024),
    height: int = Form(1024),
    steps: int = Form(4),
    seed: int = Form(42),
):
    global _is_generating, _last_used_at
    w = max(512, min((int(width) // 16) * 16, 1024))
    h = max(512, min((int(height) // 16) * 16, 1024))
    n_steps = max(2, min(int(steps), 8))

    with _lock:
        _is_generating = True
        try:
            txt_pipe, _ = _ensure_pipes_loaded()
            gen = torch.Generator(device="cpu").manual_seed(int(seed))
            out = txt_pipe(
                prompt=prompt,
                width=w,
                height=h,
                num_inference_steps=n_steps,
                guidance_scale=0.0,
                generator=gen,
            ).images[0]
            _last_used_at = time.time()
        finally:
            _is_generating = False

    buf = io.BytesIO()
    out.save(buf, format="PNG")
    return Response(content=buf.getvalue(), media_type="image/png")


def _prepare_studio_canvas(init_img: Image.Image) -> Image.Image:
    """Tight-crop non-white foreground so objects never shrink across iterative edits,
    then center cleanly at ~80% of a 1024x1024 pure white studio canvas."""
    rgb = init_img.convert("RGB")
    # Build mask of non-near-white pixels (any channel < 242)
    gray = rgb.convert("L")
    mask = gray.point(lambda p: 255 if p < 242 else 0)
    bbox = mask.getbbox()
    if bbox:
        x0, y0, x1, y1 = bbox
        bw, bh = x1 - x0, y1 - y0
        if bw > 16 and bh > 16:
            pad = max(12, int(max(bw, bh) * 0.08))
            rgb = rgb.crop((
                max(0, x0 - pad),
                max(0, y0 - pad),
                min(rgb.width, x1 + pad),
                min(rgb.height, y1 + pad),
            ))
    # Scale up or down so longest side is 820px inside 1024x1024 white studio frame
    scale = 820.0 / max(rgb.width, rgb.height, 1)
    new_w = max(1, int(round(rgb.width * scale)))
    new_h = max(1, int(round(rgb.height * scale)))
    resized = rgb.resize((new_w, new_h), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (1024, 1024), (255, 255, 255))
    canvas.paste(resized, ((1024 - new_w) // 2, (1024 - new_h) // 2))
    return canvas


@app.post("/img2img")
def img2img(
    file: UploadFile = File(...),
    prompt: str = Form(...),
    strength: float = Form(0.88),
    steps: int = Form(8),
    seed: int = Form(42),
):
    global _is_generating, _last_used_at
    raw = file.file.read()
    init_img = Image.open(io.BytesIO(raw)).convert("RGB")
    canvas = _prepare_studio_canvas(init_img)

    s = max(0.25, min(float(strength), 0.92))
    n_steps = max(4, min(int(steps), 10))

    with _lock:
        _is_generating = True
        try:
            _, i2i_pipe = _ensure_pipes_loaded()
            gen = torch.Generator(device="cpu").manual_seed(int(seed))
            out = i2i_pipe(
                prompt=prompt,
                image=canvas,
                strength=s,
                num_inference_steps=n_steps,
                guidance_scale=0.0,
                generator=gen,
            ).images[0]
            _last_used_at = time.time()
        finally:
            _is_generating = False

    buf = io.BytesIO()
    out.save(buf, format="PNG")
    return Response(content=buf.getvalue(), media_type="image/png")
