"""Isolated fixtures and opaque-box helpers for OMNIX STEM simulations E2E tests.

IMPORTANT (Pre-M4 Collection Safety):
- Keep module top-level imports restricted to stdlib and ``pytest``.
- Import ``backend.core.config.settings`` and ``backend.main`` inside fixtures
  so ``pytest --collect-only tests/e2e/simulations`` succeeds before M1-M4 finish.
- Use distinct fixture names to avoid colliding with ``tests/e2e/conftest.py``.
"""

from contextlib import contextmanager
import functools
import http.server
import importlib
import io
import json
from pathlib import Path
import re
import shutil
import socketserver
import subprocess
import sys
import threading
from typing import Any, Callable, Dict, Generator, Iterable, List, Optional, Tuple
from urllib.parse import unquote
import zipfile

import pytest

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent.parent
FRONTEND_DIR = PROJECT_ROOT / "frontend"


# ---------------------------------------------------------------------------
# Environment & App Isolation Fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def isolated_projects_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Redirect ``settings.PROJECTS_DIR`` to an isolated temp folder."""
    from backend.core.config import settings

    proj_root = tmp_path / "projects"
    proj_root.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(settings, "PROJECTS_DIR", proj_root)
    return proj_root


@pytest.fixture
def offline_llm_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    """Force deterministic offline fallback (``get_active_llm_provider() == 'none'``)."""
    from backend.core.config import settings

    monkeypatch.setattr(settings, "LLM", "")
    for attr in (
        "GOOGLE_API_KEY",
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
        "GROQ_API_KEY",
        "OPENROUTER_API_KEY",
        "CLOUDFLARE_API_TOKEN",
    ):
        if hasattr(settings, attr):
            monkeypatch.setattr(settings, attr, "")


@pytest.fixture
def sim_client(isolated_projects_dir: Path) -> Generator[Any, None, None]:
    """FastAPI TestClient backed by isolated ``PROJECTS_DIR``."""
    from starlette.testclient import TestClient
    import backend.main

    with TestClient(backend.main.app) as client:
        yield client


@pytest.fixture
def sim_project(
    sim_client: Any,
    isolated_projects_dir: Path,
) -> Callable[..., Dict[str, Any]]:
    """Factory creating isolated chapter projects via HTTP ``POST /api/projects``."""

    def _create(
        name: str = "Sim E2E Chapter",
        outline: Optional[Dict[str, Any]] = None,
        passages: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        resp = sim_client.post("/api/projects", data={"name": name})
        assert resp.status_code == 200, f"Project creation failed: {resp.status_code} {resp.text}"
        manifest = resp.json()
        project_id = manifest["project_id"]
        project_dir = isolated_projects_dir / project_id

        if passages is not None:
            passages_path = project_dir / "passages.json"
            passages_path.write_text(json.dumps(passages, indent=2), encoding="utf-8")

        if outline is not None:
            outline_path = project_dir / "outline.json"
            outline_path.write_text(json.dumps(outline, indent=2), encoding="utf-8")
            manifest_path = project_dir / "manifest.json"
            if manifest_path.exists():
                m_data = json.loads(manifest_path.read_text(encoding="utf-8"))
                m_data["outline"] = outline
                manifest_path.write_text(json.dumps(m_data, indent=2), encoding="utf-8")
                manifest = m_data

        return {
            "project_id": project_id,
            "project_dir": project_dir,
            "manifest": manifest,
        }

    return _create


def _current_sims_mount_dir(app_obj: Any) -> Optional[Path]:
    """Return the directory currently mounted at ``/sims`` on ``app_obj``, if any."""
    for route in getattr(app_obj, "routes", []):
        if getattr(route, "path", None) == "/sims" and hasattr(route, "app"):
            directory = getattr(route.app, "directory", None)
            if directory is not None:
                return Path(directory)
    return None


@pytest.fixture(scope="session")
def frontend_build_result() -> Dict[str, Any]:
    """Run ``npm --prefix frontend run build`` once per session and return build artifacts."""
    dist_dir = FRONTEND_DIR / "dist"
    existed_before = dist_dir.exists()
    proc = subprocess.run(
        ["npm", "--prefix", str(FRONTEND_DIR), "run", "build"],
        capture_output=True,
        text=True,
        timeout=180,
        cwd=str(PROJECT_ROOT),
    )
    assets_dir = dist_dir / "assets"
    sims_dir = dist_dir / "sims"
    newly_created = (not existed_before) and dist_dir.exists()
    if proc.returncode == 0 and newly_created and "backend.main" in sys.modules:
        importlib.reload(sys.modules["backend.main"])
    return {
        "returncode": proc.returncode,
        "stdout": proc.stdout,
        "stderr": proc.stderr,
        "dist_dir": dist_dir,
        "assets_dir": assets_dir,
        "sims_dir": sims_dir,
        "newly_created": newly_created,
    }


@pytest.fixture
def isolated_sims_env(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Generator[Dict[str, Any], None, None]:
    """Create an isolated ``SIMS_DIR`` + ``SIMS_CATALOG_PATH`` with a pluggable ``custom-demo`` source.

    Does NOT mutate ``frontend/public/sims/`` or ``backend/tools/simulations/simulations_catalog.json``.
    Copies only lightweight runtime subsets of ``macedonia``/``learn-math`` if present (or creates
    lightweight mirrors) plus a full drop-in ``custom-demo`` library.
    """
    from backend.core.config import settings

    real_sims_dir = Path(settings.SIMS_DIR)
    real_catalog_path = Path(settings.SIMS_CATALOG_PATH)

    iso_sims_dir = tmp_path / "sims"
    iso_sims_dir.mkdir(parents=True, exist_ok=True)

    # Copy baseline catalog if available, else start from an empty catalog structure
    if real_catalog_path.is_file():
        catalog_data = json.loads(real_catalog_path.read_text(encoding="utf-8"))
    else:
        catalog_data = {"version": "1.0", "simulations": []}

    # Mirror existing source top-level directories lightly (symlinks for disk economy in Python/zip ops)
    if real_sims_dir.is_dir():
        for child in real_sims_dir.iterdir():
            if child.is_dir() and not child.name.startswith("."):
                target = iso_sims_dir / child.name
                if not target.exists():
                    target.symlink_to(child, target_is_directory=True)

    # Create genuine pluggable 3rd-party library directory "custom-demo"
    custom_dir = iso_sims_dir / "custom-demo"
    pendulum_dir = custom_dir / "pendulum-lab"
    wave_dir = custom_dir / "wave-tank"
    pendulum_dir.mkdir(parents=True, exist_ok=True)
    wave_dir.mkdir(parents=True, exist_ok=True)

    (custom_dir / "LICENSE").write_text(
        "MIT License\n\nCopyright (c) 2026 Custom Demo Labs\nPermission is hereby granted, free of charge.\n",
        encoding="utf-8",
    )
    (pendulum_dir / "index.html").write_text(
        "<!doctype html><html lang='en'><head><meta charset='utf-8'>"
        "<title>Custom Demo Pendulum Lab</title></head>"
        "<body><h1>Custom Demo Pendulum Lab</h1><script src='sim.js'></script></body></html>",
        encoding="utf-8",
    )
    (pendulum_dir / "sim.js").write_text(
        "window.__CUSTOM_DEMO_PENDULUM__ = { period: function(L, g){ return 2 * Math.PI * Math.sqrt(L / g); } };\n",
        encoding="utf-8",
    )
    (wave_dir / "index.html").write_text(
        "<!doctype html><html lang='en'><head><meta charset='utf-8'>"
        "<title>Custom Demo Wave Tank</title></head>"
        "<body><h1>Custom Demo Wave Tank</h1><script src='sim.js'></script></body></html>",
        encoding="utf-8",
    )
    (wave_dir / "sim.js").write_text(
        "window.__CUSTOM_DEMO_WAVE_TANK__ = { interference: true };\n",
        encoding="utf-8",
    )

    custom_entries = [
        {
            "id": "custom-demo:pendulum-lab",
            "source": "custom-demo",
            "title": "CustomDemo Simple Pendulum Lab",
            "title_es": "Laboratorio de Péndulo CustomDemo",
            "subject": "physics",
            "topics": ["pendulum", "gravity", "oscillation", "customdemo", "mechanics"],
            "grade_levels": ["secondary", "undergraduate"],
            "entry_point": "pendulum-lab/index.html",
            "thumbnail": None,
            "has_teacher_guide": False,
            "has_quiz": False,
            "languages": ["en"],
            "tech": "canvas",
            "license": "MIT",
        },
        {
            "id": "custom-demo:wave-tank",
            "source": "custom-demo",
            "title": "CustomDemo Wave Tank Interference",
            "title_es": None,
            "subject": "physics",
            "topics": ["wave", "tank", "interference", "diffraction", "customdemo"],
            "grade_levels": ["secondary"],
            "entry_point": "wave-tank/index.html",
            "thumbnail": None,
            "has_teacher_guide": False,
            "has_quiz": False,
            "languages": ["en"],
            "tech": "canvas",
            "license": "MIT",
        },
    ]

    merged_catalog = {
        "version": catalog_data.get("version", "1.0"),
        "simulations": list(catalog_data.get("simulations", [])) + custom_entries,
    }
    iso_catalog_path = tmp_path / "simulations_catalog.json"
    iso_catalog_path.write_text(json.dumps(merged_catalog, indent=2), encoding="utf-8")

    try:
        with monkeypatch.context() as mp:
            mp.setattr(settings, "SIMS_DIR", iso_sims_dir)
            mp.setattr(settings, "SIMS_CATALOG_PATH", iso_catalog_path)
            yield {
                "sims_dir": iso_sims_dir,
                "catalog_path": iso_catalog_path,
                "custom_dir": custom_dir,
                "baseline_count": len(catalog_data.get("simulations", [])),
                "custom_entries": custom_entries,
            }
    finally:
        # After monkeypatch.context() exits, settings.SIMS_DIR and settings.SIMS_CATALOG_PATH
        # are restored to their pre-fixture baseline. Reload backend.main if its /sims mount
        # remains bound to tmp_path/sims (e.g. after reloaded_app_client_for_sims).
        if "backend.main" in sys.modules:
            bm = sys.modules["backend.main"]
            mount_dir = _current_sims_mount_dir(bm.app)
            if mount_dir is None or mount_dir == iso_sims_dir or tmp_path in mount_dir.parents:
                importlib.reload(bm)


@contextmanager
def reloaded_app_client_for_sims(
    tmp_path: Path,
    sims_dir: Path,
    catalog_path: Path,
) -> Generator[Any, None, None]:
    """Temporarily reload ``backend.main`` with ``ROOT_DIR`` & ``SIMS_DIR`` pointed to isolated paths.

    Ensures ``/sims`` StaticFiles mount binds to ``sims_dir`` even when ``frontend/dist/sims``
    already exists, then restores ``settings`` and reloads ``backend.main`` cleanly on exit.
    """
    from starlette.testclient import TestClient
    from backend.core.config import settings
    import backend.main

    orig_root = settings.ROOT_DIR
    orig_sims = settings.SIMS_DIR
    orig_catalog = settings.SIMS_CATALOG_PATH

    fake_root = tmp_path / "isolated_root"
    fake_root.mkdir(parents=True, exist_ok=True)

    try:
        settings.ROOT_DIR = fake_root
        settings.SIMS_DIR = sims_dir
        settings.SIMS_CATALOG_PATH = catalog_path
        importlib.reload(backend.main)
        with TestClient(backend.main.app) as client:
            yield client
    finally:
        settings.ROOT_DIR = orig_root
        settings.SIMS_DIR = orig_sims
        settings.SIMS_CATALOG_PATH = orig_catalog
        importlib.reload(backend.main)


# ---------------------------------------------------------------------------
# Opaque-Box Assertion & Inspection Helpers
# ---------------------------------------------------------------------------


def fetch_catalog(sim_client: Any, **params: str) -> Dict[str, Any]:
    """Query ``GET /api/simulations/catalog`` and assert valid HTTP 200 payload."""
    query = {k: v for k, v in params.items() if v is not None}
    resp = sim_client.get("/api/simulations/catalog", params=query)
    assert resp.status_code == 200, f"Catalog endpoint failed: {resp.status_code} {resp.text}"
    data = resp.json()
    assert "simulations" in data and isinstance(data["simulations"], list)
    return data


def find_sim_entry(
    catalog: Dict[str, Any],
    *,
    source: str,
    entry_substr: str,
) -> Dict[str, Any]:
    """Find a simulation entry by ``source`` and substring in ``entry_point``."""
    for item in catalog["simulations"]:
        if item.get("source") == source and entry_substr in item.get("entry_point", ""):
            return item
    raise AssertionError(
        f"No simulation found with source={source!r} and entry_substr={entry_substr!r}"
    )


def find_sim_id(sim_client: Any, *, source: str, entry_substr: str) -> str:
    """Resolve exact catalog ID dynamically from ``GET /api/simulations/catalog``."""
    catalog = fetch_catalog(sim_client, source=source)
    return find_sim_entry(catalog, source=source, entry_substr=entry_substr)["id"]


def read_zip_from_response(resp: Any) -> Tuple[zipfile.ZipFile, bytes]:
    """Validate HTTP 200 zip response and return open ``ZipFile`` + raw bytes."""
    assert resp.status_code == 200, f"Export failed: {resp.status_code} {resp.text}"
    ctype = resp.headers.get("content-type", "")
    assert "zip" in ctype.lower(), f"Expected zip content-type, got {ctype!r}"
    raw = resp.content
    assert len(raw) > 100, "Exported zip is unexpectedly tiny/empty"
    zf = zipfile.ZipFile(io.BytesIO(raw), "r")
    bad = zf.testzip()
    assert bad is None, f"Corrupt zip member detected: {bad}"
    return zf, raw


def extract_html_asset_refs(html_text: str) -> List[str]:
    """Extract all ``src=...`` and ``href=...`` URLs from HTML text (excluding data:/mailto:/#)."""
    refs: List[str] = []
    for match in re.finditer(r'''(?:src|href)\s*=\s*["']([^"']+)["']''', html_text, flags=re.IGNORECASE):
        url = match.group(1).strip()
        if not url or url.startswith("#") or url.startswith("data:") or url.startswith("mailto:") or url.startswith("javascript:"):
            continue
        refs.append(url)
    return refs


def find_external_cdn_links(html_text: str) -> List[str]:
    """Return any external HTTP(S) ``<script src=...>`` or ``<link href=...>`` tags."""
    hits: List[str] = []
    for match in re.finditer(
        r'''<(?:script|link)\b[^>]*?\b(?:src|href)\s*=\s*["'](https?://[^"']+)["']''',
        html_text,
        flags=re.IGNORECASE,
    ):
        hits.append(match.group(1))
    return hits


def resolve_relative_zip_member(base_member: str, ref_url: str, zip_names: Iterable[str]) -> Optional[str]:
    """Resolve a relative ``href``/``src`` inside an archive, stripping ``#hash`` and ``?query``."""
    clean = ref_url.split("#", 1)[0].split("?", 1)[0]
    if not clean or clean.startswith(("http://", "https://")):
        return None
    base_dir = Path(base_member).parent
    resolved = Path(unquote(str(base_dir / clean)))
    # Normalize '..' without touching host filesystem
    parts: List[str] = []
    for part in resolved.parts:
        if part in ("", "."):
            continue
        if part == "..":
            if not parts:
                return None
            parts.pop()
        else:
            parts.append(part)
    norm = "/".join(parts)
    name_set = set(zip_names)
    if norm in name_set:
        return norm
    # Directory link -> check index.html
    if f"{norm}/index.html" in name_set:
        return f"{norm}/index.html"
    return None


class _QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return


@contextmanager
def serve_directory_over_http(root_dir: Path) -> Generator[str, None, None]:
    """Start a threaded localhost HTTP static server for ``root_dir`` on an ephemeral port."""
    handler = functools.partial(_QuietHandler, directory=str(root_dir))

    class _TCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
        allow_reuse_address = True

    server = _TCPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
