import io
import json
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.core.config import settings
from backend.main import app

client = TestClient(app)


def _make_sim_zip(files: dict[str, bytes | str]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for name, content in files.items():
            data = content.encode("utf-8") if isinstance(content, str) else content
            zf.writestr(name, data)
    return buf.getvalue()


@pytest.fixture
def isolated_custom_sims(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    custom_dir = tmp_path / "custom_sims"
    custom_catalog = custom_dir / "catalog.json"
    projects_dir = tmp_path / "projects"
    projects_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(settings, "CUSTOM_SIMS_DIR", custom_dir)
    monkeypatch.setattr(settings, "CUSTOM_SIMS_CATALOG_PATH", custom_catalog)
    monkeypatch.setattr(settings, "PROJECTS_DIR", projects_dir)
    return custom_dir, custom_catalog, projects_dir


def test_custom_url_simulation_lifecycle(isolated_custom_sims):
    # Reject non-HTTPS
    bad_resp = client.post(
        "/api/simulations/custom/url",
        json={
            "title": "Insecure Sim",
            "url": "http://example.com/sim.html",
            "subject": "physics",
        },
    )
    assert bad_resp.status_code == 400

    # Register valid HTTPS simulation
    ok_resp = client.post(
        "/api/simulations/custom/url",
        json={
            "title": "GeoGebra Pendulum",
            "url": "https://www.geogebra.org/m/pendulum-demo",
            "subject": "physics",
            "topics": ["pendulum", "oscillation"],
            "grade_levels": ["Grade 10", "Grade 11"],
            "source": "community",
            "slug": "geogebra-pendulum",
            "thumbnail_url": "https://www.geogebra.org/thumb.png",
        },
    )
    assert ok_resp.status_code == 201, ok_resp.text
    created = ok_resp.json()
    assert created["id"] == "community:geogebra-pendulum"
    assert created["is_custom"] is True
    assert created["entry_point"] == "https://www.geogebra.org/m/pendulum-demo"

    # Explicit duplicate slug rejected with 409
    dup_resp = client.post(
        "/api/simulations/custom/url",
        json={
            "title": "GeoGebra Pendulum",
            "url": "https://www.geogebra.org/m/pendulum-demo",
            "subject": "physics",
            "source": "community",
            "slug": "geogebra-pendulum",
        },
    )
    assert dup_resp.status_code == 409

    # Appears in catalog
    cat_resp = client.get("/api/simulations/catalog", params={"source": "community"})
    assert cat_resp.status_code == 200
    ids = [s["id"] for s in cat_resp.json()["simulations"]]
    assert "community:geogebra-pendulum" in ids

    # Delete custom simulation
    del_resp = client.delete("/api/simulations/custom/community:geogebra-pendulum")
    assert del_resp.status_code == 200
    assert del_resp.json()["id"] == "community:geogebra-pendulum"

    cat_after = client.get("/api/simulations/catalog", params={"source": "community"})
    assert "community:geogebra-pendulum" not in [s["id"] for s in cat_after.json()["simulations"]]


def test_custom_zip_upload_export_and_delete(isolated_custom_sims):
    custom_dir, _, _ = isolated_custom_sims

    # Multi-file ZIP wrapped inside a single folder + macOS junk
    zip_bytes = _make_sim_zip(
        {
            "__MACOSX/._index.html": "junk",
            "my-wave-sim/index.html": "<!doctype html><html><body>Wave</body></html>",
            "my-wave-sim/sim.js": "console.log('wave');",
            "my-wave-sim/thumbnail.png": b"\x89PNG\r\n\x1a\nfake",
        }
    )

    resp = client.post(
        "/api/simulations/custom/zip",
        files={"file": ("my-wave-sim.zip", zip_bytes, "application/zip")},
        data={
            "title": "Custom Wave Lab",
            "subject": "physics",
            "topics": "waves, interference, optics",
            "grade_levels": "Grade 10, Grade 11",
            "source": "community",
            "license": "MIT",
        },
    )
    assert resp.status_code == 201, resp.text
    created = resp.json()
    assert created["id"] == "community:custom-wave-lab"
    assert created["is_custom"] is True
    assert created["entry_point"] == "custom-wave-lab/index.html"
    assert created["thumbnail"] == "custom-wave-lab/thumbnail.png"

    extracted_html = custom_dir / "community" / "custom-wave-lab" / "index.html"
    extracted_js = custom_dir / "community" / "custom-wave-lab" / "sim.js"
    assert extracted_html.is_file()
    assert extracted_js.is_file()

    # Attach custom simulation to project and export Moodle/offline ZIP
    proj_resp = client.post("/api/projects", data={"name": "Waves Chapter"})
    assert proj_resp.status_code == 200
    project_id = proj_resp.json()["project_id"]

    put_resp = client.put(
        f"/api/projects/{project_id}/simulations",
        json={"simulation_ids": ["community:custom-wave-lab"]},
    )
    assert put_resp.status_code == 200, put_resp.text
    assert put_resp.json()["files"] == ["/custom-sims/community/custom-wave-lab/index.html"]

    exp_resp = client.post(f"/api/projects/{project_id}/export-bundle")
    assert exp_resp.status_code == 200
    with zipfile.ZipFile(io.BytesIO(exp_resp.content), "r") as bundle_zf:
        names = set(bundle_zf.namelist())
        assert "sims/community/custom-wave-lab/index.html" in names
        assert "sims/community/custom-wave-lab/sim.js" in names
        sims_html = bundle_zf.read("simulations.html").decode("utf-8")
        assert "./sims/community/custom-wave-lab/index.html" in sims_html

    # Delete cleans up directory & catalog
    del_resp = client.delete("/api/simulations/custom/community:custom-wave-lab")
    assert del_resp.status_code == 200
    assert not extracted_html.exists()


def test_custom_zip_rejects_zip_slip_and_missing_html(isolated_custom_sims):
    zip_slip = _make_sim_zip({"../evil.html": "<html>bad</html>"})
    resp_slip = client.post(
        "/api/simulations/custom/zip",
        files={"file": ("slip.zip", zip_slip, "application/zip")},
        data={"title": "Slip Sim", "subject": "physics"},
    )
    assert resp_slip.status_code == 400

    no_html = _make_sim_zip({"readme.txt": "no html here"})
    resp_no_html = client.post(
        "/api/simulations/custom/zip",
        files={"file": ("nohtml.zip", no_html, "application/zip")},
        data={"title": "No HTML", "subject": "physics"},
    )
    assert resp_no_html.status_code == 400


def test_sample_standalone_sim_is_not_embedded():
    sample_dir = Path("output/wave_interference_lab")
    if not sample_dir.is_dir():
        pytest.skip("Optional output/wave_interference_lab artifact not present")
    assert {"index.html", "style.css", "sim.js", "thumbnail.png"}.issubset(
        {p.name for p in sample_dir.iterdir() if p.is_file()}
    )

    # Confirm it is NOT pre-embedded in the catalog
    cat_data = json.loads(settings.SIMS_CATALOG_PATH.read_text(encoding="utf-8"))
    ids = {s["id"] for s in cat_data["simulations"]}
    assert not any("wave-interference-lab" in sid for sid in ids)
