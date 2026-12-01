"""TRELLIS 3D generation API endpoint with VRAM-aware GPU smart routing & part segmentation."""
import httpx
from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from fastapi.responses import StreamingResponse
from backend.core.config import settings
from backend.services.gpu_router import decide_route, track_execution

router = APIRouter(prefix="/api/tools/3d", tags=["3D Generation"])


@router.post("/generate")
async def generate_3d_model(
    file: UploadFile = File(...),
    seed: int = Form(42),
    simplify: float = Form(0.75),
    texture_size: int = Form(1024),
    segment_parts: bool = Form(True),
    num_parts: int = Form(4),
):
    # 1. Check live A40 VRAM & running processes before calling TRELLIS
    decision = await decide_route("3d", force_refresh=True)

    if decision.target != "gpu":
        # Record the offload/rejection decision so the user sees why in the live UI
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
    content = await file.read()

    async with track_execution("3d", decision.model, "gpu", decision.reason):
        try:
            async with httpx.AsyncClient(timeout=240) as client:
                resp = await client.post(
                    f"{trellis_url}/generate-3d",
                    files={"file": (file.filename or "image.png", content, file.content_type or "image/png")},
                    data={
                        "seed": seed,
                        "simplify": simplify,
                        "texture_size": texture_size,
                        "segment_parts": str(segment_parts).lower(),
                        "num_parts": num_parts,
                    },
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
