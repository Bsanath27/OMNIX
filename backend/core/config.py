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

    # LLM Providers
    LLM: str = "google"
    GOOGLE_API_KEY: str = ""
    GOOGLE_MODEL: str = "gemini-3.1-flash-lite-preview"
    OPENAI_API_KEY: str = ""
    OPENAI_MODEL: str = "gpt-4o"
    ANTHROPIC_API_KEY: str = ""
    ANTHROPIC_MODEL: str = "claude-3-5-sonnet-20241022"
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "llama-3.3-70b-versatile"
    OPENROUTER_API_KEY: str = ""
    OPENROUTER_MODEL: str = "nvidia/nemotron-3.5-lightning:free"
    OLLAMA_BASE_URL: str = "http://127.0.0.1:11434/v1"
    OLLAMA_MODEL: str = "qwen2.5-coder:7b"
    PRIMARY_LLM_MODEL: str = "groq/llama-3.3-70b-versatile"
    FAST_LLM_MODEL: str = "groq/llama-3.1-8b-instant"

    # Cloudflare Backup
    CLOUDFLARE_API_TOKEN: str = ""
    CLOUDFLARE_ACCOUNT_ID: str = ""

    # Image & Video Providers
    TOGETHER_API_KEY: str = ""
    FAL_KEY: str = ""
    REPLICATE_API_TOKEN: str = ""
    HF_TOKEN: str = ""

    # Local Apple Silicon MLX Diffusion (mflux)
    ENABLE_LOCAL_MLX_FLUX: bool = True
    MLX_FLUX_BIN: str = ""
    MLX_FLUX_MODEL: str = "dhairyashil/FLUX.1-schnell-mflux-4bit"
    MLX_FLUX_BASE_MODEL: str = "schnell"
    MLX_FLUX_STEPS: int = 4
    MLX_FLUX_CACHE_LIMIT_GB: int = 8
    MLX_FLUX_TIMEOUT_SECONDS: int = 240
    LOCAL_VIDEO_MODE: str = "svd_i2v"  # "svd_i2v", "flux_morph", or "flux_kenburns"
    SVD_PYTHON_BIN: str = "/Library/Frameworks/Python.framework/Versions/3.13/bin/python3"
    SVD_MODEL: str = "stabilityai/stable-video-diffusion-img2vid"
    SVD_FRAMES: int = 14
    SVD_STEPS: int = 10
    SVD_FPS: int = 7
    SVD_TIMEOUT_SECONDS: int = 420

    # TTS Settings (kokoro-onnx on CPU)
    TTS_MODEL_PATH: str = ""
    TTS_VOICE: str = "af_heart"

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

