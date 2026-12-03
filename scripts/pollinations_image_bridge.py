#!/usr/bin/env python3
"""
OpenAI-Compatible Slide Image Bridge (port 8088) for Presenton.
Routes Presenton's /v1/images/generations requests through OMNIX's slot-aware
A40 FLUX.1-schnell + cloud fallback image_service with aspect-ratio snapping.
"""

import base64
import sys
import time
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

_ROOT_DIR = Path(__file__).resolve().parent.parent
if str(_ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(_ROOT_DIR))

from backend.tools.slides.image_service import generate_ai_image_async
from backend.tools.slides.slot_geometry import snap_flux_dimensions

app = FastAPI(title="OMNIX Slide Image Bridge (A40 FLUX + Fallbacks)")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ImageGenerationRequest(BaseModel):
    prompt: str
    model: Optional[str] = "flux"
    n: Optional[int] = 1
    quality: Optional[str] = "standard"
    response_format: Optional[str] = "b64_json"
    size: Optional[str] = "1024x768"
    user: Optional[str] = None
    style: Optional[str] = "scientific"
    role: Optional[str] = None
    theme_mode: Optional[str] = None
    fit: Optional[str] = "cover"


@app.get("/")
@app.get("/health")
async def health():
    return {"status": "ok", "service": "OMNIX Slide Image Bridge", "version": "3.0.0"}


@app.post("/v1/images/generations")
@app.post("/images/generations")
async def generate_images(request: ImageGenerationRequest):
    prompt = request.prompt.strip()
    if not prompt:
        raise HTTPException(status_code=400, detail="Prompt cannot be empty")

    width, height = 1024, 768
    if request.size and "x" in request.size:
        try:
            parts = request.size.lower().split("x")
            width, height = snap_flux_dimensions(int(parts[0]), int(parts[1]))
        except Exception:
            width, height = 1024, 768

    t0 = time.time()
    result = await generate_ai_image_async(
        prompt=prompt,
        style=request.style or "scientific",
        title=prompt[:60],
        width=width,
        height=height,
        role=request.role,
        theme_mode=request.theme_mode,
        fit=request.fit or "cover",
    )

    file_path = Path(result["file_path"])
    image_bytes = file_path.read_bytes() if file_path.is_file() else b""
    if not image_bytes:
        raise HTTPException(status_code=500, detail="Image generation produced empty output")

    print(
        f"[Bridge] {result.get('source')} {width}x{height} in {time.time() - t0:.2f}s -> {file_path.name}",
        flush=True,
    )
    b64_str = base64.b64encode(image_bytes).decode("utf-8")
    return {
        "created": int(time.time()),
        "data": [
            {
                "b64_json": b64_str,
                "revised_prompt": result.get("prompt", prompt),
            }
        ],
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8088)
