import os
from pathlib import Path
from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

# Ensure .env is explicitly populated into os.environ for third-party libraries (e.g. gradio_client, huggingface_hub)
_env_path = Path(__file__).resolve().parent.parent.parent / ".env"
if _env_path.exists():
    load_dotenv(_env_path, override=True)


class Settings(BaseSettings):
    """OMNIX application configuration settings."""

    # Server Configuration
    HOST: str = "0.0.0.0"
    PORT: int = 8000
    DEBUG: bool = True
    APP_NAME: str = "OMNIX"
    APP_VERSION: str = "0.5.0"

    # Base Paths
    ROOT_DIR: Path = Path(__file__).resolve().parent.parent.parent
    DATA_DIR: Path = ROOT_DIR / "data"
    PROJECTS_DIR: Path = DATA_DIR / "projects"
    GOLDEN_CHAPTERS_DIR: Path = DATA_DIR / "golden_chapters"
    SIMS_DIR: Path = ROOT_DIR / "frontend" / "public" / "sims"
    SIMS_CATALOG_PATH: Path = ROOT_DIR / "backend" / "tools" / "simulations" / "simulations_catalog.json"
    CUSTOM_SIMS_DIR: Path = DATA_DIR / "custom_sims"
    CUSTOM_SIMS_CATALOG_PATH: Path = DATA_DIR / "custom_sims" / "catalog.json"

    # LLM Providers
    LLM: str = "google"
    GOOGLE_API_KEY: str = ""
    GOOGLE_MODEL: str = "gemini-3.1-flash-lite-preview"
    GEMINI_IMAGE_MODEL: str = "gemini-2.5-flash-image"
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o"
    ANTHROPIC_API_KEY: str = ""
    ANTHROPIC_MODEL: str = "claude-3-5-sonnet-20241022"
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "llama-3.3-70b-versatile"
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_MODEL: str = "nvidia/nemotron-3.5-lightning:free"
    PRIMARY_LLM_MODEL: str = "groq/llama-3.3-70b-versatile"
    FAST_LLM_MODEL: str = "groq/llama-3.1-8b-instant"

    # Cloudflare Backup
    CLOUDFLARE_API_TOKEN: str = ""
    CLOUDFLARE_ACCOUNT_ID: str = ""

    # Image & Video Providers (Cloud APIs)
    TOGETHER_API_KEY: str = ""
    FAL_KEY: str = ""
    REPLICATE_API_TOKEN: str = ""
    HF_TOKEN: str = ""

    # TTS Settings (kokoro-onnx on CPU)
    TTS_MODEL_PATH: str = ""
    TTS_VOICE: str = "af_heart"

    # Remote A40 GPU Services (via SSH tunnel — zero local Mac ML execution)
    GPU_SSH_HOST: str = "user@10.24.6.153"
    GPU_TELEMETRY_URL: str = "http://127.0.0.1:9008"
    GPU_FLUX_ENDPOINT_URL: str = "http://127.0.0.1:9005"
    TRELLIS_ENDPOINT_URL: str = "http://127.0.0.1:9006"
    HUNYUAN3D_ENDPOINT_URL: str = "http://127.0.0.1:9009"
    GPU_QWEN_SLIDES_URL: str = "http://127.0.0.1:9007"
    GPU_MIN_VRAM_FLUX_MB: int = 24000
    GPU_MIN_VRAM_TRELLIS_MB: int = 12000
    GPU_MAX_UTIL_PERCENT: int = 85
    GPU_IDLE_UNLOAD_SECONDS: int = 300
    GPU_OFFLOAD_POLICY: str = "auto"  # "auto" | "gpu_only" | "cloud_only"

    # Concurrency controls
    MAX_CONCURRENT_MANIM_RENDERS: int = 3

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )


settings = Settings()

# Ensure directories exist
settings.PROJECTS_DIR.mkdir(parents=True, exist_ok=True)
settings.GOLDEN_CHAPTERS_DIR.mkdir(parents=True, exist_ok=True)

