"""End-to-end simulation pipeline & pluggable 3rd-library adapter tests (T-000090)."""
import json
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient
from fastapi.staticfiles import StaticFiles

from backend.core.config import settings
from backend.main import app


def _seed_sims_env(tmp_path: Path):
    sims_dir = tmp_path / "sims"
    projects_dir = tmp_path / "projects"
    projects_dir.mkdir(parents=True, exist_ok=True)

    # Seed macedonia + learn-math + custom-demo (pluggable 3rd library)
    (sims_dir / "macedonia" / "kit").mkdir(parents=True)
    (sims_dir / "macedonia" / "kit" / "runtime.js").write_text("// kit", encoding="utf-8")
    (sims_dir / "macedonia" / "LICENSE").write_text("MIT", encoding="utf-8")
    (sims_dir / "macedonia" / "fisica" / "optica").mkdir(parents=True)
    (sims_dir / "macedonia" / "fisica" / "optica" / "index.en.html").write_text(
        "<html>Optics Sim</html>", encoding="utf-8"
    )

    (sims_dir / "learn-math" / "assets").mkdir(parents=True)
    (sims_dir / "learn-math" / "assets" / "style.css").write_text("body{}", encoding="utf-8")
    (sims_dir / "learn-math" / "src").mkdir(parents=True)
    (sims_dir / "learn-math" / "src" / "app.js").write_text("// lm", encoding="utf-8")
    (sims_dir / "learn-math" / "index.html").write_text("<html>LearnMath</html>", encoding="utf-8")
    (sims_dir / "learn-math" / "LICENSE").write_text("MIT", encoding="utf-8")
    (sims_dir / "learn-math" / "courses" / "geometry").mkdir(parents=True)
    (sims_dir / "learn-math" / "courses" / "geometry" / "index.js").write_text("export default {};", encoding="utf-8")
    (sims_dir / "learn-math" / "courses" / "index.js").write_text("export default [];", encoding="utf-8")

    # Pluggable 3rd library dropped into SIMS_DIR with zero code edits
    (sims_dir / "custom-demo" / "wave-lab").mkdir(parents=True)
    (sims_dir / "custom-demo" / "LICENSE").write_text("Apache-2.0", encoding="utf-8")
    (sims_dir / "custom-demo" / "wave-lab" / "index.html").write_text(
        "<html>Custom Wave Lab</html>", encoding="utf-8"
    )

    catalog = {
        "version": "1.0.0",
        "simulations": [
            {
                "id": "macedonia:optica",
                "source": "macedonia",
                "title": "Geometric Optics Lab",
                "subject": "physics",
                "topics": ["optics", "refraction", "lenses"],
                "grade_levels": ["9-12"],
                "entry_point": "fisica/optica/index.en.html",
                "tech": "html5-threejs",
                "license": "MIT",
            },
            {
                "id": "learn-math:geometry",
                "source": "learn-math",
                "title": "Euclidean Geometry",
                "subject": "mathematics",
                "topics": ["geometry", "triangles"],
                "grade_levels": ["8-10"],
                "entry_point": "index.html#/course/geometry",
                "tech": "html5-es6",
                "license": "MIT",
            },
            {
                "id": "custom-demo:wave-lab",
                "source": "custom-demo",
                "title": "Custom Wave Interference Lab",
                "subject": "physics",
                "topics": ["waves", "interference"],
                "grade_levels": ["10-12"],
                "entry_point": "wave-lab/index.html",
                "tech": "html5-canvas",
                "license": "Apache-2.0",
            },
        ],
    }
    (sims_dir / "catalog.json").write_text(json.dumps(catalog), encoding="utf-8")
    return sims_dir, projects_dir


def test_simulations_e2e_and_pluggable_adapter(tmp_path: Path, monkeypatch):
    sims_dir, projects_dir = _seed_sims_env(tmp_path)
    monkeypatch.setattr(settings, "SIMS_DIR", sims_dir)
    monkeypatch.setattr(settings, "SIMS_CATALOG_PATH", sims_dir / "catalog.json")
    monkeypatch.setattr(settings, "PROJECTS_DIR", projects_dir)

    # Create a project via API
    client = TestClient(app)
    create_resp = client.post("/api/projects", data={"name": "Optics & Waves Chapter", "grade_band": "9-12"})
    assert create_resp.status_code in (200, 201), create_resp.text
    project_id = create_resp.json()["project_id"]

    # Verify catalog lists all 3 sources including pluggable custom-demo
    cat_resp = client.get("/api/simulations/catalog")
    assert cat_resp.status_code == 200
    sources = {s["source"] for s in cat_resp.json()["simulations"]}
    assert {"macedonia", "learn-math", "custom-demo"}.issubset(sources)

    # Filter specifically for pluggable 3rd library
    custom_resp = client.get("/api/simulations/catalog", params={"source": "custom-demo"})
    assert custom_resp.status_code == 200
    assert len(custom_resp.json()["simulations"]) == 1
    assert custom_resp.json()["simulations"][0]["id"] == "custom-demo:wave-lab"

    # Attach macedonia + pluggable custom-demo (leaving learn-math unselected)
    put_resp = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"simulation_ids": ["macedonia:optica", "custom-demo:wave-lab"]},
    )
    assert put_resp.status_code == 200, put_resp.text
    attached = put_resp.json()["source_data"]["simulations"]
    assert [s["id"] for s in attached] == ["macedonia:optica", "custom-demo:wave-lab"]

    # Export offline / Moodle bundle and verify selective inclusion
    exp_resp = client.post(f"/api/projects/{project_id}/export-bundle")
    assert exp_resp.status_code == 200
    zip_out = tmp_path / "out.zip"
    zip_out.write_bytes(exp_resp.content)

    with zipfile.ZipFile(zip_out, "r") as zf:
        names = set(zf.namelist())
        assert "sims/macedonia/fisica/optica/index.en.html" in names
        assert "sims/macedonia/kit/runtime.js" in names
        assert "sims/macedonia/LICENSE" in names
        assert "sims/custom-demo/wave-lab/index.html" in names
        assert "sims/custom-demo/LICENSE" in names
        # Unselected learn-math must NOT be bundled
        assert "sims/learn-math/index.html" not in names


def test_production_sims_static_mount():
    """Verify real SIMS_DIR assets are served with HTTP 200 when present."""
    if not (settings.SIMS_DIR / "macedonia").is_dir() or not (settings.SIMS_DIR / "learn-math").is_dir():
        return
    client = TestClient(app)
    r_lm = client.get("/sims/learn-math/index.html")
    assert r_lm.status_code == 200
    r_cat = client.get("/api/simulations/catalog")
    assert r_cat.status_code == 200
    assert len(r_cat.json().get("simulations", [])) > 0
