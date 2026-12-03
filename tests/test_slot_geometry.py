import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pptx import Presentation

from backend.main import app
from backend.services.gpu_router import clear_telemetry_cache, decide_route
from backend.services.template_renderer import render_template_layout_html
from backend.tools.slides.image_service import get_role_prompt, normalize_to_jpeg, resolve_image
from backend.tools.slides.slide_tool import SlideCard, SlideContent, build_presentation_file
from backend.tools.slides.slot_geometry import (
    build_llm_slot_guidance,
    classify_orientation,
    extract_layout_image_slots,
    snap_flux_dimensions,
)

client = TestClient(app)


def test_snap_flux_dimensions_and_orientation():
    # Portrait PPTX split box (4.53 x 4.80 in) -> ~960x1024
    w, h = snap_flux_dimensions(4.53, 4.80)
    assert 512 <= w <= 1024 and 512 <= h <= 1024
    assert w % 16 == 0 and h % 16 == 0
    assert w < h
    assert classify_orientation(w, h) == "square" or classify_orientation(4.53, 4.80) == "square"

    # Tall mosaic strip (198.48 x 496.27) -> clamped to 512x1024 portrait
    mw, mh = snap_flux_dimensions(198.48, 496.27)
    assert (mw, mh) == (512, 1024)
    assert classify_orientation(198.48, 496.27) == "portrait"

    # Square slot (108.95 x 108.9) -> 1024x1024
    sw, sh = snap_flux_dimensions(108.95, 108.9)
    assert (sw, sh) == (1024, 1024)
    assert classify_orientation(sw, sh) == "square"


def test_extract_layout_image_slots_and_endpoint():
    info = extract_layout_image_slots("civic", "left_copy_with_right_image_mosaic_9942")
    assert info["template_id"] == "civic"
    assert len(info["slots"]) >= 2
    for sl in info["slots"]:
        assert sl["flux_width"] % 16 == 0
        assert sl["flux_height"] % 16 == 0

    guidance = build_llm_slot_guidance("civic", "left_copy_with_right_image_mosaic_9942")
    assert "Image placeholders in this layout" in guidance
    assert "target_px=" in guidance

    resp = client.get(
        "/api/templates/catalog/civic/slots",
        params={"layout_id": "left_copy_with_right_image_mosaic_9942"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["layout_id"] == "left_copy_with_right_image_mosaic_9942"
    assert "llm_guidance" in data


def test_role_prompt_respects_orientation_and_light_theme():
    p_portrait_light = get_role_prompt(
        "chloroplast structure",
        role="diagram_schematic",
        width=512,
        height=1024,
        theme_mode="light",
    )
    assert "16:9" not in p_portrait_light
    assert "portrait" in p_portrait_light.lower()
    assert "light studio background" in p_portrait_light.lower()

    # Cover-normalize crops a wide 1600x900 image cleanly to 512x1024
    wide = Image.new("RGB", (1600, 900), color=(20, 80, 140))
    from io import BytesIO
    buf = BytesIO()
    wide.save(buf, format="PNG")
    cropped = normalize_to_jpeg(buf.getvalue(), target_width=512, target_height=1024, fit="cover")
    out_im = Image.open(BytesIO(cropped))
    assert out_im.size == (512, 1024)


def test_pptx_picture_has_zero_aspect_distortion(tmp_path: Path):
    # Create a wide 16:9 image on disk and embed into hero_visual_split (4.53x4.80in box)
    wide_img = tmp_path / "wide.png"
    Image.new("RGB", (1280, 720), color=(30, 120, 200)).save(wide_img)

    slide = SlideContent(
        slide_number=1,
        title="Wave Interference",
        subtitle="Optics",
        archetype="hero_visual_split",
        cards=[SlideCard(badge="Optics", title="Double Slit", body="Constructive fringes.")],
        image_url=str(wide_img),
    )
    out_pptx = tmp_path / "deck.pptx"
    build_presentation_file([slide], "col_blue", out_pptx)

    prs = Presentation(out_pptx)
    pics = [s for s in prs.slides[0].shapes if s.shape_type == 13]
    assert len(pics) == 1
    pic = pics[0]
    box_ar = pic.width.inches / pic.height.inches
    img_w, img_h = pic.image.size
    img_ar = img_w / img_h
    assert max(box_ar / img_ar, img_ar / box_ar) <= 1.03


def test_render_layout_html_hydrates_per_slot_images():
    slide_dict = {
        "title": "Mosaic Layout Test",
        "subtitle": "Physics",
        "cards": [{"title": "Card 1", "body": "Body 1"}],
        "bullets": ["Point 1"],
        "image_url": "/static/images/fallback.jpg",
        "slot_images": [
            "/static/images/slot_0.jpg",
            "/static/images/slot_1.jpg",
        ],
        "slide_number": 2,
    }
    html, lid = render_template_layout_html("civic", "left_copy_with_right_image_mosaic_9942", slide_dict)
    assert html is not None
    assert lid == "left_copy_with_right_image_mosaic_9942"
    assert "/static/images/slot_0.jpg" in html
    assert "/static/images/slot_1.jpg" in html


@pytest.mark.asyncio
async def test_gpu_router_supports_flux_workload(monkeypatch: pytest.MonkeyPatch):
    clear_telemetry_cache()

    async def fake_telemetry(force_refresh: bool = False):
        return {
            "tunnel_online": True,
            "gpus": [{"index": 1, "vram_free_mb": 30000, "utilization_pct": 12}],
            "processes": [],
            "workers": {"flux_2d": {"status": "online", "model_loaded": True}},
        }

    monkeypatch.setattr("backend.services.gpu_router.get_gpu_telemetry", fake_telemetry)
    decision = await decide_route(workload="flux")
    assert decision.target == "gpu"
    assert decision.workload == "flux"
    assert "9005" in decision.endpoint
