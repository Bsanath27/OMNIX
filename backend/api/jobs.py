"""
OMNIX Jobs & Parallel Pipeline API Router
Provides endpoints to launch, query, and monitor background tasks across page reloads.
"""

from typing import List, Optional, Dict, Any
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from backend.core.jobs import job_manager, JobStatus
from backend.services.pipeline_service import launch_parallel_pipelines

router = APIRouter(prefix="/api/jobs", tags=["jobs"])


class LaunchBatchPipelinesRequest(BaseModel):
    project_id: str
    topic: str
    pipelines: List[str]  # e.g. ["slides", "quizzes", "video"]
    parameters: Optional[Dict[str, Any]] = None


@router.post("/batch-run", response_model=List[JobStatus])
async def launch_batch_run(req: LaunchBatchPipelinesRequest):
    """Launch multiple generation pipelines concurrently in the background."""
    if not req.project_id:
        raise HTTPException(status_code=400, detail="project_id is required")
    if not req.topic.strip():
        raise HTTPException(status_code=400, detail="topic cannot be empty")
    if not req.pipelines:
        raise HTTPException(status_code=400, detail="At least one pipeline must be selected")

    jobs = launch_parallel_pipelines(
        project_id=req.project_id,
        topic=req.topic.strip(),
        pipelines=req.pipelines,
        parameters=req.parameters or {},
    )
    return jobs


@router.get("", response_model=List[JobStatus])
async def list_jobs(project_id: Optional[str] = Query(None, description="Optional project ID to filter by")):
    """List recent background jobs, optionally filtered by project_id."""
    return job_manager.list_jobs(project_id=project_id)


@router.get("/{job_id}", response_model=JobStatus)
async def get_job(job_id: str):
    """Retrieve live status, progress, and result of a background job."""
    job = job_manager.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    return job
