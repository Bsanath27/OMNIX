"""Selective offline classroom & Moodle File-resource ZIP bundler (T-000089).

Packages available chapter deliverables (slides, quizzes, video, outline, passages)
and ONLY the matched interactive simulation directories + shared runtime dependencies
from ``settings.SIMS_DIR`` into a zero-CDN, relative-path ``.zip`` archive.
"""
from __future__ import annotations

import html
import json
import re
import shutil
import tempfile
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from backend.core.config import settings


def _copy_tree(src: Path, dst: Path) -> None:
    if not src.exists():
        return
    if src.is_file():
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        return
    shutil.copytree(src, dst, dirs_exist_ok=True)


def _extract_learn_math_course(entry_point: str) -> Optional[str]:
    """Extract course slug from learn-math entry_point (path or hash route)."""
    cleaned = entry_point.lstrip("/")
    m = re.search(r"courses/([^/?#]+)", cleaned)
    if m:
        return m.group(1)
    m_hash = re.search(r"#/?(?:course|courses)/([^/?#]+)", entry_point)
    if m_hash:
        return m_hash.group(1)
    return None


def _copy_selected_simulations(
    sims: List[Dict[str, Any]],
    sims_dir: Path,
    bundle_sims_dir: Path,
    custom_sims_dir: Optional[Path] = None,
) -> List[Dict[str, str]]:
    """Copy only matched simulations and their required shared runtime assets."""
    copied_macedonia_kit = False
    copied_quimica_shared = False
    copied_learn_math_base = False
    copied_sources_license: Set[str] = set()
    included_links: List[Dict[str, str]] = []
    custom_root = custom_sims_dir if custom_sims_dir is not None else settings.CUSTOM_SIMS_DIR

    for sim in sims:
        source = str(sim.get("source") or "").strip()
        raw_entry = str(sim.get("entry_point") or "").strip()
        if not source or not raw_entry:
            continue

        if raw_entry.startswith(("https://", "http://")):
            included_links.append(
                {
                    "title": str(sim.get("title") or raw_entry),
                    "subject": str(sim.get("subject") or "stem"),
                    "source": source,
                    "href": raw_entry,
                    "license": str(sim.get("license") or ""),
                }
            )
            continue

        if ".." in source or ".." in raw_entry:
            continue

        is_custom = bool(sim.get("is_custom"))
        base_dir = custom_root if is_custom else sims_dir
        src_root = (base_dir / source).resolve()
        if not src_root.is_dir() and not is_custom:
            fallback_root = (custom_root / source).resolve()
            if fallback_root.is_dir():
                src_root = fallback_root
        if not src_root.is_dir():
            continue

        entry_path_only = raw_entry.split("#", 1)[0].lstrip("/")
        dst_root = bundle_sims_dir / source

        if source not in copied_sources_license:
            lic = src_root / "LICENSE"
            if lic.is_file():
                _copy_tree(lic, dst_root / "LICENSE")
            copied_sources_license.add(source)

        if source == "macedonia":
            if not copied_macedonia_kit:
                _copy_tree(src_root / "kit", dst_root / "kit")
                copied_macedonia_kit = True

            if entry_path_only.startswith("quimica-general/") and not copied_quimica_shared:
                _copy_tree(src_root / "quimica-general" / "shared", dst_root / "quimica-general" / "shared")
                copied_quimica_shared = True

            rel_parent = Path(entry_path_only).parent
            if str(rel_parent) in ("", "."):
                target_file = src_root / entry_path_only
                if target_file.is_file():
                    _copy_tree(target_file, dst_root / entry_path_only)
            else:
                _copy_tree(src_root / rel_parent, dst_root / rel_parent)

        elif source == "learn-math":
            if not copied_learn_math_base:
                for rel in ("index.html", "assets", "src", "courses/index.js"):
                    _copy_tree(src_root / rel, dst_root / rel)
                copied_learn_math_base = True

            course_slug = _extract_learn_math_course(raw_entry)
            if course_slug:
                _copy_tree(src_root / "courses" / course_slug, dst_root / "courses" / course_slug)
        else:
            rel_parent = Path(entry_path_only).parent
            if str(rel_parent) in ("", "."):
                _copy_tree(src_root / entry_path_only, dst_root / entry_path_only)
            else:
                _copy_tree(src_root / rel_parent, dst_root / rel_parent)

        included_links.append(
            {
                "title": str(sim.get("title") or raw_entry),
                "subject": str(sim.get("subject") or "stem"),
                "source": source,
                "href": f"./sims/{source}/{raw_entry.lstrip('/')}",
                "license": str(sim.get("license") or ""),
            }
        )

    return included_links


def _render_simulations_html(title: str, sim_links: List[Dict[str, str]]) -> str:
    safe_title = html.escape(title)
    cards = []
    for s in sim_links:
        cards.append(
            f'<div class="card">'
            f'<h3>{html.escape(s["title"])}</h3>'
            f'<p class="meta">{html.escape(s["subject"].upper())} · {html.escape(s["source"])}'
            + (f' · {html.escape(s["license"])}' if s.get("license") else "")
            + "</p>"
            f'<a class="btn" href="{html.escape(s["href"])}">Launch Simulation</a>'
            f"</div>"
        )
    cards_html = "\n".join(cards) if cards else '<p class="empty">No interactive simulations attached to this chapter.</p>'
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{safe_title} — Interactive Simulations</title>
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 2rem; background: #f8fafc; color: #0f172a; }}
    .wrap {{ max-width: 960px; margin: 0 auto; }}
    a.back {{ color: #ea580c; text-decoration: none; font-weight: 600; font-size: 0.9rem; }}
    h1 {{ margin: 0.75rem 0 1.5rem; font-size: 1.6rem; }}
    .grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 1rem; }}
    .card {{ background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 1.1rem; }}
    .card h3 {{ margin: 0 0 0.4rem; font-size: 1.05rem; }}
    .meta {{ margin: 0 0 0.9rem; font-size: 0.8rem; color: #64748b; }}
    .btn {{ display: inline-block; background: #ff5c00; color: #fff; text-decoration: none; padding: 0.5rem 0.9rem; border-radius: 8px; font-weight: 600; font-size: 0.85rem; }}
  </style>
</head>
<body>
  <div class="wrap">
    <a class="back" href="./index.html">&larr; Back to Chapter Package</a>
    <h1>{safe_title} — Interactive Simulations</h1>
    <div class="grid">{cards_html}</div>
  </div>
</body>
</html>
"""


def _render_index_html(
    title: str,
    slides_files: List[str],
    quiz_files: List[str],
    video_files: List[str],
    sim_links: List[Dict[str, str]],
) -> str:
    safe_title = html.escape(title)

    def _file_list(items: List[str], empty_msg: str) -> str:
        if not items:
            return f'<p class="empty">{html.escape(empty_msg)}</p>'
        lis = "".join(f'<li><a href="./{html.escape(p)}">{html.escape(Path(p).name)}</a></li>' for p in items)
        return f"<ul>{lis}</ul>"

    sims_section = (
        f'<p><a class="btn" href="./simulations.html">Open Simulations Hub ({len(sim_links)})</a></p>'
        + _file_list([], "")
        if False
        else ""
    )
    if sim_links:
        sim_lis = "".join(
            f'<li><a href="{html.escape(s["href"])}">{html.escape(s["title"])}</a> '
            f'<span class="tag">{html.escape(s["source"])}</span></li>'
            for s in sim_links
        )
        sims_section = (
            f'<p><a class="btn" href="./simulations.html">Open Simulations Hub ({len(sim_links)})</a></p>'
            f"<ul>{sim_lis}</ul>"
        )
    else:
        sims_section = '<p class="empty">No interactive simulations attached.</p>'

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{safe_title} — Offline Classroom Package</title>
  <style>
    body {{ font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 2rem; background: #f8fafc; color: #0f172a; }}
    .wrap {{ max-width: 960px; margin: 0 auto; }}
    header {{ border-bottom: 2px solid #e2e8f0; padding-bottom: 1rem; margin-bottom: 1.5rem; }}
    h1 {{ margin: 0; font-size: 1.75rem; }}
    .sub {{ margin: 0.35rem 0 0; color: #64748b; font-size: 0.9rem; }}
    .grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 1rem; }}
    section {{ background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 1.15rem; }}
    h2 {{ margin: 0 0 0.75rem; font-size: 1.1rem; }}
    ul {{ margin: 0; padding-left: 1.15rem; }}
    li {{ margin: 0.35rem 0; }}
    a {{ color: #ea580c; font-weight: 600; text-decoration: none; }}
    a:hover {{ text-decoration: underline; }}
    .btn {{ display: inline-block; background: #ff5c00; color: #fff; padding: 0.45rem 0.85rem; border-radius: 8px; text-decoration: none; margin-bottom: 0.6rem; }}
    .tag {{ font-size: 0.75rem; color: #64748b; margin-left: 0.35rem; }}
    .empty {{ color: #94a3b8; font-size: 0.9rem; margin: 0; }}
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>{safe_title}</h1>
      <p class="sub">OMNIX Offline Classroom &amp; Moodle Package (Zero-CDN)</p>
    </header>
    <div class="grid">
      <section>
        <h2>Slides</h2>
        {_file_list(slides_files, "No slide decks generated yet.")}
      </section>
      <section>
        <h2>Quizzes &amp; Flashcards</h2>
        {_file_list(quiz_files, "No quizzes generated yet.")}
      </section>
      <section>
        <h2>Videos</h2>
        {_file_list(video_files, "No videos generated yet.")}
      </section>
      <section>
        <h2>Interactive Simulations</h2>
        {sims_section}
      </section>
    </div>
  </div>
</body>
</html>
"""


def build_offline_classroom_bundle(
    project_id: str,
    projects_dir: Optional[Path] = None,
    sims_dir: Optional[Path] = None,
    custom_sims_dir: Optional[Path] = None,
) -> Path:
    """Build a portable offline classroom & Moodle File-resource ZIP for ``project_id``."""
    p_dir = (projects_dir if projects_dir is not None else settings.PROJECTS_DIR) / project_id
    if not p_dir.is_dir():
        raise FileNotFoundError(f"Project '{project_id}' not found at {p_dir}")

    s_dir = sims_dir if sims_dir is not None else settings.SIMS_DIR
    cs_dir = custom_sims_dir if custom_sims_dir is not None else settings.CUSTOM_SIMS_DIR
    export_dir = p_dir / "export"
    export_dir.mkdir(parents=True, exist_ok=True)
    zip_path = export_dir / f"{project_id}_offline_bundle.zip"

    manifest: Dict[str, Any] = {}
    manifest_path = p_dir / "manifest.json"
    if manifest_path.is_file():
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:
            manifest = {}

    project_title = str(manifest.get("name") or project_id)

    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp) / "bundle"
        stage.mkdir(parents=True, exist_ok=True)

        slides_rel: List[str] = []
        for pptx in sorted((p_dir / "slides").glob("*.pptx")) if (p_dir / "slides").is_dir() else []:
            rel = f"slides/{pptx.name}"
            _copy_tree(pptx, stage / rel)
            slides_rel.append(rel)

        quiz_rel: List[str] = []
        if (p_dir / "quizzes").is_dir():
            for qf in sorted((p_dir / "quizzes").iterdir()):
                if qf.is_file() and qf.suffix.lower() in (".html", ".json"):
                    rel = f"quizzes/{qf.name}"
                    _copy_tree(qf, stage / rel)
                    if qf.suffix.lower() == ".html":
                        quiz_rel.append(rel)

        video_rel: List[str] = []
        for vf in sorted((p_dir / "video").glob("*.mp4")) if (p_dir / "video").is_dir() else []:
            rel = f"video/{vf.name}"
            _copy_tree(vf, stage / rel)
            video_rel.append(rel)

        for meta_name in ("outline.json", "passages.json"):
            meta_file = p_dir / meta_name
            if meta_file.is_file():
                _copy_tree(meta_file, stage / meta_name)

        matched_sims: List[Dict[str, Any]] = []
        artifacts = manifest.get("artifacts", {})
        if isinstance(artifacts, dict):
            for art in artifacts.values():
                if isinstance(art, dict) and art.get("tool_name") == "simulations":
                    sd = art.get("source_data") or {}
                    if isinstance(sd, dict) and isinstance(sd.get("simulations"), list):
                        matched_sims.extend(sd["simulations"])

        sim_links = _copy_selected_simulations(matched_sims, s_dir, stage / "sims", custom_sims_dir=cs_dir)

        (stage / "simulations.html").write_text(
            _render_simulations_html(project_title, sim_links), encoding="utf-8"
        )
        (stage / "index.html").write_text(
            _render_index_html(project_title, slides_rel, quiz_rel, video_rel, sim_links),
            encoding="utf-8",
        )

        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for file_path in sorted(stage.rglob("*")):
                if file_path.is_file():
                    zf.write(file_path, arcname=str(file_path.relative_to(stage)))

    return zip_path
