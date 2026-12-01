"""Unit tests for GPU Smart Router, VRAM offload decisions, live tracking & 3D mesh segmentation."""
import asyncio
import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

import numpy as np
import pytest

from backend.core.config import settings
from backend.services import gpu_router


@pytest.fixture(autouse=True)
def _reset_gpu_state():
    gpu_router.clear_telemetry_cache()
    gpu_router._active_runs.clear()
    gpu_router._recent_runs.clear()
    orig_policy = settings.GPU_OFFLOAD_POLICY
    settings.GPU_OFFLOAD_POLICY = "auto"
    yield
    settings.GPU_OFFLOAD_POLICY = orig_policy


def test_route_offloads_when_tunnel_offline():
    fake_tel = {"tunnel_online": False, "error": "offline", "gpus": [], "processes": [], "workers": {}}
    with patch.object(gpu_router, "get_gpu_telemetry", new=AsyncMock(return_value=fake_tel)):
        decision = asyncio.run(gpu_router.decide_route("3d"))
    assert decision.target == "cloud"
    assert "offline" in decision.reason.lower()


def test_route_uses_gpu_when_vram_sufficient():
    fake_tel = {
        "tunnel_online": True,
        "gpus": [{"index": 0, "name": "NVIDIA A40", "vram_used_mb": 4000, "vram_free_mb": 42000, "vram_total_mb": 46068, "utilization_pct": 10, "temperature_c": 42}],
        "processes": [{"pid": 123, "process_name": "vllm", "vram_used_mb": 4000}],
        "workers": {"trellis_3d": {"status": "ok", "model_loaded": False, "state": "unloaded"}},
    }
    with patch.object(gpu_router, "get_gpu_telemetry", new=AsyncMock(return_value=fake_tel)):
        decision = asyncio.run(gpu_router.decide_route("3d"))
    assert decision.target == "gpu"
    assert decision.free_vram_mb == 42000
    assert decision.active_gpu_processes == 1


def test_route_offloads_when_vram_below_threshold():
    fake_tel = {
        "tunnel_online": True,
        "gpus": [{"index": 0, "name": "NVIDIA A40", "vram_used_mb": 41000, "vram_free_mb": 5068, "vram_total_mb": 46068, "utilization_pct": 40, "temperature_c": 65}],
        "processes": [{"pid": 123, "process_name": "training.py", "vram_used_mb": 41000}],
        "workers": {"trellis_3d": {"status": "ok", "model_loaded": False, "state": "unloaded"}},
    }
    with patch.object(gpu_router, "get_gpu_telemetry", new=AsyncMock(return_value=fake_tel)):
        decision = asyncio.run(gpu_router.decide_route("3d"))
    assert decision.target == "cloud"
    assert "busy" in decision.reason.lower()


def test_route_reuses_warm_model_in_vram():
    fake_tel = {
        "tunnel_online": True,
        "gpus": [{"index": 0, "name": "NVIDIA A40", "vram_used_mb": 38000, "vram_free_mb": 8000, "vram_total_mb": 46068, "utilization_pct": 12, "temperature_c": 50}],
        "processes": [],
        "workers": {"trellis_3d": {"status": "ok", "model_loaded": True, "state": "loaded"}},
    }
    with patch.object(gpu_router, "get_gpu_telemetry", new=AsyncMock(return_value=fake_tel)):
        decision = asyncio.run(gpu_router.decide_route("3d"))
    assert decision.target == "gpu"
    assert "warm" in decision.reason.lower()


def test_policy_cloud_only_forces_offload():
    settings.GPU_OFFLOAD_POLICY = "cloud_only"
    fake_tel = {"tunnel_online": True, "gpus": [], "processes": [], "workers": {}}
    with patch.object(gpu_router, "get_gpu_telemetry", new=AsyncMock(return_value=fake_tel)):
        decision = asyncio.run(gpu_router.decide_route("3d"))
    assert decision.target == "cloud"
    assert "cloud_only" in decision.reason


def test_track_execution_records_active_and_recent():
    async def _run():
        async with gpu_router.track_execution("3d", "TRELLIS-image-large", "gpu", "A40 ready"):
            assert len(gpu_router._active_runs) == 1
        assert len(gpu_router._active_runs) == 0
        assert len(gpu_router._recent_runs) == 1
        assert gpu_router._recent_runs[0]["status"] == "completed"
        assert gpu_router._recent_runs[0]["model"] == "TRELLIS-image-large"

    asyncio.run(_run())


def test_mesh_segmenter_deterministic_kmeans():
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts" / "remote_a40"))
    from mesh_segmenter import _deterministic_kmeans

    rng = np.random.default_rng(7)
    pts = np.vstack([
        rng.normal(loc=[0, 0, 0], scale=0.05, size=(40, 3)),
        rng.normal(loc=[1, 0, 0], scale=0.05, size=(40, 3)),
        rng.normal(loc=[0, 1, 0], scale=0.05, size=(40, 3)),
        rng.normal(loc=[1, 1, 0], scale=0.05, size=(40, 3)),
    ])
    labels = _deterministic_kmeans(pts, k=4, seed=42)
    assert len(set(labels.tolist())) == 4
