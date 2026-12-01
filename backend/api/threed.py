"""TRELLIS 3D generation API endpoint with VRAM-aware GPU smart routing, multi-view input, and Text-to-3D."""
import asyncio
from typing import List, Optional
import httpx
from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from backend.core.config import settings
from backend.services.gpu_router import decide_route, track_execution
from backend.tools.slides.image_service import fetch_from_ai_diffusion

router = APIRouter(prefix="/api/tools/3d", tags=["3D Generation"])


class TextTo3DRequest(BaseModel):
    prompt: str
    seed: int = 42
    simplify: float = 0.70
    texture_size: int = 1024
    ss_steps: int = 25
    slat_steps: int = 25
    segment_parts: bool = False
    num_parts: int = 4


async def _dispatch_to_trellis(
    image_tuples: List[tuple],
    form_data: dict,
    model_label: str,
):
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

    trellis_url = decision.endpoint.rstrip("/")
    async with track_execution("3d", model_label or decision.model, "gpu", decision.reason):
        try:
            async with httpx.AsyncClient(timeout=300) as client:
                resp = await client.post(
                    f"{trellis_url}/generate-3d",
                    files=image_tuples,
                    data=form_data,
                )
            resp.raise_for_status()
            data = resp.json()
            data["download_url"] = f"/api/tools/3d/download/{data['id']}"
            data["cutout_url"] = f"/api/tools/3d/preview/{data['id']}/cutout"
            data["route"] = decision.to_dict()
            return data
        except httpx.ConnectError:
            raise HTTPException(
                503,
                "TRELLIS GPU worker not reachable. Run ./scripts/gpu_tunnel.sh start and ensure trellis_server.py is running on A40 :9006.",
            )
        except httpx.HTTPStatusError as e:
            raise HTTPException(e.response.status_code, f"TRELLIS worker error: {e.response.text}")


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
        },
        model_label=f"TRELLIS-image-large ({len(image_tuples)}v, A40)",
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
        },
        model_label="Cloud FLUX -> TRELLIS-image-large (A40)",
    )


@router.get("/download/{model_id}")
async def download_3d_model(model_id: str):
    trellis_url = (settings.TRELLIS_ENDPOINT_URL or "").rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=60) as client:
            resp = await client.get(f"{trellis_url}/download/{model_id}")
            if resp.status_code == 404:
                raise HTTPException(404, "Model not found")
            resp.raise_for_status()
    except httpx.ConnectError:
        raise HTTPException(503, "TRELLIS GPU worker not reachable.")
    return StreamingResponse(
        iter([resp.content]),
        media_type="model/gltf-binary",
        headers={"Content-Disposition": f"attachment; filename=model_{model_id}.glb"},
    )


@router.get("/preview/{model_id}/cutout")
async def preview_3d_cutout(model_id: str):
    trellis_url = (settings.TRELLIS_ENDPOINT_URL or "").rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.get(f"{trellis_url}/preview/{model_id}/cutout")
            if resp.status_code == 404:
                raise HTTPException(404, "Cutout not found")
            resp.raise_for_status()
    except httpx.ConnectError:
        raise HTTPException(503, "TRELLIS GPU worker not reachable.")
    return StreamingResponse(iter([resp.content]), media_type="image/png")


@router.get("/health")
async def trellis_health():
    decision = await decide_route("3d", force_refresh=True)
    return {
        "status": "ready" if decision.target == "gpu" else "offload_or_offline",
        "route": decision.to_dict(),
    }
