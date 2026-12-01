import json
from pathlib import Path
from typing import get_args

import pytest
from pydantic import ValidationError
from starlette.testclient import TestClient

from backend.core.config import settings
from backend.main import app
from backend.tools.simulations.models import (
    SimulationCatalog,
    SimulationEntry,
    SubjectType,
    validate_catalog_assets,
)

client = TestClient(app)


def _load_raw_catalog() -> dict:
    assert settings.SIMS_CATALOG_PATH.is_file(), f"Missing catalog at {settings.SIMS_CATALOG_PATH}"
    return json.loads(settings.SIMS_CATALOG_PATH.read_text(encoding="utf-8"))


def test_catalog_files_exist_and_in_sync():
    backend_catalog = settings.SIMS_CATALOG_PATH
    public_catalog = settings.SIMS_DIR / "catalog.json"

    assert backend_catalog.is_file(), f"Missing {backend_catalog}"
    assert public_catalog.is_file(), f"Missing {public_catalog}"

    backend_text = backend_catalog.read_text(encoding="utf-8")
    public_text = public_catalog.read_text(encoding="utf-8")
    assert backend_text == public_text
    assert json.loads(backend_text) == json.loads(public_text)


def test_catalog_schema_counts_and_unique_ids():
    data = _load_raw_catalog()
    catalog = SimulationCatalog(**data)

    assert catalog.total == len(catalog.simulations)
    assert len(catalog.simulations) >= 123

    by_source = {}
    subjects_seen = set()
    ids_seen = set()
    allowed_subjects = set(get_args(SubjectType))

    for entry in catalog.simulations:
        assert entry.id not in ids_seen, f"Duplicate id: {entry.id}"
        ids_seen.add(entry.id)
        assert entry.id.startswith(f"{entry.source}:")
        assert entry.subject in allowed_subjects
        subjects_seen.add(entry.subject)
        by_source[entry.source] = by_source.get(entry.source, 0) + 1
        assert (settings.SIMS_DIR / entry.source / "LICENSE").is_file()

    assert by_source.get("macedonia") == 115
    assert by_source.get("learn-math") == 8
    assert by_source.get("phet") == 46
    assert subjects_seen == allowed_subjects


def test_catalog_assets_exist_on_disk():
    data = _load_raw_catalog()
    catalog = SimulationCatalog(**data)

    validate_catalog_assets(catalog)

    for entry in catalog.simulations:
        source_dir = (settings.SIMS_DIR / entry.source).resolve()
        if not entry.entry_point.startswith("https://"):
            rel_entry = entry.entry_point.split("#", 1)[0]
            entry_file = (source_dir / rel_entry).resolve()
            assert entry_file.is_relative_to(source_dir)
            assert entry_file.is_file(), f"Missing entry_point for {entry.id}: {entry_file}"

        if entry.thumbnail is not None and not entry.thumbnail.startswith("https://"):
            thumb_file = (source_dir / entry.thumbnail).resolve()
            assert thumb_file.is_relative_to(source_dir)
            assert thumb_file.is_file(), f"Missing thumbnail for {entry.id}: {thumb_file}"


def test_catalog_rich_lowercase_topics():
    data = _load_raw_catalog()
    assert len(data["simulations"]) >= 123

    for raw_entry in data["simulations"]:
        topics = raw_entry.get("topics", [])
        assert len(topics) >= 3, f"Expected rich topics for {raw_entry['id']}, got {topics}"
        for tok in topics:
            assert isinstance(tok, str) and tok
            assert tok == tok.strip()
            assert tok == tok.lower(), f"Topic not lowercase in {raw_entry['id']}: {tok!r}"

        assert len(raw_entry.get("grade_levels", [])) >= 1, f"Empty grade_levels in {raw_entry['id']}"
        assert len(raw_entry.get("languages", [])) >= 1, f"Empty languages in {raw_entry['id']}"


def test_simulation_entry_validation_rejects_bad_inputs(tmp_path):
    base = {
        "id": "demo:wave-lab",
        "source": "demo",
        "title": "Wave Lab",
        "subject": "physics",
        "topics": ["waves"],
        "grade_levels": ["Grade 9"],
        "entry_point": "index.html",
        "thumbnail": None,
        "has_teacher_guide": False,
        "has_quiz": False,
        "languages": ["en"],
        "tech": "HTML5 Canvas",
        "license": "MIT",
    }

    # Invalid subject
    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "subject": "history"})

    # Missing source:slug colon
    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "id": "wave-lab"})

    # Mismatched id prefix vs source
    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "id": "other:wave-lab"})

    # Path traversal in entry_point, thumbnail, id, and source
    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "entry_point": "../secret.html"})

    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "thumbnail": "../../secret.png"})

    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "id": "demo:../escape"})

    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "source": "../escape", "id": "../escape:wave"})

    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "source": ".", "id": ".:wave"})

    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "entry_point": "javascript:alert(1)"})

    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "entry_point": "."})

    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "entry_point": "./"})

    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "thumbnail": "javascript:alert(1)"})

    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "thumbnail": "data:text/html,hi"})

    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "thumbnail": "."})

    with pytest.raises(ValidationError):
        SimulationEntry(**{**base, "thumbnail": "./"})

    # Duplicate IDs in SimulationCatalog
    valid_entry = SimulationEntry(**base)
    with pytest.raises(ValidationError):
        SimulationCatalog(simulations=[valid_entry, valid_entry])

    # Missing asset on disk fails validate_catalog_assets
    (tmp_path / "demo").mkdir()
    with pytest.raises(FileNotFoundError):
        validate_catalog_assets(SimulationCatalog(simulations=[valid_entry]), sims_dir=tmp_path)


def test_catalog_api_unfiltered_and_filters():
    res_all = client.get("/api/simulations/catalog")
    assert res_all.status_code == 200
    payload = res_all.json()
    assert payload["version"]
    assert payload["total"] == len(payload["simulations"])
    assert payload["total"] >= 123

    res_math = client.get("/api/simulations/catalog", params={"subject": "mathematics"})
    assert res_math.status_code == 200
    math_data = res_math.json()
    assert math_data["total"] == 18
    assert all(s["source"] in {"learn-math", "phet"} and s["subject"] == "mathematics" for s in math_data["simulations"])

    res_chem = client.get("/api/simulations/catalog", params={"subject": "chemistry"})
    assert res_chem.status_code == 200
    chem_data = res_chem.json()
    assert chem_data["total"] > 0
    assert all(s["subject"] == "chemistry" for s in chem_data["simulations"])

    res_mac = client.get("/api/simulations/catalog", params={"source": "macedonia"})
    assert res_mac.status_code == 200
    assert res_mac.json()["total"] == 115

    res_lm = client.get("/api/simulations/catalog", params={"source": "learn-math"})
    assert res_lm.status_code == 200
    assert res_lm.json()["total"] == 8

    res_q_lower = client.get("/api/simulations/catalog", params={"q": "titration"})
    res_q_upper = client.get("/api/simulations/catalog", params={"q": "TITRATION"})
    assert res_q_lower.status_code == 200
    assert res_q_upper.status_code == 200
    assert res_q_lower.json()["total"] > 0
    assert res_q_lower.json() == res_q_upper.json()

    res_calc = client.get("/api/simulations/catalog", params={"q": "calculus"})
    assert res_calc.status_code == 200
    assert any(s["id"] == "learn-math:calculus" for s in res_calc.json()["simulations"])

    res_combo = client.get(
        "/api/simulations/catalog",
        params={"source": "macedonia", "subject": "physics", "q": "circuit"},
    )
    assert res_combo.status_code == 200
    combo_data = res_combo.json()
    assert combo_data["total"] >= 1
    assert all(s["source"] == "macedonia" and s["subject"] == "physics" for s in combo_data["simulations"])

    res_empty = client.get(
        "/api/simulations/catalog",
        params={"source": "learn-math", "subject": "chemistry"},
    )
    assert res_empty.status_code == 200
    assert res_empty.json()["total"] == 0
    assert res_empty.json()["simulations"] == []


def test_catalog_api_dynamic_settings_override(monkeypatch, tmp_path):
    custom_catalog = tmp_path / "catalog.json"
    custom_payload = {
        "version": "2.0.0-test",
        "simulations": [
            {
                "id": "custom-alpha:wave-lab",
                "source": "custom-alpha",
                "title": "Wave Lab",
                "title_es": None,
                "subject": "physics",
                "topics": ["waves", "optics"],
                "grade_levels": ["Grade 10"],
                "entry_point": "index.html",
                "thumbnail": None,
                "has_teacher_guide": False,
                "has_quiz": True,
                "languages": ["en"],
                "tech": "HTML5 Canvas",
                "license": "MIT",
            },
            {
                "id": "custom-beta:cell-lab",
                "source": "custom-beta",
                "title": "Cell Lab",
                "title_es": None,
                "subject": "biology",
                "topics": ["cell", "organelles"],
                "grade_levels": ["Grade 8"],
                "entry_point": "index.html",
                "thumbnail": None,
                "has_teacher_guide": True,
                "has_quiz": False,
                "languages": ["en"],
                "tech": "Three.js / WebGL",
                "license": "Apache-2.0",
            },
        ],
    }
    custom_catalog.write_text(json.dumps(custom_payload), encoding="utf-8")

    monkeypatch.setattr(settings, "SIMS_CATALOG_PATH", custom_catalog)
    res = client.get("/api/simulations/catalog")
    assert res.status_code == 200
    data = res.json()
    assert data["version"] == "2.0.0-test"
    assert data["total"] == 2
    assert [s["id"] for s in data["simulations"]] == [
        "custom-alpha:wave-lab",
        "custom-beta:cell-lab",
    ]

    monkeypatch.setattr(settings, "SIMS_CATALOG_PATH", tmp_path / "missing_catalog.json")
    res_missing = client.get("/api/simulations/catalog")
    assert res_missing.status_code == 404


def test_doctor_simulations_ready():
    res = client.get("/api/doctor")
    assert res.status_code == 200
    data = res.json()
    sims = data["components"]["simulations"]
    assert sims["status"] == "ok"
    assert sims["catalog_ready"] is True
    assert "macedonia" in sims["sources"]
    assert "learn-math" in sims["sources"]
