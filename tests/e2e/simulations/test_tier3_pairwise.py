"""Tier 3: Cross-Feature Pairwise Interaction E2E Tests (F1-F10).

Minimum target: >= 10 distinct collected tests covering cross-feature combinations.
"""

from pathlib import Path
from typing import Any, Callable, Dict

from tests.e2e.simulations.conftest import (
    extract_html_asset_refs,
    fetch_catalog,
    find_sim_id,
    read_zip_from_response,
    reloaded_app_client_for_sims,
    resolve_relative_zip_member,
)


def test_p01_f1_f2_every_catalog_entry_and_thumbnail_serves_200(sim_client: Any) -> None:
    """Every catalog entry_point and non-null thumbnail must serve HTTP 200 (never SPA fallback)."""
    catalog = fetch_catalog(sim_client)
    assert catalog["total"] >= 123
    for entry in catalog["simulations"]:
        source = entry["source"]
        clean_ep = entry["entry_point"].split("#", 1)[0]
        resp = sim_client.get(f"/sims/{source}/{clean_ep}")
        assert resp.status_code == 200, f"Failed serving /sims/{source}/{clean_ep}: {resp.status_code}"
        assert '<div id="root">' not in resp.text, f"SPA fallback leaked for {entry['id']}"

        thumb = entry.get("thumbnail")
        if thumb:
            t_resp = sim_client.get(f"/sims/{source}/{thumb}")
            assert t_resp.status_code == 200, f"Failed serving thumbnail /sims/{source}/{thumb}"
            assert len(t_resp.content) > 100


def test_p02_f2_f3_outline_keywords_shift_deterministic_scores(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    """Changing outline.json concepts/vocabulary shifts SimulationTool matching deterministically."""
    chem_proj = sim_project(
        name="Outline Chem",
        outline={
            "title": "Acid-Base Lab",
            "subject": "Chemistry",
            "grade_level": "Grade 11",
            "summary": "Titration and pH indicator.",
            "concepts": [{"concept": "Titration Equivalence", "explanation": "pH neutralization"}],
            "vocabulary": [{"term": "Burette", "definition": "Volumetric dispenser"}],
        },
    )
    math_proj = sim_project(
        name="Outline Math",
        outline={
            "title": "Higher Mathematics",
            "subject": "Mathematics",
            "grade_level": "Undergraduate",
            "summary": "Derivatives, integrals, and limits.",
            "concepts": [{"concept": "Differential Calculus", "explanation": "Instantaneous rates"}],
            "vocabulary": [{"term": "Derivative", "definition": "Slope of tangent"}],
        },
    )

    chem_art = sim_client.post(
        f"/api/tools/simulations/run?project_id={chem_proj['project_id']}",
        json={"topic": "Laboratory Analysis", "subject": "Chemistry"},
    ).json()
    math_art = sim_client.post(
        f"/api/tools/simulations/run?project_id={math_proj['project_id']}",
        json={"topic": "Quantitative Analysis", "subject": "Mathematics"},
    ).json()

    chem_ids = {s["id"] for s in chem_art["source_data"]["simulations"]}
    math_ids = {s["id"] for s in math_art["source_data"]["simulations"]}
    assert chem_ids and math_ids
    assert chem_ids != math_ids
    assert any(s["subject"] == "mathematics" for s in math_art["source_data"]["simulations"])


def test_p03_f3_f4_route_to_run_persists_manifest(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    """Routing a prompt feeds topic directly into SimulationTool and persists artifact."""
    route_resp = sim_client.post(
        "/api/tools/route",
        json={"prompt": "Create an interactive simulation on acid-base titration", "preferred_capability": "all"},
    )
    assert route_resp.status_code == 200
    routed = route_resp.json()
    assert routed["capability"] == "simulations"

    proj = sim_project(name="Route To Run")
    pid = proj["project_id"]
    run_resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={pid}",
        json={"topic": routed["topic"], "subject": "Chemistry"},
    )
    assert run_resp.status_code == 200
    art = run_resp.json()
    assert any("acido-base-titulacion" in s["entry_point"] for s in art["source_data"]["simulations"])

    manifest = sim_client.get(f"/api/projects/{pid}").json()
    assert art["id"] in manifest["artifacts"]


def test_p04_f4_run_then_put_replaces_and_reorders_manifest(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    """Auto-matched artifact can be replaced and reordered via PUT /api/projects/{id}/simulations."""
    proj = sim_project(name="Run Then Put")
    pid = proj["project_id"]
    art = sim_client.post(
        f"/api/tools/simulations/run?project_id={pid}",
        json={"topic": "Acid-Base Titration", "subject": "Chemistry"},
    ).json()

    calc_id = find_sim_id(sim_client, source="learn-math", entry_substr="#calculus")
    kin_id = find_sim_id(sim_client, source="macedonia", entry_substr="fisica/cinematica")

    put_resp = sim_client.put(
        f"/api/projects/{pid}/simulations",
        json={"artifact_id": art["id"], "simulation_ids": [calc_id, kin_id]},
    )
    assert put_resp.status_code == 200
    updated = put_resp.json()
    assert [s["id"] for s in updated["source_data"]["simulations"]] == [calc_id, kin_id]
    assert updated["files"] == [
        "/sims/learn-math/index.html#calculus",
        "/sims/macedonia/fisica/cinematica/index.en.html",
    ]


def test_p05_f3_f9_auto_matched_chemistry_exports_selective_zip(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    """Auto-matched Chemistry artifact exports selectively without Physics/Biology/Learn Math."""
    proj = sim_project(name="Auto Chem Export")
    pid = proj["project_id"]
    run_resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={pid}",
        json={"topic": "Acid-Base Titration", "subject": "Chemistry", "max_results": 2},
    )
    assert run_resp.status_code == 200

    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())
    assert "sims/macedonia/kit/simkit.en.js" in names
    assert "sims/macedonia/LICENSE" in names
    assert any(n.startswith("sims/macedonia/quimica-general/") for n in names)
    assert not any(n.startswith("sims/learn-math/") for n in names)
    assert not any(n.startswith("sims/macedonia/fisica/") for n in names)
    assert not any(n.startswith("sims/macedonia/biologia/") for n in names)


def test_p06_f4_f9_manual_put_learn_math_omits_macedonia_in_zip(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    """Replacing Macedonia sims with Learn Math via PUT omits sims/macedonia/ from export zip."""
    proj = sim_project(name="Swap To Learn Math")
    pid = proj["project_id"]
    art = sim_client.post(
        f"/api/tools/simulations/run?project_id={pid}",
        json={"topic": "Kinematics", "subject": "Physics"},
    ).json()

    calc_id = find_sim_id(sim_client, source="learn-math", entry_substr="#calculus")
    assert (
        sim_client.put(
            f"/api/projects/{pid}/simulations",
            json={"artifact_id": art["id"], "simulation_ids": [calc_id]},
        ).status_code
        == 200
    )

    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())
    assert any(n.startswith("sims/learn-math/courses/calculus/") for n in names)
    assert not any(n.startswith("sims/macedonia/") for n in names)


def test_p07_f1_f9_extracted_shared_deps_resolve_on_disk(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    """Shared Macedonia dependencies (kit/, quimica-general/shared/, biologia/shared/) resolve inside zip."""
    atom_id = find_sim_id(sim_client, source="macedonia", entry_substr="quimica-general/atomlab")
    cell_id = find_sim_id(sim_client, source="macedonia", entry_substr="biologia/celula-animal")
    proj = sim_project(name="Shared Deps Resolution")
    pid = proj["project_id"]

    assert sim_client.put(f"/api/projects/{pid}/simulations", json={"simulation_ids": [atom_id, cell_id]}).status_code == 200
    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())

    for entry_member in (
        "sims/macedonia/quimica-general/atomlab/index.en.html",
        "sims/macedonia/biologia/celula-animal/index.en.html",
    ):
        html = zf.read(entry_member).decode("utf-8")
        for ref in extract_html_asset_refs(html):
            resolved = resolve_relative_zip_member(entry_member, ref, names)
            assert resolved is not None, f"Unresolved relative ref {ref!r} in {entry_member}"


def test_p08_f2_f10_custom_demo_catalog_and_doctor_sync(
    tmp_path: Path,
    isolated_projects_dir: Path,
    isolated_sims_env: Dict[str, Any],
) -> None:
    """Pluggable custom-demo appears simultaneously in /api/simulations/catalog and /api/doctor."""
    with reloaded_app_client_for_sims(
        tmp_path,
        isolated_sims_env["sims_dir"],
        isolated_sims_env["catalog_path"],
    ) as iso_client:
        cat = fetch_catalog(iso_client, source="custom-demo")
        assert cat["total"] == 2
        doc = iso_client.get("/api/doctor").json()
        assert "custom-demo" in doc["components"]["simulations"].get("sources", [])


def test_p09_f3_f10_custom_demo_competes_with_macedonia_in_matcher(
    sim_client: Any,
    sim_project: Callable[..., Dict[str, Any]],
    isolated_sims_env: Dict[str, Any],
    offline_llm_mode: None,
) -> None:
    """Custom-demo simulations compete cleanly alongside Macedonia in SimulationMatcher."""
    proj = sim_project(name="Custom vs Macedonia")
    resp = sim_client.post(
        f"/api/tools/simulations/run?project_id={proj['project_id']}",
        json={"topic": "customdemo pendulum oscillation gravity", "subject": "Physics", "max_results": 4},
    )
    assert resp.status_code == 200
    art = resp.json()
    assert any(s["id"] == "custom-demo:pendulum-lab" for s in art["source_data"]["simulations"])
    assert "/sims/custom-demo/pendulum-lab/index.html" in art["files"]


def test_p10_f5_f6_built_bundle_contains_studio_and_card_contracts(
    frontend_build_result: Dict[str, Any], sim_client: Any
) -> None:
    """Built frontend bundle wires ArtifactCard -> SimulationStudioView and serves Learn Math cleanly."""
    assert frontend_build_result["returncode"] == 0
    bundle_js = "\n".join(
        p.read_text(encoding="utf-8", errors="ignore")
        for p in frontend_build_result["assets_dir"].glob("*.js")
    )
    assert "Interactive Simulations" in bundle_js or "Interactive STEM Simulation" in bundle_js
    assert "Browse Library" in bundle_js
    assert "allow-scripts allow-same-origin allow-forms" in bundle_js

    lm_resp = sim_client.get("/sims/learn-math/index.html")
    assert lm_resp.status_code == 200
    assert "Learn Math" in lm_resp.text


def test_p11_f7_f4_f6_attach_and_remove_roundtrip_via_put(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]]
) -> None:
    """Library attach -> Studio remove roundtrip persists accurately via PUT /simulations."""
    titration_id = find_sim_id(sim_client, source="macedonia", entry_substr="acido-base-titulacion")
    calc_id = find_sim_id(sim_client, source="learn-math", entry_substr="#calculus")
    proj = sim_project(name="Attach Remove Roundtrip")
    pid = proj["project_id"]

    # Attach 2 simulations (Library modal behavior)
    attached = sim_client.put(
        f"/api/projects/{pid}/simulations",
        json={"simulation_ids": [titration_id, calc_id]},
    ).json()
    art_id = attached["id"]
    assert len(attached["source_data"]["simulations"]) == 2

    # Remove 1 simulation (Studio sidebar x behavior)
    removed = sim_client.put(
        f"/api/projects/{pid}/simulations",
        json={"artifact_id": art_id, "simulation_ids": [calc_id]},
    ).json()
    assert [s["id"] for s in removed["source_data"]["simulations"]] == [calc_id]

    # Reload project manifest
    manifest = sim_client.get(f"/api/projects/{pid}").json()
    assert [s["id"] for s in manifest["artifacts"][art_id]["source_data"]["simulations"]] == [calc_id]


def test_p12_f8_f3_f9_quizzes_plus_simulations_unified_moodle_bundle(
    sim_client: Any, sim_project: Callable[..., Dict[str, Any]], offline_llm_mode: None
) -> None:
    """Quizzes + Simulations artifacts export together into a unified zero-CDN Moodle launcher."""
    proj = sim_project(
        name="Unified Quiz + Sims",
        outline={
            "title": "Wave Optics & Sound",
            "subject": "Physics",
            "grade_level": "Grade 11",
            "summary": "Sound waves and mechanical oscillations.",
            "concepts": [{"concept": "Wave Frequency", "explanation": "Cycles per second."}],
            "vocabulary": [{"term": "Wavelength", "definition": "Distance between crests."}],
        },
        passages={"P01-S01": "Sound waves propagate as longitudinal mechanical oscillations."},
    )
    pid = proj["project_id"]

    assert (
        sim_client.post(
            f"/api/tools/quizzes/run?project_id={pid}",
            json={"topic": "Sound Waves", "subject": "Physics", "num_questions": 2},
        ).status_code
        == 200
    )
    assert (
        sim_client.post(
            f"/api/tools/simulations/run?project_id={pid}",
            json={"topic": "Sound waves oscillation", "subject": "Physics"},
        ).status_code
        == 200
    )

    zf, _ = read_zip_from_response(sim_client.post(f"/api/projects/{pid}/export-bundle"))
    names = set(zf.namelist())
    index_html = zf.read("index.html").decode("utf-8")
    assert "quizzes/quiz_player.html" in index_html
    assert "simulations.html" in index_html
    assert "quizzes/quiz_player.html" in names
    assert "simulations.html" in names
