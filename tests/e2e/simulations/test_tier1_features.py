"""Tier 1: Feature Coverage E2E Tests for OMNIX STEM Simulations (F1-F10).

Minimum target: >= 50 distinct collected tests (>= 5 happy-path tests per feature F1-F10).
"""

import importlib
import json
from pathlib import Path
import re
import subprocess
from typing import Any, Callable, Dict, List

import pytest

from tests.e2e.simulations.conftest import (
    FRONTEND_DIR,
    PROJECT_ROOT,
    extract_html_asset_refs,
    fetch_catalog,
    find_external_cdn_links,
    find_sim_id,
    read_zip_from_response,
    reloaded_app_client_for_sims,
    resolve_relative_zip_member,
)


# ===========================================================================
# F1: Vendored MIT Simulation Assets & Static Infra (6 tests)
# ===========================================================================


def test_f1_macedonia_index_served_not_spa_fallback(sim_client: Any) -> None:
    resp = sim_client.get("/sims/macedonia/index.en.html")
    assert resp.status_code == 200
    body = resp.text
    assert "MACEDONIA" in body or "Interactive science simulations" in body
    assert '<div id="root">' not in body


def test_f1_macedonia_sim_entry_thumbnail_and_kit_served(sim_client: Any) -> None:
    entry = sim_client.get("/sims/macedonia/quimica-general/acido-base-titulacion/index.en.html")
    assert entry.status_code == 200
    assert "Titration" in entry.text or "Acid" in entry.text
    assert '<div id="root">' not in entry.text

    thumb = sim_client.get("/sims/macedonia/quimica-general/acido-base-titulacion/miniatura.webp")
    assert thumb.status_code == 200
    assert len(thumb.content) > 500
    assert thumb.content[:4] == b"RIFF"

    kit_js = sim_client.get("/sims/macedonia/kit/simkit.en.js")
    assert kit_js.status_code == 200
    assert len(kit_js.text) > 100


def test_f1_learn_math_entry_and_assets_served(sim_client: Any) -> None:
    index_resp = sim_client.get("/sims/learn-math/index.html")
    assert index_resp.status_code == 200
    assert "Learn Math" in index_resp.text
    assert '<div id="root">' not in index_resp.text

    courses_js = sim_client.get("/sims/learn-math/courses/index.js")
    assert courses_js.status_code == 200
    assert "COURSES" in courses_js.text and "calculus" in courses_js.text

    app_js = sim_client.get("/sims/learn-math/src/app.js")
    assert app_js.status_code == 200
    assert len(app_js.text) > 100

    katex_css = sim_client.get("/sims/learn-math/assets/vendor/katex/katex.min.css")
    assert katex_css.status_code == 200
    assert ".katex" in katex_css.text


def test_f1_vendored_mit_licenses_present_and_served(sim_client: Any) -> None:
    for src in ("macedonia", "learn-math"):
        resp = sim_client.get(f"/sims/{src}/LICENSE")
        assert resp.status_code == 200
        assert "MIT License" in resp.text


def test_f1_doctor_reports_simulations_ok(sim_client: Any) -> None:
    resp = sim_client.get("/api/doctor")
    assert resp.status_code == 200
    data = resp.json()
    sims_comp = data["components"]["simulations"]
    assert sims_comp["status"] == "ok"
    assert "macedonia" in sims_comp.get("sources", []) or "macedonia" in sims_comp["message"].lower()
    assert "learn-math" in sims_comp.get("sources", []) or "learn-math" in sims_comp["message"].lower()


def test_f1_settings_exposes_sims_paths_under_root_and_allows_override(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.core.config import settings

    assert isinstance(settings.SIMS_DIR, Path)
    assert isinstance(settings.SIMS_CATALOG_PATH, Path)
    assert settings.ROOT_DIR in settings.SIMS_DIR.parents
    assert settings.ROOT_DIR in settings.SIMS_CATALOG_PATH.parents

    custom_sims = tmp_path / "alt_sims"
    custom_cat = tmp_path / "alt_catalog.json"
    monkeypatch.setattr(settings, "SIMS_DIR", custom_sims)
    monkeypatch.setattr(settings, "SIMS_CATALOG_PATH", custom_cat)
    assert settings.SIMS_DIR == custom_sims
    assert settings.SIMS_CATALOG_PATH == custom_cat


# ===========================================================================
# F2: Unified Pluggable Catalog & Validator (6 tests)
# ===========================================================================


def test_f2_catalog_endpoint_returns_123_plus_valid_entries(sim_client: Any) -> None:
    data = fetch_catalog(sim_client)
    assert data["version"]
    assert data["total"] >= 123
    assert len(data["simulations"]) == data["total"]

    ids = [entry["id"] for entry in data["simulations"]]
    assert len(ids) == len(set(ids)), "Catalog entry IDs must be strictly unique"

    required_keys = {
        "id",
        "source",
        "title",
        "subject",
        "topics",
        "grade_levels",
        "entry_point",
        "thumbnail",
        "has_teacher_guide",
        "has_quiz",
        "languages",
        "tech",
        "license",
    }
    valid_subjects = {"physics", "chemistry", "biology", "earth", "mathematics"}
    for entry in data["simulations"]:
        assert required_keys.issubset(entry.keys())
        assert ":" in entry["id"] and entry["id"].startswith(f"{entry['source']}:")
        assert entry["subject"] in valid_subjects
        assert isinstance(entry["topics"], list) and len(entry["topics"]) > 0
        assert entry["license"]


def test_f2_catalog_filter_by_subject_chemistry(sim_client: Any) -> None:
    data = fetch_catalog(sim_client, subject="chemistry")
    assert data["total"] >= 50
    assert all(item["subject"] == "chemistry" for item in data["simulations"])


def test_f2_catalog_filter_by_source_learn_math(sim_client: Any) -> None:
    data = fetch_catalog(sim_client, source="learn-math")
    assert data["total"] == 8
    for item in data["simulations"]:
        assert item["source"] == "learn-math"
        assert item["subject"] == "mathematics"
        assert item["entry_point"].startswith("index.html#")


def test_f2_catalog_filter_by_search_query_q(sim_client: Any) -> None:
    data = fetch_catalog(sim_client, q="titration")
    assert data["total"] >= 1
    assert any("acido-base-titulacion" in item["entry_point"] for item in data["simulations"])


def test_f2_catalog_combined_filters_intersect(sim_client: Any) -> None:
    data = fetch_catalog(sim_client, subject="physics", source="macedonia", q="kinematics")
    assert data["total"] >= 1
    for item in data["simulations"]:
        assert item["subject"] == "physics"
        assert item["source"] == "macedonia"


def test_f2_catalog_generator_deterministic_and_synced_with_disk() -> None:
    from backend.core.config import settings

    script_path = PROJECT_ROOT / "scripts" / "build_simulations_catalog.py"
    assert script_path.is_file(), "scripts/build_simulations_catalog.py must exist"

    run1 = subprocess.run(
        ["python3", str(script_path)],
        capture_output=True,
        text=True,
        timeout=60,
        cwd=str(PROJECT_ROOT),
    )
    assert run1.returncode == 0, f"Generator run 1 failed: {run1.stderr}"
    snap1 = Path(settings.SIMS_CATALOG_PATH).read_text(encoding="utf-8")

    run2 = subprocess.run(
        ["python3", str(script_path)],
        capture_output=True,
        text=True,
        timeout=60,
        cwd=str(PROJECT_ROOT),
    )
    assert run2.returncode == 0, f"Generator run 2 failed: {run2.stderr}"
    snap2 = Path(settings.SIMS_CATALOG_PATH).read_text(encoding="utf-8")

    assert snap1 == snap2, "Catalog generator output must be deterministic across runs"

    public_copy = Path(settings.SIMS_DIR) / "catalog.json"
    assert public_copy.is_file()
    assert json.loads(public_copy.read_text(encoding="utf-8")) == json.loads(snap2)

    parsed = json.loads(snap2)
    for entry in parsed["simulations"]:
        disk_entry = Path(settings.SIMS_DIR) / entry["source"] / entry["entry_point"].split("#", 1)[0]
        assert disk_entry.is_file(), f"Missing entry_point on disk: {disk_entry}"
        if entry.get("thumbnail"):
            disk_thumb = Path(settings.SIMS_DIR) / entry["source"] / entry["thumbnail"]
            assert disk_thumb.is_file(), f"Missing thumbnail on disk: {disk_thumb}"


# ===========================================================================
# F3: Deterministic Zero-LLM SimulationTool Matcher (6 tests)
# ===========================================================================


def test_f3_simulations_tool_registered_with_schema(sim_client: Any) -> None:
    resp = sim_client.get("/api/tools")
    assert resp.status_code == 200
    tools = resp.json()
    sim_tool = next((t for t in tools if t["name"] == "simulations"), None)
    assert sim_tool is not None, "SimulationTool must be registered as 'simulations'"
    schema_props = sim_tool.get("schema", sim_tool.get("brief_schema", {})).get("properties", {})
    for field in ("topic", "subject", "grade_level", "max_results", "selected_ids"):
        assert field in schema_props, f"Missing '{field}' in simulations tool schema"


def test_f3_matcher_chemistry_titration_offline(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    proj = sim_project(
        name="Grade 11 Chemistry",
        outline={
            "title": "Acid-Base Titration",
            "subject": "Chemistry",
            "grade_level": "Grade 11",
            "summary": "Neutralization, pH indicators, equivalence point, and titration curves.",
            "learning_objectives": ["Determine equivalence point during acid-base titration"],
            "concepts": [{"concept": "Acid-Base Titration", "explanation": "Volumetric pH analysis."}],
            "vocabulary": [{"term": "Titration", "definition": "Quantitative neutralization."}],
        },
    )
    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={proj['project_id']}",
        json={"topic": "Acid-Base Titration", "subject": "Chemistry", "grade_level": "Grade 11"},
    )
    assert resp.status_code == 200, resp.text
    art = resp.json()
    assert art["tool_name"] == "simulations"
    assert art["status"] == "needs_review"
    assert art["cost_estimate_usd"] == 0.0
    assert art["source_data"]["matcher_mode"] == "deterministic_keyword"
    sims = art["source_data"]["simulations"]
    assert len(sims) >= 1
    assert any("acido-base-titulacion" in s["entry_point"] for s in sims)
    assert any("acido-base-titulacion" in f for f in art["files"])


def test_f3_matcher_physics_kinematics_offline(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    proj = sim_project(name="Physics Kinematics")
    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={proj['project_id']}",
        json={"topic": "Kinematics velocity acceleration motion", "subject": "Physics"},
    )
    assert resp.status_code == 200, resp.text
    art = resp.json()
    sims = art["source_data"]["simulations"]
    assert len(sims) >= 1
    assert any(s["subject"] == "physics" for s in sims)
    assert any("/sims/macedonia/fisica/" in f for f in art["files"])


def test_f3_matcher_biology_cell_dna_offline(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    proj = sim_project(name="Cell Biology")
    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={proj['project_id']}",
        json={"topic": "Animal cell organelles and DNA replication", "subject": "Biology"},
    )
    assert resp.status_code == 200, resp.text
    art = resp.json()
    sims = art["source_data"]["simulations"]
    assert len(sims) >= 1
    assert any(s["subject"] == "biology" for s in sims)


def test_f3_matcher_mathematics_calculus_hash_url(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    proj = sim_project(name="Calculus I")
    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={proj['project_id']}",
        json={"topic": "Calculus derivatives and integrals", "subject": "Mathematics"},
    )
    assert resp.status_code == 200, resp.text
    art = resp.json()
    sims = art["source_data"]["simulations"]
    assert any(s["source"] == "learn-math" and "calculus" in s["entry_point"] for s in sims)
    assert any("/sims/learn-math/index.html#calculus" in f for f in art["files"])


def test_f3_matcher_selected_ids_override_and_manifest_persisted(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    calc_id = find_sim_id(sim_client, source="learn-math", entry_substr="#linear-algebra")
    kin_id = find_sim_id(sim_client, source="macedonia", entry_substr="fisica/cinematica")
    proj = sim_project(name="Manual Selection")
    pid = proj["project_id"]

    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={pid}",
        json={"topic": "Custom Selection", "selected_ids": [calc_id, kin_id]},
    )
    assert resp.status_code == 200, resp.text
    art = resp.json()
    returned_ids = [s["id"] for s in art["source_data"]["simulations"]]
    assert returned_ids == [calc_id, kin_id]

    proj_resp = sim_client.get(f"/api/projects/{pid}")
    assert proj_resp.status_code == 200
    persisted = proj_resp.json()["artifacts"][art["id"]]
    assert [s["id"] for s in persisted["source_data"]["simulations"]] == [calc_id, kin_id]


# ===========================================================================
# F4: Prompt Routing & Chapter Persistence APIs (5 tests)
# ===========================================================================


def test_f4_route_prompt_simulation_keywords(sim_client: Any, offline_llm_mode: None) -> None:
    resp = sim_client.post(
        "/api/tools/route",
        json={"prompt": "Create an interactive simulation on acid-base titration", "preferred_capability": "all"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["capability"] == "simulations"
    assert data["topic"]


def test_f4_route_preferred_capability_simulations_lock(sim_client: Any, offline_llm_mode: None) -> None:
    resp = sim_client.post(
        "/api/tools/route",
        json={"prompt": "Explain cellular respiration", "preferred_capability": "simulations"},
    )
    assert resp.status_code == 200
    assert resp.json()["capability"] == "simulations"


def test_f4_route_simulate_vs_video_collision_resolved(sim_client: Any, offline_llm_mode: None) -> None:
    sim_resp = sim_client.post(
        "/api/tools/route",
        json={"prompt": "Simulate acid-base titration", "preferred_capability": "all"},
    )
    assert sim_resp.status_code == 200
    assert sim_resp.json()["capability"] == "simulations"

    vid_resp = sim_client.post(
        "/api/tools/route",
        json={"prompt": "Create a manim animation video on kinematics", "preferred_capability": "all"},
    )
    assert vid_resp.status_code == 200
    assert vid_resp.json()["capability"] == "video"


def test_f4_put_project_simulations_attaches_and_persists(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    titration_id = find_sim_id(sim_client, source="macedonia", entry_substr="acido-base-titulacion")
    calculus_id = find_sim_id(sim_client, source="learn-math", entry_substr="#calculus")
    proj = sim_project(name="Persist Attach")
    pid = proj["project_id"]

    put_resp = sim_client.put(
        f"/api/projects/{pid}/simulations",
        json={"simulation_ids": [titration_id, calculus_id]},
    )
    assert put_resp.status_code == 200, put_resp.text
    art = put_resp.json()
    assert art["tool_name"] == "simulations"
    assert [s["id"] for s in art["source_data"]["simulations"]] == [titration_id, calculus_id]
    assert len(art["files"]) == 2

    manifest = sim_client.get(f"/api/projects/{pid}").json()
    assert art["id"] in manifest["artifacts"]


def test_f4_put_project_simulations_reorders_and_removes(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    titration_id = find_sim_id(sim_client, source="macedonia", entry_substr="acido-base-titulacion")
    calculus_id = find_sim_id(sim_client, source="learn-math", entry_substr="#calculus")
    proj = sim_project(name="Reorder Remove")
    pid = proj["project_id"]

    first = sim_client.put(
        f"/api/projects/{pid}/simulations",
        json={"simulation_ids": [titration_id, calculus_id]},
    ).json()
    art_id = first["id"]

    second_resp = sim_client.put(
        f"/api/projects/{pid}/simulations",
        json={"artifact_id": art_id, "simulation_ids": [calculus_id]},
    )
    assert second_resp.status_code == 200
    updated = second_resp.json()
    assert updated["id"] == art_id
    assert [s["id"] for s in updated["source_data"]["simulations"]] == [calculus_id]
    assert updated["files"] == ["/sims/learn-math/index.html#calculus"]


# ===========================================================================
# F5: Frontend API Contract & ArtifactCard Grid (5 tests)
# ===========================================================================


def test_f5_frontend_production_build_succeeds(frontend_build_result: Dict[str, Any]) -> None:
    assert frontend_build_result["returncode"] == 0, (
        f"npm run build failed:\nSTDOUT:\n{frontend_build_result['stdout']}\nSTDERR:\n{frontend_build_result['stderr']}"
    )
    assert (frontend_build_result["dist_dir"] / "index.html").is_file()
    js_files = list(frontend_build_result["assets_dir"].glob("*.js"))
    assert len(js_files) >= 1


def test_f5_frontend_dist_contains_vendored_sims_and_catalog(
    frontend_build_result: Dict[str, Any], sim_client: Any
) -> None:
    assert frontend_build_result["returncode"] == 0
    sims_dist = frontend_build_result["sims_dir"]
    assert (sims_dist / "macedonia" / "index.en.html").is_file()
    assert (sims_dist / "learn-math" / "index.html").is_file()
    assert (sims_dist / "catalog.json").is_file()

    cat_resp = sim_client.get("/sims/catalog.json")
    assert cat_resp.status_code == 200
    assert len(cat_resp.json()["simulations"]) >= 123


def test_f5_api_ts_exports_simulation_types_and_helpers(frontend_build_result: Dict[str, Any]) -> None:
    assert frontend_build_result["returncode"] == 0
    api_ts = (FRONTEND_DIR / "src" / "api.ts").read_text(encoding="utf-8")
    for symbol in (
        "SimulationEntry",
        "SimulationCatalogResponse",
        "SimulationArtifactData",
        "fetchSimulationsCatalog",
        "updateProjectSimulations",
    ):
        assert symbol in api_ts, f"Missing {symbol} in frontend/src/api.ts"
    assert "'simulations'" in api_ts or '"simulations"' in api_ts

    bundle_js = "\n".join(p.read_text(encoding="utf-8", errors="ignore") for p in frontend_build_result["assets_dir"].glob("*.js"))
    assert "/api/simulations/catalog" in bundle_js


def test_f5_artifact_card_handles_simulations_tool_and_thumbnails(frontend_build_result: Dict[str, Any]) -> None:
    assert frontend_build_result["returncode"] == 0
    card_tsx = (FRONTEND_DIR / "src" / "components" / "ArtifactCard.tsx").read_text(encoding="utf-8")
    assert "tool_name === 'simulations'" in card_tsx or 'tool_name === "simulations"' in card_tsx
    assert "onOpenSimulationStudio" in card_tsx
    assert "onBrowseSimulations" in card_tsx
    assert "/sims/" in card_tsx
    assert "Launch" in card_tsx
    assert "'grounding'" in card_tsx and "'raw'" in card_tsx


def test_f5_built_frontend_root_and_assets_serve_200(
    frontend_build_result: Dict[str, Any], isolated_projects_dir: Path
) -> None:
    assert frontend_build_result["returncode"] == 0
    from starlette.testclient import TestClient
    import backend.main

    has_assets_mount = any(getattr(r, "path", None) == "/assets" for r in backend.main.app.routes)
    if frontend_build_result.get("newly_created") or not has_assets_mount:
        importlib.reload(backend.main)

    with TestClient(backend.main.app) as client:
        root_resp = client.get("/")
        assert root_resp.status_code == 200
        assert '<div id="root">' in root_resp.text
        asset_matches = re.findall(r'''(?:src|href)=["'](/assets/[^"']+)["']''', root_resp.text)
        assert len(asset_matches) >= 1
        for asset_path in asset_matches:
            a_resp = client.get(asset_path)
            assert a_resp.status_code == 200, f"Built asset {asset_path} returned {a_resp.status_code}"


# ===========================================================================
# F6: SimulationStudioView Interactive Workspace (5 tests)
# ===========================================================================


def test_f6_studio_component_exists_and_compiles_in_bundle(frontend_build_result: Dict[str, Any]) -> None:
    assert frontend_build_result["returncode"] == 0
    studio_path = FRONTEND_DIR / "src" / "components" / "SimulationStudioView.tsx"
    assert studio_path.is_file()
    src = studio_path.read_text(encoding="utf-8")
    assert "SimulationStudioView" in src


def test_f6_studio_iframe_sandbox_and_sims_url_contract() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationStudioView.tsx").read_text(encoding="utf-8")
    assert "<iframe" in src
    assert "allow-scripts" in src and "allow-same-origin" in src and "allow-forms" in src
    assert 'allow="fullscreen"' in src or "allow='fullscreen'" in src
    assert "/sims/" in src and "entry_point" in src


def test_f6_studio_header_fullscreen_and_back_controls() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationStudioView.tsx").read_text(encoding="utf-8")
    assert "onBack" in src
    assert "onOpenLibrary" in src
    assert "Browse Library" in src
    assert "requestFullscreen" in src


def test_f6_studio_sidebar_switcher_and_project_remove_persistence() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationStudioView.tsx").read_text(encoding="utf-8")
    assert "updateProjectSimulations" in src
    assert "onArtifactUpdated" in src
    assert "Add from Library" in src


def test_f6_studio_metadata_bar_and_standalone_mode() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationStudioView.tsx").read_text(encoding="utf-8")
    assert "projectId?:" in src or "projectId? :" in src
    assert "has_teacher_guide" in src
    assert "grade_levels" in src
    assert "Open in New Tab" in src


# ===========================================================================
# F7: SimulationsLibraryModal Catalog Browser (5 tests)
# ===========================================================================


def test_f7_modal_component_exists_and_compiles_in_bundle(frontend_build_result: Dict[str, Any]) -> None:
    assert frontend_build_result["returncode"] == 0
    modal_path = FRONTEND_DIR / "src" / "components" / "SimulationsLibraryModal.tsx"
    assert modal_path.is_file()
    assert "SimulationsLibraryModal" in modal_path.read_text(encoding="utf-8")


def test_f7_modal_loads_catalog_and_realtime_search() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationsLibraryModal.tsx").read_text(encoding="utf-8")
    assert "fetchSimulationsCatalog" in src
    assert "title_es" in src
    assert "topics" in src


def test_f7_modal_subject_tabs_and_dynamic_source_filter() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationsLibraryModal.tsx").read_text(encoding="utf-8")
    for subj in ("Physics", "Chemistry", "Biology", "Earth", "Mathematics"):
        assert subj in src
    # Dynamic source list derived from catalog items (e.g. Set / map on .source)
    assert ".source" in src


def test_f7_modal_inline_preview_iframe() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationsLibraryModal.tsx").read_text(encoding="utf-8")
    assert "<iframe" in src
    assert "/sims/" in src


def test_f7_modal_attach_to_chapter_persists_or_runs_tool() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationsLibraryModal.tsx").read_text(encoding="utf-8")
    assert "Attach to Chapter" in src
    assert "updateProjectSimulations" in src or "runTool" in src or "/api/tools/simulations/run" in src
    assert "projectId" in src
    assert any(
        tok in src
        for tok in ("onAttached", "onArtifactUpdated", "onAttach", "updateProjectSimulations")
    )


# ===========================================================================
# F8: Dashboard & Tools Page Integration (5 tests)
# ===========================================================================


def test_f8_dashboard_extends_capability_and_nav_types(frontend_build_result: Dict[str, Any]) -> None:
    assert frontend_build_result["returncode"] == 0
    dash = (FRONTEND_DIR / "src" / "components" / "ChapterDashboard.tsx").read_text(encoding="utf-8")
    assert "'simulations'" in dash or '"simulations"' in dash
    assert "Simulations" in dash


def test_f8_dashboard_template_and_prompt_routing() -> None:
    dash = (FRONTEND_DIR / "src" / "components" / "ChapterDashboard.tsx").read_text(encoding="utf-8")
    assert "Interactive STEM Simulation" in dash
    assert "runTool" in dash


def test_f8_dashboard_deliverables_studio_and_library_modal_wiring() -> None:
    dash = (FRONTEND_DIR / "src" / "components" / "ChapterDashboard.tsx").read_text(encoding="utf-8")
    assert "SimulationStudioView" in dash
    assert "SimulationsLibraryModal" in dash
    assert "Browse Simulations" in dash


def test_f8_dashboard_export_offline_moodle_button_wired() -> None:
    api_ts = (FRONTEND_DIR / "src" / "api.ts").read_text(encoding="utf-8")
    dash = (FRONTEND_DIR / "src" / "components" / "ChapterDashboard.tsx").read_text(encoding="utf-8")
    assert "exportProjectBundle" in api_ts
    assert "export-bundle" in api_ts
    assert "exportProjectBundle" in dash
    assert "Moodle" in dash or "Export Offline" in dash


def test_f8_tools_page_includes_simulations_card(frontend_build_result: Dict[str, Any]) -> None:
    assert frontend_build_result["returncode"] == 0
    tools_page = (FRONTEND_DIR / "src" / "pages" / "ToolsPage.tsx").read_text(encoding="utf-8")
    assert "Interactive STEM Simulations" in tools_page
    assert "'simulations'" in tools_page or '"simulations"' in tools_page


# ===========================================================================
# F9: Selective Offline Classroom & Moodle .zip Bundler (5 tests)
# ===========================================================================


def test_f9_export_single_macedonia_titration_selective(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    titration_id = find_sim_id(sim_client, source="macedonia", entry_substr="acido-base-titulacion")
    proj = sim_project(name="Chemistry Titration Export")
    pid = proj["project_id"]

    put_resp = sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": [titration_id]})
    assert put_resp.status_code == 200

    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())
    assert "index.html" in names
    assert "simulations.html" in names
    assert "sims/macedonia/LICENSE" in names
    assert "sims/macedonia/quimica-general/acido-base-titulacion/index.en.html" in names
    assert any(n.startswith("sims/macedonia/kit/") for n in names)
    assert not any(n.startswith("sims/learn-math/") for n in names)
    assert not any("fisica/" in n for n in names)
    assert not any("biologia/" in n for n in names)


def test_f9_export_macedonia_atomlab_includes_shared_deps(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    atomlab_id = find_sim_id(sim_client, source="macedonia", entry_substr="quimica-general/atomlab")
    proj = sim_project(name="AtomLab Export")
    pid = proj["project_id"]

    assert sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": [atomlab_id]}).status_code == 200
    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())
    assert "sims/macedonia/quimica-general/atomlab/index.en.html" in names
    assert "sims/macedonia/quimica-general/shared/suite.css" in names
    assert "sims/macedonia/quimica-general/shared/palette.en.js" in names


def test_f9_export_single_learn_math_course_selective(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    calc_id = find_sim_id(sim_client, source="learn-math", entry_substr="#calculus")
    proj = sim_project(name="Calculus Export")
    pid = proj["project_id"]

    assert sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": [calc_id]}).status_code == 200
    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())
    assert "sims/learn-math/index.html" in names
    assert "sims/learn-math/LICENSE" in names
    assert "sims/learn-math/courses/index.js" in names
    assert any(n.startswith("sims/learn-math/courses/calculus/") for n in names)
    assert any(n.startswith("sims/learn-math/src/") for n in names)
    assert any(n.startswith("sims/learn-math/assets/") for n in names)
    for excluded_course in ("algebra", "trigonometry", "plane-geometry", "linear-algebra"):
        assert not any(n.startswith(f"sims/learn-math/courses/{excluded_course}/") for n in names)
    assert not any(n.startswith("sims/macedonia/") for n in names)


def test_f9_export_combined_deliverables_and_both_sources(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    titration_id = find_sim_id(sim_client, source="macedonia", entry_substr="acido-base-titulacion")
    calc_id = find_sim_id(sim_client, source="learn-math", entry_substr="#calculus")
    proj = sim_project(
        name="Combined Deliverables",
        outline={
            "title": "Stoichiometry & Rates",
            "subject": "Chemistry",
            "grade_level": "Grade 11",
            "summary": "Titration rates and calculus change.",
            "learning_objectives": ["Analyze titration curves"],
            "concepts": [{"concept": "Equivalence Point", "explanation": "Stoichiometric neutralization."}],
            "vocabulary": [{"term": "Molarity", "definition": "Moles of solute per liter."}],
        },
        passages={"P01-S01": "Titration determines unknown concentration via indicator endpoint."},
    )
    pid = proj["project_id"]

    q_resp = sim_client.post(
        f"/api/tools/quizzes/run?project_id={pid}",
        json={"topic": "Acid-Base Titration", "subject": "Chemistry", "num_questions": 3},
    )
    assert q_resp.status_code == 200
    assert sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": [titration_id, calc_id]}).status_code == 200

    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())
    assert "index.html" in names
    assert "simulations.html" in names
    assert "outline.json" in names
    assert "quizzes/quiz_player.html" in names
    assert "sims/macedonia/quimica-general/acido-base-titulacion/index.en.html" in names
    assert any(n.startswith("sims/learn-math/courses/calculus/") for n in names)


def test_f9_export_zero_cdn_and_relative_links_resolve_in_zip(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    titration_id = find_sim_id(sim_client, source="macedonia", entry_substr="acido-base-titulacion")
    calc_id = find_sim_id(sim_client, source="learn-math", entry_substr="#calculus")
    proj = sim_project(name="Link Integrity")
    pid = proj["project_id"]

    assert sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": [titration_id, calc_id]}).status_code == 200
    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())

    for page in ("index.html", "simulations.html"):
        html = zf.read(page).decode("utf-8")
        assert find_external_cdn_links(html) == [], f"External CDN found in {page}"
        for ref in extract_html_asset_refs(html):
            assert not ref.startswith("/"), f"Root-relative URL {ref!r} not Moodle-safe in {page}"
            resolved = resolve_relative_zip_member(page, ref, names)
            assert resolved is not None, f"Broken link {ref!r} in {page}"


# ===========================================================================
# F10: End-to-End QA, Pluggable 3rd-Lib Verification & Milestone Review (5 tests)
# ===========================================================================


def test_f10_pluggable_custom_demo_catalog_and_filter(
    sim_client: Any, isolated_sims_env: Dict[str, Any]
) -> None:
    data = fetch_catalog(sim_client, source="custom-demo")
    assert data["total"] == 2
    ids = {item["id"] for item in data["simulations"]}
    assert ids == {"custom-demo:pendulum-lab", "custom-demo:wave-tank"}


def test_f10_pluggable_custom_demo_matcher_matches_offline(
    sim_client: Any,
    sim_project: Callable[..., Dict[str, Any]],
    isolated_sims_env: Dict[str, Any],
    offline_llm_mode: None,
) -> None:
    proj = sim_project(name="Custom Demo Matcher")
    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={proj['project_id']}",
        json={"topic": "customdemo pendulum oscillation", "subject": "Physics"},
    )
    assert resp.status_code == 200
    art = resp.json()
    matched_ids = [s["id"] for s in art["source_data"]["simulations"]]
    assert "custom-demo:pendulum-lab" in matched_ids
    assert "/sims/custom-demo/pendulum-lab/index.html" in art["files"]


def test_f10_pluggable_custom_demo_static_serving(
    tmp_path: Path,
    isolated_projects_dir: Path,
    isolated_sims_env: Dict[str, Any],
) -> None:
    with reloaded_app_client_for_sims(
        tmp_path,
        isolated_sims_env["sims_dir"],
        isolated_sims_env["catalog_path"],
    ) as iso_client:
        html_resp = iso_client.get("/sims/custom-demo/pendulum-lab/index.html")
        assert html_resp.status_code == 200
        assert "Custom Demo Pendulum Lab" in html_resp.text

        lic_resp = iso_client.get("/sims/custom-demo/LICENSE")
        assert lic_resp.status_code == 200
        assert "MIT License" in lic_resp.text


def test_f10_pluggable_custom_demo_export_bundle_selective(
    sim_client: Any,
    sim_project: Callable[..., Dict[str, Any]],
    isolated_sims_env: Dict[str, Any],
) -> None:
    proj = sim_project(name="Custom Demo Export")
    pid = proj["project_id"]

    put_resp = sim_client.put(
        f"/api/projects/{pid}/simulations",
        json={"simulation_ids": ["custom-demo:pendulum-lab"]},
    )
    assert put_resp.status_code == 200

    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())
    assert "sims/custom-demo/pendulum-lab/index.html" in names
    assert "sims/custom-demo/pendulum-lab/sim.js" in names
    assert "sims/custom-demo/LICENSE" in names
    assert not any(n.startswith("sims/custom-demo/wave-tank/") for n in names)
    sims_html = zf.read("simulations.html").decode("utf-8")
    assert "./sims/custom-demo/pendulum-lab/index.html" in sims_html


def test_f10_muontickets_repo_validation_clean() -> None:
    proc = subprocess.run(
        ["python3", "muontickets/mt.py", "validate"],
        capture_output=True,
        text=True,
        timeout=30,
        cwd=str(PROJECT_ROOT),
    )
    assert proc.returncode == 0, f"mt.py validate failed:\n{proc.stdout}\n{proc.stderr}"
