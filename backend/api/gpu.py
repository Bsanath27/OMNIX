"""GPU Telemetry, Smart Offload Policy & Active Model Observability API."""
from typing import Any, Dict
import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from backend.core.config import settings
from backend.services.gpu_router import (
    clear_telemetry_cache,
    decide_route,
    get_full_gpu_status,
)

router = APIRouter(prefix="/api/gpu", tags=["GPU Observability"])


class GpuPolicyRequest(BaseModel):
    policy: str  # "auto" | "gpu_only" | "cloud_only"


@router.get("/status", response_model=Dict[str, Any])
async def gpu_status(refresh: bool = False) -> Dict[str, Any]:
    """Return live A40 VRAM, active VRAM processes, worker loaded states, and running models."""
    if refresh:
        clear_telemetry_cache()
    return await get_full_gpu_status()


@router.get("/route-preview/{workload}", response_model=Dict[str, Any])
async def preview_route(workload: str) -> Dict[str, Any]:
    """Dry-run the smart router to see where a workload would execute right now."""
    decision = await decide_route(workload=workload, force_refresh=True)
    return decision.to_dict()


@router.put("/policy", response_model=Dict[str, Any])
async def update_gpu_policy(req: GpuPolicyRequest) -> Dict[str, Any]:
    """Switch GPU offload policy at runtime ('auto' | 'gpu_only' | 'cloud_only')."""
    pol = req.policy.strip().lower()
    if pol not in ("auto", "gpu_only", "cloud_only"):
        raise HTTPException(400, "policy must be 'auto', 'gpu_only', or 'cloud_only'")
    settings.GPU_OFFLOAD_POLICY = pol
    return await get_full_gpu_status()


@router.post("/unload/trellis", response_model=Dict[str, Any])
async def unload_trellis_vram() -> Dict[str, Any]:
    """Immediately unload TRELLIS from A40 VRAM (in addition to automatic idle unload)."""
    url = (settings.TRELLIS_ENDPOINT_URL or "").rstrip("/")
    if not url:
        raise HTTPException(503, "TRELLIS_ENDPOINT_URL not configured")
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(f"{url}/unload")
            resp.raise_for_status()
        clear_telemetry_cache()
        return resp.json()
    except httpx.ConnectError:
        raise HTTPException(503, "TRELLIS worker unreachable; ensure SSH tunnel (:9006) is open.")
    except httpx.HTTPStatusError as exc:
        raise HTTPException(exc.response.status_code, exc.response.text)
