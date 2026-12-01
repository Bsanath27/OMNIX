import asyncio
import json
from pathlib import Path

import pytest
from starlette.testclient import TestClient

from backend.core.config import settings
from backend.core.models import ArtifactStatus
from backend.core.registry import ExecutionContext, registry
from backend.main import app
from backend.tools.simulations import (
    SimulationBrief,
    SimulationMatcher,
    SimulationTool,
    simulation_tool_instance,
)
from backend.tools.simulations.engine import (
    extract_canonical_subjects,
    normalize_and_stem,
    stem_token,
)

client = TestClient(app)


def test_stemming_and_normalization_pairs_and_stopwords():
    expected_pairs = [
        ("derivatives", "derivative", "derivativ"),
        ("titrations", "titration", "titrat"),
        ("integrals", "integral", "integral"),
        ("optics", "optical", "optic"),
        ("kinematics", "kinematic", "kinemat"),
        ("circuits", "circuit", "circuit"),
        ("lenses", "lens", "lens"),
        ("waves", "wave", "wav"),
        ("pendulums", "pendulum", "pendulum"),
        ("matrices", "matrix", "matrix"),
    ]
    for plural, singular, expected_stem in expected_pairs:
        assert stem_token(plural) == expected_stem
        assert stem_token(singular) == expected_stem

    # Short STEM tokens preserved while meta terms like 3D / virtual / simulator are dropped
    stems = normalize_and_stem("3D Virtual Interactive Lab: pH, AC/DC, 2D DNA ATP Ohm Ion Gas Law")
    for tok in ("ph", "ac", "dc", "2d", "dna", "atp", "ohm", "ion", "gas", "law"):
        assert tok in stems
    for meta in ("3d", "virtual", "interactive", "lab"):
        assert meta not in stems

    # Whole-token matching prevents substring false positives like "gene" -> "general"
    gene_stems = set(normalize_and_stem("gene"))
    general_stems = set(normalize_and_stem("general chemistry"))
    assert not (gene_stems & general_stems)


def test_subject_normalization_aliases_and_generic_defaults():
    assert extract_canonical_subjects("General Science") == set()
    assert extract_canonical_subjects("Science") == set()
    assert extract_canonical_subjects("STEM") == set()
    assert extract_canonical_subjects("Physics") == {"physics"}
    assert extract_canonical_subjects("AP Chem") == {"chemistry"}
    assert extract_canonical_subjects("Bio") == {"biology"}
    assert extract_canonical_subjects("Earth Science & Geology") == {"earth"}
    assert extract_canonical_subjects("Calculus & Linear Algebra Math") == {"mathematics"}


def test_matching_across_stem_subjects():
    matcher = SimulationMatcher()

    chem = matcher.match(SimulationBrief(topic="Acid-Base Titrations", subject="Chemistry"))
    assert len(chem.simulations) >= 1
    assert chem.simulations[0].id == "macedonia:quimica-general/acido-base-titulacion"
    assert chem.match_scores[chem.simulations[0].id] >= 5.0

    optics = matcher.match(SimulationBrief(topic="Optical Lenses and the Human Eye", subject="Physics"))
    assert len(optics.simulations) >= 1
    assert optics.simulations[0].id == "macedonia:fisica/optica-ojo"

    kinematics = matcher.match(SimulationBrief(topic="Kinematics and Accelerated Motion", subject="Physics"))
    assert len(kinematics.simulations) >= 1
    assert kinematics.simulations[0].id == "macedonia:fisica/cinematica"

    circuits = matcher.match(SimulationBrief(topic="Series and Parallel Electric Circuits", subject="Physics"))
    assert len(circuits.simulations) >= 1
    assert circuits.simulations[0].id == "macedonia:fisica/circuitos"

    biology = matcher.match(SimulationBrief(topic="DNA Replication and Mitosis", subject="Biology"))
    bio_ids = [s.id for s in biology.simulations]
    assert "macedonia:biologia/adn" in bio_ids
    assert "macedonia:biologia/mitosis-meiosis" in bio_ids

    calculus = matcher.match(SimulationBrief(topic="Calculus Derivatives and Integrals", subject="Mathematics"))
    assert len(calculus.simulations) >= 1
    assert calculus.simulations[0].id == "learn-math:calculus"

    earth = matcher.match(SimulationBrief(topic="Earthquakes Plate Tectonics Volcanoes", subject="Earth Science"))
    assert len(earth.simulations) >= 1
    assert earth.simulations[0].id == "macedonia:ciencias-tierra/tectonica-sismos"


def test_gene_does_not_falsely_match_general_chemistry():
    matcher = SimulationMatcher(min_score=2.0)
    res = matcher.match(SimulationBrief(topic="Gene Regulation", subject="Biology"))
    assert len(res.simulations) >= 1
    assert all(s.subject == "biology" for s in res.simulations)


def test_weighted_outline_scoring_and_missing_outline_fallback(tmp_path):
    matcher = SimulationMatcher(min_score=1.0)

    # No outline.json in project dir -> defensive None
    assert matcher.load_outline(tmp_path) is None
    # Malformed outline.json -> defensive None
    (tmp_path / "outline.json").write_text("{not valid json", encoding="utf-8")
    assert matcher.load_outline(tmp_path) is None

    # Exact weighted scoring check using isolated custom catalog
    custom_catalog = tmp_path / "weighted_catalog.json"
    custom_catalog.write_text(
        json.dumps(
            {
                "version": "1.0.0",
                "simulations": [
                    {
                        "id": "custom-lib:titration-sim",
                        "source": "custom-lib",
                        "title": "Acid Base Titration",
                        "subject": "chemistry",
                        "topics": ["titration", "ph", "equivalence"],
                        "grade_levels": ["Grade 11"],
                        "entry_point": "titration.html",
                        "languages": ["en"],
                        "tech": "HTML5 Canvas",
                        "license": "MIT",
                    },
                    {
                        "id": "custom-lib:vocab-only-sim",
                        "source": "custom-lib",
                        "title": "Indicator Color Lab",
                        "subject": "physics",
                        "topics": ["indicator"],
                        "grade_levels": ["Grade 11"],
                        "entry_point": "indicator.html",
                        "languages": ["en"],
                        "tech": "HTML5 Canvas",
                        "license": "MIT",
                    },
                ],
            }
        ),
        encoding="utf-8",
    )
    weighted_matcher = SimulationMatcher(catalog_path=custom_catalog, min_score=1.0)

    outline = {
        "title": "Chapter 4",
        "subject": "Chemistry",
        "concepts": [{"concept": "Titration", "explanation": "Quantitative neutralization"}],
        "vocabulary": [{"term": "pH", "definition": "Logarithmic acidity"}, {"term": "indicator", "definition": "Color dye"}],
        "learning_objectives": ["Determine equivalence point"],
    }
    outline_path = tmp_path / "outline.json"
    outline_path.write_text(json.dumps(outline), encoding="utf-8")
    loaded_outline = SimulationMatcher.load_outline(tmp_path)
    assert loaded_outline is not None

    # Empty topic: concept ("titration"=2.0) + vocab ("ph"=1.0) + objective ("equivalence"=1.0) + subject (3.0) = 7.0
    # Vocab-only sim in non-matching subject ("physics"): vocab ("indicator"=1.0) + subject (0.0) = 1.0
    res = weighted_matcher.match(SimulationBrief(topic="", subject="General Science"), outline=loaded_outline)
    assert [s.id for s in res.simulations] == ["custom-lib:titration-sim", "custom-lib:vocab-only-sim"]
    assert res.match_scores["custom-lib:titration-sim"] == 7.0
    assert res.match_scores["custom-lib:vocab-only-sim"] == 1.0

    # Configurable min_score via match(..., min_score=2.0) filters vocab-only (1.0)
    res_filtered = weighted_matcher.match(
        SimulationBrief(topic="", subject="General Science"),
        outline=loaded_outline,
        min_score=2.0,
    )
    assert [s.id for s in res_filtered.simulations] == ["custom-lib:titration-sim"]

    # Configurable min_score via brief.parameters["min_score"]
    res_param = weighted_matcher.match(
        SimulationBrief(topic="", subject="General Science", parameters={"min_score": 5.0}),
        outline=loaded_outline,
    )
    assert [s.id for s in res_param.simulations] == ["custom-lib:titration-sim"]


def test_empty_non_matching_and_max_results():
    matcher = SimulationMatcher()

    assert matcher.match(SimulationBrief(topic="", subject="Physics")).simulations == []
    assert matcher.match(SimulationBrief(topic="xyznonexistenttopic", subject="Physics")).simulations == []
    assert matcher.match(SimulationBrief(topic="Medieval Poetry", subject="Physics")).simulations == []
    assert (
        matcher.match(
            SimulationBrief(topic="Create a 3D interactive virtual simulation lab", subject="Physics")
        ).simulations
        == []
    )
    assert "model" in normalize_and_stem("atomic model")

    capped = matcher.match(SimulationBrief(topic="Acid Base Reaction", subject="Chemistry", max_results=2))
    assert len(capped.simulations) <= 2

    zero_cap = matcher.match(SimulationBrief(topic="Acid Base Reaction", subject="Chemistry", max_results=0))
    assert zero_cap.simulations == []
    assert zero_cap.match_scores == {}


def test_invalid_min_score_rejected(tmp_path):
    matcher = SimulationMatcher()
    tool = SimulationTool()
    ctx = ExecutionContext(project_id="proj-bad-threshold", project_dir=str(tmp_path))

    for bad_val in (float("nan"), float("inf"), -1.0, True, "not-float"):
        with pytest.raises(ValueError, match="Invalid min_score"):
            matcher.match(
                SimulationBrief(
                    topic="Electric Circuits",
                    subject="Physics",
                    parameters={"min_score": bad_val},
                )
            )

        with pytest.raises(ValueError, match="Invalid min_score"):
            matcher.match(
                SimulationBrief(topic="Electric Circuits", subject="Physics"),
                min_score=bad_val,  # type: ignore[arg-type]
            )

        failed_art = asyncio.run(
            tool.run(
                SimulationBrief(
                    topic="Electric Circuits",
                    subject="Physics",
                    parameters={"min_score": bad_val},
                ),
                ctx,
            )
        )
        assert failed_art.status == ArtifactStatus.FAILED
        assert failed_art.files == []
        assert "Invalid min_score" in (failed_art.error_message or "")


def test_selected_ids_override_and_unknown_id_error(tmp_path):
    matcher = SimulationMatcher()

    chosen = ["learn-math:calculus", "macedonia:fisica/circuitos", "learn-math:calculus"]
    res = matcher.match(SimulationBrief(topic="Anything", selected_ids=chosen))
    assert [s.id for s in res.simulations] == ["learn-math:calculus", "macedonia:fisica/circuitos"]
    assert res.match_scores == {
        "learn-math:calculus": 1.0,
        "macedonia:fisica/circuitos": 1.0,
    }

    with pytest.raises(ValueError, match="Unknown simulation id"):
        matcher.match(SimulationBrief(topic="", selected_ids=["missing:does-not-exist"]))

    tool = SimulationTool()
    ctx = ExecutionContext(project_id="proj-err", project_dir=str(tmp_path))
    failed_art = asyncio.run(
        tool.run(SimulationBrief(topic="Broken Selection", selected_ids=["missing:does-not-exist"]), ctx)
    )
    assert failed_art.status == ArtifactStatus.FAILED
    assert failed_art.files == []
    assert "Unknown simulation id" in (failed_art.error_message or "")


def test_dynamic_catalog_override_zero_hardcoding(monkeypatch, tmp_path):
    custom_catalog = tmp_path / "custom_sims_catalog.json"
    custom_catalog.write_text(
        json.dumps(
            {
                "version": "9.9.9",
                "simulations": [
                    {
                        "id": "custom-demo:quantum-oscillator",
                        "source": "custom-demo",
                        "title": "Quantum Harmonic Oscillator",
                        "subject": "physics",
                        "topics": ["quantum", "oscillator", "wavefunction"],
                        "grade_levels": ["Grade 12"],
                        "entry_point": "quantum/index.html",
                        "thumbnail": "quantum/thumb.png",
                        "has_teacher_guide": False,
                        "has_quiz": False,
                        "languages": ["en"],
                        "tech": "WebGL",
                        "license": "MIT",
                    }
                ],
            }
        ),
        encoding="utf-8",
    )

    monkeypatch.setattr(settings, "SIMS_CATALOG_PATH", custom_catalog)

    matcher = SimulationMatcher()
    res = matcher.match(SimulationBrief(topic="Quantum Oscillator", subject="Physics"))
    assert [s.id for s in res.simulations] == ["custom-demo:quantum-oscillator"]
    assert res.simulations[0].source == "custom-demo"

    tool = SimulationTool()
    ctx = ExecutionContext(project_id="proj-custom", project_dir=str(tmp_path))
    art = asyncio.run(tool.run(SimulationBrief(topic="Quantum Oscillator", subject="Physics"), ctx))
    assert art.status == ArtifactStatus.NEEDS_REVIEW
    assert art.files == ["/sims/custom-demo/quantum/index.html"]
    assert art.source_data["matcher_mode"] == "deterministic_keyword"
    assert art.cost_estimate_usd == 0.0


def test_zero_llm_calls_during_matching(monkeypatch):
    import backend.core.llm as llm_mod

    def _forbid(*args, **kwargs):
        raise AssertionError("SimulationMatcher must never call LLM")

    monkeypatch.setattr(llm_mod, "call_llm", _forbid)
    matcher = SimulationMatcher()
    res = matcher.match(SimulationBrief(topic="Electric Circuits", subject="Physics"))
    assert len(res.simulations) >= 1


def test_tools_api_schema_and_run_endpoint(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "PROJECTS_DIR", tmp_path)

    # 1. GET /api/tools exposes "simulations" with expected schema defaults
    assert registry.get("simulations") is simulation_tool_instance
    tools_res = client.get("/api/tools")
    assert tools_res.status_code == 200
    tools_list = tools_res.json()
    sim_tool_meta = next((t for t in tools_list if t["name"] == "simulations"), None)
    assert sim_tool_meta is not None
    props = sim_tool_meta["schema"]["properties"]
    assert props["max_results"]["default"] == 4
    assert props["selected_ids"]["default"] == []
    assert props["topic"]["default"] == ""

    # 2. Create an isolated project under tmp_path
    create_res = client.post("/api/projects", data={"name": "Titration Chapter"})
    assert create_res.status_code == 200
    project_id = create_res.json()["project_id"]

    project_dir = tmp_path / project_id
    outline = {
        "title": "Acid-Base Equilibria",
        "subject": "Chemistry",
        "grade_level": "Grade 11",
        "summary": "Neutralization and titration curves",
        "learning_objectives": ["Analyze titration curves and equivalence points"],
        "concepts": [{"concept": "Acid-Base Titration", "explanation": "Stoichiometric neutralization"}],
        "vocabulary": [{"term": "pH", "definition": "Negative log of hydronium ion concentration"}],
    }
    (project_dir / "outline.json").write_text(json.dumps(outline), encoding="utf-8")

    # 3. POST /api/tools/simulations/run executes deterministically and updates manifest.json
    run_res = client.post(
        f"/api/tools/simulations/run?project_id={project_id}",
        json={
            "topic": "Titrations",
            "subject": "Chemistry",
            "grade_level": "Grade 11",
            "max_results": 3,
        },
    )
    assert run_res.status_code == 200
    artifact = run_res.json()
    assert artifact["tool_name"] == "simulations"
    assert artifact["project_id"] == project_id
    assert artifact["status"] == "needs_review"
    assert artifact["cost_estimate_usd"] == 0.0
    assert artifact["source_data"]["matcher_mode"] == "deterministic_keyword"
    assert len(artifact["source_data"]["simulations"]) >= 1
    assert artifact["source_data"]["simulations"][0]["id"] == "macedonia:quimica-general/acido-base-titulacion"
    assert artifact["files"][0] == "/sims/macedonia/quimica-general/acido-base-titulacion/index.en.html"
    assert artifact["source_data"]["match_scores"]["macedonia:quimica-general/acido-base-titulacion"] >= 5.0

    # Verify persisted in manifest.json
    manifest_data = json.loads((project_dir / "manifest.json").read_text(encoding="utf-8"))
    assert artifact["id"] in manifest_data["artifacts"]

    # 4. Unknown selected_ids returns FAILED artifact cleanly
    fail_res = client.post(
        f"/api/tools/simulations/run?project_id={project_id}",
        json={"topic": "Manual", "selected_ids": ["nonexistent:sim"]},
    )
    assert fail_res.status_code == 200
    failed_artifact = fail_res.json()
    assert failed_artifact["status"] == "failed"
    assert "Unknown simulation id" in (failed_artifact["error_message"] or "")
