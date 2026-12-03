"""
OMNIX Background Pipeline & Job Manager
Provides persistent, non-blocking parallel execution for educational pipelines
(Slides, Quizzes, Video, Diagrams) with disk persistence and project manifest integration.
"""

import os
import json
import time
import uuid
import asyncio
import logging
from pathlib import Path
from datetime import datetime, timezone
from typing import Dict, Any, Optional, List
from pydantic import BaseModel, Field

from backend.core.config import settings

logger = logging.getLogger(__name__)

JOBS_DIR = settings.ROOT_DIR / "output" / "jobs"
JOBS_DIR.mkdir(parents=True, exist_ok=True)


class JobStatus(BaseModel):
    job_id: str
    project_id: str
    pipeline_type: str  # "slides", "quizzes", "video", "diagrams"
    title: str
    status: str = "processing"  # "pending", "processing", "completed", "failed"
    progress: float = 0.0
    current_step: str = "Initialized pipeline..."
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    result: Optional[Dict[str, Any]] = None
    error: Optional[str] = None


class JobManager:
    def __init__(self):
        self._memory_jobs: Dict[str, JobStatus] = {}
        self._tasks: Dict[str, asyncio.Task] = {}
        self._load_from_disk()

    def _load_from_disk(self):
        """Pre-populate memory cache from output/jobs directory."""
        if not JOBS_DIR.exists():
            return
        for f in JOBS_DIR.glob("*.json"):
            try:
                with open(f, "r", encoding="utf-8") as fp:
                    data = json.load(fp)
                job = JobStatus(**data)
                self._memory_jobs[job.job_id] = job
            except Exception as e:
                logger.debug(f"Failed to load job file {f}: {e}")

    def create_job(
        self,
        project_id: str,
        pipeline_type: str,
        title: str,
        initial_step: str = "Starting pipeline in background..."
    ) -> JobStatus:
        job_id = f"job-{pipeline_type}-{uuid.uuid4().hex[:8]}"
        job = JobStatus(
            job_id=job_id,
            project_id=project_id,
            pipeline_type=pipeline_type,
            title=title,
            status="processing",
            progress=5.0,
            current_step=initial_step,
        )
        self.save_job(job)
        return job

    def save_job(self, job: JobStatus):
        job.updated_at = datetime.now(timezone.utc).isoformat()
        self._memory_jobs[job.job_id] = job

        # Persist to jobs folder
        job_path = JOBS_DIR / f"{job.job_id}.json"
        try:
            with open(job_path, "w", encoding="utf-8") as fp:
                json.dump(job.model_dump(), fp, indent=2)
        except Exception as e:
            logger.warning(f"Failed to write job file {job_path}: {e}")

        # Also link to project manifest for instant project-level query
        if job.project_id:
            try:
                proj_dir = settings.PROJECTS_DIR / job.project_id
                manifest_file = proj_dir / "manifest.json"
                if manifest_file.exists():
                    with open(manifest_file, "r", encoding="utf-8") as fp:
                        m_data = json.load(fp)
                    jobs_dict = m_data.setdefault("jobs", {})
                    jobs_dict[job.job_id] = {
                        "job_id": job.job_id,
                        "pipeline_type": job.pipeline_type,
                        "title": job.title,
                        "status": job.status,
                        "progress": job.progress,
                        "current_step": job.current_step,
                        "updated_at": job.updated_at,
                    }
                    with open(manifest_file, "w", encoding="utf-8") as fp:
                        json.dump(m_data, fp, indent=2)
            except Exception as e:
                logger.debug(f"Project manifest job sync notice: {e}")

    def update_job(
        self,
        job_id: str,
        status: Optional[str] = None,
        progress: Optional[float] = None,
        current_step: Optional[str] = None,
        result: Optional[Dict[str, Any]] = None,
        error: Optional[str] = None
    ) -> Optional[JobStatus]:
        job = self.get_job(job_id)
        if not job:
            return None
        if status is not None:
            job.status = status
        if progress is not None:
            job.progress = progress
        if current_step is not None:
            job.current_step = current_step
        if result is not None:
            job.result = result
        if error is not None:
            job.error = error

        self.save_job(job)
        return job

    def get_job(self, job_id: str) -> Optional[JobStatus]:
        if job_id in self._memory_jobs:
            return self._memory_jobs[job_id]
        job_path = JOBS_DIR / f"{job_id}.json"
        if job_path.exists():
            try:
                with open(job_path, "r", encoding="utf-8") as fp:
                    data = json.load(fp)
                job = JobStatus(**data)
                self._memory_jobs[job.job_id] = job
                return job
            except Exception:
                pass
        return None

    def list_jobs(self, project_id: Optional[str] = None, limit: int = 50) -> List[JobStatus]:
        jobs = list(self._memory_jobs.values())
        if project_id:
            jobs = [j for j in jobs if j.project_id == project_id]
        # Sort newest first
        jobs.sort(key=lambda j: j.created_at, reverse=True)
        return jobs[:limit]

    def register_async_task(self, job_id: str, coro):
        """Launch coroutine in the background, keeping a strong reference."""
        task = asyncio.create_task(coro)
        self._tasks[job_id] = task

        def _cleanup(t):
            self._tasks.pop(job_id, None)

        task.add_done_callback(_cleanup)
        return task


job_manager = JobManager()
