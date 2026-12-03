"""GPU-Aware Smart Router & Live Model Execution Tracker.

Before dispatching any GPU-heavy workload (3D TRELLIS today; extensible to LLM/FLUX/SVD),
this module:
1. Queries live A40 telemetry via the SSH-tunneled telemetry daemon (`GPU_TELEMETRY_URL`).
2. Inspects per-GPU free VRAM, utilization %, active VRAM processes, and worker loaded state.
3. Decides whether to execute on the remote A40 GPU or offload to Cloud API.
4. Tracks currently running models and recent routing decisions for live UI observability.
"""
from __future__ import annotations

import time
import uuid
from collections import deque
from contextlib import asynccontextmanager
from dataclasses import dataclass, asdict
from typing import Any, Deque, Dict, List, Optional

import httpx
from backend.core.config import settings

_TELEMETRY_CACHE_TTL_SECONDS = 5.0
_telemetry_cache: Dict[str, Any] = {"ts": 0.0, "data": None}

# Live observability state
_active_runs: Dict[str, Dict[str, Any]] = {}
_recent_runs: Deque[Dict[str, Any]] = deque(maxlen=15)


@dataclass
class RouteDecision:
    workload: str
    target: str  # "gpu" | "cloud"
    model: str
    endpoint: str
    reason: str
    free_vram_mb: int = 0
    gpu_util_pct: int = 0
    active_gpu_processes: int = 0

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def clear_telemetry_cache() -> None:
    """Force next telemetry call to hit the remote A40 daemon fresh."""
    _telemetry_cache["ts"] = 0.0
    _telemetry_cache["data"] = None


async def get_gpu_telemetry(force_refresh: bool = False) -> Dict[str, Any]:
    """Fetch live nvidia-smi VRAM, utilization, running processes, and worker states via SSH tunnel."""
    now = time.time()
    if (
        not force_refresh
        and _telemetry_cache["data"] is not None
        and (now - _telemetry_cache["ts"]) < _TELEMETRY_CACHE_TTL_SECONDS
    ):
        return _telemetry_cache["data"]

    url = (settings.GPU_TELEMETRY_URL or "").rstrip("/")
    if not url:
        data = {
            "tunnel_online": False,
            "error": "GPU_TELEMETRY_URL not configured",
            "gpus": [],
            "processes": [],
            "workers": {},
        }
        _telemetry_cache.update({"ts": now, "data": data})
        return data

    try:
        async with httpx.AsyncClient(timeout=2.5) as client:
            resp = await client.get(f"{url}/telemetry")
            resp.raise_for_status()
            raw = resp.json()
            data = {
                "tunnel_online": True,
                "error": raw.get("error"),
                "gpus": raw.get("gpus", []),
                "processes": raw.get("processes", []),
                "workers": raw.get("workers", {}),
            }
    except Exception as exc:
        data = {
            "tunnel_online": False,
            "error": f"A40 telemetry unreachable ({exc.__class__.__name__}). Run ./scripts/gpu_tunnel.sh start",
            "gpus": [],
            "processes": [],
            "workers": {},
        }

    _telemetry_cache.update({"ts": now, "data": data})
    return data


def _select_best_gpu(gpus: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not gpus:
        return None
    return max(gpus, key=lambda g: int(g.get("vram_free_mb", 0)))


async def decide_route(workload: str = "3d", force_refresh: bool = True) -> RouteDecision:
    """Check what is running in A40 VRAM and decide between A40 GPU vs Cloud API offload."""
    policy = (settings.GPU_OFFLOAD_POLICY or "auto").strip().lower()
    telemetry = await get_gpu_telemetry(force_refresh=force_refresh)

    if workload == "3d":
        gpu_model = "TRELLIS-image-large (A40)"
        gpu_endpoint = settings.TRELLIS_ENDPOINT_URL
        min_vram = int(settings.GPU_MIN_VRAM_TRELLIS_MB)
        cloud_model = "Cloud 3D API"
        worker_key = "trellis_3d"
    elif workload in ("flux", "flux_2d", "2d", "image"):
        gpu_model = "FLUX.1-schnell (A40)"
        gpu_endpoint = settings.GPU_FLUX_ENDPOINT_URL
        min_vram = int(settings.GPU_MIN_VRAM_FLUX_MB)
        cloud_model = "Cloud Diffusion API"
        worker_key = "flux_2d"
    else:
        gpu_model = f"A40-{workload}"
        gpu_endpoint = ""
        min_vram = 12000
        cloud_model = "Cloud API"
        worker_key = workload

    if policy == "cloud_only":
        return RouteDecision(
            workload=workload,
            target="cloud",
            model=cloud_model,
            endpoint="cloud",
            reason="Offload policy is set to cloud_only.",
        )

    if not telemetry.get("tunnel_online"):
        return RouteDecision(
            workload=workload,
            target="cloud",
            model=cloud_model,
            endpoint="cloud",
            reason="Remote A40 SSH tunnel is offline; offloading to Cloud API.",
        )

    gpus = telemetry.get("gpus", [])
    processes = telemetry.get("processes", [])
    worker_state = telemetry.get("workers", {}).get(worker_key, {})
    best_gpu = _select_best_gpu(gpus)

    if best_gpu is None:
        return RouteDecision(
            workload=workload,
            target="cloud",
            model=cloud_model,
            endpoint="cloud",
            reason="No NVIDIA GPUs reported by remote telemetry; offloading to Cloud API.",
        )

    free_mb = int(best_gpu.get("vram_free_mb", 0))
    util_pct = int(best_gpu.get("utilization_pct", 0))
    max_util = int(settings.GPU_MAX_UTIL_PERCENT)
    proc_count = len(processes)

    # Check if worker daemon is reachable at all
    if worker_state.get("status") == "offline":
        return RouteDecision(
            workload=workload,
            target="cloud",
            model=cloud_model,
            endpoint="cloud",
            reason=f"A40 tunnel online ({free_mb} MB free), but {worker_key} worker is offline ({gpu_endpoint}).",
            free_vram_mb=free_mb,
            gpu_util_pct=util_pct,
            active_gpu_processes=proc_count,
        )

    # If model is already warm in VRAM and GPU isn't saturated, reuse it immediately
    if worker_state.get("model_loaded") and util_pct < max_util:
        return RouteDecision(
            workload=workload,
            target="gpu",
            model=gpu_model,
            endpoint=gpu_endpoint,
            reason=f"Model already warm in A40 VRAM (GPU {best_gpu['index']}: {free_mb} MB free, {util_pct}% util).",
            free_vram_mb=free_mb,
            gpu_util_pct=util_pct,
            active_gpu_processes=proc_count,
        )

    # Otherwise check whether sufficient free VRAM & headroom exist to lazy-load
    if free_mb >= min_vram and util_pct < max_util:
        return RouteDecision(
            workload=workload,
            target="gpu",
            model=gpu_model,
            endpoint=gpu_endpoint,
            reason=(
                f"A40 GPU {best_gpu['index']} has {free_mb} MB free (>= {min_vram} MB) "
                f"and {util_pct}% util ({proc_count} active VRAM proc); lazy-loading on A40."
            ),
            free_vram_mb=free_mb,
            gpu_util_pct=util_pct,
            active_gpu_processes=proc_count,
        )

    return RouteDecision(
        workload=workload,
        target="cloud",
        model=cloud_model,
        endpoint="cloud",
        reason=(
            f"A40 GPU busy (GPU {best_gpu['index']}: {free_mb} MB free < {min_vram} MB or "
            f"{util_pct}% util >= {max_util}%, {proc_count} active VRAM proc); offloading to Cloud API."
        ),
        free_vram_mb=free_mb,
        gpu_util_pct=util_pct,
        active_gpu_processes=proc_count,
    )


@asynccontextmanager
async def track_execution(workload: str, model: str, target: str, reason: str):
    """Track an active model invocation so the UI shows what is running right now."""
    run_id = uuid.uuid4().hex[:8]
    started = time.time()
    entry = {
        "run_id": run_id,
        "workload": workload,
        "model": model,
        "target": target,
        "reason": reason,
        "status": "running",
        "started_at": started,
    }
    _active_runs[run_id] = entry
    try:
        yield entry
        entry["status"] = "completed"
    except Exception as exc:
        entry["status"] = "failed"
        entry["error"] = str(exc)[:240]
        raise
    finally:
        entry["elapsed_seconds"] = round(time.time() - started, 2)
        entry["finished_at"] = time.time()
        _active_runs.pop(run_id, None)
        _recent_runs.appendleft(dict(entry))


async def get_full_gpu_status() -> Dict[str, Any]:
    """Return complete GPU telemetry, active running models, and recent routing decisions."""
    telemetry = await get_gpu_telemetry(force_refresh=False)
    now = time.time()
    active_list = [
        {**run, "elapsed_seconds": round(now - run["started_at"], 1)}
        for run in _active_runs.values()
    ]
    return {
        "ssh_host": settings.GPU_SSH_HOST,
        "policy": settings.GPU_OFFLOAD_POLICY,
        "idle_unload_seconds": settings.GPU_IDLE_UNLOAD_SECONDS,
        "min_vram_thresholds_mb": {
            "2d_flux": settings.GPU_MIN_VRAM_FLUX_MB,
            "3d_trellis": settings.GPU_MIN_VRAM_TRELLIS_MB,
        },
        "endpoints": {
            "flux_2d": settings.GPU_FLUX_ENDPOINT_URL,
            "trellis_3d": settings.TRELLIS_ENDPOINT_URL,
            "qwen_slides": settings.GPU_QWEN_SLIDES_URL,
            "telemetry": settings.GPU_TELEMETRY_URL,
        },
        "tunnel_online": telemetry["tunnel_online"],
        "error": telemetry.get("error"),
        "gpus": telemetry.get("gpus", []),
        "processes": telemetry.get("processes", []),
        "workers": telemetry.get("workers", {}),
        "active_runs": active_list,
        "recent_runs": list(_recent_runs),
    }
