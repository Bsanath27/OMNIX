import asyncio
import json
from pathlib import Path
from typing import Any, Dict, List

import pytest
from starlette.testclient import TestClient

import backend.api.tools as tools_api
from backend.core.config import settings
from backend.core.models import ArtifactStatus
from backend.core.registry import ExecutionContext
from backend.main import app
from backend.tools.simulations.engine import SimulationBrief, SimulationMatcher, SimulationTool

client = TestClient(app)


def _create_isolated_project(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    name: str = "Test Chapter",
    outline: Dict[str, Any] | None = None,
) -> tuple[str, Path]:
    monkeypatch.setattr(settings, "PROJECTS_DIR", tmp_path)
    res = client.post("/api/projects", data={"name": name})
    assert res.status_code == 200
    project_id = res.json()["project_id"]
    project_dir = tmp_path / project_id
    if outline is not None:
        (project_dir / "outline.json").write_text(
            json.dumps(outline, indent=2), encoding="utf-8"
        )
    return project_id, project_dir


# ---------------------------------------------------------------------------
# 1. Outline-Driven Deterministic Matching Across All STEM Domains
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "domain_label,subject,topic,outline,expected_id",
    [
        (
            "Chemistry (Titration)",
            "Chemistry",
            "Acid-Base Titration",
            {
                "title": "Acid-Base Equilibria",
                "subject": "Chemistry",
                "grade_level": "Grade 11",
                "summary": "Neutralization reactions and acid-base titration curves.",
                "learning_objectives": ["Analyze equivalence point during acid-base titration"],
                "concepts": [
                    {
                        "concept": "Acid-Base Titration",
                        "explanation": "Determining unknown concentration using indicators and pH.",
                    }
                ],
                "vocabulary": [
                    {"term": "pH", "definition": "Measure of acidity or basicity"},
                    {"term": "buffers", "definition": "Solutions resisting pH change"},
                ],
            },
            "macedonia:quimica-general/acido-base-titulacion",
        ),
        (
            "Physics (Kinematics)",
            "Physics",
            "Kinematics",
            {
                "title": "Motion in One and Two Dimensions",
                "subject": "Physics",
                "grade_level": "Grade 11",
                "summary": "Uniformly accelerated motion, displacement, and velocity graphs.",
                "learning_objectives": ["Relate position, velocity, and acceleration"],
                "concepts": [
                    {
                        "concept": "Accelerated Motion",
                        "explanation": "Kinematics equations for constant acceleration.",
                    }
                ],
                "vocabulary": [
                    {"term": "velocity", "definition": "Rate of change of displacement"},
                    {"term": "kinematics", "definition": "Study of motion without forces"},
                ],
            },
            "macedonia:fisica/cinematica",
        ),
        (
            "Physics (Optics)",
            "Physics",
            "Optics and Lenses",
            {
                "title": "Geometric Optics and Human Vision",
                "subject": "Physics",
                "grade_level": "Grade 10",
                "summary": "Refraction through converging and diverging lenses in the human eye.",
                "learning_objectives": ["Explain myopia and hyperopia correction with lenses"],
                "concepts": [
                    {
                        "concept": "Optical Lenses",
                        "explanation": "Focal length and image formation in the eye.",
                    }
                ],
                "vocabulary": [
                    {"term": "vision", "definition": "Focusing light onto the retina"},
                    {"term": "eye", "definition": "Natural optical instrument"},
                ],
            },
            "macedonia:fisica/optica-ojo",
        ),
        (
            "Biology (DNA)",
            "Biology",
            "DNA and Genetics",
            {
                "title": "Molecular Basis of Inheritance",
                "subject": "Biology",
                "grade_level": "Grade 12",
                "summary": "Structure of DNA double helix, replication, and transcription.",
                "learning_objectives": ["Trace DNA replication and genetic code translation"],
                "concepts": [
                    {
                        "concept": "DNA Replication",
                        "explanation": "Complementary base pairing and nucleotide synthesis.",
                    }
                ],
                "vocabulary": [
                    {"term": "genetic code", "definition": "Triplet codons encoding amino acids"},
                ],
            },
            "macedonia:biologia/adn",
        ),
        (
            "Biology (Cell)",
            "Biology",
            "Cell Organelles",
            {
                "title": "Eukaryotic Cell Structure",
                "subject": "Biology",
                "grade_level": "Grade 9",
                "summary": "Structure and organelles of the animal cell.",
                "learning_objectives": ["Identify mitochondria, nucleus, and animal cell organelles"],
                "concepts": [
                    {
                        "concept": "Animal Cell Organelles",
                        "explanation": "Membrane-bound compartments inside animal cells.",
                    }
                ],
                "vocabulary": [
                    {"term": "eukaryote", "definition": "Organism whose cells contain a nucleus"},
                ],
            },
            "macedonia:biologia/celula-animal",
        ),
        (
            "Math (Calculus)",
            "Mathematics",
            "Calculus",
            {
                "title": "Differential and Integral Calculus",
                "subject": "Mathematics",
                "grade_level": "Grade 12",
                "summary": "Limits, derivatives, tangent slopes, and definite integrals.",
                "learning_objectives": ["Visualize derivatives and integrals geometrically"],
                "concepts": [
                    {
                        "concept": "Derivatives and Integrals",
                        "explanation": "Fundamental theorem of calculus and instantaneous rates.",
                    }
                ],
                "vocabulary": [
                    {"term": "limits", "definition": "Behavior of a function near a point"},
                ],
            },
            "learn-math:calculus",
        ),
        (
            "Math (Linear Algebra)",
            "Mathematics",
            "Linear Algebra",
            {
                "title": "Vectors and Matrix Transformations",
                "subject": "Mathematics",
                "grade_level": "Grade 12",
                "summary": "Linear algebra vector spaces, dot products, and scalar multiples.",
                "learning_objectives": ["Explore linear transformations and basis vectors"],
                "concepts": [
                    {
                        "concept": "Linear Algebra Vectors",
                        "explanation": "Adding vectors and applying linear transformations.",
                    }
                ],
                "vocabulary": [
                    {"term": "scalar multiples", "definition": "Scaling a vector by a real number"},
                ],
            },
            "learn-math:linear-algebra",
        ),
    ],
)
def test_outline_driven_deterministic_matching_across_stem_domains(
    tmp_path: Path,
    domain_label: str,
    subject: str,
    topic: str,
    outline: Dict[str, Any],
    expected_id: str,
):
    project_dir = tmp_path / "proj"
    project_dir.mkdir(parents=True, exist_ok=True)
    (project_dir / "outline.json").write_text(json.dumps(outline), encoding="utf-8")

    matcher = SimulationMatcher()
    brief = SimulationBrief(
        topic=topic,
        subject=subject,
        grade_level=outline["grade_level"],
        max_results=4,
    )
    direct_result = matcher.match(brief, outline=outline)
    matched_ids = [s.id for s in direct_result.simulations]
    assert expected_id in matched_ids, f"{domain_label}: expected {expected_id} in {matched_ids}"
    assert direct_result.match_scores[expected_id] > 0.0

    # Verify SimulationTool.run loads outline.json from project_dir and builds valid Artifact
    tool = SimulationTool(matcher=matcher)
    ctx = ExecutionContext(project_id="proj", project_dir=str(project_dir), passages={})
    artifact = asyncio.run(tool.run(brief, ctx))
    assert artifact.tool_name == "simulations"
    assert artifact.status == ArtifactStatus.NEEDS_REVIEW
    assert artifact.cost_estimate_usd == 0.0
    assert artifact.source_data["matcher_mode"] == "deterministic_keyword"
    artifact_ids = [s["id"] for s in artifact.source_data["simulations"]]
    assert expected_id in artifact_ids
    expected_entry = next(s for s in artifact.source_data["simulations"] if s["id"] == expected_id)
    assert f"/sims/{expected_entry['source']}/{expected_entry['entry_point']}" in artifact.files


# ---------------------------------------------------------------------------
# 2. GET /api/tools & POST /api/tools/simulations/run
# ---------------------------------------------------------------------------


def test_tools_list_includes_simulations():
    res = client.get("/api/tools")
    assert res.status_code == 200
    tools = res.json()
    sim_tool = next((t for t in tools if t["name"] == "simulations"), None)
    assert sim_tool is not None
    assert "schema" in sim_tool
    props = sim_tool["schema"]["properties"]
    assert "topic" in props
    assert "selected_ids" in props
    assert props["max_results"]["default"] == 4


def test_run_simulations_tool_persists_manifest_and_handles_missing_project(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
):
    outline = {
        "title": "Vectors and Linear Transformations",
        "subject": "Mathematics",
        "grade_level": "Grade 12",
        "summary": "Linear algebra vector addition and matrix transformations.",
        "learning_objectives": ["Visualize linear transformations"],
        "concepts": [{"concept": "Linear Algebra Vectors", "explanation": "Scalar multiples and span"}],
        "vocabulary": [{"term": "vectors", "definition": "Directed magnitudes"}],
    }
    project_id, project_dir = _create_isolated_project(
        monkeypatch, tmp_path, name="Linear Algebra Chapter", outline=outline
    )

    run_res = client.post(
        f"/api/tools/simulations/run?project_id={project_id}",
        json={"topic": "Linear Algebra", "subject": "Mathematics", "grade_level": "Grade 12"},
    )
    assert run_res.status_code == 200
    artifact = run_res.json()
    assert artifact["tool_name"] == "simulations"
    assert artifact["project_id"] == project_id
    assert artifact["status"] == "needs_review"
    assert artifact["cost_estimate_usd"] == 0.0
    assert artifact["source_data"]["matcher_mode"] == "deterministic_keyword"
    assert any(s["id"] == "learn-math:linear-algebra" for s in artifact["source_data"]["simulations"])
    lin_alg_entry = next(
        s for s in artifact["source_data"]["simulations"] if s["id"] == "learn-math:linear-algebra"
    )
    assert f"/sims/{lin_alg_entry['source']}/{lin_alg_entry['entry_point']}" in artifact["files"]
    assert "/sims/learn-math/index.html#/linear-algebra" in artifact["files"]

    manifest_data = json.loads((project_dir / "manifest.json").read_text(encoding="utf-8"))
    assert artifact["id"] in manifest_data["artifacts"]
    assert manifest_data["artifacts"][artifact["id"]]["files"] == artifact["files"]

    # Missing project returns 404
    missing_res = client.post(
        "/api/tools/simulations/run?project_id=does-not-exist",
        json={"topic": "Linear Algebra"},
    )
    assert missing_res.status_code == 404


# ---------------------------------------------------------------------------
# 3. POST /api/tools/route — Simulations Routing, Collisions & LLM Handling
# ---------------------------------------------------------------------------


def _disable_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(tools_api, "get_active_llm_provider", lambda: "none")

    async def _forbid_call_llm(*args, **kwargs):
        raise AssertionError("call_llm must not be invoked when llm_provider == 'none' or heuristic matches")

    monkeypatch.setattr(tools_api, "call_llm", _forbid_call_llm)


def test_route_preferred_capability_simulations_and_topic_integrity(
    monkeypatch: pytest.MonkeyPatch,
):
    _disable_llm(monkeypatch)

    # Guard against clean_topic_string's "Acid-Base" -> "Cid-Base" bug
    res_acid = client.post(
        "/api/tools/route",
        json={"prompt": "Acid-Base Titration", "preferred_capability": "simulations"},
    )
    assert res_acid.status_code == 200
    data_acid = res_acid.json()
    assert data_acid["capability"] == "simulations"
    assert data_acid["topic"] == "Acid-Base Titration"
    assert data_acid["title"] == "Acid-Base Titration"

    res_lesson = client.post(
        "/api/tools/route",
        json={
            "prompt": "create lesson on acid base titration",
            "preferred_capability": "simulations",
        },
    )
    assert res_lesson.status_code == 200
    data_lesson = res_lesson.json()
    assert data_lesson["capability"] == "simulations"
    assert "acid base titration" in data_lesson["topic"].lower()


@pytest.mark.parametrize(
    "prompt,expected_capability",
    [
        # Simulations heuristic prompts (including "simulate" collision resolution)
        ("create a simulation on titration", "simulations"),
        ("explore simulations for optics", "simulations"),
        ("simulate projectile motion", "simulations"),
        ("open a physics simulator for waves", "simulations"),
        ("interactive lab for pendulum motion", "simulations"),
        ("virtual lab on electric circuits", "simulations"),
        ("3d model of dna replication", "simulations"),
        ("experiment on acid-base neutralization", "simulations"),
        ("pendulum", "simulations"),
        ("circuit", "simulations"),
        # Video collision regressions (quizzes -> video -> diagrams must precede simulations)
        ("create a manim animation video", "video"),
        ("simulate wave interference in a video", "video"),
        ("narrated simulation of wave motion", "video"),
        ("render a motion explainer on kinematics", "video"),
        # Quiz & diagram precedence over simulation domain nouns
        ("create a quiz on titration", "quizzes"),
        ("diagram of a simple circuit", "diagrams"),
        ("flowchart of titration experiment", "diagrams"),
        # Offline fallback with neutral prompt
        ("Photosynthesis in Plants", "slides"),
    ],
)
def test_route_heuristics_and_collision_precedence(
    monkeypatch: pytest.MonkeyPatch,
    prompt: str,
    expected_capability: str,
):
    _disable_llm(monkeypatch)
    res = client.post(
        "/api/tools/route",
        json={"prompt": prompt, "preferred_capability": "all"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["capability"] == expected_capability, f"Prompt {prompt!r} routed to {body['capability']}"
    assert isinstance(body["topic"], str) and body["topic"]
    assert isinstance(body["title"], str) and body["title"]


def test_route_mocked_llm_simulations_and_invalid_capability_fallback(
    monkeypatch: pytest.MonkeyPatch,
):
    monkeypatch.setattr(tools_api, "get_active_llm_provider", lambda: "groq")

    captured_messages: List[Dict[str, str]] = []

    async def _mock_llm_simulations(messages, **kwargs):
        captured_messages.extend(messages)
        return json.dumps(
            {
                "capability": "simulations",
                "topic": "Electrochemistry",
                "title": "Electrochemical Cells Lab",
                "explanation": "Interactive exploration fits best.",
                "parameters": {"grade_level": "Grade 12"},
            }
        )

    monkeypatch.setattr(tools_api, "call_llm", _mock_llm_simulations)
    res = client.post(
        "/api/tools/route",
        json={"prompt": "help students explore galvanic cells hands-on", "preferred_capability": "all"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["capability"] == "simulations"
    assert data["topic"] == "Electrochemistry"
    assert data["title"] == "Electrochemical Cells Lab"
    # Confirm LLM system_prompt includes 'simulations'
    assert any("simulations" in m["content"] for m in captured_messages if m["role"] == "system")

    # Unknown capability from LLM coerces safely to "slides"
    async def _mock_llm_unknown(messages, **kwargs):
        return json.dumps({"capability": "unknown_tool", "topic": "Thermodynamics"})

    monkeypatch.setattr(tools_api, "call_llm", _mock_llm_unknown)
    res_fallback = client.post(
        "/api/tools/route",
        json={"prompt": "teach thermodynamics laws", "preferred_capability": "all"},
    )
    assert res_fallback.status_code == 200
    assert res_fallback.json()["capability"] == "slides"


# ---------------------------------------------------------------------------
# 4. PUT /api/projects/{project_id}/simulations — Persistence & Validation
# ---------------------------------------------------------------------------


def test_put_simulations_creates_when_absent_and_handles_dedup_reorder_clear(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
):
    project_id, project_dir = _create_isolated_project(
        monkeypatch, tmp_path, name="Physics & Math Unit"
    )

    # 1. Create when no simulations artifact exists (deduplicating while preserving order)
    put_res = client.put(
        f"/api/projects/{project_id}/simulations",
        json={
            "simulation_ids": [
                "learn-math:linear-algebra",
                "macedonia:fisica/cinematica",
                "learn-math:linear-algebra",
            ]
        },
    )
    assert put_res.status_code == 200
    art = put_res.json()
    assert art["id"] == f"art-sims-{project_id}"
    assert art["tool_name"] == "simulations"
    assert art["status"] == "needs_review"
    assert [s["id"] for s in art["source_data"]["simulations"]] == [
        "learn-math:linear-algebra",
        "macedonia:fisica/cinematica",
    ]
    assert art["files"] == [
        "/sims/learn-math/index.html#/linear-algebra",
        "/sims/macedonia/fisica/cinematica/index.en.html",
    ]
    assert art["source_data"]["matcher_mode"] == "manual_selection"
    assert art["source_data"]["match_scores"] == {
        "learn-math:linear-algebra": 1.0,
        "macedonia:fisica/cinematica": 1.0,
    }

    # 2. Reorder & remove one
    put_reorder = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"simulation_ids": ["macedonia:fisica/cinematica"]},
    )
    assert put_reorder.status_code == 200
    reordered = put_reorder.json()
    assert reordered["id"] == art["id"]
    assert [s["id"] for s in reordered["source_data"]["simulations"]] == [
        "macedonia:fisica/cinematica"
    ]
    assert reordered["files"] == ["/sims/macedonia/fisica/cinematica/index.en.html"]

    # 3. Clear all simulations cleanly with []
    put_clear = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"simulation_ids": []},
    )
    assert put_clear.status_code == 200
    cleared = put_clear.json()
    assert cleared["id"] == art["id"]
    assert cleared["source_data"]["simulations"] == []
    assert cleared["source_data"]["match_scores"] == {}
    assert cleared["files"] == []

    # Verify manifest.json reflects cleared state with single artifact
    manifest = json.loads((project_dir / "manifest.json").read_text(encoding="utf-8"))
    sim_artifacts = [a for a in manifest["artifacts"].values() if a["tool_name"] == "simulations"]
    assert len(sim_artifacts) == 1
    assert sim_artifacts[0]["files"] == []


def test_put_simulations_updates_existing_run_artifact_without_duplicate(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
):
    outline = {
        "title": "Acid-Base Equilibria",
        "subject": "Chemistry",
        "grade_level": "Grade 11",
        "summary": "Titration and pH curves",
        "learning_objectives": ["Understand equivalence point"],
        "concepts": [{"concept": "Acid-Base Titration", "explanation": "Neutralization"}],
        "vocabulary": [{"term": "pH", "definition": "Acidity scale"}],
    }
    project_id, project_dir = _create_isolated_project(
        monkeypatch, tmp_path, name="Chemistry Titration", outline=outline
    )

    # Run tool first -> creates id like "art-sims-titrations"
    run_res = client.post(
        f"/api/tools/simulations/run?project_id={project_id}",
        json={"topic": "Titrations", "subject": "Chemistry", "max_results": 2},
    )
    assert run_res.status_code == 200
    run_art = run_res.json()
    orig_id = run_art["id"]
    titration_id = "macedonia:quimica-general/acido-base-titulacion"
    orig_score = run_art["source_data"]["match_scores"][titration_id]

    # Attach another simulation WITHOUT passing artifact_id -> must update orig_id, NOT create duplicate
    put_res = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"simulation_ids": [titration_id, "learn-math:calculus"]},
    )
    assert put_res.status_code == 200
    updated = put_res.json()
    assert updated["id"] == orig_id
    assert updated["source_data"]["title"] == "Titrations"
    assert updated["source_data"]["matcher_mode"] == "deterministic_keyword"
    assert updated["source_data"]["match_scores"][titration_id] == orig_score
    assert updated["source_data"]["match_scores"]["learn-math:calculus"] == 1.0
    assert [s["id"] for s in updated["source_data"]["simulations"]] == [
        titration_id,
        "learn-math:calculus",
    ]

    manifest = json.loads((project_dir / "manifest.json").read_text(encoding="utf-8"))
    sim_artifacts = [a for a in manifest["artifacts"].values() if a["tool_name"] == "simulations"]
    assert len(sim_artifacts) == 1

    # Explicit artifact_id also works
    explicit_res = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"artifact_id": orig_id, "simulation_ids": ["learn-math:calculus"]},
    )
    assert explicit_res.status_code == 200
    assert [s["id"] for s in explicit_res.json()["source_data"]["simulations"]] == [
        "learn-math:calculus"
    ]

    # When multiple simulation artifacts exist and artifact_id is omitted, pick the most recent one
    run_res_2 = client.post(
        f"/api/tools/simulations/run?project_id={project_id}",
        json={"topic": "Acid Base Curves", "subject": "Chemistry", "max_results": 1},
    )
    assert run_res_2.status_code == 200
    newer_id = run_res_2.json()["id"]
    assert newer_id != orig_id

    latest_put = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"simulation_ids": [titration_id]},
    )
    assert latest_put.status_code == 200
    assert latest_put.json()["id"] == newer_id


def test_put_simulations_error_handling_and_dynamic_catalog(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
):
    project_id, project_dir = _create_isolated_project(
        monkeypatch, tmp_path, name="Validation Chapter"
    )

    # Seed an initial simulation and a non-simulation (slides) artifact
    seed_res = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"simulation_ids": ["learn-math:calculus"]},
    )
    assert seed_res.status_code == 200
    manifest_before = (project_dir / "manifest.json").read_text(encoding="utf-8")

    # Unknown ID -> 400 and manifest.json unchanged
    bad_id_res = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"simulation_ids": ["learn-math:calculus", "nonexistent:sim"]},
    )
    assert bad_id_res.status_code == 400
    assert "Unknown simulation id" in bad_id_res.json()["detail"]
    assert (project_dir / "manifest.json").read_text(encoding="utf-8") == manifest_before

    # Blank / whitespace ID -> 400 and manifest.json unchanged
    blank_res = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"simulation_ids": ["   "]},
    )
    assert blank_res.status_code == 400
    assert (project_dir / "manifest.json").read_text(encoding="utf-8") == manifest_before

    # Missing explicit artifact_id -> 404
    missing_art_res = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"artifact_id": "art-sims-missing", "simulation_ids": ["learn-math:calculus"]},
    )
    assert missing_art_res.status_code == 404

    # Non-simulation artifact_id -> 404 (cannot overwrite slides artifact)
    slides_res = client.put(
        f"/api/projects/{project_id}/slides",
        json={
            "theme": "col_blue",
            "slides": [
                {"slide_number": 1, "title": "Intro", "subtitle": "S1", "archetype": "hero_title"}
            ],
        },
    )
    assert slides_res.status_code == 200
    slides_art_id = slides_res.json()["id"]
    wrong_tool_res = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"artifact_id": slides_art_id, "simulation_ids": ["learn-math:calculus"]},
    )
    assert wrong_tool_res.status_code == 404

    # Missing project -> 404
    missing_proj_res = client.put(
        "/api/projects/no-such-project/simulations",
        json={"simulation_ids": []},
    )
    assert missing_proj_res.status_code == 404

    # Dynamic SIMS_CATALOG_PATH override -> validates dynamically against custom catalog
    custom_catalog_path = tmp_path / "custom_catalog.json"
    custom_catalog_path.write_text(
        json.dumps(
            {
                "version": "1.0.0",
                "simulations": [
                    {
                        "id": "custom-lab:wave-tank",
                        "source": "custom-lab",
                        "title": "Ripple Tank Simulator",
                        "subject": "physics",
                        "topics": ["waves", "interference"],
                        "grade_levels": ["high"],
                        "entry_point": "wave-tank/index.html",
                        "languages": ["en"],
                        "tech": "html5-canvas",
                        "license": "MIT",
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(settings, "SIMS_CATALOG_PATH", custom_catalog_path)

    custom_ok = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"simulation_ids": ["custom-lab:wave-tank"]},
    )
    assert custom_ok.status_code == 200
    assert custom_ok.json()["files"] == ["/sims/custom-lab/wave-tank/index.html"]

    # Default catalog ID is rejected when overridden catalog doesn't contain it
    custom_reject = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"simulation_ids": ["learn-math:calculus"]},
    )
    assert custom_reject.status_code == 400
