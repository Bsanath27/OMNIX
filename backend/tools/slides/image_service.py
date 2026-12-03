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
from PIL import Image, ImageDraw, ImageOps

from backend.core.config import settings
from backend.tools.slides.slot_geometry import classify_orientation, snap_flux_dimensions

logger = logging.getLogger(__name__)

_mlx_lock = threading.Lock()
_a40_flux_lock = threading.Lock()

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
    "scientific": "clean educational scientific diagram of {query}, strictly zero text, zero letters, zero labels, zero numbers, no watermark, {backdrop}, crisp technical illustration, {framing}",
    "no_text": "cinematic 3D educational visual of {query}, pure visual illustration, strictly no text, no labels, no letters, no words, no numbers, no annotations, no captions, no watermark, studio lighting, {backdrop}, {framing}",
    "3d_concept": "modern 3D educational concept render of {query}, studio lighting, {backdrop}, crisp physical forms, {framing}",
    "vector_art": "flat minimalist infographic vector illustration of {query}, geometric shapes, clean lines, {backdrop}, {framing}",
    "photorealistic": "authentic high-resolution scientific photograph of {query}, macro photography, laboratory specimen or natural environment, sharp focus, {framing}",
}

ROLE_PROMPTS = {
    "hero": "focal educational 3D visual of {query}, volumetric studio lighting, high contrast, crisp scientific details, {backdrop}, {framing}, strictly no text",
    "subsection": "detailed pedagogical cross-section illustration explaining the mechanism and structure of {query}, clear cutaway breakdown, {backdrop}, {framing}, strictly no text",
    "background": "subtle atmospheric ambient backdrop representing {query}, soft scientific bokeh, low contrast textured depth for readable text overlay, {backdrop}, {framing}, strictly no text",
    "tertiary": "isolated compact 3D scientific diagram of {query}, high contrast, laboratory precision, {backdrop}, {framing}, strictly no text",
    "filler": "abstract scientific geometric motif representing {query}, sleek vector curves, particle nodes, minimalist aesthetic, {backdrop}, {framing}, strictly no text",
    "diagram_schematic": "precise technical schematic illustration of {query}, clean isometric vector styling, high contrast, {backdrop}, {framing}, strictly no text or letters",
    "comparison_split": "side-by-side comparative scientific illustration contrasting {query}, clear dual visual states, high clarity, clean lighting, {backdrop}, {framing}, strictly no text",
    "worked_example": "authentic real-world educational photograph and experimental laboratory demonstration of {query}, sharp focus, natural classroom context, {framing}",
    "timeline_milestone": "historical scientific illustration depicting the discovery and evolution of {query}, editorial lighting, {backdrop}, {framing}, strictly no text",
    "infographic_stat": "bold minimalist geometric visual motif representing {query}, clean modern composition, {backdrop}, {framing}, strictly no text",
    "portrait_quote": "distinguished academic portrait bust representing the foundational pioneer of {query}, studio rim lighting, classical scholar aesthetic, {backdrop}, {framing}, strictly no text",
}


def orientation_framing_cue(width: int, height: int) -> str:
    """Return composition framing instructions matching the target placeholder aspect ratio."""
    orient = classify_orientation(width, height)
    if orient == "portrait":
        return "vertical portrait composition, centered subject with generous outer margin safe for cover crop"
    if orient == "square":
        return "balanced 1:1 square composition, centered focal subject with clean breathing room"
    if orient == "wide_landscape":
        return "wide panoramic horizontal composition, balanced left-to-right visual flow"
    return "4:3 horizontal composition, centered focal subject"


def theme_backdrop_cue(theme_mode: Optional[str]) -> str:
    """Return backdrop tone matching light or dark slide themes."""
    if (theme_mode or "").strip().lower() == "light":
        return "clean soft off-white light studio background"
    return "clean dark slate background"


def get_role_prompt(
    query: str,
    role: str,
    width: int = 1024,
    height: int = 768,
    theme_mode: Optional[str] = None,
) -> str:
    """Return tailored diffusion prompt for standard or arbitrary placeholder roles & slot dimensions."""
    clean_q = clean_search_query(query)
    role_key = (role or "hero").lower().strip()
    framing = orientation_framing_cue(width, height)
    backdrop = theme_backdrop_cue(theme_mode)
    if role_key in ROLE_PROMPTS:
        return ROLE_PROMPTS[role_key].format(query=clean_q, framing=framing, backdrop=backdrop)
    friendly_role = role_key.replace("_", " ").title()
    return (
        f"high-definition educational {friendly_role} visual of {clean_q}, "
        f"{backdrop}, crisp scientific clarity, professional lighting, {framing}, strictly no text"
    )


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
    """Try remote A40 FLUX.1-schnell (:9005) first when VRAM is available (serialized safely)."""
    policy = (settings.GPU_OFFLOAD_POLICY or "auto").strip().lower()
    flux_url = (settings.GPU_FLUX_ENDPOINT_URL or "").rstrip("/")
    if policy == "cloud_only" or not flux_url:
        return None
    flux_w, flux_h = snap_flux_dimensions(width, height)
    min_vram = int(settings.GPU_MIN_VRAM_FLUX_MB)
    with _a40_flux_lock:
        try:
            with httpx.Client(timeout=3.0) as probe:
                hr = probe.get(f"{flux_url}/health")
                if hr.status_code != 200:
                    return None
                hdata = hr.json()
                if not hdata.get("model_loaded") and int(hdata.get("gpu_free_mb", 0)) < min_vram:
                    logger.info(
                        f"[A40 FLUX] Insufficient free VRAM ({hdata.get('gpu_free_mb')} MB < {min_vram} MB); falling back."
                    )
                    return None

            with httpx.Client(timeout=120.0) as client:
                resp = client.post(
                    f"{flux_url}/txt2img",
                    data={
                        "prompt": prompt,
                        "width": str(flux_w),
                        "height": str(flux_h),
                        "steps": "4",
                        "seed": str(int(time.time()) % 100000),
                    },
                )
                if resp.status_code == 200 and len(resp.content) > 5000:
                    logger.info(f"[A40 FLUX] Generated slide visual ({len(resp.content)} bytes, {flux_w}x{flux_h})")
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
            orient = classify_orientation(width, height)
            fal_size = (
                "portrait_4_3" if orient == "portrait"
                else "square_hd" if orient == "square"
                else "landscape_16_9" if orient == "wide_landscape"
                else "landscape_4_3"
            )
            req_data = json.dumps({
                "prompt": clean_p,
                "image_size": fal_size,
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

    # Priority 4: Wikimedia Commons High-Resolution Educational Diagrams (before watermarked/rate-limited free endpoints)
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


def normalize_to_jpeg(
    image_bytes: bytes,
    target_width: int = 1024,
    target_height: int = 768,
    fit: str = "cover",
) -> bytes:
    """Resize/crop to exact target aspect ratio and convert to standard JPEG."""
    try:
        im = Image.open(BytesIO(image_bytes)).convert("RGB")
        if (fit or "cover").lower() == "contain":
            im.thumbnail((target_width, target_height), Image.Resampling.LANCZOS)
        else:
            im = ImageOps.fit(
                im,
                (target_width, target_height),
                method=Image.Resampling.LANCZOS,
                centering=(0.5, 0.5),
            )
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
    theme_mode: Optional[str] = None,
    fit: str = "cover",
) -> Dict[str, Any]:
    """Resolve an educational diagram/image via multi-tier caching resolver with slot-size & role awareness."""
    clean_q = clean_search_query(query)
    role_key = (role or "hero").lower().strip()
    t_mode = (theme_mode or "dark").strip().lower()
    fit_mode = (fit or "cover").strip().lower()
    flux_w, flux_h = snap_flux_dimensions(width, height)

    if prompt and len(prompt.strip()) > 10:
        ai_prompt = prompt.strip()
    else:
        ai_prompt = get_role_prompt(clean_q, role_key, width=flux_w, height=flux_h, theme_mode=t_mode)

    prompt_sig = hashlib.md5(ai_prompt.encode("utf-8")).hexdigest()[:8]
    cache_key = hashlib.md5(
        f"{role_key}_{t_mode}_{fit_mode}_{clean_q}_{flux_w}_{flux_h}_{prompt_sig}".encode("utf-8")
    ).hexdigest()
    cache_file = CACHE_DIR / f"{cache_key}.jpg"

    if cache_file.exists() and cache_file.stat().st_size > 3000:
        return {
            "url": f"/static/images/{cache_key}.jpg",
            "file_path": str(cache_file),
            "source": "cache",
            "cache_key": cache_key,
            "query": query,
            "role": role_key,
            "width": flux_w,
            "height": flux_h,
            "theme_mode": t_mode,
            "prompt": ai_prompt,
        }

    raw: Optional[bytes] = None
    source = "ai_diffusion"

    raw = fetch_from_ai_diffusion(ai_prompt, width=flux_w, height=flux_h)
    if raw:
        source = "ai_diffusion"

    if not raw:
        raw = create_procedural_schematic(title or clean_q, clean_q, flux_w, flux_h)
        source = "procedural"

    jpeg_bytes = normalize_to_jpeg(raw, flux_w, flux_h, fit=fit_mode)
    with open(cache_file, "wb") as f:
        f.write(jpeg_bytes)

    return {
        "url": f"/static/images/{cache_key}.jpg",
        "file_path": str(cache_file),
        "source": source,
        "cache_key": cache_key,
        "query": query,
        "role": role_key,
        "width": flux_w,
        "height": flux_h,
        "theme_mode": t_mode,
        "prompt": ai_prompt,
    }


def generate_ai_image(
    prompt: str,
    style: str = "scientific",
    title: str = "",
    width: int = 1024,
    height: int = 768,
    role: Optional[str] = None,
    theme_mode: Optional[str] = None,
    fit: str = "cover",
) -> Dict[str, Any]:
    """Generate a custom, targeted AI visual based on user-chosen style/role and placeholder dimensions."""
    clean_p = prompt.strip()
    t_mode = (theme_mode or "dark").strip().lower()
    fit_mode = (fit or "cover").strip().lower()
    flux_w, flux_h = snap_flux_dimensions(width, height)

    if role:
        full_prompt = get_role_prompt(clean_p, role, width=flux_w, height=flux_h, theme_mode=t_mode)
    else:
        template = STYLE_PROMPTS.get(style, STYLE_PROMPTS["scientific"])
        full_prompt = template.format(
            query=clean_p,
            framing=orientation_framing_cue(flux_w, flux_h),
            backdrop=theme_backdrop_cue(t_mode),
        )

    prompt_sig = hashlib.md5(full_prompt.encode("utf-8")).hexdigest()[:8]
    cache_key = hashlib.md5(
        f"ai_{style}_{role}_{t_mode}_{fit_mode}_{clean_p}_{flux_w}_{flux_h}_{prompt_sig}".encode("utf-8")
    ).hexdigest()
    cache_file = CACHE_DIR / f"{cache_key}.jpg"

    raw = fetch_from_ai_diffusion(full_prompt, width=flux_w, height=flux_h)
    source = "ai_diffusion"

    if not raw:
        raw = create_procedural_schematic(title or clean_p, clean_p, flux_w, flux_h)
        source = "procedural"

    jpeg_bytes = normalize_to_jpeg(raw, flux_w, flux_h, fit=fit_mode)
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
        "width": flux_w,
        "height": flux_h,
        "theme_mode": t_mode,
    }


async def resolve_image_async(
    query: str,
    title: str = "",
    width: int = 1024,
    height: int = 768,
    role: str = "hero",
    prompt: Optional[str] = None,
    theme_mode: Optional[str] = None,
    fit: str = "cover",
) -> Dict[str, Any]:
    """Asynchronous wrapper for resolve_image."""
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(
        None, resolve_image, query, title, width, height, role, prompt, theme_mode, fit
    )


async def generate_ai_image_async(
    prompt: str,
    style: str = "scientific",
    title: str = "",
    width: int = 1024,
    height: int = 768,
    role: Optional[str] = None,
    theme_mode: Optional[str] = None,
    fit: str = "cover",
) -> Dict[str, Any]:
    """Asynchronous wrapper for generate_ai_image."""
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(
        None, generate_ai_image, prompt, style, title, width, height, role, theme_mode, fit
    )
