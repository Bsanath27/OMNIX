import json
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import ValidationError

from backend.tools.simulations.models import (
    SimulationCatalogResponse,
    SimulationEntry,
    load_simulations_catalog,
)

router = APIRouter(prefix="/api/simulations", tags=["Simulations"])


@router.get("/catalog", response_model=SimulationCatalogResponse)
async def get_simulations_catalog(
    subject: Optional[str] = Query(default=None, description="Filter by canonical STEM subject"),
    source: Optional[str] = Query(default=None, description="Filter by source library"),
    q: Optional[str] = Query(default=None, description="Case-insensitive keyword search"),
):
    """Return the unified simulations catalog filtered by optional subject, source, and keyword query."""
    try:
        catalog = load_simulations_catalog()
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Simulations catalog not found")
    except (json.JSONDecodeError, ValidationError, ValueError) as exc:
        raise HTTPException(status_code=500, detail=f"Invalid simulations catalog: {exc}")

    subj = subject.strip().lower() if subject and subject.strip() else None
    src = source.strip().lower() if source and source.strip() else None
    query = q.strip().lower() if q and q.strip() else None
    query_tokens = query.split() if query else []

    filtered: list[SimulationEntry] = []
    for entry in catalog.simulations:
        if subj and entry.subject.lower() != subj:
            continue
        if src and entry.source.lower() != src:
            continue
        if query:
            haystack = " ".join(
                [entry.id, entry.title, entry.title_es or "", entry.subject, *entry.topics]
            ).lower()
            if query not in haystack and not all(tok in haystack for tok in query_tokens):
                continue
        filtered.append(entry)

    return SimulationCatalogResponse(
        version=catalog.version,
        simulations=filtered,
        total=len(filtered),
    )
