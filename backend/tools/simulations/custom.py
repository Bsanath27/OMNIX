from __future__ import annotations

import io
import re
import shutil
import stat
import zipfile
from pathlib import Path
from typing import Iterable, List, Optional, Tuple

from backend.core.config import settings
from backend.tools.simulations.models import (
    SimulationCatalog,
    SimulationEntry,
    SubjectType,
    load_custom_simulations_catalog,
    load_simulations_catalog,
    save_custom_simulations_catalog,
    validate_catalog_assets,
)

MAX_ZIP_BYTES = 100 * 1024 * 1024  # 100 MB upload cap
MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024  # 200 MB uncompressed cap
MAX_ZIP_ENTRIES = 2000

_THUMB_CANDIDATES = (
    "thumbnail.webp",
    "thumbnail.png",
    "thumbnail.jpg",
    "thumbnail.jpeg",
    "preview.webp",
    "preview.png",
    "preview.jpg",
    "miniatura.webp",
)


def slugify_identifier(text: str, fallback: str = "sim") -> str:
    """Convert arbitrary text into a safe URL/directory slug."""
    cleaned = re.sub(r"[^a-z0-9]+", "-", (text or "").strip().lower()).strip("-")
    return cleaned[:48] or fallback


def parse_csv_or_list(raw: Optional[str | Iterable[str]]) -> List[str]:
    """Normalize comma-separated string or iterable of strings into a deduplicated list."""
    if raw is None:
        return []
    items: List[str] = []
    if isinstance(raw, str):
        parts = raw.split(",")
    else:
        parts = list(raw)
    seen = set()
    for part in parts:
        val = str(part).strip()
        if val and val not in seen:
            seen.add(val)
            items.append(val)
    return items


def _collect_existing_ids() -> set[str]:
    """Collect all IDs from base + custom catalogs (tolerate missing base catalog)."""
    existing: set[str] = set()
    try:
        base = load_simulations_catalog()
        existing.update(e.id for e in base.simulations)
    except FileNotFoundError:
        custom = load_custom_simulations_catalog()
        existing.update(e.id for e in custom.simulations)
    return existing


def _resolve_unique_id(source: str, raw_slug: Optional[str], title: str) -> Tuple[str, str]:
    """Return (sim_id, slug), auto-deduplicating generated slugs or rejecting explicit duplicates."""
    existing_ids = _collect_existing_ids()
    explicit = bool(raw_slug and raw_slug.strip())
    base_slug = slugify_identifier(raw_slug if explicit else title, fallback="custom-sim")

    candidate_slug = base_slug
    candidate_id = f"{source}:{candidate_slug}"
    if explicit:
        if candidate_id in existing_ids:
            raise FileExistsError(f"Simulation '{candidate_id}' already exists")
        return candidate_id, candidate_slug

    suffix = 2
    while candidate_id in existing_ids:
        candidate_slug = f"{base_slug}-{suffix}"
        candidate_id = f"{source}:{candidate_slug}"
        suffix += 1
    return candidate_id, candidate_slug


def _is_junk_zip_member(parts: Tuple[str, ...]) -> bool:
    if not parts:
        return True
    if parts[0] == "__MACOSX":
        return True
    name = parts[-1]
    return name in {".DS_Store", "Thumbs.db"}


def _safe_zip_members(zf: zipfile.ZipFile) -> List[Tuple[zipfile.ZipInfo, Tuple[str, ...]]]:
    """Validate zip entries against zip-slip, symlinks, and zip-bomb thresholds."""
    infos = zf.infolist()
    if len(infos) > MAX_ZIP_ENTRIES:
        raise ValueError(f"ZIP archive contains too many entries (max {MAX_ZIP_ENTRIES})")

    total_uncompressed = 0
    valid: List[Tuple[zipfile.ZipInfo, Tuple[str, ...]]] = []

    for info in infos:
        mode = (info.external_attr >> 16) & 0o170000
        if stat.S_ISLNK(mode):
            raise ValueError(f"ZIP archive cannot contain symlinks: {info.filename}")

        raw_name = info.filename.replace("\\", "/")
        if raw_name.startswith("/") or re.match(r"^[A-Za-z]:", raw_name):
            raise ValueError(f"ZIP entry has unsafe absolute path: {info.filename}")

        parts = tuple(p for p in raw_name.split("/") if p and p != ".")
        if any(p == ".." for p in parts):
            raise ValueError(f"ZIP entry escapes extraction directory: {info.filename}")
        if _is_junk_zip_member(parts):
            continue

        if info.is_dir():
            continue

        total_uncompressed += max(0, info.file_size)
        if total_uncompressed > MAX_UNCOMPRESSED_BYTES:
            raise ValueError("ZIP archive uncompressed size exceeds 200 MB limit")

        valid.append((info, parts))

    if not valid:
        raise ValueError("ZIP archive contains no extractable files")
    return valid


def _strip_single_root_folder(
    members: List[Tuple[zipfile.ZipInfo, Tuple[str, ...]]],
    requested_entry: Optional[str],
) -> List[Tuple[zipfile.ZipInfo, Tuple[str, ...]]]:
    """Strip a single wrapping folder (common on macOS/Windows) unless entry_point needs it."""
    top_dirs = {parts[0] for _, parts in members if len(parts) > 1}
    has_root_files = any(len(parts) == 1 for _, parts in members)
    if has_root_files or len(top_dirs) != 1:
        return members

    wrapper = next(iter(top_dirs))
    if requested_entry:
        norm_req = requested_entry.strip().lstrip("./")
        if norm_req.startswith(f"{wrapper}/"):
            return members

    return [(info, parts[1:]) for info, parts in members]


def _detect_html_entry(extracted_root: Path, requested_entry: Optional[str]) -> str:
    """Resolve explicit entry_point or auto-detect index.html / first HTML file."""
    if requested_entry and requested_entry.strip():
        rel = requested_entry.strip().lstrip("./")
        path_only = rel.split("#", 1)[0].split("?", 1)[0]
        candidate = (extracted_root / path_only).resolve()
        if not candidate.is_relative_to(extracted_root.resolve()) or not candidate.is_file():
            raise ValueError(f"Requested entry_point '{requested_entry}' was not found in ZIP")
        return rel

    if (extracted_root / "index.html").is_file():
        return "index.html"

    html_files = sorted(
        (
            p.relative_to(extracted_root).as_posix()
            for p in extracted_root.rglob("*.htm*")
            if p.is_file() and p.suffix.lower() in {".html", ".htm"}
        ),
        key=lambda rel: (rel.count("/"), not Path(rel).name.lower().startswith("index"), rel),
    )
    if not html_files:
        raise ValueError("ZIP archive must contain at least one .html entry file (e.g. index.html)")
    return html_files[0]


def _detect_thumbnail(extracted_root: Path) -> Optional[str]:
    for name in _THUMB_CANDIDATES:
        if (extracted_root / name).is_file():
            return name
    return None


def register_custom_url_simulation(
    *,
    title: str,
    url: str,
    subject: SubjectType,
    topics: Optional[List[str]] = None,
    grade_levels: Optional[List[str]] = None,
    source: str = "community",
    slug: Optional[str] = None,
    thumbnail_url: Optional[str] = None,
    tech: str = "External Web App",
    license_name: str = "Custom",
    title_es: Optional[str] = None,
    custom_catalog_path: Optional[Path] = None,
) -> SimulationEntry:
    """Register an external HTTPS simulation URL in the custom simulations catalog."""
    clean_source = slugify_identifier(source, fallback="community")
    clean_url = url.strip()
    if not SimulationEntry._is_external_https_url(clean_url):
        raise ValueError("Simulation URL must be a valid https:// URL")

    clean_thumb = thumbnail_url.strip() if thumbnail_url and thumbnail_url.strip() else None
    if clean_thumb is not None and not SimulationEntry._is_external_https_url(clean_thumb):
        raise ValueError("Thumbnail URL must be a valid https:// URL")

    sim_id, resolved_slug = _resolve_unique_id(clean_source, slug, title)
    topic_list = topics if topics else [t for t in re.split(r"[^a-z0-9]+", title.lower()) if len(t) >= 2]
    grades = grade_levels if grade_levels else ["Grade 9", "Grade 10", "Grade 11", "Grade 12"]

    entry = SimulationEntry(
        id=sim_id,
        source=clean_source,
        title=title.strip(),
        title_es=title_es.strip() if title_es and title_es.strip() else None,
        subject=subject,
        topics=topic_list or [resolved_slug],
        grade_levels=grades,
        entry_point=clean_url,
        thumbnail=clean_thumb,
        has_teacher_guide=False,
        has_quiz=False,
        languages=["en"],
        tech=tech.strip() or "External Web App",
        license=license_name.strip() or "Custom",
        is_custom=True,
    )

    custom_catalog = load_custom_simulations_catalog(custom_catalog_path)
    custom_catalog.simulations.append(entry)
    save_custom_simulations_catalog(custom_catalog, custom_catalog_path)
    return entry


def register_custom_zip_simulation(
    *,
    zip_bytes: bytes,
    title: str,
    subject: SubjectType,
    topics: Optional[List[str]] = None,
    grade_levels: Optional[List[str]] = None,
    source: str = "community",
    slug: Optional[str] = None,
    entry_point: Optional[str] = None,
    tech: str = "HTML5 / JS",
    license_name: str = "MIT",
    title_es: Optional[str] = None,
    custom_sims_dir: Optional[Path] = None,
    custom_catalog_path: Optional[Path] = None,
) -> SimulationEntry:
    """Validate, extract, and register an uploaded HTML5 simulation ZIP bundle."""
    if not zip_bytes:
        raise ValueError("Uploaded ZIP file is empty")
    if len(zip_bytes) > MAX_ZIP_BYTES:
        raise ValueError("Uploaded ZIP file exceeds 100 MB limit")

    clean_source = slugify_identifier(source, fallback="community")
    sim_id, resolved_slug = _resolve_unique_id(clean_source, slug, title)

    root_dir = (custom_sims_dir if custom_sims_dir is not None else settings.CUSTOM_SIMS_DIR).resolve()
    sim_target_dir = (root_dir / clean_source / resolved_slug).resolve()
    if not sim_target_dir.is_relative_to(root_dir):
        raise ValueError("Unsafe simulation target directory")
    if sim_target_dir.exists():
        raise FileExistsError(f"Directory already exists for simulation '{sim_id}'")

    try:
        with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
            members = _safe_zip_members(zf)
            members = _strip_single_root_folder(members, entry_point)

            sim_target_dir.mkdir(parents=True, exist_ok=True)
            for info, parts in members:
                dest = (sim_target_dir / Path(*parts)).resolve()
                if not dest.is_relative_to(sim_target_dir):
                    raise ValueError(f"ZIP entry escapes simulation directory: {info.filename}")
                dest.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(info, "r") as src_f, dest.open("wb") as dst_f:
                    shutil.copyfileobj(src_f, dst_f)
    except zipfile.BadZipFile as exc:
        shutil.rmtree(sim_target_dir, ignore_errors=True)
        raise ValueError("Uploaded file is not a valid ZIP archive") from exc
    except Exception:
        shutil.rmtree(sim_target_dir, ignore_errors=True)
        raise

    try:
        rel_html = _detect_html_entry(sim_target_dir, entry_point)
        rel_thumb = _detect_thumbnail(sim_target_dir)
        topic_list = topics if topics else [t for t in re.split(r"[^a-z0-9]+", title.lower()) if len(t) >= 2]
        grades = grade_levels if grade_levels else ["Grade 9", "Grade 10", "Grade 11", "Grade 12"]

        entry = SimulationEntry(
            id=sim_id,
            source=clean_source,
            title=title.strip(),
            title_es=title_es.strip() if title_es and title_es.strip() else None,
            subject=subject,
            topics=topic_list or [resolved_slug],
            grade_levels=grades,
            entry_point=f"{resolved_slug}/{rel_html}",
            thumbnail=f"{resolved_slug}/{rel_thumb}" if rel_thumb else None,
            has_teacher_guide=False,
            has_quiz=False,
            languages=["en"],
            tech=tech.strip() or "HTML5 / JS",
            license=license_name.strip() or "MIT",
            is_custom=True,
        )

        validate_catalog_assets(SimulationCatalog(simulations=[entry]), sims_dir=root_dir)
        custom_catalog = load_custom_simulations_catalog(custom_catalog_path)
        custom_catalog.simulations.append(entry)
        save_custom_simulations_catalog(custom_catalog, custom_catalog_path)
        return entry
    except Exception:
        shutil.rmtree(sim_target_dir, ignore_errors=True)
        raise


def delete_custom_simulation(
    sim_id: str,
    custom_sims_dir: Optional[Path] = None,
    custom_catalog_path: Optional[Path] = None,
) -> SimulationEntry:
    """Delete a user-added custom simulation entry and its extracted local bundle if present."""
    custom_catalog = load_custom_simulations_catalog(custom_catalog_path)
    target_entry: Optional[SimulationEntry] = None
    remaining: List[SimulationEntry] = []

    for entry in custom_catalog.simulations:
        if entry.id == sim_id and target_entry is None:
            target_entry = entry
        else:
            remaining.append(entry)

    if target_entry is None:
        raise FileNotFoundError(f"Custom simulation '{sim_id}' not found")

    if not SimulationEntry._is_external_https_url(target_entry.entry_point):
        root_dir = (custom_sims_dir if custom_sims_dir is not None else settings.CUSTOM_SIMS_DIR).resolve()
        source_dir = (root_dir / target_entry.source).resolve()
        slug_part = target_entry.id.split(":", 1)[1] if ":" in target_entry.id else ""
        sim_dir = (source_dir / slug_part).resolve() if slug_part else None
        if (
            sim_dir is not None
            and sim_dir != source_dir
            and sim_dir.is_relative_to(source_dir)
            and sim_dir.is_dir()
        ):
            shutil.rmtree(sim_dir, ignore_errors=True)
        if source_dir.is_dir() and not any(source_dir.iterdir()):
            source_dir.rmdir()

    save_custom_simulations_catalog(
        SimulationCatalog(version=custom_catalog.version, simulations=remaining),
        custom_catalog_path,
    )
    return target_entry
