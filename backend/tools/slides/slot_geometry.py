"""Deterministic template image-slot geometry & aspect-ratio helpers for OMNIX slides.

Extracts exact placeholder dimensions, orientation, CSS fit mode, and light/dark
theme polarity from Presenton `template.json` packs and `SlideTool` PPTX archetypes,
then snaps pixel dimensions to A40 FLUX.1-schnell-compatible multiples of 16.
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from backend.core.config import settings

CATALOG_DIR = settings.ROOT_DIR / "backend" / "templates" / "catalog"

_CONTENT_IMAGE_NAME_RE = re.compile(
    r"hero_image|featured_image|primary_image|secondary_image|gallery_image|"
    r"mosaic_image|background_photo|background_image|image_slot|photo|"
    r"collage_image|primary_item_image|secondary_item_image|center_image|picture",
    re.IGNORECASE,
)


def classify_orientation(width: float, height: float) -> str:
    """Classify placeholder orientation from width/height aspect ratio."""
    w = max(float(width or 1.0), 1e-3)
    h = max(float(height or 1.0), 1e-3)
    ar = w / h
    if ar > 1.5:
        return "wide_landscape"
    if ar >= 1.15:
        return "landscape"
    if ar >= 0.85:
        return "square"
    return "portrait"


def snap_flux_dimensions(
    box_w: float,
    box_h: float,
    min_dim: int = 512,
    max_dim: int = 1024,
) -> Tuple[int, int]:
    """Scale arbitrary placeholder (w, h) to FLUX-safe [512, 1024] multiples of 16."""
    w = max(float(box_w or 1.0), 1e-3)
    h = max(float(box_h or 1.0), 1e-3)
    scale = max_dim / max(w, h)
    raw_w = w * scale
    raw_h = h * scale

    if min(raw_w, raw_h) < min_dim:
        if raw_w <= raw_h:
            raw_w = float(min_dim)
        else:
            raw_h = float(min_dim)

    def _snap16(val: float) -> int:
        rounded = int(round(val / 16.0) * 16)
        return max(min_dim, min(max_dim, rounded))

    return _snap16(raw_w), _snap16(raw_h)


def _hex_luminance(hex_color: Optional[str]) -> Optional[float]:
    if not hex_color or not isinstance(hex_color, str):
        return None
    cleaned = hex_color.strip().lstrip("#")
    if len(cleaned) == 3:
        cleaned = "".join(ch * 2 for ch in cleaned)
    if len(cleaned) != 6:
        return None
    try:
        r = int(cleaned[0:2], 16) / 255.0
        g = int(cleaned[2:4], 16) / 255.0
        b = int(cleaned[4:6], 16) / 255.0
    except ValueError:
        return None
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def detect_theme_mode_from_colors(colors: Optional[Dict[str, Any]]) -> str:
    """Infer 'dark' or 'light' theme mode from template background hex color."""
    if not isinstance(colors, dict):
        return "dark"
    for key in ("background", "bg", "surface", "canvas"):
        lum = _hex_luminance(colors.get(key))
        if lum is not None:
            return "light" if lum >= 0.48 else "dark"
    return "dark"


def _is_content_image_node(node: Dict[str, Any]) -> bool:
    if (node.get("type") or "").lower() != "image":
        return False
    if node.get("decorative") or node.get("isIcon") or node.get("is_icon"):
        return False
    name = str(node.get("name") or "")
    data = node.get("data")
    current_data = data if isinstance(data, str) else str((data or {}).get("source") or "")
    if _CONTENT_IMAGE_NAME_RE.search(name):
        return True
    if "replaceable_template_image" in current_data:
        return True
    return bool(current_data and not current_data.lower().endswith(".svg"))


def _walk_layout_image_slots(layout: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Collect content image placeholders from a template layout in traversal order."""
    slots: List[Dict[str, Any]] = []

    def walk(node: Any) -> None:
        if not node:
            return
        if isinstance(node, list):
            for item in node:
                walk(item)
            return
        if not isinstance(node, dict):
            return

        if node.get("child"):
            walk(node["child"])
        if node.get("components"):
            walk(node["components"])
        if node.get("elements"):
            walk(node["elements"])
        if node.get("children"):
            walk(node["children"])

        if _is_content_image_node(node):
            sz = node.get("size") or {}
            w = float(sz.get("width") or node.get("width") or 1024.0)
            h = float(sz.get("height") or node.get("height") or 768.0)
            if w < 24 or h < 24:
                return
            flux_w, flux_h = snap_flux_dimensions(w, h)
            slots.append(
                {
                    "index": len(slots),
                    "slot_name": str(node.get("name") or f"image_slot_{len(slots) + 1}"),
                    "box_width": round(w, 2),
                    "box_height": round(h, 2),
                    "aspect_ratio": round(w / max(h, 1e-3), 3),
                    "orientation": classify_orientation(w, h),
                    "fit": str(node.get("fit") or "cover").lower(),
                    "flux_width": flux_w,
                    "flux_height": flux_h,
                }
            )

    walk(layout)
    return slots


def extract_layout_image_slots(
    template_id: str,
    layout_id: Optional[str] = None,
    catalog_dir: Optional[Path] = None,
) -> Dict[str, Any]:
    """Return image placeholder geometry & theme mode for a template layout (or all layouts)."""
    clean_id = (template_id or "").lower().strip()
    base_dir = catalog_dir if catalog_dir is not None else CATALOG_DIR
    tpl_path = base_dir / clean_id / "template.json"
    if not tpl_path.is_file():
        return {
            "template_id": clean_id,
            "layout_id": layout_id,
            "theme_mode": "dark",
            "slots": [],
        }

    data = json.loads(tpl_path.read_text(encoding="utf-8"))
    colors = (data.get("theme") or {}).get("colors") or {}
    theme_mode = detect_theme_mode_from_colors(colors)
    layouts = data.get("layouts", []) or []

    if layout_id:
        match = next((l for l in layouts if l.get("id") == layout_id), None)
        if match is None and layouts:
            match = layouts[0]
        slots = _walk_layout_image_slots(match) if match else []
        return {
            "template_id": clean_id,
            "layout_id": match.get("id") if match else layout_id,
            "theme_mode": theme_mode,
            "slots": slots,
        }

    per_layout = {}
    for lay in layouts:
        lid = lay.get("id")
        if lid:
            per_layout[lid] = _walk_layout_image_slots(lay)
    return {
        "template_id": clean_id,
        "theme_mode": theme_mode,
        "layouts": per_layout,
    }


def build_llm_slot_guidance(
    template_id: str,
    layout_id: Optional[str] = None,
    catalog_dir: Optional[Path] = None,
) -> str:
    """Format compact slot geometry constraints to inject into slide LLM prompts."""
    info = extract_layout_image_slots(template_id, layout_id=layout_id, catalog_dir=catalog_dir)
    theme_mode = info.get("theme_mode", "dark")
    slots = info.get("slots", [])
    if not slots:
        return (
            f"Slide theme mode: {theme_mode}. "
            "No dedicated content image placeholder in this layout."
        )

    lines = [
        f"Slide theme mode: {theme_mode} (match image backdrop tone accordingly).",
        "Image placeholders in this layout:",
    ]
    for s in slots:
        lines.append(
            f"- Slot {s['index'] + 1} ({s['slot_name']}): "
            f"{s['box_width']}x{s['box_height']} ({s['orientation']}, AR={s['aspect_ratio']}), "
            f"target_px={s['flux_width']}x{s['flux_height']}, fit={s['fit']}. "
            f"Keep subject centered inside margins with no text/labels."
        )
    return "\n".join(lines)


def resolve_archetype_slot_size(archetype: Optional[str], role: Optional[str] = None) -> Tuple[float, float, str]:
    """Return (box_width_in, box_height_in, fit) for SlideTool's 16:9 PPTX archetypes."""
    arch = (archetype or "").lower().strip()
    r = (role or "").lower().strip()
    if r == "background" or arch in ("hero_title", "hero_stat", "image_hero_full"):
        return 13.33, 7.5, "cover"
    if arch in ("hero_visual_split", "chart_data", "diagram_schematic", "worked_example"):
        return 4.53, 4.8, "cover"
    return 10.24, 5.76, "cover"
