from __future__ import annotations

import json
import logging
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Union

from pydantic import Field

from backend.core.models import Artifact, ArtifactStatus, ToolBrief
from backend.core.registry import BaseTool, ExecutionContext, registry
from backend.tools.simulations.models import (
    SimulationCatalog,
    SimulationEntry,
    load_simulations_catalog,
)

logger = logging.getLogger(__name__)

_PRESERVED_TOKENS: Set[str] = {
    "ph",
    "ac",
    "dc",
    "2d",
    "uv",
    "ir",
    "em",
    "dna",
    "rna",
    "atp",
    "ohm",
    "ion",
    "gas",
    "law",
    "lens",
    "series",
    "species",
}

_STOPWORDS: Set[str] = {
    "a",
    "an",
    "the",
    "and",
    "or",
    "of",
    "in",
    "on",
    "at",
    "to",
    "for",
    "with",
    "by",
    "from",
    "as",
    "is",
    "are",
    "was",
    "were",
    "be",
    "been",
    "being",
    "into",
    "through",
    "during",
    "about",
    "between",
    "using",
    "how",
    "what",
    "why",
    "which",
    "that",
    "this",
    "these",
    "those",
    "its",
    "their",
    "your",
    "our",
    "vs",
    "versus",
    # Simulation-meta terms stripped to avoid noisy cross-catalog matches
    "simulation",
    "simulations",
    "simulator",
    "virtual",
    "interactive",
    "lab",
    "labs",
    "3d",
    "chapter",
    "unit",
    "lesson",
    "grade",
    "class",
    "introduction",
    "overview",
    "study",
    "guide",
    # Imperative prompt-framing verbs stripped to prevent meta-only false positives
    "create",
    "make",
    "build",
    "generate",
    "design",
    "explore",
    "show",
    "explain",
    "learn",
    "teach",
    "refine",
}

_SUBJECT_ALIASES: Dict[str, str] = {
    "physics": "physics",
    "phys": "physics",
    "chemistry": "chemistry",
    "chem": "chemistry",
    "biology": "biology",
    "bio": "biology",
    "earth": "earth",
    "geology": "earth",
    "geoscience": "earth",
    "mathematics": "mathematics",
    "math": "mathematics",
    "maths": "mathematics",
    "calculus": "mathematics",
    "algebra": "mathematics",
    "geometry": "mathematics",
    "trigonometry": "mathematics",
    "statistics": "mathematics",
    "probability": "mathematics",
}


def stem_token(word: str) -> str:
    """Apply lightweight deterministic suffix stemming for STEM terms."""
    if word in _PRESERVED_TOKENS or len(word) <= 3:
        return word

    if word.endswith("trices") and len(word) > 6:
        word = word[:-4] + "ix"
    elif word.endswith("oes") and len(word) > 4:
        word = word[:-2]
    elif word.endswith("ies") and len(word) > 4:
        word = word[:-3] + "y"
    elif word.endswith("ses") and len(word) > 4:
        word = word[:-2]
    elif word.endswith("xes") and len(word) > 4:
        word = word[:-2]
    elif word.endswith(("ches", "shes")) and len(word) > 5:
        word = word[:-2]
    elif word.endswith("s") and not word.endswith(("ss", "us", "is", "os")):
        word = word[:-1]

    if word.endswith("ion") and len(word) > 4:
        word = word[:-3]
    elif word.endswith("ical") and len(word) > 5:
        word = word[:-2]
    elif word.endswith("ing") and len(word) > 5:
        word = word[:-3]
    elif word.endswith("ed") and len(word) > 4:
        word = word[:-2]
    elif word.endswith("ly") and len(word) > 4:
        word = word[:-2]

    if word.endswith("ic") and len(word) > 6:
        word = word[:-2]

    if word.endswith("e") and len(word) >= 4:
        word = word[:-1]

    return word


def normalize_and_stem(text: Optional[str]) -> List[str]:
    """Extract lowercase whole alphanumeric tokens, filter stopwords, and stem."""
    if not text:
        return []
    cleaned = text.lower().replace("\u2019", "").replace("'", "")
    raw_tokens = re.findall(r"[a-z0-9]+", cleaned)
    stems: List[str] = []
    for tok in raw_tokens:
        if tok in _STOPWORDS or tok.isdigit() or len(tok) < 2:
            continue
        stems.append(stem_token(tok))
    return stems


def extract_canonical_subjects(subject_text: Optional[str]) -> Set[str]:
    """Map a subject string to canonical SubjectType values, ignoring generic defaults."""
    if not subject_text:
        return set()
    cleaned = subject_text.lower().replace("\u2019", "").replace("'", "")
    tokens = re.findall(r"[a-z0-9]+", cleaned)
    subjects: Set[str] = set()
    for tok in tokens:
        mapped = _SUBJECT_ALIASES.get(tok)
        if mapped:
            subjects.add(mapped)
    return subjects


class SimulationBrief(ToolBrief):
    """Input schema for deterministic STEM simulation matching."""

    topic: str = Field(
        default="",
        description="Chapter topic or concept focus for matching simulations",
    )
    max_results: int = Field(
        default=4,
        ge=0,
        le=50,
        description="Maximum number of matching simulations to return",
    )
    selected_ids: List[str] = Field(
        default=[],
        description="Optional explicit simulation IDs overriding keyword matching",
    )


@dataclass
class MatchResult:
    """Result container returned by SimulationMatcher.match()."""

    simulations: List[SimulationEntry]
    match_scores: Dict[str, float]


class SimulationMatcher:
    """Offline zero-LLM matcher scoring catalog simulations against brief and outline."""

    DEFAULT_MIN_SCORE: float = 2.0
    SUBJECT_WEIGHT: float = 3.0
    TOPIC_CONCEPT_WEIGHT: float = 2.0
    VOCAB_OBJECTIVE_WEIGHT: float = 1.0

    def __init__(
        self,
        catalog_path: Optional[Path] = None,
        min_score: float = DEFAULT_MIN_SCORE,
    ) -> None:
        self.catalog_path = catalog_path
        self.min_score = self._validate_min_score(min_score)

    def load_catalog(self) -> SimulationCatalog:
        """Dynamically load the simulation catalog from settings or configured path."""
        return load_simulations_catalog(self.catalog_path)

    @staticmethod
    def load_outline(project_dir: Optional[Union[str, Path]]) -> Optional[Dict[str, Any]]:
        """Defensively load outline.json from a project directory if present."""
        if not project_dir:
            return None
        outline_path = Path(project_dir) / "outline.json"
        if not outline_path.is_file():
            return None
        try:
            data = json.loads(outline_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
            logger.warning("Unexpected outline.json structure at %s", outline_path)
            return None
        except Exception as exc:
            logger.warning("Could not load outline.json at %s: %s", outline_path, exc)
            return None

    @staticmethod
    def _extract_outline_parts(
        outline: Optional[Dict[str, Any]],
    ) -> tuple[Optional[str], Optional[str], List[str], List[str]]:
        if not isinstance(outline, dict):
            return None, None, [], []

        outline_subject = outline.get("subject") if isinstance(outline.get("subject"), str) else None
        outline_title = outline.get("title") if isinstance(outline.get("title"), str) else None

        concept_texts: List[str] = []
        raw_concepts = outline.get("concepts")
        if isinstance(raw_concepts, list):
            for item in raw_concepts:
                if isinstance(item, dict):
                    val = item.get("concept")
                    if isinstance(val, str) and val.strip():
                        concept_texts.append(val)
                elif isinstance(item, str) and item.strip():
                    concept_texts.append(item)

        secondary_texts: List[str] = []
        raw_vocab = outline.get("vocabulary")
        if isinstance(raw_vocab, list):
            for item in raw_vocab:
                if isinstance(item, dict):
                    val = item.get("term")
                    if isinstance(val, str) and val.strip():
                        secondary_texts.append(val)
                elif isinstance(item, str) and item.strip():
                    secondary_texts.append(item)

        raw_objectives = outline.get("learning_objectives")
        if isinstance(raw_objectives, list):
            for item in raw_objectives:
                if isinstance(item, str) and item.strip():
                    secondary_texts.append(item)
                elif isinstance(item, dict):
                    val = item.get("objective") or item.get("text")
                    if isinstance(val, str) and val.strip():
                        secondary_texts.append(val)

        return outline_subject, outline_title, concept_texts, secondary_texts

    @staticmethod
    def _validate_min_score(raw_val: Any) -> float:
        if isinstance(raw_val, bool):
            raise ValueError(f"Invalid min_score parameter: {raw_val!r}")
        try:
            val = float(raw_val)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Invalid min_score parameter: {raw_val!r}") from exc
        if not math.isfinite(val) or val < 0:
            raise ValueError(f"Invalid min_score parameter: {raw_val!r}")
        return val

    def _resolve_threshold(
        self,
        brief: SimulationBrief,
        min_score: Optional[float],
    ) -> float:
        if min_score is not None:
            return self._validate_min_score(min_score)
        if isinstance(brief.parameters, dict) and "min_score" in brief.parameters:
            param_val = brief.parameters["min_score"]
            if param_val is not None:
                return self._validate_min_score(param_val)
        return self.min_score

    def match(
        self,
        brief: SimulationBrief,
        outline: Optional[Dict[str, Any]] = None,
        min_score: Optional[float] = None,
    ) -> MatchResult:
        """Match catalog simulations using explicit selected_ids or weighted outline scoring."""
        catalog = self.load_catalog()

        if brief.selected_ids:
            by_id: Dict[str, SimulationEntry] = {entry.id: entry for entry in catalog.simulations}
            seen: Set[str] = set()
            selected: List[SimulationEntry] = []
            missing: List[str] = []
            for raw_id in brief.selected_ids:
                sid = raw_id.strip()
                if not sid:
                    missing.append(raw_id)
                    continue
                if sid in seen:
                    continue
                seen.add(sid)
                entry = by_id.get(sid)
                if entry is None:
                    missing.append(sid)
                else:
                    selected.append(entry)
            if missing:
                raise ValueError(f"Unknown simulation id(s): {', '.join(missing)}")
            return MatchResult(
                simulations=selected,
                match_scores={entry.id: 1.0 for entry in selected},
            )

        if brief.max_results <= 0:
            return MatchResult(simulations=[], match_scores={})

        threshold = self._resolve_threshold(brief, min_score)
        outline_subject, outline_title, concept_texts, secondary_texts = self._extract_outline_parts(outline)

        target_subjects = extract_canonical_subjects(brief.subject) | extract_canonical_subjects(
            outline_subject
        )

        topic_concept_stems: Set[str] = set(normalize_and_stem(brief.topic))
        if outline_title:
            topic_concept_stems.update(normalize_and_stem(outline_title))
        for text in concept_texts:
            topic_concept_stems.update(normalize_and_stem(text))

        vocab_obj_stems: Set[str] = set()
        for text in secondary_texts:
            vocab_obj_stems.update(normalize_and_stem(text))
        vocab_obj_stems -= topic_concept_stems

        all_query_stems = topic_concept_stems | vocab_obj_stems
        if not all_query_stems:
            return MatchResult(simulations=[], match_scores={})

        scored_entries: List[tuple[float, int, str, SimulationEntry]] = []
        for entry in catalog.simulations:
            slug_part = entry.id.split(":", 1)[1] if ":" in entry.id else entry.id
            title_stems = set(normalize_and_stem(entry.title))
            entry_stems: Set[str] = set(title_stems)
            for topic_item in entry.topics:
                entry_stems.update(normalize_and_stem(topic_item))
            entry_stems.update(normalize_and_stem(slug_part))

            topic_hits = len(topic_concept_stems & entry_stems)
            vocab_hits = len(vocab_obj_stems & entry_stems)
            content_score = (
                self.TOPIC_CONCEPT_WEIGHT * topic_hits
                + self.VOCAB_OBJECTIVE_WEIGHT * vocab_hits
            )

            if content_score <= 0.0:
                continue

            subject_score = (
                self.SUBJECT_WEIGHT if entry.subject in target_subjects else 0.0
            )
            total_score = content_score + subject_score
            if total_score < threshold:
                continue

            title_overlap = len(all_query_stems & title_stems)
            scored_entries.append((total_score, title_overlap, entry.id, entry))

        scored_entries.sort(key=lambda item: (-item[0], -item[1], item[2]))
        top = scored_entries[: brief.max_results]
        simulations = [item[3] for item in top]
        match_scores = {item[3].id: round(item[0], 4) for item in top}
        return MatchResult(simulations=simulations, match_scores=match_scores)


class SimulationTool(BaseTool):
    """OMNIX tool matching interactive STEM simulations deterministically."""

    name: str = "simulations"
    description: str = (
        "Matches interactive HTML5/WebGL STEM simulations from the local catalog "
        "using deterministic chapter-outline keyword scoring."
    )
    brief_model = SimulationBrief

    def __init__(self, matcher: Optional[SimulationMatcher] = None) -> None:
        self.matcher = matcher or SimulationMatcher()

    async def run(self, brief: SimulationBrief, ctx: ExecutionContext) -> Artifact:
        outline = self.matcher.load_outline(ctx.project_dir)
        slug = re.sub(r"[^a-z0-9]+", "_", (brief.topic or "unit").lower()).strip("_")[:24] or "unit"
        artifact_id = f"art-sims-{slug}"
        outline_title = outline.get("title") if isinstance(outline, dict) else None
        display_title = brief.topic.strip() or (
            outline_title.strip() if isinstance(outline_title, str) and outline_title.strip() else "Interactive STEM Simulations"
        )

        try:
            result = self.matcher.match(brief, outline=outline)
        except (FileNotFoundError, ValueError) as exc:
            return Artifact(
                id=artifact_id,
                tool_name=self.name,
                project_id=ctx.project_id,
                status=ArtifactStatus.FAILED,
                files=[],
                source_data={
                    "title": display_title,
                    "simulations": [],
                    "match_scores": {},
                    "matcher_mode": "deterministic_keyword",
                },
                error_message=str(exc),
                cost_estimate_usd=0.0,
            )

        return Artifact(
            id=artifact_id,
            tool_name=self.name,
            project_id=ctx.project_id,
            status=ArtifactStatus.NEEDS_REVIEW,
            files=[
                sim.entry_point
                if sim.entry_point.startswith("https://")
                else (
                    f"/custom-sims/{sim.source}/{sim.entry_point}"
                    if sim.is_custom
                    else f"/sims/{sim.source}/{sim.entry_point}"
                )
                for sim in result.simulations
            ],
            source_data={
                "title": display_title,
                "simulations": [sim.model_dump() for sim in result.simulations],
                "match_scores": result.match_scores,
                "matcher_mode": "deterministic_keyword",
            },
            cost_estimate_usd=0.0,
        )


simulation_tool_instance = SimulationTool()
registry.register(simulation_tool_instance)
