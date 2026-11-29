import shutil
import importlib.util
from pathlib import Path
from typing import Dict, Any, Optional
import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from backend.core.config import settings
from backend.core.llm import get_active_llm_provider

router = APIRouter(prefix="/api/doctor", tags=["Diagnostics"])


def check_command(cmd: str) -> bool:
    return shutil.which(cmd) is not None


def check_python_package(pkg: str) -> bool:
    return importlib.util.find_spec(pkg) is not None


@router.get("", response_model=Dict[str, Any])
async def run_diagnostics() -> Dict[str, Any]:
    """Inspect server capabilities and provider credentials."""
    active_llm = get_active_llm_provider()
    model_name = (
        settings.OLLAMA_MODEL
        if active_llm == "ollama"
        else settings.GOOGLE_MODEL.replace("models/", "")
        if active_llm == "google"
        else settings.GROQ_MODEL
        if active_llm == "groq"
        else settings.OPENAI_MODEL
        if active_llm == "openai"
        else "none"
    )

    sims_dir_exists = settings.SIMS_DIR.is_dir()
    sim_sources = (
        [d.name for d in sorted(settings.SIMS_DIR.iterdir()) if d.is_dir() and not d.name.startswith(".")]
        if sims_dir_exists
        else []
    )
    catalog_ready = settings.SIMS_CATALOG_PATH.is_file()

    if not sims_dir_exists or not sim_sources:
        sims_status = "missing"
        sims_message = f"No simulation source bundles found in {settings.SIMS_DIR}"
    elif not catalog_ready:
        sims_status = "warning"
        sims_message = (
            f"Found {len(sim_sources)} simulation source(s) ({', '.join(sim_sources)}); "
            f"catalog missing ({settings.SIMS_CATALOG_PATH.name})"
        )
    else:
        sims_status = "ok"
        sims_message = (
            f"Simulations ready: {len(sim_sources)} source(s) ({', '.join(sim_sources)}), catalog present"
        )

    checks = {
        "llm": {
            "status": "ok" if active_llm != "none" else "warning",
            "message": f"Active LLM: {active_llm.upper()} ({model_name})" if active_llm != "none" else "No LLM configured; running in deterministic offline fallback"
        },
        "google_api": {
            "status": "ok" if bool(settings.GOOGLE_API_KEY) else "info",
            "message": f"Google Gemini key configured ({settings.GOOGLE_MODEL})" if bool(settings.GOOGLE_API_KEY) else "Google API key not set"
        },
        "ffmpeg": {
            "status": "ok" if check_command("ffmpeg") else "missing",
            "message": "FFmpeg binary found" if check_command("ffmpeg") else "FFmpeg missing; video joining disabled"
        },
        "latex": {
            "status": "ok" if (check_command("latex") or check_command("pdflatex")) else "warning",
            "message": "LaTeX detected" if (check_command("latex") or check_command("pdflatex")) else "LaTeX missing; using Cairo/Pango text fallback for Manim"
        },
        "manim": {
            "status": "ok" if check_python_package("manim") else "missing",
            "message": "Manim engine available" if check_python_package("manim") else "Manim not installed"
        },
        "kokoro_tts": {
            "status": "ok" if check_python_package("kokoro_onnx") else "warning",
            "message": "kokoro-onnx installed" if check_python_package("kokoro_onnx") else "kokoro-onnx missing; TTS disabled"
        },
        "groq_api": {
            "status": "ok" if bool(settings.GROQ_API_KEY) else "info",
            "message": "Groq API key configured" if bool(settings.GROQ_API_KEY) else "Groq API key not set"
        },
        "cloudflare_api": {
            "status": "ok" if bool(settings.CLOUDFLARE_API_TOKEN) else "info",
            "message": "Cloudflare token configured" if bool(settings.CLOUDFLARE_API_TOKEN) else "Cloudflare token not set (backup provider)"
        },
        "mlx_flux": {
            "status": "ok" if (settings.ENABLE_LOCAL_MLX_FLUX and bool(__import__("backend.tools.slides.image_service", fromlist=["resolve_mflux_binary"]).resolve_mflux_binary())) else "info",
            "message": f"Local MLX FLUX.1 active ({settings.MLX_FLUX_MODEL})" if settings.ENABLE_LOCAL_MLX_FLUX else "Local MLX FLUX.1 disabled"
        },
        "simulations": {
            "status": sims_status,
            "message": sims_message,
            "sources": sim_sources,
            "catalog_ready": catalog_ready,
        },
    }

    # Overall system health
    critical_statuses = [checks["ffmpeg"]["status"], checks["manim"]["status"]]
    if any(s == "missing" for s in critical_statuses):
        overall = "degraded"
    else:
        overall = "ok"

    return {
        "status": overall,
        "app_name": settings.APP_NAME,
        "app_version": settings.APP_VERSION,
        "components": checks
    }


class LlmModeRequest(BaseModel):
    provider: str  # "google" or "ollama"
    ollama_model: Optional[str] = None


def _persist_env_updates(updates: Dict[str, str]) -> None:
    """Persist key=value updates to .env without altering unrelated entries."""
    env_path = settings.ROOT_DIR / ".env"
    lines = env_path.read_text(encoding="utf-8").splitlines() if env_path.exists() else []
    seen = set()
    out = []
    for line in lines:
        if "=" in line and not line.lstrip().startswith("#"):
            k = line.split("=", 1)[0].strip()
            if k in updates:
                out.append(f"{k}={updates[k]}")
                seen.add(k)
                continue
        out.append(line)
    for k, v in updates.items():
        if k not in seen:
            out.append(f"{k}={v}")
    env_path.write_text("\n".join(out) + "\n", encoding="utf-8")


@router.get("/llm-mode", response_model=Dict[str, Any])
async def get_llm_mode() -> Dict[str, Any]:
    """Return active LLM provider and availability of Cloud (Gemini) vs Local (Ollama)."""
    ollama_running = False
    ollama_models = []
    try:
        ollama_tags_url = settings.OLLAMA_BASE_URL.replace("/v1", "").rstrip("/") + "/api/tags"
        async with httpx.AsyncClient(timeout=2.0) as client:
            r = await client.get(ollama_tags_url)
            if r.status_code == 200:
                ollama_running = True
                ollama_models = [m.get("name") for m in r.json().get("models", []) if m.get("name")]
    except Exception:
        pass

    presenton_running = False
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            r = await client.get("http://localhost:5001/api/v1/admin/provider-settings")
            presenton_running = r.status_code == 200
    except Exception:
        pass

    return {
        "active_provider": get_active_llm_provider(),
        "google_configured": bool(settings.GOOGLE_API_KEY.strip()),
        "google_model": settings.GOOGLE_MODEL.replace("models/", ""),
        "ollama_running": ollama_running,
        "ollama_models": ollama_models,
        "ollama_model": settings.OLLAMA_MODEL,
        "presenton_running": presenton_running,
    }


@router.put("/llm-mode", response_model=Dict[str, Any])
async def set_llm_mode(req: LlmModeRequest) -> Dict[str, Any]:
    """Switch active LLM between Cloud API ('google') and Local ('ollama') across OMNIX and Presenton."""
    provider = req.provider.strip().lower()
    if provider not in ("google", "ollama"):
        raise HTTPException(status_code=400, detail="provider must be 'google' or 'ollama'")
    if provider == "google" and not settings.GOOGLE_API_KEY.strip():
        raise HTTPException(status_code=400, detail="GOOGLE_API_KEY is not configured in .env")

    updates = {"LLM": provider}
    settings.LLM = provider
    if req.ollama_model and req.ollama_model.strip():
        settings.OLLAMA_MODEL = req.ollama_model.strip()
        updates["OLLAMA_MODEL"] = settings.OLLAMA_MODEL

    _persist_env_updates(updates)

    # Sync Presenton container if running
    presenton_synced = False
    try:
        payload = (
            {"LLM": "google", "GOOGLE_MODEL": settings.GOOGLE_MODEL}
            if provider == "google"
            else {
                "LLM": "ollama",
                "OLLAMA_URL": "http://host.docker.internal:11434",
                "OLLAMA_MODEL": settings.OLLAMA_MODEL,
            }
        )
        async with httpx.AsyncClient(timeout=3.0) as client:
            r = await client.put("http://localhost:5001/api/v1/admin/provider-settings", json=payload)
            presenton_synced = r.status_code == 200
    except Exception:
        pass

    state = await get_llm_mode()
    state["presenton_synced"] = presenton_synced
    return state

