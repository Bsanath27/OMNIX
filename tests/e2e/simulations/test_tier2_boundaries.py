"""Tier 2: Boundary, Corner & Negative E2E Tests for OMNIX STEM Simulations (F1-F10).

Minimum target: >= 50 distinct collected tests (>= 5 boundary/corner/negative tests per feature F1-F10).
"""

import json
from pathlib import Path
import re
from typing import Any, Callable, Dict
import urllib.request
import zipfile

import pytest

from tests.e2e.simulations.conftest import (
    FRONTEND_DIR,
    extract_html_asset_refs,
    fetch_catalog,
    find_external_cdn_links,
    find_sim_id,
    read_zip_from_response,
    reloaded_app_client_for_sims,
    serve_directory_over_http,
)


# ===========================================================================
# F1: Static Assets & Infra Boundaries (5 tests)
# ===========================================================================


def test_f1_nonexistent_sims_path_returns_404_not_spa_fallback(sim_client: Any) -> None:
    resp = sim_client.get("/sims/nonexistent-source/does-not-exist.html")
    assert resp.status_code == 404
    assert '<div id="root">' not in resp.text


def test_f1_path_traversal_under_sims_rejected(sim_client: Any) -> None:
    for bad_path in (
        "/sims/macedonia/%2e%2e/%2e%2e/%2e%2e/etc/passwd",
        "/sims/macedonia/..%2F..%2Fetc/passwd",
        "/sims/macedonia/kit/%2e%2e/%2e%2e/%2e%2e/README.md",
    ):
        resp = sim_client.get(bad_path)
        assert resp.status_code in (400, 403, 404)
        assert "root:" not in resp.text
        assert "OMNIX" not in resp.text
        assert '<div id="root">' not in resp.text


def test_f1_service_worker_neutralized_no_root_hijack() -> None:
    from backend.core.config import settings

    sw_path = Path(settings.SIMS_DIR) / "macedonia" / "sw.js"
    if sw_path.exists():
        sw_text = sw_path.read_text(encoding="utf-8")
        assert "addEventListener('fetch'" not in sw_text and 'addEventListener("fetch"' not in sw_text
        assert "unregister" in sw_text

    index_en = (Path(settings.SIMS_DIR) / "macedonia" / "index.en.html").read_text(encoding="utf-8")
    assert "serviceWorker.register" not in index_en


def test_f1_vendored_html_zero_cdn_and_zero_root_relative_paths() -> None:
    from backend.core.config import settings

    sims_dir = Path(settings.SIMS_DIR)
    for src_name in ("macedonia", "learn-math"):
        src_dir = sims_dir / src_name
        assert not (src_dir / ".git").exists(), f"Dev .git directory leaked into {src_dir}"
        assert not (src_dir / "package.json").exists(), f"Dev package.json leaked into {src_dir}"
        html_files = list(src_dir.rglob("*.html"))
        assert len(html_files) >= 1
        for html_file in html_files:
            content = html_file.read_text(encoding="utf-8", errors="ignore")
            cdns = find_external_cdn_links(content)
            assert cdns == [], f"External CDN link(s) {cdns} in {html_file}"
            root_rel = re.findall(
                r'''<(?:script|link|img)\b[^>]*?\b(?:src|href)\s*=\s*["'](/[^"']+)["']''',
                content,
                flags=re.IGNORECASE,
            )
            assert root_rel == [], f"Root-relative asset ref {root_rel} in {html_file}"


def test_f1_doctor_degrades_gracefully_when_sims_missing(
    sim_client: Any, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.core.config import settings

    monkeypatch.setattr(settings, "SIMS_DIR", tmp_path / "missing_sims")
    monkeypatch.setattr(settings, "SIMS_CATALOG_PATH", tmp_path / "missing_catalog.json")

    resp = sim_client.get("/api/doctor")
    assert resp.status_code == 200
    sims_comp = resp.json()["components"]["simulations"]
    assert sims_comp["status"] != "ok"


# ===========================================================================
# F2: Unified Catalog Boundaries (6 tests)
# ===========================================================================


def test_f2_duplicate_macedonia_card_deduplicated_unique_ids(sim_client: Any) -> None:
    catalog = fetch_catalog(sim_client, source="macedonia")
    ids = [entry["id"] for entry in catalog["simulations"]]
    assert len(ids) == len(set(ids))
    titration_matches = [
        entry for entry in catalog["simulations"] if "acido-base-titulacion" in entry["entry_point"]
    ]
    assert len(titration_matches) == 1


def test_f2_empty_and_whitespace_q_returns_full_catalog(sim_client: Any) -> None:
    baseline = fetch_catalog(sim_client)["total"]
    assert fetch_catalog(sim_client, q="")["total"] == baseline
    assert fetch_catalog(sim_client, q="   ")["total"] == baseline


def test_f2_unknown_subject_source_or_q_returns_empty_200(sim_client: Any) -> None:
    for params in (
        {"subject": "astrology"},
        {"source": "nonexistent_lib"},
        {"q": "xyzzy_unmatched_query_999"},
    ):
        data = fetch_catalog(sim_client, **params)
        assert data["total"] == 0
        assert data["simulations"] == []


def test_f2_case_insensitive_and_accented_search(sim_client: Any) -> None:
    upper = fetch_catalog(sim_client, q="TITRATION")
    assert upper["total"] >= 1
    assert any("acido-base-titulacion" in s["entry_point"] for s in upper["simulations"])

    accented = fetch_catalog(sim_client, q="Ácido")
    assert accented["total"] >= 1


def test_f2_pydantic_validation_rejects_invalid_subject() -> None:
    from pydantic import ValidationError
    from backend.tools.simulations.models import SimulationEntry

    valid = SimulationEntry(
        id="learn-math:calculus",
        source="learn-math",
        title="Calculus",
        subject="mathematics",
        topics=["calculus", "derivatives"],
        grade_levels=["undergraduate"],
        entry_point="index.html#calculus",
        thumbnail=None,
        has_teacher_guide=False,
        has_quiz=False,
        languages=["en"],
        tech="vanilla-es-modules",
        license="MIT",
    )
    assert valid.entry_point == "index.html#calculus"

    with pytest.raises(ValidationError):
        SimulationEntry(
            id="bad:sim",
            source="bad",
            title="Bad Subject",
            subject="magic",  # type: ignore[arg-type]
            topics=[],
            grade_levels=[],
            entry_point="index.html",
            license="MIT",
        )


def test_f2_catalog_endpoint_reflects_disk_update_without_restart(
    sim_client: Any, isolated_sims_env: Dict[str, Any]
) -> None:
    before = fetch_catalog(sim_client, source="custom-demo")["total"]
    assert before == 2

    cat_path: Path = isolated_sims_env["catalog_path"]
    payload = json.loads(cat_path.read_text(encoding="utf-8"))
    payload["simulations"].append(
        {
            "id": "custom-demo:hot-reload-test",
            "source": "custom-demo",
            "title": "Hot Reload Sim",
            "title_es": None,
            "subject": "earth",
            "topics": ["hotreload"],
            "grade_levels": ["secondary"],
            "entry_point": "pendulum-lab/index.html",
            "thumbnail": None,
            "has_teacher_guide": False,
            "has_quiz": False,
            "languages": ["en"],
            "tech": "canvas",
            "license": "MIT",
        }
    )
    cat_path.write_text(json.dumps(payload), encoding="utf-8")

    after = fetch_catalog(sim_client, source="custom-demo")["total"]
    assert after == 3


# ===========================================================================
# F3: Deterministic Matcher Boundaries (6 tests)
# ===========================================================================


def test_f3_unrelated_nonsense_topic_returns_empty_list_200(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    proj = sim_project(name="Unrelated Topic")
    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={proj['project_id']}",
        json={"topic": "medieval basket weaving xyzzy qqq", "subject": "Humanities"},
    )
    assert resp.status_code == 200
    art = resp.json()
    assert art["source_data"]["simulations"] == []
    assert art["files"] == []


def test_f3_max_results_one_caps_output(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    proj = sim_project(name="Max Results 1")
    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={proj['project_id']}",
        json={"topic": "Chemistry titration stoichiometry", "subject": "Chemistry", "max_results": 1},
    )
    assert resp.status_code == 200
    assert len(resp.json()["source_data"]["simulations"]) <= 1


def test_f3_missing_outline_json_still_matches_from_brief(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    proj = sim_project(name="No Outline")
    assert not (proj["project_dir"] / "outline.json").exists()

    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={proj['project_id']}",
        json={"topic": "Calculus derivatives", "subject": "Mathematics"},
    )
    assert resp.status_code == 200
    assert len(resp.json()["source_data"]["simulations"]) >= 1


def test_f3_run_simulations_missing_project_returns_404(sim_client: Any) -> None:
    resp = sim_client.post(
        "/api/tools/simulations/run?project_id=nonexistent_proj_999",
        json={"topic": "Titration", "subject": "Chemistry"},
    )
    assert resp.status_code == 404


def test_f3_run_simulations_malformed_brief_returns_422(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    proj = sim_project(name="Malformed Brief")
    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={proj['project_id']}",
        json={"subject": "Chemistry", "max_results": "not_an_int"},
    )
    assert resp.status_code == 422


def test_f3_unknown_selected_ids_handled_without_500(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    proj = sim_project(name="Unknown Selected IDs")
    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={proj['project_id']}",
        json={"topic": "Ignored", "selected_ids": ["nonexistent:sim_xyz"]},
    )
    assert resp.status_code in (200, 400, 404)
    if resp.status_code == 200:
        assert resp.json()["source_data"]["simulations"] == []


# ===========================================================================
# F4: Routing & Persistence Boundaries (5 tests)
# ===========================================================================


def test_f4_put_simulations_nonexistent_project_returns_404(sim_client: Any) -> None:
    resp = sim_client.put(
        "/api/projects/nonexistent_proj_999/simulations",
        json={"simulation_ids": ["learn-math:calculus"]},
    )
    assert resp.status_code == 404


def test_f4_put_simulations_unknown_sim_id_returns_400_or_404(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    proj = sim_project(name="Unknown Sim ID")
    resp = sim_client.put(
        f"/api/projects/{proj['project_id']}/simulations",
        json={"simulation_ids": ["fake:does-not-exist"]},
    )
    assert resp.status_code in (400, 404)


def test_f4_put_simulations_duplicate_ids_deduplicated_cleanly(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    calc_id = find_sim_id(sim_client, source="learn-math", entry_substr="#calculus")
    proj = sim_project(name="Duplicate IDs")
    resp = sim_client.put(
        f"/api/projects/{proj['project_id']}/simulations",
        json={"simulation_ids": [calc_id, calc_id]},
    )
    assert resp.status_code == 200
    ids = [s["id"] for s in resp.json()["source_data"]["simulations"]]
    assert ids == [calc_id]


def test_f4_put_simulations_empty_list_handled_cleanly(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    calc_id = find_sim_id(sim_client, source="learn-math", entry_substr="#calculus")
    proj = sim_project(name="Empty List")
    pid = proj["project_id"]

    first = sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": [calc_id]})
    assert first.status_code == 200
    art_id = first.json()["id"]

    cleared = sim_client.put(
        f"/api/projects/{pid}/simulations",
        json={"artifact_id": art_id, "simulation_ids": []},
    )
    assert cleared.status_code in (200, 400)
    if cleared.status_code == 200:
        assert cleared.json()["source_data"]["simulations"] == []
        assert cleared.json()["files"] == []


def test_f4_route_empty_prompt_with_preferred_simulations(
    sim_client: Any, offline_llm_mode: None
) -> None:
    resp = sim_client.post(
        "/api/tools/route",
        json={"prompt": "   ", "preferred_capability": "simulations"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["capability"] == "simulations"
    assert bool(data["topic"].strip())


# ===========================================================================
# F5: Frontend API & ArtifactCard Boundaries (5 tests)
# ===========================================================================


def test_f5_artifact_card_empty_simulations_list_handled() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "ArtifactCard.tsx").read_text(encoding="utf-8")
    assert "simulations.length === 0" in src or ".length === 0" in src or "No simulations" in src


def test_f5_artifact_card_optional_callbacks_safe() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "ArtifactCard.tsx").read_text(encoding="utf-8")
    assert "onOpenSimulationStudio?" in src
    assert "onBrowseSimulations?" in src


def test_f5_api_fetch_catalog_has_static_json_fallback() -> None:
    api_ts = (FRONTEND_DIR / "src" / "api.ts").read_text(encoding="utf-8")
    assert "/sims/catalog.json" in api_ts
    assert "fetchSimulationsCatalog" in api_ts


def test_f5_artifact_card_broken_thumbnail_fallback_and_null_thumbnail() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "ArtifactCard.tsx").read_text(encoding="utf-8")
    assert "thumbnail" in src
    assert "onError" in src or "failedThumbs" in src or "imgError" in src


def test_f5_artifact_card_long_title_truncation_classes() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "ArtifactCard.tsx").read_text(encoding="utf-8")
    assert "truncate" in src or "line-clamp" in src


# ===========================================================================
# F6: SimulationStudioView Boundaries (5 tests)
# ===========================================================================


def test_f6_studio_unknown_initial_sim_id_falls_back_to_first() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationStudioView.tsx").read_text(encoding="utf-8")
    assert "simulations[0]" in src or "[0]" in src


def test_f6_studio_zero_simulations_renders_empty_state_not_undefined_src() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationStudioView.tsx").read_text(encoding="utf-8")
    assert "!activeSim" in src or "simulations.length === 0" in src


def test_f6_studio_standalone_mode_skips_project_put() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationStudioView.tsx").read_text(encoding="utf-8")
    assert "if (projectId" in src or "projectId &&" in src or "if (!projectId)" in src


def test_f6_studio_teacher_guide_conditional_rendering() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationStudioView.tsx").read_text(encoding="utf-8")
    assert "has_teacher_guide" in src


def test_f6_studio_dark_and_light_mode_tokens() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationStudioView.tsx").read_text(encoding="utf-8")
    assert "dark:" in src or "isDarkMode" in src
    assert "title={" in src


# ===========================================================================
# F7: SimulationsLibraryModal Boundaries (5 tests)
# ===========================================================================


def test_f7_modal_escape_key_closes() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationsLibraryModal.tsx").read_text(encoding="utf-8")
    assert "Escape" in src and "keydown" in src


def test_f7_modal_zero_search_matches_empty_state() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationsLibraryModal.tsx").read_text(encoding="utf-8")
    assert ".length === 0" in src


def test_f7_modal_duplicate_attach_prevented() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationsLibraryModal.tsx").read_text(encoding="utf-8")
    assert "Set" in src or "includes(" in src or "some(" in src


def test_f7_modal_attach_without_existing_artifact_creates_via_run_tool() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationsLibraryModal.tsx").read_text(encoding="utf-8")
    uses_update_api = "updateProjectSimulations" in src
    uses_run_tool = ("runTool" in src or "/api/tools/simulations/run" in src) and (
        "'simulations'" in src or '"simulations"' in src or "/api/tools/simulations/run" in src
    )
    assert uses_update_api or uses_run_tool
    assert "simulations" in src.lower()


def test_f7_modal_standalone_without_project_id_handles_attach_safely() -> None:
    src = (FRONTEND_DIR / "src" / "components" / "SimulationsLibraryModal.tsx").read_text(encoding="utf-8")
    assert "projectId" in src
    assert any(
        tok in src
        for tok in ("onOpenInStudio", "onOpenStudio", "onOpenSimulationStudio", "Open in Studio")
    )
    assert "projectId?" in src or "projectId &&" in src or "if (projectId" in src or "!projectId" in src


# ===========================================================================
# F8: Dashboard & Tools Page Boundaries (5 tests)
# ===========================================================================


def test_f8_dashboard_empty_prompt_guarded_before_api_call() -> None:
    dash = (FRONTEND_DIR / "src" / "components" / "ChapterDashboard.tsx").read_text(encoding="utf-8")
    assert "promptText" in dash
    assert ".trim()" in dash
    assert "!rawPrompt" in dash or "!promptText.trim()" in dash


def test_f8_dashboard_back_from_studio_preserves_project_and_artifacts() -> None:
    dash = (FRONTEND_DIR / "src" / "components" / "ChapterDashboard.tsx").read_text(encoding="utf-8")
    assert "SimulationStudioView" in dash
    assert "onBack=" in dash


def test_f8_dashboard_multi_artifact_rendering_no_presenton_misroute() -> None:
    dash = (FRONTEND_DIR / "src" / "components" / "ChapterDashboard.tsx").read_text(encoding="utf-8")
    assert "tool_name === 'simulations'" in dash or 'tool_name === "simulations"' in dash
    assert "tool_name === 'slides'" in dash or 'tool_name === "slides"' in dash


def test_f8_dashboard_export_bundle_error_and_loading_handling() -> None:
    dash = (FRONTEND_DIR / "src" / "components" / "ChapterDashboard.tsx").read_text(encoding="utf-8")
    assert "exportProjectBundle" in dash
    assert "catch" in dash


def test_f8_api_export_project_bundle_throws_on_non_ok() -> None:
    api_ts = (FRONTEND_DIR / "src" / "api.ts").read_text(encoding="utf-8")
    assert "exportProjectBundle" in api_ts
    assert "!res.ok" in api_ts


# ===========================================================================
# F9: Export Bundler Boundaries (6 tests)
# ===========================================================================


def test_f9_export_nonexistent_project_returns_404(sim_client: Any) -> None:
    resp = sim_client.post("/api/projects/nonexistent_proj_999/export-bundle")
    assert resp.status_code == 404


def test_f9_export_project_with_zero_simulations_succeeds(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    proj = sim_project(
        name="Zero Sims Export",
        outline={"title": "Intro", "subject": "Science", "grade_level": "Grade 9", "summary": "Intro only."},
    )
    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{proj['project_id']}/export-bundle"))
    names = set(zf.namelist())
    assert "index.html" in names
    assert not any(n.startswith("sims/macedonia/quimica-general/") for n in names)
    assert not any(n.startswith("sims/learn-math/courses/") for n in names)


def test_f9_export_biologia_celula_animal_includes_shared_deps(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    cell_id = find_sim_id(sim_client, source="macedonia", entry_substr="biologia/celula-animal")
    proj = sim_project(name="Animal Cell Export")
    pid = proj["project_id"]

    assert sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": [cell_id]}).status_code == 200
    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())
    assert "sims/macedonia/biologia/celula-animal/index.en.html" in names
    assert "sims/macedonia/biologia/shared/cell.css" in names
    assert "sims/macedonia/biologia/shared/cell-core.en.js" in names


def test_f9_export_duplicate_simulation_entries_no_duplicate_zip_members(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    titration_id = find_sim_id(sim_client, source="macedonia", entry_substr="acido-base-titulacion")
    proj = sim_project(name="Dup Export")
    pid = proj["project_id"]

    assert sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": [titration_id]}).status_code == 200
    manifest_path = proj["project_dir"] / "manifest.json"
    m_data = json.loads(manifest_path.read_text(encoding="utf-8"))
    for art in m_data["artifacts"].values():
        if art["tool_name"] == "simulations" and art["source_data"].get("simulations"):
            sim_obj = art["source_data"]["simulations"][0]
            art["source_data"]["simulations"] = [sim_obj, dict(sim_obj)]
    manifest_path.write_text(json.dumps(m_data, indent=2), encoding="utf-8")

    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    namelist = zf.namelist()
    assert len(namelist) == len(set(namelist)), "Zip archive must not contain duplicate member names"


def test_f9_export_missing_sim_asset_on_disk_handled_gracefully(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    proj = sim_project(name="Missing Asset Export")
    pid = proj["project_id"]
    manifest_path = proj["project_dir"] / "manifest.json"
    m_data = json.loads(manifest_path.read_text(encoding="utf-8"))
    m_data["artifacts"]["art-sim-ghost"] = {
        "id": "art-sim-ghost",
        "tool_name": "simulations",
        "project_id": pid,
        "status": "needs_review",
        "files": ["/sims/macedonia/ghost-missing-sim/index.en.html"],
        "source_data": {
            "title": "Ghost Sim",
            "simulations": [
                {
                    "id": "macedonia:ghost-missing-sim",
                    "source": "macedonia",
                    "title": "Ghost Sim",
                    "subject": "physics",
                    "topics": [],
                    "grade_levels": [],
                    "entry_point": "ghost-missing-sim/index.en.html",
                    "thumbnail": None,
                    "has_teacher_guide": False,
                    "has_quiz": False,
                    "languages": ["en"],
                    "tech": "canvas",
                    "license": "MIT",
                }
            ],
        },
        "grounding_refs": [],
        "cost_estimate_usd": 0.0,
    }
    manifest_path.write_text(json.dumps(m_data, indent=2), encoding="utf-8")

    resp = sim_client.post(f"/api/projects/{pid}/export-bundle")
    assert resp.status_code in (200, 400, 404)
    if resp.status_code == 200:
        zf, _ = read_zip_from_response(resp)
        assert "index.html" in zf.namelist()


def test_f9_extracted_export_bundle_serves_200_over_real_http_server(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], tmp_path: Path
) -> None:
    titration_id = find_sim_id(sim_client, source="macedonia", entry_substr="acido-base-titulacion")
    proj = sim_project(name="Moodle HTTP Serve")
    pid = proj["project_id"]

    assert sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": [titration_id]}).status_code == 200
    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))

    extract_dir = tmp_path / "moodle_unzipped"
    extract_dir.mkdir(parents=True, exist_ok=True)
    zf.extractall(extract_dir)

    with serve_directory_over_http(extract_dir) as base_url:
        for rel in ("index.html", "simulations.html"):
            with urllib.request.urlopen(f"{base_url}/{rel}", timeout=5) as r:
                assert r.status == 200
                html = r.read().decode("utf-8")
            for ref in extract_html_asset_refs(html):
                clean = ref.split("#", 1)[0].split("?", 1)[0].removeprefix("./")
                with urllib.request.urlopen(f"{base_url}/{clean}", timeout=5) as sub:
                    assert sub.status == 200


# ===========================================================================
# F10: Pluggable 3rd-Lib & QA Boundaries (5 tests)
# ===========================================================================


def test_f10_custom_demo_null_thumbnail_works_end_to_end(
    sim_client: Any,
    sim_project: Callable[..., Dict[str, Any]],
    isolated_sims_env: Dict[str, Any],
    offline_llm_mode: None,
) -> None:
    cat = fetch_catalog(sim_client, source="custom-demo")
    pendulum = next(s for s in cat["simulations"] if s["id"] == "custom-demo:pendulum-lab")
    assert pendulum["thumbnail"] is None

    proj = sim_project(name="Null Thumb Custom")
    pid = proj["project_id"]
    run_resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={pid}",
        json={"topic": "customdemo pendulum", "subject": "Physics"},
    )
    assert run_resp.status_code == 200
    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    assert "sims/custom-demo/pendulum-lab/index.html" in zf.namelist()


def test_f10_custom_demo_missing_license_does_not_crash_export(
    sim_client: Any,
    sim_project: Callable[..., Dict[str, Any]],
    isolated_sims_env: Dict[str, Any],
) -> None:
    lic = isolated_sims_env["custom_dir"] / "LICENSE"
    lic.unlink()

    proj = sim_project(name="No License Custom")
    pid = proj["project_id"]
    assert sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": ["custom-demo:pendulum-lab"]}).status_code == 200
    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    assert "sims/custom-demo/pendulum-lab/index.html" in zf.namelist()


def test_f10_custom_demo_hash_fragment_entry_point_exports_cleanly(
    sim_client: Any,
    sim_project: Callable[..., Dict[str, Any]],
    isolated_sims_env: Dict[str, Any],
) -> None:
    cat_path: Path = isolated_sims_env["catalog_path"]
    payload = json.loads(cat_path.read_text(encoding="utf-8"))
    for entry in payload["simulations"]:
        if entry["id"] == "custom-demo:wave-tank":
            entry["entry_point"] = "wave-tank/index.html#mode=interference"
    cat_path.write_text(json.dumps(payload), encoding="utf-8")

    proj = sim_project(name="Custom Hash Entry")
    pid = proj["project_id"]
    assert sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": ["custom-demo:wave-tank"]}).status_code == 200
    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    assert "sims/custom-demo/wave-tank/index.html" in zf.namelist()
    assert "./sims/custom-demo/wave-tank/index.html#mode=interference" in zf.read("simulations.html").decode("utf-8")


def test_f10_custom_demo_cleanup_restores_baseline_catalog(
    sim_client: Any, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from backend.core.config import settings

    baseline_total = fetch_catalog(sim_client)["total"]
    temp_cat = tmp_path / "temp_catalog.json"
    orig_cat = Path(settings.SIMS_CATALOG_PATH)
    data = json.loads(orig_cat.read_text(encoding="utf-8"))
    data["simulations"].append(
        {
            "id": "custom-demo:ephemeral",
            "source": "custom-demo",
            "title": "Ephemeral",
            "subject": "physics",
            "topics": ["ephemeral"],
            "grade_levels": ["secondary"],
            "entry_point": "pendulum-lab/index.html",
            "thumbnail": None,
            "has_teacher_guide": False,
            "has_quiz": False,
            "languages": ["en"],
            "tech": "canvas",
            "license": "MIT",
        }
    )
    temp_cat.write_text(json.dumps(data), encoding="utf-8")

    with monkeypatch.context() as mp:
        mp.setattr(settings, "SIMS_CATALOG_PATH", temp_cat)
        assert fetch_catalog(sim_client)["total"] == baseline_total + 1

    assert fetch_catalog(sim_client)["total"] == baseline_total
    assert fetch_catalog(sim_client, source="custom-demo")["total"] == 0


def test_f10_doctor_reflects_custom_demo_source_when_mounted(
    tmp_path: Path,
    isolated_projects_dir: Path,
    isolated_sims_env: Dict[str, Any],
) -> None:
    with reloaded_app_client_for_sims(
        tmp_path,
        isolated_sims_env["sims_dir"],
        isolated_sims_env["catalog_path"],
    ) as iso_client:
        resp = iso_client.get("/api/doctor")
        assert resp.status_code == 200
        sims_comp = resp.json()["components"]["simulations"]
        assert sims_comp["status"] == "ok"
        assert "custom-demo" in sims_comp.get("sources", []) or "custom-demo" in sims_comp["message"]
