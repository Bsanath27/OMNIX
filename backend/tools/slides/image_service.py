import asyncio
import base64
import hashlib
import json
import logging
import os
import re
import shutil
import ssl
import subprocess
import tempfile
import threading
import time
import urllib.parse
import urllib.request
from io import BytesIO
from pathlib import Path
from typing import Any, Dict, Optional
import certifi
import httpx
from PIL import Image, ImageDraw

from backend.core.config import settings

logger = logging.getLogger(__name__)

_mlx_lock = threading.Lock()

CACHE_DIR = settings.ROOT_DIR / "output" / "image_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)


def get_ssl_context():
    """Create SSL context using verified certifi root certificates."""
    try:
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return None


def clean_search_query(prompt: str) -> str:
    """Extract clean, descriptive core query terms for scientific searching."""
    p = re.sub(
        r"(?i)\b(8k|4k|high quality|photorealistic|hyperrealistic|none|ultra hd|realistic|hd|detailed|scientific illustration|illustration of|diagram of|picture of|photo of|image of)\b",
        " ",
        prompt,
    )
    p = re.sub(r"[^a-zA-Z0-9\s]", " ", p)
    words = p.split()
    return " ".join(words[:8]) if words else prompt[:40]


STYLE_PROMPTS = {
    "scientific": "educational scientific illustration of {query}, clean high contrast, dark slate background, detailed vector schematic, no text, no labels, 16:9 widescreen, 4k",
    "no_text": "cinematic 3D educational visual of {query}, pure visual illustration, strictly no text, no labels, no letters, no words, no numbers, no annotations, no captions, no watermark, studio lighting, 16:9 widescreen, 8k",
    "3d_concept": "modern 3D educational concept render of {query}, studio lighting, dark minimalist background, vibrant neon accents, octane render, 16:9 widescreen, 8k",
    "vector_art": "flat minimalist infographic vector illustration of {query}, geometric shapes, clean lines, dark slate background, 16:9 widescreen",
    "photorealistic": "authentic high-resolution scientific photograph of {query}, macro photography, laboratory specimen or natural environment, sharp focus, 16:9 widescreen",
}

ROLE_PROMPTS = {
    "hero": "masterpiece dramatic focal educational 3D visual of {query}, volumetric studio lighting, high contrast, crisp scientific details, centered composition, cinematic 16:9 widescreen, 8k, octane render",
    "subsection": "detailed pedagogical cross-section illustration explaining the mechanism and structure of {query}, clear cutaway breakdown, clean dark slate background, annotated components, 16:9 widescreen",
    "background": "subtle dark atmospheric ambient wallpaper representing {query}, soft glowing scientific bokeh, dark indigo-slate minimalist backdrop, low contrast textured depth for readable text overlay, 16:9 widescreen",
    "tertiary": "isolated compact 3D scientific diagram of {query}, high contrast, laboratory precision, clean dark background, detailed concept model",
    "filler": "abstract scientific and technological geometric motif representing {query}, sleek vector curves, particle nodes, elegant minimalist aesthetic, dark background",
    "diagram_schematic": "precise labeled technical schematic and educational blueprint of {query}, clean annotations, isometric vector styling, high contrast, dark slate background, 16:9 widescreen",
    "comparison_split": "side-by-side comparative split scientific illustration contrasting {query}, clear dual visual states, labeled differences, high clarity, clean lighting, 16:9 widescreen",
    "worked_example": "authentic real-world educational photograph and experimental laboratory demonstration of {query}, sharp macro focus, natural classroom context, 16:9 widescreen",
    "timeline_milestone": "panoramic historical scientific illustration depicting the discovery and evolution of {query}, cinematic lighting, chronological milestone scene, 16:9 widescreen",
    "infographic_stat": "bold minimalist infographic visualization featuring {query}, data-driven geometric aesthetics, vibrant neon accents, clean dark background",
    "portrait_quote": "distinguished academic portrait bust representing the foundational pioneer of {query}, studio rim lighting, classical scholar aesthetic, isolated dark background",
}


def get_role_prompt(query: str, role: str) -> str:
    """Return tailored diffusion prompt for standard or arbitrary open-ended placeholder roles."""
    clean_q = clean_search_query(query)
    role_key = (role or "hero").lower().strip()
    if role_key in ROLE_PROMPTS:
        return ROLE_PROMPTS[role_key].format(query=clean_q)
    # Dynamic synthesis for arbitrary/custom roles (extensible to any new role)
    friendly_role = role_key.replace("_", " ").title()
    return f"high-definition educational {friendly_role} visual of {clean_q}, dark slate minimalist background, crisp scientific clarity, professional lighting, 16:9 widescreen, 8k"


def fetch_from_wikimedia(query: str, width: int = 1024) -> Optional[bytes]:
    """Fetch verified educational diagram/thumbnail from Wikimedia Commons."""
    ctx = get_ssl_context()
    headers = {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
    url = (
        f"https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search"
        f"&gsrnamespace=6&gsrsearch={urllib.parse.quote(query)}&gsrlimit=4&prop=imageinfo"
        f"&iiprop=url|size|mime&iiurlwidth={width}"
    )
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, context=ctx, timeout=6) as resp:
            data = json.loads(resp.read().decode())
            pages = data.get("query", {}).get("pages", {})
            for pid, pdata in pages.items():
                ii = pdata.get("imageinfo", [{}])[0]
                thumb = ii.get("thumburl") or ii.get("url")
                if not thumb or thumb.endswith(".pdf") or thumb.endswith(".ogv"):
                    continue
                img_req = urllib.request.Request(thumb, headers=headers)
                with urllib.request.urlopen(img_req, context=ctx, timeout=7) as img_resp:
                    raw = img_resp.read()
                    if len(raw) > 4000:
                        return raw
    except Exception as e:
        logger.debug(f"[Wikimedia] Error for '{query}': {e}")
    return None


def fetch_from_ddg(query: str) -> Optional[bytes]:
    """Fetch high-res educational diagram from DuckDuckGo."""
    ctx = get_ssl_context()
    headers = {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
    vqd_url = f"https://duckduckgo.com/?q={urllib.parse.quote(query)}"
    try:
        req = urllib.request.Request(vqd_url, headers=headers)
        with urllib.request.urlopen(req, context=ctx, timeout=4) as resp:
            body = resp.read().decode("utf-8", errors="ignore")
            m = re.search(r"vqd=([0-9-]+)", body) or re.search(r'vqd="([0-9-]+)"', body)
            if not m:
                return None
            vqd = m.group(1)

        img_url = f"https://duckduckgo.com/i.js?l=us-en&o=json&q={urllib.parse.quote(query)}&vqd={vqd}&f=,,,&p=1"
        req2 = urllib.request.Request(img_url, headers=headers)
        with urllib.request.urlopen(req2, context=ctx, timeout=5) as resp2:
            data = json.loads(resp2.read().decode())
            results = data.get("results", [])
            blocked_domains = ("shutterstock", "gettyimages", "dreamstime", "stock.adobe", "pinterest", "alamy")
            for r in results[:5]:
                u = r.get("image")
                if not u or any(b in u.lower() for b in blocked_domains):
                    continue
                if u.endswith(".pdf") or u.endswith(".svg"):
                    continue
                try:
                    img_req = urllib.request.Request(u, headers=headers)
                    with urllib.request.urlopen(img_req, context=ctx, timeout=5) as img_resp:
                        raw = img_resp.read()
                        if len(raw) > 5000:
                            return raw
                except Exception:
                    continue
    except Exception as e:
        logger.debug(f"[DDG] Error for '{query}': {e}")
    return None


def fetch_from_a40_flux(prompt: str, width: int = 1024, height: int = 768) -> Optional[bytes]:
    """Try remote A40 FLUX.1-schnell (:9005) first when VRAM is available."""
    policy = (settings.GPU_OFFLOAD_POLICY or "auto").strip().lower()
    flux_url = (settings.GPU_FLUX_ENDPOINT_URL or "").rstrip("/")
    if policy == "cloud_only" or not flux_url:
        return None
    min_vram = int(settings.GPU_MIN_VRAM_FLUX_MB)
    try:
        with httpx.Client(timeout=2.0) as probe:
            hr = probe.get(f"{flux_url}/health")
            if hr.status_code != 200:
                return None
            hdata = hr.json()
            if not hdata.get("model_loaded") and int(hdata.get("gpu_free_mb", 0)) < min_vram:
                logger.info(
                    f"[A40 FLUX] Insufficient free VRAM ({hdata.get('gpu_free_mb')} MB < {min_vram} MB); falling back."
                )
                return None

        with httpx.Client(timeout=60.0) as client:
            resp = client.post(
                f"{flux_url}/txt2img",
                data={
                    "prompt": prompt,
                    "width": str(width),
                    "height": str(height),
                    "steps": "4",
                    "seed": str(int(time.time()) % 100000),
                },
            )
            if resp.status_code == 200 and len(resp.content) > 5000:
                logger.info(f"[A40 FLUX] Generated slide visual ({len(resp.content)} bytes)")
                return resp.content
            logger.warning(f"[A40 FLUX] HTTP {resp.status_code}; falling back.")
    except Exception as e:
        logger.debug(f"[A40 FLUX] Unavailable ({e}); falling back.")
    return None


def fetch_from_ai_diffusion(prompt: str, width: int = 1024, height: int = 768) -> Optional[bytes]:
    """Generate high-quality AI visual via A40 FLUX (:9005) first, with cloud open-source fallbacks."""
    clean_p = prompt.strip()
    ctx = get_ssl_context()

    # Priority 0: Remote A40 FLUX.1-schnell (:9005) when tunnel & VRAM are available
    a40_raw = fetch_from_a40_flux(clean_p, width=width, height=height)
    if a40_raw:
        return a40_raw

    # Priority 1: Together AI Cloud API (FLUX.1-schnell / SDXL) if key provided
    together_key = (settings.TOGETHER_API_KEY or os.getenv("TOGETHER_API_KEY", "")).strip()
    if together_key:
        try:
            logger.info(f"[Cloud Diffusion] Calling Together AI API (FLUX.1-schnell) for: {clean_p[:50]}...")
            req_data = json.dumps({
                "model": "black-forest-labs/FLUX.1-schnell",
                "prompt": clean_p,
                "width": width,
                "height": height,
                "steps": 4,
                "n": 1,
                "response_format": "b64_json"
            }).encode("utf-8")
            req = urllib.request.Request(
                "https://api.together.xyz/v1/images/generations",
                headers={
                    "Authorization": f"Bearer {together_key}",
                    "Content-Type": "application/json",
                    "User-Agent": "OMNIX/1.0"
                },
                data=req_data
            )
            with urllib.request.urlopen(req, context=ctx, timeout=15) as resp:
                data = json.loads(resp.read().decode())
                b64 = data.get("data", [{}])[0].get("b64_json")
                if b64:
                    raw = base64.b64decode(b64)
                    if len(raw) > 5000:
                        logger.info(f"[Cloud Diffusion] Together AI FLUX image generated ({len(raw)} bytes)")
                        return raw
        except Exception as e:
            logger.warning(f"[Cloud Diffusion] Together AI notice: {e}")

    # Priority 2: Fal.ai Cloud API (FLUX [schnell]) if key provided
    fal_key = (settings.FAL_KEY or os.getenv("FAL_KEY", "")).strip()
    if fal_key:
        try:
            logger.info(f"[Cloud Diffusion] Calling Fal.ai Cloud API (FLUX.1-schnell) for: {clean_p[:50]}...")
            req_data = json.dumps({
                "prompt": clean_p,
                "image_size": "landscape_16_9",
                "num_inference_steps": 4,
            }).encode("utf-8")
            req = urllib.request.Request(
                "https://queue.fal.run/fal-ai/flux/schnell",
                headers={
                    "Authorization": f"Key {fal_key}",
                    "Content-Type": "application/json",
                },
                data=req_data
            )
            with urllib.request.urlopen(req, context=ctx, timeout=15) as resp:
                data = json.loads(resp.read().decode())
                img_url = data.get("images", [{}])[0].get("url")
                if img_url:
                    img_req = urllib.request.Request(img_url, headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(img_req, context=ctx, timeout=10) as img_resp:
                        raw = img_resp.read()
                        if len(raw) > 5000:
                            logger.info(f"[Cloud Diffusion] Fal.ai FLUX image generated ({len(raw)} bytes)")
                            return raw
        except Exception as e:
            logger.warning(f"[Cloud Diffusion] Fal.ai notice: {e}")

    # Priority 3: Hugging Face Serverless Inference API (FLUX.1-schnell / SDXL) if HF_TOKEN is configured
    hf_token = (settings.HF_TOKEN or os.getenv("HF_TOKEN", "")).strip()
    if hf_token:
        for model_id in ["black-forest-labs/FLUX.1-schnell", "stabilityai/stable-diffusion-xl-base-1.0"]:
            try:
                logger.info(f"[Cloud Diffusion] Calling Hugging Face Inference ({model_id}) for: {clean_p[:50]}...")
                req = urllib.request.Request(
                    f"https://router.huggingface.co/hf-inference/models/{model_id}",
                    headers={
                        "Authorization": f"Bearer {hf_token}",
                        "Content-Type": "application/json",
                    },
                    data=json.dumps({"inputs": clean_p}).encode("utf-8")
                )
                with urllib.request.urlopen(req, context=ctx, timeout=20) as resp:
                    if resp.status == 200:
                        raw = resp.read()
                        if len(raw) > 5000:
                            logger.info(f"[Cloud Diffusion] Hugging Face {model_id} image generated ({len(raw)} bytes)")
                            return raw
            except Exception as e:
                logger.warning(f"[Cloud Diffusion] Hugging Face ({model_id}) notice: {e}")

    # Priority 4: Free Remote Cloud Neural Diffusion via Pollinations (NVidia Sana, 0% local GPU)
    try:
        encoded_prompt = urllib.parse.quote(clean_p)
        url = f"https://image.pollinations.ai/prompt/{encoded_prompt}?model=sana&width={width}&height={height}&nologo=true"
        headers = {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        }
        logger.info(f"[Cloud Diffusion] Generating with remote cloud Sana model: {clean_p[:60]}...")
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, context=ctx, timeout=14) as resp:
            if resp.status == 200:
                raw_bytes = resp.read()
                if len(raw_bytes) > 5000:
                    logger.info(f"[Cloud Diffusion] Synthesized visual via remote Sana ({len(raw_bytes)} bytes)")
                    return raw_bytes
    except Exception as e:
        logger.warning(f"[Cloud Diffusion] Remote Sana notice: {e}")

    # Priority 4: Gradio SDXL-Lightning Space (if quota unblocked)
    try:
        from gradio_client import Client
        logger.info(f"[Cloud Diffusion] Trying SDXL-Lightning: {clean_p[:60]}...")
        client = Client("AP123/SDXL-Lightning")
        res = client.predict(
            clean_p,
            "4-Step",
            api_name="/generate_image"
        )
        if res and Path(res).exists():
            with open(res, "rb") as f:
                raw_bytes = f.read()
                if len(raw_bytes) > 4000:
                    logger.info(f"[Cloud Diffusion] Generated image via SDXL-Lightning ({len(raw_bytes)} bytes)")
                    return raw_bytes
    except Exception as e:
        logger.warning(f"[Cloud Diffusion] SDXL-Lightning notice: {e}")

    # Priority 5: Wikimedia Commons High-Resolution Educational Diagrams
    try:
        q_term = clean_search_query(clean_p)
        wiki_bytes = fetch_from_wikimedia(q_term, width=width)
        if wiki_bytes and len(wiki_bytes) > 5000:
            logger.info(f"[Cloud Diffusion] Fallback to Wikimedia Commons diagram for '{q_term}' ({len(wiki_bytes)} bytes)")
            return wiki_bytes
    except Exception as e:
        logger.debug(f"[Cloud Diffusion] Wikimedia fallback notice: {e}")

    return None


def create_procedural_schematic(title: str, query: str, width: int = 1024, height: int = 768) -> bytes:
    """Generate high-contrast, beautiful dark-mode scientific schematic banner.
    100% offline, guaranteed zero-failure fallback."""
    im = Image.new("RGB", (width, height), color=(15, 23, 42))  # Deep slate (#0F172A)
    draw = ImageDraw.Draw(im)

    # 1. Subtle background grid
    grid_spacing = 40
    for x in range(0, width, grid_spacing):
        draw.line([(x, 0), (x, height)], fill=(24, 34, 53), width=1)
    for y in range(0, height, grid_spacing):
        draw.line([(0, y), (width, y)], fill=(24, 34, 53), width=1)

    # 2. Outer blueprint frame
    margin = 48
    draw.rounded_rectangle(
        [margin, margin, width - margin, height - margin],
        radius=24,
        fill=(22, 33, 56),
        outline=(56, 189, 248),  # Sky blue accent
        width=3,
    )

    # 3. Top badge pill
    badge_w, badge_h = 320, 36
    draw.rounded_rectangle(
        [margin + 32, margin + 28, margin + 32 + badge_w, margin + 28 + badge_h],
        radius=8,
        fill=(14, 116, 144),  # Cyan
        outline=(56, 189, 248),
        width=1,
    )
    draw.text(
        (margin + 48, margin + 36),
        "• CURRICULUM SCIENTIFIC SCHEMATIC",
        fill=(241, 245, 249),
    )

    # 4. Central schematic box
    box_top = margin + 90
    box_bottom = height - margin - 50
    draw.rounded_rectangle(
        [margin + 32, box_top, width - margin - 32, box_bottom],
        radius=16,
        fill=(15, 23, 42),
        outline=(51, 65, 85),
        width=2,
    )

    # Center label & query
    display_title = (title or query or "Scientific Concept").strip().upper()
    display_query = f"Conceptual focus: {query.strip()}" if query else "Theoretical diagram"

    draw.text((margin + 64, box_top + 40), display_title[:45], fill=(56, 189, 248))
    draw.text((margin + 64, box_top + 80), display_query[:65], fill=(148, 163, 184))

    # Decorative tech circuit lines
    draw.line([(margin + 64, box_bottom - 60), (width - margin - 64, box_bottom - 60)], fill=(51, 65, 85), width=2)
    draw.ellipse([margin + 60, box_bottom - 64, margin + 68, box_bottom - 56], fill=(255, 92, 0))
    draw.ellipse([width - margin - 68, box_bottom - 64, width - margin - 60, box_bottom - 56], fill=(56, 189, 248))

    out = BytesIO()
    im.save(out, format="JPEG", quality=90)
    return out.getvalue()


def normalize_to_jpeg(image_bytes: bytes, target_width: int = 1024, target_height: int = 768) -> bytes:
    """Resize and convert to standard JPEG."""
    try:
        im = Image.open(BytesIO(image_bytes))
        im = im.convert("RGB")
        im.thumbnail((target_width, target_height), Image.Resampling.LANCZOS)
        out = BytesIO()
        im.save(out, format="JPEG", quality=88)
        return out.getvalue()
    except Exception as e:
        logger.debug(f"[PIL normalize] Error: {e}")
        return image_bytes


def resolve_image(
    query: str,
    title: str = "",
    width: int = 1024,
    height: int = 768,
    role: str = "hero",
    prompt: Optional[str] = None,
) -> Dict[str, Any]:
    """Resolve an educational diagram/image via multi-tier caching resolver with placeholder role awareness."""
    clean_q = clean_search_query(query)
    role_key = (role or "hero").lower().strip()
    
    # Compute full tailored diffusion prompt based on placeholder role
    if prompt and len(prompt.strip()) > 10:
        ai_prompt = prompt.strip()
    else:
        ai_prompt = get_role_prompt(clean_q, role_key)

    # Cache key includes role and query
    cache_key = hashlib.md5(f"{role_key}_{clean_q}_{width}_{height}".encode("utf-8")).hexdigest()
    cache_file = CACHE_DIR / f"{cache_key}.jpg"

    if cache_file.exists() and cache_file.stat().st_size > 3000:
        return {
            "url": f"/static/images/{cache_key}.jpg",
            "file_path": str(cache_file),
            "source": "cache",
            "cache_key": cache_key,
            "query": query,
            "role": role_key,
            "prompt": ai_prompt,
        }

    raw: Optional[bytes] = None
    source = "ai_diffusion"

    # Priority 1: Neural Diffusion Model (Sana / SDXL)
    raw = fetch_from_ai_diffusion(ai_prompt, width=width, height=height)
    if raw:
        source = "ai_diffusion"

    # Priority 2: Offline High-Contrast Procedural Schematic (Guaranteed zero-failure, NO web scraping)
    if not raw:
        raw = create_procedural_schematic(title or clean_q, clean_q, width, height)
        source = "procedural"

    jpeg_bytes = normalize_to_jpeg(raw, width, height)
    with open(cache_file, "wb") as f:
        f.write(jpeg_bytes)

    return {
        "url": f"/static/images/{cache_key}.jpg",
        "file_path": str(cache_file),
        "source": source,
        "cache_key": cache_key,
        "query": query,
        "role": role_key,
        "prompt": ai_prompt,
    }


def generate_ai_image(
    prompt: str,
    style: str = "scientific",
    title: str = "",
    width: int = 1024,
    height: int = 768,
    role: Optional[str] = None,
) -> Dict[str, Any]:
    """Generate a custom, targeted AI visual based on user-chosen style or role using diffusion model."""
    clean_p = prompt.strip()
    
    if role:
        full_prompt = get_role_prompt(clean_p, role)
    else:
        template = STYLE_PROMPTS.get(style, STYLE_PROMPTS["scientific"])
        full_prompt = template.format(query=clean_p)

    # Create distinct cache key per style + prompt
    cache_key = hashlib.md5(f"ai_{style}_{role}_{clean_p}_{width}_{height}".encode("utf-8")).hexdigest()
    cache_file = CACHE_DIR / f"{cache_key}.jpg"

    # Priority 1: Fast AI Diffusion Model
    raw = fetch_from_ai_diffusion(full_prompt, width=width, height=height)
    source = "ai_diffusion"

    # Priority 2: Offline Procedural Schematic (Zero-failure, NO web scraping)
    if not raw:
        raw = create_procedural_schematic(title or clean_p, clean_p, width, height)
        source = "procedural"

    jpeg_bytes = normalize_to_jpeg(raw, width, height)
    with open(cache_file, "wb") as f:
        f.write(jpeg_bytes)

    return {
        "url": f"/static/images/{cache_key}.jpg",
        "file_path": str(cache_file),
        "source": source,
        "cache_key": cache_key,
        "prompt": full_prompt,
        "style": style,
        "role": role or "hero",
    }


async def resolve_image_async(
    query: str,
    title: str = "",
    width: int = 1024,
    height: int = 768,
    role: str = "hero",
    prompt: Optional[str] = None,
) -> Dict[str, Any]:
    """Asynchronous wrapper for resolve_image."""
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, resolve_image, query, title, width, height, role, prompt)


async def generate_ai_image_async(
    prompt: str,
    style: str = "scientific",
    title: str = "",
    width: int = 1024,
    height: int = 768,
    role: Optional[str] = None,
) -> Dict[str, Any]:
    """Asynchronous wrapper for generate_ai_image."""
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, generate_ai_image, prompt, style, title, width, height, role)
