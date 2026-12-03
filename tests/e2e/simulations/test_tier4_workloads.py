"""Tier 4: Realistic Classroom, Moodle & Pluggable Workload E2E Tests (F1-F10).

Minimum target: >= 5 full end-to-end workloads.
"""

import importlib.util
import json
from pathlib import Path
from typing import Any, Callable, Dict
import urllib.request

import pytest

from tests.e2e.simulations.conftest import (
    extract_html_asset_refs,
    fetch_catalog,
    find_external_cdn_links,
    find_sim_id,
    read_zip_from_response,
    reloaded_app_client_for_sims,
    resolve_relative_zip_member,
    serve_directory_over_http,
)


def test_w1_grade11_chemistry_titration_classroom_moodle_pack(
    sim_client: Any,
    sim_project: Callable[..., Dict[str, Any]],
    offline_llm_mode: None,
    tmp_path: Path,
) -> None:
    """Scenario 1: Grade 11 Chemistry teacher creates chapter, runs quiz + simulations, exports Moodle zip, serves HTTP."""
    proj = sim_project(
        name="Grade 11 Chemistry - Acid-Base Titration",
        outline={
            "title": "Acid-Base Titration & pH Indicators",
            "subject": "Chemistry",
            "grade_level": "Grade 11",
            "summary": "Volumetric neutralization of strong and weak acids with equivalence point detection.",
            "learning_objectives": [
                "Calculate molarity from titration volume at the equivalence point",
                "Select appropriate pH indicators for strong vs weak acid titrations",
            ],
            "concepts": [
                {"concept": "Acid-Base Titration", "explanation": "Controlled addition of titrant to analyte."},
                {"concept": "Equivalence Point", "explanation": "Stoichiometric mole equality between H+ and OH-."},
            ],
            "vocabulary": [
                {"term": "Titration", "definition": "Quantitative volumetric analysis method."},
                {"term": "Endpoint", "definition": "Observable color change of indicator."},
            ],
        },
        passages={
            "P01-S01": "In an acid-base titration, a standard base solution is added from a burette until equivalence.",
            "P01-S02": "Phenolphthalein transitions near pH 8.2-10.0, suitable for weak acid-strong base titrations.",
        },
    )
    pid = proj["project_id"]

    # Upload chapter text file via multipart upload
    upload_resp = sim_client.post(
        f"/api/projects/{pid}/upload",
        files={"file": ("titration_chapter.txt", b"Acid-base titration determines unknown molarity using a burette.", "text/plain")},
    )
    assert upload_resp.status_code == 200

    # Route prompt -> simulations
    route_resp = sim_client.post(
        "/api/tools/route",
        json={"prompt": "Create an interactive lab simulation on acid-base titration", "preferred_capability": "all"},
    )
    assert route_resp.status_code == 200
    assert route_resp.json()["capability"] == "simulations"

    # Run quizzes + simulations
    assert (
        sim_client.post(
            f"/api/tools/quizzes/run?project_id={pid}",
            json={"topic": "Acid-Base Titration", "subject": "Chemistry", "num_questions": 3},
        ).status_code
        == 200
    )
    sim_art = sim_client.post(
        f"/api/tools/simulations/run?project_id={pid}",
        json={"topic": route_resp.json()["topic"], "subject": "Chemistry", "max_results": 3},
    ).json()
    assert any("acido-base-titulacion" in s["entry_point"] for s in sim_art["source_data"]["simulations"])

    # Export Moodle / offline classroom bundle and verify via live HTTP server
    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())
    assert "sims/macedonia/quimica-general/acido-base-titulacion/index.en.html" in names
    assert "sims/macedonia/kit/simkit.en.js" in names
    assert "sims/macedonia/LICENSE" in names
    assert "quizzes/quiz_player.html" in names

    extract_dir = tmp_path / "chem_moodle_pack"
    zf.extractall(extract_dir)
    with serve_directory_over_http(extract_dir) as base_url:
        for page in ("index.html", "simulations.html", "quizzes/quiz_player.html"):
            with urllib.request.urlopen(f"{base_url}/{page}", timeout=5) as r:
                assert r.status == 200
                html = r.read().decode("utf-8")
                assert find_external_cdn_links(html) == []


def test_w2_undergraduate_calculus_linear_algebra_learn_math_hash_pack(
    sim_client: Any,
    sim_project: Callable[..., Dict[str, Any]],
    offline_llm_mode: None,
) -> None:
    """Scenario 2: Applied Calculus & Linear Algebra workflow preserving Learn Math #hash routes & selective courses."""
    proj = sim_project(
        name="Applied Calculus & Linear Algebra",
        outline={
            "title": "Derivatives, Integrals, and Matrices",
            "subject": "Mathematics",
            "grade_level": "Undergraduate",
            "summary": "Interactive calculus and linear algebra transformations.",
            "concepts": [
                {"concept": "Calculus Derivatives and Integrals", "explanation": "Rates of change and area."},
                {"concept": "Linear Algebra Matrices", "explanation": "Linear transformations of the plane."},
            ],
            "vocabulary": [
                {"term": "Eigenvector", "definition": "Invariant direction under linear transformation."},
            ],
        },
    )
    pid = proj["project_id"]

    art = sim_client.post(
        f"/api/tools/simulations/run?project_id={pid}",
        json={"topic": "Calculus derivatives and linear algebra matrices", "subject": "Mathematics", "max_results": 4},
    ).json()
    matched_ids = [s["id"] for s in art["source_data"]["simulations"]]
    calc_id = find_sim_id(sim_client, source="learn-math", entry_substr="#calculus")
    linalg_id = find_sim_id(sim_client, source="learn-math", entry_substr="#linear-algebra")
    trig_id = find_sim_id(sim_client, source="learn-math", entry_substr="#trigonometry")
    assert calc_id in matched_ids and linalg_id in matched_ids

    # Teacher manually attaches trigonometry
    put_resp = sim_client.put(
        f"/api/projects/{pid}/simulations",
        json={"artifact_id": art["id"], "simulation_ids": [calc_id, linalg_id, trig_id]},
    )
    assert put_resp.status_code == 200

    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())
    for c in ("calculus", "linear-algebra", "trigonometry"):
        assert any(n.startswith(f"sims/learn-math/courses/{c}/") for n in names), f"Missing course {c}"
    for excluded in ("plane-geometry", "circles-transformations", "coordinate-geometry", "algebra", "probability-statistics"):
        assert not any(n.startswith(f"sims/learn-math/courses/{excluded}/") for n in names)
    assert not any(n.startswith("sims/macedonia/") for n in names)

    sims_html = zf.read("simulations.html").decode("utf-8")
    assert "./sims/learn-math/index.html#calculus" in sims_html
    assert "./sims/learn-math/index.html#linear-algebra" in sims_html
    assert "./sims/learn-math/index.html#trigonometry" in sims_html


def test_w3_multisubject_biology_chemistry_math_shared_dependency_bundle(
    sim_client: Any,
    sim_project: Callable[..., Dict[str, Any]],
    tmp_path: Path,
) -> None:
    """Scenario 3: Cross-disciplinary Bio + Chem + Math bundle resolves all shared/ and kit/ deps on disk."""
    cell_id = find_sim_id(sim_client, source="macedonia", entry_substr="biologia/celula-animal")
    atom_id = find_sim_id(sim_client, source="macedonia", entry_substr="quimica-general/atomlab")
    prob_id = find_sim_id(sim_client, source="learn-math", entry_substr="#probability-statistics")

    proj = sim_project(name="Biochemistry & Biostatistics")
    pid = proj["project_id"]
    assert sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": [cell_id, atom_id, prob_id]}).status_code == 200

    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())

    assert "sims/macedonia/LICENSE" in names
    assert "sims/learn-math/LICENSE" in names
    assert "sims/macedonia/biologia/shared/cell.css" in names
    assert "sims/macedonia/quimica-general/shared/suite.css" in names
    assert "sims/macedonia/kit/simkit.en.js" in names
    assert any(n.startswith("sims/learn-math/courses/probability-statistics/") for n in names)

    extract_dir = tmp_path / "multi_extract"
    zf.extractall(extract_dir)
    for member in (
        "sims/macedonia/biologia/celula-animal/index.en.html",
        "sims/macedonia/quimica-general/atomlab/index.en.html",
    ):
        html = (extract_dir / member).read_text(encoding="utf-8")
        for ref in extract_html_asset_refs(html):
            resolved = resolve_relative_zip_member(member, ref, names)
            assert resolved is not None and (extract_dir / resolved).is_file(), (
                f"Broken relative asset {ref!r} from {member}"
            )


def test_w4_physics_kinematics_collision_routing_and_frontend_studio_contract(
    sim_client: Any,
    sim_project: Callable[..., Dict[str, Any]],
    offline_llm_mode: None,
    frontend_build_result: Dict[str, Any],
) -> None:
    """Scenario 4: Physics 'simulate' vs 'manim video' collision resolution + Studio build/serving lifecycle."""
    assert frontend_build_result["returncode"] == 0

    sim_route = sim_client.post(
        "/api/tools/route",
        json={"prompt": "Simulate kinematics motion in an interactive lab", "preferred_capability": "all"},
    )
    assert sim_route.status_code == 200
    assert sim_route.json()["capability"] == "simulations"

    vid_route = sim_client.post(
        "/api/tools/route",
        json={"prompt": "Create a manim animation video of kinematics motion", "preferred_capability": "all"},
    )
    assert vid_route.status_code == 200
    assert vid_route.json()["capability"] == "video"

    proj = sim_project(name="Physics Kinematics")
    pid = proj["project_id"]
    art = sim_client.post(
        f"/api/tools/simulations/run?project_id={pid}",
        json={"topic": sim_route.json()["topic"], "subject": "Physics"},
    ).json()
    assert any("fisica/cinematica" in f for f in art["files"])

    for asset_url in (
        "/sims/macedonia/fisica/cinematica/index.en.html",
        "/sims/macedonia/kit/msim.en.js",
        "/sims/macedonia/kit/simkit.en.js",
    ):
        resp = sim_client.get(asset_url)
        assert resp.status_code == 200
        assert '<div id="root">' not in resp.text


def test_w5_pluggable_third_library_custom_demo_full_lifecycle(
    tmp_path: Path,
    isolated_projects_dir: Path,
    isolated_sims_env: Dict[str, Any],
    offline_llm_mode: None,
) -> None:
    """Scenario 5: Pluggable custom-demo library drop-in works end-to-end with zero code edits."""
    with reloaded_app_client_for_sims(
        tmp_path,
        isolated_sims_env["sims_dir"],
        isolated_sims_env["catalog_path"],
    ) as iso_client:
        # 1. Doctor & Catalog discover custom-demo automatically
        doc = iso_client.get("/api/doctor").json()
        assert "custom-demo" in doc["components"]["simulations"].get("sources", [])
        cat = fetch_catalog(iso_client, source="custom-demo")
        assert cat["total"] == 2

        # 2. Create project & auto-match custom-demo wave-tank offline
        proj = iso_client.post("/api/projects", data={"name": "Custom Demo Workload"}).json()
        pid = proj["project_id"]
        art = iso_client.post(
            f"/api/tools/simulations/run?project_id={pid}",
            json={"topic": "wave tank interference customdemo", "subject": "Physics"},
        ).json()
        assert any(s["id"] == "custom-demo:wave-tank" for s in art["source_data"]["simulations"])

        # 3. Serve static files from /sims/custom-demo/
        wt_html = iso_client.get("/sims/custom-demo/wave-tank/index.html")
        assert wt_html.status_code == 200
        assert "Custom Demo Wave Tank" in wt_html.text
        wt_js = iso_client.get("/sims/custom-demo/wave-tank/sim.js")
        assert wt_js.status_code == 200
        assert "__CUSTOM_DEMO_WAVE_TANK__" in wt_js.text

        # 4. Export selective bundle containing only wave-tank & LICENSE
        assert (
            iso_client.put(
                f"/api/projects/{pid}/simulations",
                json={"artifact_id": art["id"], "simulation_ids": ["custom-demo:wave-tank"]},
            ).status_code
            == 200
        )
        zf, _ = read_zip_from_response(iso_client.post(f"/api/projects/{pid}/export-bundle"))
        names = set(zf.namelist())
        assert "sims/custom-demo/wave-tank/index.html" in names
        assert "sims/custom-demo/wave-tank/sim.js" in names
        assert "sims/custom-demo/LICENSE" in names
        assert not any(n.startswith("sims/custom-demo/pendulum-lab/") for n in names)


@pytest.mark.skipif(
    importlib.util.find_spec("playwright") is None,
    reason="playwright not installed in environment",
)
def test_w6_playwright_live_studio_iframe_and_library_browser(
    frontend_build_result: Dict[str, Any],
) -> None:
    """Optional live Chromium Playwright verification when Playwright is installed."""
    assert frontend_build_result["returncode"] == 0
    from playwright.sync_api import sync_playwright

    with serve_directory_over_http(frontend_build_result["dist_dir"]) as base_url:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page()
            errors: list[str] = []
            failed_responses: list[str] = []
            page.on("pageerror", lambda err: errors.append(str(err)))
            page.on("response", lambda res: failed_responses.append(f"{res.status} {res.url}") if res.status >= 400 else None)

            page.goto(f"{base_url}/sims/macedonia/quimica-general/acido-base-titulacion/index.en.html", wait_until="networkidle")
            assert page.title()
            page.goto(f"{base_url}/sims/learn-math/index.html#calculus", wait_until="networkidle")
            assert "Calculus" in page.content()
            browser.close()

            assert errors == [], f"Browser page errors: {errors}"
            assert failed_responses == [], f"Failed HTTP responses: {failed_responses}"
