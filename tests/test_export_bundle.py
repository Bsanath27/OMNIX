"""Tests for selective offline classroom and Moodle export bundler (T-000089)."""
import json
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from backend.core.config import settings
from backend.main import app
from backend.services.export_bundle import build_offline_classroom_bundle


def _make_mock_sims_dir(base: Path) -> Path:
    sims = base / "sims"
    # macedonia shared + 2 sims (1 quimica-general, 1 fisica)
    (sims / "macedonia" / "kit").mkdir(parents=True)
    (sims / "macedonia" / "kit" / "three.js").write_text("// three", encoding="utf-8")
    (sims / "macedonia" / "LICENSE").write_text("MIT", encoding="utf-8")
    (sims / "macedonia" / "quimica-general" / "shared").mkdir(parents=True)
    (sims / "macedonia" / "quimica-general" / "shared" / "suite.css").write_text("body{}", encoding="utf-8")
    (sims / "macedonia" / "quimica-general" / "tabla").mkdir(parents=True)
    (sims / "macedonia" / "quimica-general" / "tabla" / "index.html").write_text("<html>Tabla</html>", encoding="utf-8")
    (sims / "macedonia" / "fisica" / "optica").mkdir(parents=True)
    (sims / "macedonia" / "fisica" / "optica" / "index.html").write_text("<html>Optica</html>", encoding="utf-8")
    (sims / "macedonia" / "biologia" / "unmatched").mkdir(parents=True)
    (sims / "macedonia" / "biologia" / "unmatched" / "index.html").write_text("<html>Unmatched</html>", encoding="utf-8")

    # learn-math shared + 2 courses (1 matched, 1 unmatched)
    (sims / "learn-math" / "assets").mkdir(parents=True)
    (sims / "learn-math" / "assets" / "app.js").write_text("// app", encoding="utf-8")
    (sims / "learn-math" / "src").mkdir(parents=True)
    (sims / "learn-math" / "src" / "main.js").write_text("// main", encoding="utf-8")
    (sims / "learn-math" / "index.html").write_text("<html>LearnMath</html>", encoding="utf-8")
    (sims / "learn-math" / "LICENSE").write_text("MIT", encoding="utf-8")
    (sims / "learn-math" / "courses").mkdir(parents=True)
    (sims / "learn-math" / "courses" / "index.js").write_text("export default [];", encoding="utf-8")
    (sims / "learn-math" / "courses" / "algebra").mkdir(parents=True)
    (sims / "learn-math" / "courses" / "algebra" / "lesson.json").write_text("{}", encoding="utf-8")
    (sims / "learn-math" / "courses" / "calculus").mkdir(parents=True)
    (sims / "learn-math" / "courses" / "calculus" / "lesson.json").write_text("{}", encoding="utf-8")
    return sims


def _make_mock_project(projects_dir: Path, project_id: str) -> Path:
    p_dir = projects_dir / project_id
    (p_dir / "slides").mkdir(parents=True)
    (p_dir / "slides" / "slides.pptx").write_bytes(b"PK\x03\x04pptx")
    (p_dir / "quizzes").mkdir(parents=True)
    (p_dir / "quizzes" / "quiz_player.html").write_text("<html>Quiz</html>", encoding="utf-8")
    (p_dir / "video").mkdir(parents=True)
    (p_dir / "video" / "lesson.mp4").write_bytes(b"mp4")
    (p_dir / "outline.json").write_text('{"title":"Optics"}', encoding="utf-8")
    (p_dir / "passages.json").write_text("[]", encoding="utf-8")

    manifest = {
        "id": project_id,
        "name": "Optics & Algebra",
        "artifacts": {
            "art-sims": {
                "id": "art-sims",
                "tool_name": "simulations",
                "source_data": {
                    "simulations": [
                        {
                            "id": "macedonia:tabla",
                            "source": "macedonia",
                            "title": "Periodic Table",
                            "subject": "chemistry",
                            "entry_point": "quimica-general/tabla/index.html",
                            "license": "MIT",
                        },
                        {
                            "id": "learn-math:algebra",
                            "source": "learn-math",
                            "title": "Algebra Basics",
                            "subject": "mathematics",
                            "entry_point": "index.html#/course/algebra",
                            "license": "MIT",
                        },
                    ]
                },
            }
        },
    }
    (p_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    return p_dir


def test_selective_offline_bundle_contents(tmp_path: Path):
    sims_dir = _make_mock_sims_dir(tmp_path)
    projects_dir = tmp_path / "projects"
    _make_mock_project(projects_dir, "proj-1")

    zip_path = build_offline_classroom_bundle("proj-1", projects_dir=projects_dir, sims_dir=sims_dir)
    assert zip_path.is_file()

    with zipfile.ZipFile(zip_path, "r") as zf:
        names = set(zf.namelist())
        # Deliverables
        assert "slides/slides.pptx" in names
        assert "quizzes/quiz_player.html" in names
        assert "video/lesson.mp4" in names
        assert "outline.json" in names
        assert "passages.json" in names
        assert "index.html" in names
        assert "simulations.html" in names

        # Matched macedonia + shared kit + quimica-general/shared
        assert "sims/macedonia/LICENSE" in names
        assert "sims/macedonia/kit/three.js" in names
        assert "sims/macedonia/quimica-general/shared/suite.css" in names
        assert "sims/macedonia/quimica-general/tabla/index.html" in names
        # Unmatched macedonia sims must be absent
        assert "sims/macedonia/fisica/optica/index.html" not in names
        assert "sims/macedonia/biologia/unmatched/index.html" not in names

        # Matched learn-math + shared runtime
        assert "sims/learn-math/LICENSE" in names
        assert "sims/learn-math/index.html" in names
        assert "sims/learn-math/assets/app.js" in names
        assert "sims/learn-math/src/main.js" in names
        assert "sims/learn-math/courses/index.js" in names
        assert "sims/learn-math/courses/algebra/lesson.json" in names
        # Unmatched learn-math course must be absent
        assert "sims/learn-math/courses/calculus/lesson.json" not in names

        index_html = zf.read("index.html").decode("utf-8")
        sims_html = zf.read("simulations.html").decode("utf-8")
        assert "http://" not in index_html and "https://" not in index_html
        assert "http://" not in sims_html and "https://" not in sims_html
        assert "./sims/macedonia/quimica-general/tabla/index.html" in index_html
        assert "./sims/learn-math/index.html#/course/algebra" in sims_html


def test_export_bundle_endpoint(tmp_path: Path, monkeypatch):
    sims_dir = _make_mock_sims_dir(tmp_path)
    projects_dir = tmp_path / "projects"
    _make_mock_project(projects_dir, "proj-api")

    monkeypatch.setattr(settings, "PROJECTS_DIR", projects_dir)
    monkeypatch.setattr(settings, "SIMS_DIR", sims_dir)

    client = TestClient(app)
    resp = client.post("/api/projects/proj-api/export-bundle")
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("application/zip")
    assert len(resp.content) > 200

    resp_404 = client.post("/api/projects/nonexistent-proj/export-bundle")
    assert resp_404.status_code == 404
