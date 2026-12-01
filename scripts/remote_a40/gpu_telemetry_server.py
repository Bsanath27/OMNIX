"""Lightweight A40 GPU Telemetry Daemon (port 9008).

Queries `nvidia-smi` for per-GPU VRAM, utilization, temperature, AND active compute
processes, and probes local OMNIX GPU workers (e.g. TRELLIS on :9006) without
allocating any GPU memory itself.

Run on A40 server:
    uvicorn gpu_telemetry_server:app --host 127.0.0.1 --port 9008
"""
import os
import subprocess
from typing import Any, Dict, List
import httpx
from fastapi import FastAPI

app = FastAPI(title="OMNIX A40 GPU Telemetry", version="1.0.0")

TRELLIS_LOCAL_URL = os.getenv("TRELLIS_LOCAL_URL", "http://127.0.0.1:9006")
FLUX_LOCAL_URL = os.getenv("FLUX_LOCAL_URL", "http://127.0.0.1:9005")


def query_nvidia_smi() -> Dict[str, Any]:
    """Return per-GPU stats and active compute processes from nvidia-smi."""
    gpus: List[Dict[str, Any]] = []
    processes: List[Dict[str, Any]] = []

    try:
        gpu_out = subprocess.check_output(
            [
                "nvidia-smi",
                "--query-gpu=index,name,memory.used,memory.free,memory.total,utilization.gpu,temperature.gpu",
                "--format=csv,noheader,nounits",
            ],
            text=True,
            timeout=5,
        ).strip()
        for line in gpu_out.splitlines():
            parts = [p.strip() for p in line.split(",")]
            if len(parts) >= 7:
                gpus.append(
                    {
                        "index": int(parts[0]),
                        "name": parts[1],
                        "vram_used_mb": int(float(parts[2])),
                        "vram_free_mb": int(float(parts[3])),
                        "vram_total_mb": int(float(parts[4])),
                        "utilization_pct": int(float(parts[5])),
                        "temperature_c": int(float(parts[6])),
                    }
                )
    except Exception as exc:
        return {"ok": False, "error": f"nvidia-smi failed: {exc}", "gpus": [], "processes": []}

    try:
        proc_out = subprocess.check_output(
            [
                "nvidia-smi",
                "--query-compute-apps=gpu_uuid,pid,process_name,used_memory",
                "--format=csv,noheader,nounits",
            ],
            text=True,
            timeout=5,
        ).strip()
        for line in proc_out.splitlines():
            if not line.strip():
                continue
            parts = [p.strip() for p in line.split(",")]
            if len(parts) >= 4:
                processes.append(
                    {
                        "gpu_uuid": parts[0],
                        "pid": int(parts[1]),
                        "process_name": parts[2],
                        "vram_used_mb": int(float(parts[3])) if parts[3].replace(".", "", 1).isdigit() else 0,
                    }
                )
    except Exception:
        # Compute apps query may return empty or unsupported on some drivers; non-fatal.
        pass

    return {"ok": True, "gpus": gpus, "processes": processes}


async def probe_workers() -> Dict[str, Any]:
    """Check health & VRAM loaded state of on-demand OMNIX GPU workers."""
    workers: Dict[str, Any] = {}
    for key, url in (("trellis_3d", TRELLIS_LOCAL_URL), ("flux_2d", FLUX_LOCAL_URL)):
        try:
            async with httpx.AsyncClient(timeout=2.0) as client:
                r = await client.get(f"{url}/health")
                if r.status_code == 200:
                    workers[key] = r.json()
                else:
                    workers[key] = {"status": "error", "http_status": r.status_code}
        except Exception:
            workers[key] = {"status": "offline", "model_loaded": False}
    return workers


@app.get("/health")
async def health() -> Dict[str, Any]:
    return {"status": "ok", "service": "omnix-gpu-telemetry"}


@app.get("/telemetry")
async def telemetry() -> Dict[str, Any]:
    smi = query_nvidia_smi()
    workers = await probe_workers()
    return {
        "ok": smi["ok"],
        "error": smi.get("error"),
        "gpus": smi["gpus"],
        "processes": smi["processes"],
        "workers": workers,
    }
