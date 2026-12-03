from __future__ import annotations

import json
from pathlib import Path
from typing import List, Literal, Optional
from urllib.parse import urlparse

from pydantic import BaseModel, Field, computed_field, field_validator, model_validator

from backend.core.config import settings

SubjectType = Literal["physics", "chemistry", "biology", "earth", "mathematics"]


class SimulationEntry(BaseModel):
    """Canonical metadata entry for a pluggable interactive STEM simulation."""

    id: str = Field(..., description="Unique identifier formatted as '{source}:{slug}'")
    source: str = Field(..., min_length=1, description="Source bundle directory under SIMS_DIR")
    title: str = Field(..., min_length=1, description="English display title")
    title_es: Optional[str] = Field(default=None, description="Optional Spanish display title")
    subject: SubjectType = Field(..., description="STEM subject classification")
    topics: List[str] = Field(default_factory=list, description="Lowercase English search/matching keywords")
    grade_levels: List[str] = Field(default_factory=list, description="Target grade bands")
    entry_point: str = Field(..., min_length=1, description="Relative path (optional #hash) under SIMS_DIR/source")
    thumbnail: Optional[str] = Field(default=None, description="Optional relative thumbnail path under SIMS_DIR/source")
    has_teacher_guide: bool = Field(default=False)
    has_quiz: bool = Field(default=False)
    languages: List[str] = Field(default_factory=lambda: ["en"])
    tech: str = Field(..., min_length=1)
    license: str = Field(..., min_length=1)
    is_custom: bool = Field(default=False, description="True for user-added custom simulations")

    @field_validator("source")
    @classmethod
    def validate_source(cls, v: str) -> str:
        s = v.strip()
        if not s or s == "." or "/" in s or "\\" in s or ".." in s or any(ch.isspace() for ch in s):
            raise ValueError(f"Invalid simulation source '{v}'")
        return s

    @field_validator("id")
    @classmethod
    def validate_id_format(cls, v: str) -> str:
        s = v.strip()
        if ":" not in s or any(ch.isspace() for ch in s):
            raise ValueError(f"Simulation id must be '{{source}}:{{slug}}', got '{v}'")
        prefix, slug = s.split(":", 1)
        if (
            not prefix
            or not slug
            or slug.startswith("/")
            or "\\" in slug
            or ".." in Path(slug).parts
        ):
            raise ValueError(f"Simulation id must have valid non-empty source and slug, got '{v}'")
        return s

    @staticmethod
    def _is_external_https_url(v: str) -> bool:
        s = v.strip()
        if not s.startswith("https://") or any(ch.isspace() for ch in s):
            return False
        parsed = urlparse(s)
        return parsed.scheme == "https" and bool(parsed.netloc)

    @classmethod
    def _validate_safe_relative_path(cls, v: str, field_name: str) -> str:
        s = v.strip()
        if cls._is_external_https_url(s):
            return s
        path_part = s.split("#", 1)[0].split("?", 1)[0]
        if (
            not path_part
            or path_part.startswith("/")
            or path_part.startswith("\\")
            or "\\" in path_part
            or "://" in path_part
            or ":" in path_part
            or path_part in {".", "./"}
            or Path(path_part).parts == ()
            or ".." in Path(path_part).parts
        ):
            raise ValueError(f"{field_name} must be a safe relative path under source dir, got '{v}'")
        return s

    @field_validator("entry_point")
    @classmethod
    def validate_entry_point(cls, v: str) -> str:
        return cls._validate_safe_relative_path(v, "entry_point")

    @field_validator("thumbnail")
    @classmethod
    def validate_thumbnail(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return cls._validate_safe_relative_path(v, "thumbnail")

    @field_validator("topics")
    @classmethod
    def normalize_topics(cls, v: List[str]) -> List[str]:
        seen = set()
        cleaned: List[str] = []
        for item in v:
            tok = item.strip().lower()
            if tok and tok not in seen:
                seen.add(tok)
                cleaned.append(tok)
        return cleaned

    @field_validator("grade_levels", "languages")
    @classmethod
    def normalize_string_list(cls, v: List[str]) -> List[str]:
        seen = set()
        cleaned: List[str] = []
        for item in v:
            val = item.strip()
            if val and val not in seen:
                seen.add(val)
                cleaned.append(val)
        return cleaned

    @model_validator(mode="after")
    def validate_id_matches_source(self) -> "SimulationEntry":
        prefix = self.id.split(":", 1)[0]
        if prefix != self.source:
            raise ValueError(f"Simulation id prefix '{prefix}' must match source '{self.source}'")
        return self


class SimulationCatalog(BaseModel):
    """Unified simulation catalog loaded from settings.SIMS_CATALOG_PATH."""

    version: str = Field(default="1.0.0", min_length=1)
    simulations: List[SimulationEntry] = Field(default_factory=list)

    @computed_field
    @property
    def total(self) -> int:
        return len(self.simulations)

    @model_validator(mode="after")
    def validate_unique_ids(self) -> "SimulationCatalog":
        seen = set()
        for entry in self.simulations:
            if entry.id in seen:
                raise ValueError(f"Duplicate simulation id in catalog: '{entry.id}'")
            seen.add(entry.id)
        return self


class SimulationCatalogResponse(BaseModel):
    """API response payload for GET /api/simulations/catalog."""

    version: str
    simulations: List[SimulationEntry]
    total: int


def load_custom_simulations_catalog(
    custom_catalog_path: Optional[Path] = None,
) -> SimulationCatalog:
    """Load the user-added custom simulations catalog (returns empty catalog if absent)."""
    target = (
        custom_catalog_path
        if custom_catalog_path is not None
        else settings.CUSTOM_SIMS_CATALOG_PATH
    )
    if not target.is_file():
        return SimulationCatalog(version="1.0.0", simulations=[])
    raw = json.loads(target.read_text(encoding="utf-8"))
    catalog = SimulationCatalog(**raw)
    for entry in catalog.simulations:
        entry.is_custom = True
    return catalog


def save_custom_simulations_catalog(
    catalog: SimulationCatalog,
    custom_catalog_path: Optional[Path] = None,
) -> None:
    """Atomically write the custom simulations catalog to disk."""
    target = (
        custom_catalog_path
        if custom_catalog_path is not None
        else settings.CUSTOM_SIMS_CATALOG_PATH
    )
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target.with_suffix(".json.tmp")
    payload = json.dumps(catalog.model_dump(mode="json"), indent=2, ensure_ascii=False) + "\n"
    tmp_path.write_text(payload, encoding="utf-8")
    tmp_path.replace(target)


_DEFAULT_SIMS_CATALOG_PATH = (
    settings.ROOT_DIR / "backend" / "tools" / "simulations" / "simulations_catalog.json"
).resolve()


def load_simulations_catalog(catalog_path: Optional[Path] = None) -> SimulationCatalog:
    """Dynamically load and validate the simulations catalog (merging custom sims when default)."""
    target = catalog_path if catalog_path is not None else settings.SIMS_CATALOG_PATH
    if not target.is_file():
        raise FileNotFoundError(f"Simulations catalog not found at {target}")
    raw = json.loads(target.read_text(encoding="utf-8"))
    base_catalog = SimulationCatalog(**raw)

    if (
        catalog_path is None
        and target.resolve() == _DEFAULT_SIMS_CATALOG_PATH
        and settings.CUSTOM_SIMS_CATALOG_PATH.is_file()
    ):
        custom_catalog = load_custom_simulations_catalog()
        if custom_catalog.simulations:
            seen_ids = {entry.id for entry in base_catalog.simulations}
            merged = list(base_catalog.simulations)
            for custom_entry in custom_catalog.simulations:
                if custom_entry.id not in seen_ids:
                    merged.append(custom_entry)
                    seen_ids.add(custom_entry.id)
            return SimulationCatalog(version=base_catalog.version, simulations=merged)

    return base_catalog


def validate_catalog_assets(
    catalog: SimulationCatalog,
    sims_dir: Optional[Path] = None,
) -> None:
    """Validate that every entry_point (strip #hash) and non-null thumbnail exists on disk."""
    root = (sims_dir if sims_dir is not None else settings.SIMS_DIR).resolve()
    if not root.is_dir():
        raise FileNotFoundError(f"Simulations directory not found at {root}")

    for entry in catalog.simulations:
        source_dir = (root / entry.source).resolve()
        if not source_dir.is_relative_to(root) or not source_dir.is_dir():
            raise FileNotFoundError(
                f"Simulation source directory missing for '{entry.id}': {source_dir}"
            )

        if not SimulationEntry._is_external_https_url(entry.entry_point):
            rel_entry = entry.entry_point.split("#", 1)[0].split("?", 1)[0]
            entry_file = (source_dir / rel_entry).resolve()
            if not entry_file.is_relative_to(source_dir):
                raise ValueError(f"entry_point escapes source directory for '{entry.id}': {entry.entry_point}")
            if not entry_file.is_file():
                raise FileNotFoundError(
                    f"Simulation entry_point missing on disk for '{entry.id}': {entry_file}"
                )

        if entry.thumbnail is not None and not SimulationEntry._is_external_https_url(entry.thumbnail):
            thumb_file = (source_dir / entry.thumbnail).resolve()
            if not thumb_file.is_relative_to(source_dir):
                raise ValueError(
                    f"thumbnail escapes source directory for '{entry.id}': {entry.thumbnail}"
                )
            if not thumb_file.is_file():
                raise FileNotFoundError(
                    f"Simulation thumbnail missing on disk for '{entry.id}': {thumb_file}"
                )
