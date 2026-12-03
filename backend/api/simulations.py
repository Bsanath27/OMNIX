import json
from typing import List, Optional

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field, ValidationError

from backend.tools.simulations.custom import (
    MAX_ZIP_BYTES,
    delete_custom_simulation,
    parse_csv_or_list,
    register_custom_url_simulation,
    register_custom_zip_simulation,
)
from backend.tools.simulations.models import (
    SimulationCatalogResponse,
    SimulationEntry,
    SubjectType,
    load_simulations_catalog,
)

router = APIRouter(prefix="/api/simulations", tags=["Simulations"])


class CustomUrlSimulationRequest(BaseModel):
    title: str = Field(..., min_length=1)
    url: str = Field(..., min_length=8)
    subject: SubjectType
    topics: List[str] = Field(default_factory=list)
    grade_levels: List[str] = Field(default_factory=list)
    source: str = Field(default="community")
    slug: Optional[str] = Field(default=None)
    thumbnail_url: Optional[str] = Field(default=None)
    tech: str = Field(default="External Web App")
    license: str = Field(default="Custom")
    title_es: Optional[str] = Field(default=None)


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


@router.post("/custom/url", response_model=SimulationEntry, status_code=201)
async def add_custom_url_simulation(req: CustomUrlSimulationRequest):
    """Register a custom external HTTPS simulation URL."""
    try:
        return register_custom_url_simulation(
            title=req.title,
            url=req.url,
            subject=req.subject,
            topics=req.topics,
            grade_levels=req.grade_levels,
            source=req.source,
            slug=req.slug,
            thumbnail_url=req.thumbnail_url,
            tech=req.tech,
            license_name=req.license,
            title_es=req.title_es,
        )
    except FileExistsError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except (ValueError, ValidationError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/custom/zip", response_model=SimulationEntry, status_code=201)
async def add_custom_zip_simulation(
    file: UploadFile = File(...),
    title: str = Form(..., min_length=1),
    subject: SubjectType = Form(...),
    topics: str = Form(default=""),
    grade_levels: str = Form(default=""),
    source: str = Form(default="community"),
    slug: Optional[str] = Form(default=None),
    entry_point: Optional[str] = Form(default=None),
    tech: str = Form(default="HTML5 / JS"),
    license: str = Form(default="MIT"),
    title_es: Optional[str] = Form(default=None),
):
    """Upload a ZIP archive containing an HTML5/JS/WebGL simulation."""
    if file.filename and not file.filename.lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Uploaded file must have a .zip extension")

    raw_bytes = await file.read(MAX_ZIP_BYTES + 1)
    if len(raw_bytes) > MAX_ZIP_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded ZIP exceeds 100 MB limit")

    try:
        return register_custom_zip_simulation(
            zip_bytes=raw_bytes,
            title=title,
            subject=subject,
            topics=parse_csv_or_list(topics),
            grade_levels=parse_csv_or_list(grade_levels),
            source=source,
            slug=slug,
            entry_point=entry_point,
            tech=tech,
            license_name=license,
            title_es=title_es,
        )
    except FileExistsError as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except (ValueError, ValidationError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete("/custom/{sim_id:path}", response_model=SimulationEntry)
async def remove_custom_simulation(sim_id: str):
    """Delete a user-added custom simulation by ID."""
    try:
        return delete_custom_simulation(sim_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
