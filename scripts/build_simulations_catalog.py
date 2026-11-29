#!/usr/bin/env python3
"""Deterministic builder for OMNIX's unified simulations_catalog.json."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

from bs4 import BeautifulSoup

# Ensure project root is importable when executed directly as a script.
_PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))

from backend.core.config import settings
from backend.tools.simulations.models import (
    SimulationCatalog,
    SimulationEntry,
    SubjectType,
    validate_catalog_assets,
)

STOPWORDS = frozenset(
    {
        "a",
        "about",
        "across",
        "after",
        "all",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "because",
        "between",
        "both",
        "by",
        "can",
        "do",
        "does",
        "each",
        "for",
        "from",
        "get",
        "has",
        "have",
        "how",
        "in",
        "into",
        "is",
        "it",
        "its",
        "made",
        "more",
        "new",
        "not",
        "of",
        "on",
        "one",
        "or",
        "other",
        "our",
        "out",
        "over",
        "per",
        "same",
        "see",
        "so",
        "some",
        "such",
        "than",
        "that",
        "the",
        "their",
        "them",
        "then",
        "there",
        "these",
        "they",
        "this",
        "those",
        "through",
        "to",
        "two",
        "under",
        "up",
        "use",
        "used",
        "using",
        "via",
        "vs",
        "was",
        "we",
        "what",
        "when",
        "where",
        "which",
        "who",
        "why",
        "will",
        "with",
        "without",
        "you",
        "your",
    }
)

SHORT_DOMAIN_TOKENS = frozenset(
    {
        "2d",
        "3d",
        "ac",
        "dc",
        "em",
        "ir",
        "ms",
        "oh",
        "ph",
        "pv",
        "rs",
        "sn",
        "uv",
    }
)

MACEDONIA_SUBJECT_MAP: Dict[str, SubjectType] = {
    "quimica-organica": "chemistry",
    "quimica-general": "chemistry",
    "quimica-inorganica": "chemistry",
    "biologia": "biology",
    "ciencias-tierra": "earth",
    "fisica": "physics",
}

MACEDONIA_SECTION_TOPICS: Dict[str, str] = {
    "organica": "organic chemistry",
    "general": "general chemistry",
    "inorganica": "inorganic chemistry",
    "biologia": "biology",
    "laboratorio": "laboratory",
    "ciencias-tierra": "earth sciences",
    "fisica": "physics",
}

MACEDONIA_GROUP_GRADES: Dict[str, List[str]] = {
    "7B": ["Grade 7"],
    "8B": ["Grade 8"],
    "1M": ["Grade 9"],
    "2M": ["Grade 10"],
    "CIU": ["Grade 11", "Grade 12"],
    "QUI": ["Grade 11", "Grade 12"],
    "BCM": ["Grade 11", "Grade 12"],
    "FIS": ["Grade 11", "Grade 12"],
    "SAL": ["Grade 11", "Grade 12"],
}

GRADE_ORDER = {
    "Grade 7": 1,
    "Grade 8": 2,
    "Grade 9": 3,
    "Grade 10": 4,
    "Grade 11": 5,
    "Grade 12": 6,
    "Undergraduate": 7,
}

LEARN_MATH_GRADE_MAP: Dict[str, List[str]] = {
    "algebra": ["Grade 7", "Grade 8", "Grade 9", "Grade 10"],
    "plane-geometry": ["Grade 8", "Grade 9", "Grade 10"],
    "circles-transformations": ["Grade 9", "Grade 10"],
    "coordinate-geometry": ["Grade 9", "Grade 10", "Grade 11"],
    "trigonometry": ["Grade 10", "Grade 11", "Grade 12"],
    "probability-statistics": ["Grade 9", "Grade 10", "Grade 11", "Grade 12"],
    "calculus": ["Grade 11", "Grade 12", "Undergraduate"],
    "linear-algebra": ["Grade 11", "Grade 12", "Undergraduate"],
}


def _unescape_js_string(value: str) -> str:
    return (
        value.replace(r"\'", "'")
        .replace(r'\"', '"')
        .replace(r"\\", "\\")
        .strip()
    )


def _detect_license(source_dir: Path) -> str:
    license_file = source_dir / "LICENSE"
    if not license_file.is_file():
        raise FileNotFoundError(f"Missing LICENSE file in simulation source: {source_dir}")
    first_line = license_file.read_text(encoding="utf-8", errors="ignore").splitlines()[0].strip()
    if "mit" in first_line.lower():
        return "MIT"
    if "apache" in first_line.lower():
        return "Apache-2.0"
    if "bsd" in first_line.lower():
        return "BSD-3-Clause"
    return first_line or "MIT"


def _extract_keywords(texts: Sequence[str], phrases: Sequence[str] = ()) -> List[str]:
    """Build deterministic, deduplicated lowercase English topic keywords."""
    seen = set()
    keywords: List[str] = []

    def add_token(raw: str) -> None:
        tok = raw.strip(".,:;!?()[]{}\"'`—–-_/\\").lower()
        if not tok or tok in STOPWORDS or tok in seen:
            return
        if tok.isdigit():
            return
        if len(tok) < 3 and tok not in SHORT_DOMAIN_TOKENS:
            return
        seen.add(tok)
        keywords.append(tok)

    for phrase in phrases:
        cleaned = re.sub(r"\s+", " ", phrase.strip().strip(".,:;!?").lower())
        if cleaned and cleaned not in STOPWORDS and cleaned not in seen:
            seen.add(cleaned)
            keywords.append(cleaned)

    token_re = re.compile(r"[a-z0-9]+(?:[-/][a-z0-9]+)*")
    for text in texts:
        normalized = (
            text.lower()
            .replace("–", " ")
            .replace("—", " ")
            .replace("’", "'")
            .replace("'", "")
        )
        for match in token_re.findall(normalized):
            add_token(match)
            if "-" in match or "/" in match:
                for sub in re.split(r"[-/]", match):
                    add_token(sub)

    return keywords


def _parse_curriculo(curriculo_path: Path) -> Tuple[Dict[str, Tuple[str, str]], Dict[str, Tuple[bool, List[str]]]]:
    """Parse Macedonia kit/curriculo.js OA definitions and MAP entries."""
    txt = curriculo_path.read_text(encoding="utf-8")

    oa_pattern = re.compile(
        r"\[\s*'((?:\\.|[^'\\])*)'\s*,\s*'((?:\\.|[^'\\])*)'\s*,\s*'((?:\\.|[^'\\])*)'\s*,\s*'((?:\\.|[^'\\])*)'\s*\]"
    )
    oa_by_code: Dict[str, Tuple[str, str]] = {}
    for code, group, _es, en in oa_pattern.findall(txt):
        oa_by_code[_unescape_js_string(code)] = (
            _unescape_js_string(group),
            _unescape_js_string(en),
        )

    map_block = re.search(r"var\s+MAP\s*=\s*\{(.*?)\n\s*\};", txt, re.S)
    if not map_block:
        raise ValueError(f"Could not locate MAP object in {curriculo_path}")

    entry_pattern = re.compile(r"'([^']+)':\s*(\[[^\]]*\]|\{[^}]*\})")
    code_pattern = re.compile(r"'([^']+)'")
    sim_map: Dict[str, Tuple[bool, List[str]]] = {}
    for slug, raw_val in entry_pattern.findall(map_block.group(1)):
        is_univ = raw_val.startswith("{") and bool(re.search(r"\bU\s*:\s*true\b", raw_val))
        codes = code_pattern.findall(raw_val)
        sim_map[slug] = (is_univ, codes)

    return oa_by_code, sim_map


def extract_macedonia(sims_dir: Path) -> List[SimulationEntry]:
    """Extract all unique Macedonia simulations from index.en.html, index.html, and kit/curriculo.js."""
    mac_dir = sims_dir / "macedonia"
    en_index = mac_dir / "index.en.html"
    es_index = mac_dir / "index.html"
    curriculo_path = mac_dir / "kit" / "curriculo.js"

    if not en_index.is_file():
        raise FileNotFoundError(f"Macedonia index.en.html not found at {en_index}")

    license_name = _detect_license(mac_dir)
    oa_by_code, sim_map = _parse_curriculo(curriculo_path)

    es_titles: Dict[str, str] = {}
    if es_index.is_file():
        es_soup = BeautifulSoup(es_index.read_text(encoding="utf-8"), "html.parser")
        for card in es_soup.select("main section[id]:not(#recientes) a.card"):
            href = (card.get("href") or "").strip()
            parts = [p for p in href.strip("/").split("/") if p and p != "index.html"]
            if len(parts) >= 2:
                slug = f"{parts[0]}/{parts[1]}"
                h3 = card.find("h3")
                if h3 and slug not in es_titles:
                    es_titles[slug] = h3.get_text(" ", strip=True)

    en_soup = BeautifulSoup(en_index.read_text(encoding="utf-8"), "html.parser")

    # Gather all section IDs each slug appears in so deduplicated entries keep full context.
    slug_sections: Dict[str, List[str]] = {}
    ordered_cards: List[Tuple[str, object]] = []
    seen_slugs = set()

    for section in en_soup.select("main section[id]:not(#recientes)"):
        sec_id = (section.get("id") or "").strip()
        for card in section.select("a.card"):
            href = (card.get("href") or "").strip()
            parts = [p for p in href.strip("/").split("/") if p and not p.endswith(".html")]
            if len(parts) < 2:
                continue
            slug = f"{parts[0]}/{parts[1]}"
            slug_sections.setdefault(slug, [])
            if sec_id and sec_id not in slug_sections[slug]:
                slug_sections[slug].append(sec_id)
            if slug not in seen_slugs:
                seen_slugs.add(slug)
                ordered_cards.append((slug, card))

    entries: List[SimulationEntry] = []
    for slug, card in ordered_cards:
        subject_dir = slug.split("/", 1)[0]
        if subject_dir not in MACEDONIA_SUBJECT_MAP:
            raise ValueError(f"Unknown Macedonia subject folder '{subject_dir}' for slug '{slug}'")
        subject = MACEDONIA_SUBJECT_MAP[subject_dir]

        h3 = card.find("h3")
        p_tag = card.find("p")
        title = h3.get_text(" ", strip=True) if h3 else slug
        desc = p_tag.get_text(" ", strip=True) if p_tag else ""
        tags = [
            sp.get_text(" ", strip=True)
            for sp in card.select(".tags span")
            if sp.get_text(" ", strip=True).lower() not in {"new", "nuevo"}
        ]

        is_univ, oa_codes = sim_map.get(slug, (False, []))
        oa_summaries: List[str] = []
        grades_set = set()
        has_hab = False
        for code in oa_codes:
            if code in oa_by_code:
                group_key, en_summary = oa_by_code[code]
                oa_summaries.append(en_summary)
                if group_key == "HAB":
                    has_hab = True
                elif group_key in MACEDONIA_GROUP_GRADES:
                    grades_set.update(MACEDONIA_GROUP_GRADES[group_key])

        if has_hab and not grades_set:
            grades_set.update(["Grade 7", "Grade 8", "Grade 9", "Grade 10"])
        if is_univ:
            grades_set.add("Undergraduate")
        if not grades_set:
            grades_set.update(["Grade 9", "Grade 10", "Grade 11", "Grade 12"])

        grade_levels = sorted(grades_set, key=lambda g: GRADE_ORDER.get(g, 99))

        sim_dir = mac_dir / slug
        entry_point = f"{slug}/index.en.html"
        thumb_path = sim_dir / "miniatura.webp"
        thumbnail = f"{slug}/miniatura.webp" if thumb_path.is_file() else None

        has_teacher_guide = (mac_dir / "guias" / "en" / f"{slug}.html").is_file() or (
            mac_dir / "guias" / f"{slug}.html"
        ).is_file()
        has_quiz = (sim_dir / "practica.js").is_file() or (sim_dir / "aula.js").is_file()

        languages = ["en", "es"] if (sim_dir / "index.html").is_file() else ["en"]

        sim_html = (sim_dir / "index.en.html").read_text(encoding="utf-8", errors="ignore")
        tech = "Three.js / WebGL" if "three.min.js" in sim_html else "HTML5 Canvas / SVG"

        section_phrases = [
            MACEDONIA_SECTION_TOPICS[s]
            for s in slug_sections.get(slug, [])
            if s in MACEDONIA_SECTION_TOPICS
        ]
        phrases = [t.lower() for t in tags] + section_phrases
        topics = _extract_keywords(
            [title, desc, *tags, *section_phrases, *oa_summaries],
            phrases=phrases,
        )

        entries.append(
            SimulationEntry(
                id=f"macedonia:{slug}",
                source="macedonia",
                title=title,
                title_es=es_titles.get(slug),
                subject=subject,
                topics=topics,
                grade_levels=grade_levels,
                entry_point=entry_point,
                thumbnail=thumbnail,
                has_teacher_guide=has_teacher_guide,
                has_quiz=has_quiz,
                languages=languages,
                tech=tech,
                license=license_name,
            )
        )

    return entries


def extract_learn_math(sims_dir: Path) -> List[SimulationEntry]:
    """Extract all Learn Math interactive courses from courses/index.js and courses/*/part-*.js."""
    lm_dir = sims_dir / "learn-math"
    courses_index = lm_dir / "courses" / "index.js"
    if not courses_index.is_file():
        raise FileNotFoundError(f"Learn Math courses/index.js not found at {courses_index}")

    license_name = _detect_license(lm_dir)
    idx_txt = courses_index.read_text(encoding="utf-8")

    course_pattern = re.compile(
        r"\{\s*id:\s*'([^']+)',\s*title:\s*'([^']+)',\s*group:\s*'([^']+)',\s*lessons:\s*(\d+),\s*blurb:\s*(['\"])((?:\\.|(?!\5)[^\\])*)\5"
    )
    lesson_pattern = re.compile(
        r"^\s{2,4}id:\s*'([^']+)',\s*\n\s{2,4}title:\s*(['\"])((?:\\.|(?!\2)[^\\])*)\2",
        re.M,
    )

    entries: List[SimulationEntry] = []
    for cid, title, group, _expected_lessons, _quote, raw_blurb in course_pattern.findall(idx_txt):
        blurb = _unescape_js_string(raw_blurb)
        course_dir = lm_dir / "courses" / cid
        lesson_titles: List[str] = []
        has_quiz = False

        for part_file in sorted(course_dir.glob("part-*.js")):
            part_txt = part_file.read_text(encoding="utf-8")
            if "quiz:" in part_txt:
                has_quiz = True
            for _lid, _lq, raw_ltitle in lesson_pattern.findall(part_txt):
                lesson_titles.append(_unescape_js_string(raw_ltitle))

        phrases = [title.lower(), group.lower()] + [lt.lower() for lt in lesson_titles]
        topics = _extract_keywords(
            [title, group, blurb, *lesson_titles],
            phrases=phrases,
        )

        grade_levels = LEARN_MATH_GRADE_MAP.get(cid, ["Grade 9", "Grade 10", "Grade 11", "Grade 12"])

        entries.append(
            SimulationEntry(
                id=f"learn-math:{cid}",
                source="learn-math",
                title=title,
                title_es=None,
                subject="mathematics",
                topics=topics,
                grade_levels=grade_levels,
                entry_point=f"index.html#/{cid}",
                thumbnail=None,
                has_teacher_guide=False,
                has_quiz=has_quiz,
                languages=["en"],
                tech="HTML5 Canvas",
                license=license_name,
            )
        )

    return entries


def build_catalog(
    sims_dir: Optional[Path] = None,
    catalog_path: Optional[Path] = None,
    public_catalog_path: Optional[Path] = None,
) -> SimulationCatalog:
    """Build, validate, and write the unified simulations catalog JSON files."""
    resolved_sims_dir = sims_dir if sims_dir is not None else settings.SIMS_DIR
    resolved_catalog_path = catalog_path if catalog_path is not None else settings.SIMS_CATALOG_PATH
    resolved_public_path = (
        public_catalog_path if public_catalog_path is not None else resolved_sims_dir / "catalog.json"
    )

    macedonia_entries = extract_macedonia(resolved_sims_dir)
    learn_math_entries = extract_learn_math(resolved_sims_dir)
    all_entries = macedonia_entries + learn_math_entries

    catalog = SimulationCatalog(version="1.0.0", simulations=all_entries)
    validate_catalog_assets(catalog, sims_dir=resolved_sims_dir)

    payload = json.dumps(catalog.model_dump(mode="json"), indent=2, ensure_ascii=False) + "\n"

    resolved_catalog_path.parent.mkdir(parents=True, exist_ok=True)
    resolved_catalog_path.write_text(payload, encoding="utf-8")

    resolved_public_path.parent.mkdir(parents=True, exist_ok=True)
    resolved_public_path.write_text(payload, encoding="utf-8")

    return catalog


def main() -> int:
    parser = argparse.ArgumentParser(description="Build OMNIX unified simulations catalog JSON.")
    parser.add_argument("--sims-dir", type=Path, default=None, help="Override SIMS_DIR")
    parser.add_argument("--output", type=Path, default=None, help="Override SIMS_CATALOG_PATH")
    parser.add_argument("--public-output", type=Path, default=None, help="Override public catalog.json path")
    args = parser.parse_args()

    catalog = build_catalog(
        sims_dir=args.sims_dir,
        catalog_path=args.output,
        public_catalog_path=args.public_output,
    )
    by_source: Dict[str, int] = {}
    for entry in catalog.simulations:
        by_source[entry.source] = by_source.get(entry.source, 0) + 1
    summary = ", ".join(f"{src}: {cnt}" for src, cnt in sorted(by_source.items()))
    print(f"Built simulations catalog with {catalog.total} entries ({summary}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
