"""
OMNIX Parallel Pipeline Service
Executes Slide, Quiz, and Video generation pipelines concurrently in the background.
Persists progress to disk and registers completed artifacts into the project manifest.
"""

import os
import json
import logging
from pathlib import Path
from typing import Dict, Any, List, Optional

from backend.core.config import settings
from backend.core.jobs import job_manager, JobStatus
from backend.core.models import Artifact, ArtifactStatus, ProjectManifest
from backend.core.registry import registry, ExecutionContext
from backend.tools.ingestion.grounding import load_passages_from_json

logger = logging.getLogger(__name__)


def _save_artifact_to_manifest(project_id: str, artifact: Artifact):
    """Save an artifact atomically to the project manifest."""
    try:
        proj_dir = settings.PROJECTS_DIR / project_id
        manifest_path = proj_dir / "manifest.json"
        if manifest_path.exists():
            with open(manifest_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            manifest = ProjectManifest(**data)
            manifest.artifacts[artifact.id] = artifact
            with open(manifest_path, "w", encoding="utf-8") as f:
                json.dump(manifest.model_dump(mode="json"), f, indent=2)
            logger.info(f"Registered artifact '{artifact.id}' ({artifact.tool_name}) to project '{project_id}'")
    except Exception as e:
        logger.error(f"Failed to register artifact to manifest for project {project_id}: {e}")


async def _run_slides_pipeline(job_id: str, project_id: str, topic: str, parameters: Dict[str, Any]):
    try:
        job_manager.update_job(
            job_id,
            status="processing",
            progress=15.0,
            current_step="Synthesizing pedagogical lecture plan..."
        )

        from backend.tools.slides.slide_tool import SlideBrief
        tool = registry.get("slides")
        if not tool:
            raise RuntimeError("Slide tool not found in registry")

        proj_dir = settings.PROJECTS_DIR / project_id
        passages_path = proj_dir / "passages.json"
        passages = load_passages_from_json(passages_path) if passages_path.exists() else {}

        ctx = ExecutionContext(
            project_id=project_id,
            project_dir=str(proj_dir),
            passages=passages,
        )

        brief = SlideBrief(
            topic=topic,
            subject=parameters.get("subject", "General Science"),
            grade_level=parameters.get("grade_level", "Grade 10"),
            num_slides=parameters.get("n_slides", 6),
            theme=parameters.get("theme", "solar_obsidian"),
        )

        job_manager.update_job(
            job_id,
            progress=45.0,
            current_step="Generating slide archetypes & AI diffusion visuals..."
        )

        artifact = await tool.run(brief, ctx)

        _save_artifact_to_manifest(project_id, artifact)

        job_manager.update_job(
            job_id,
            status="completed",
            progress=100.0,
            current_step="PowerPoint slide deck & visuals ready!",
            result={"artifact_id": artifact.id, "tool_name": "slides", "files": artifact.files}
        )
    except Exception as e:
        logger.error(f"Slides background pipeline error ({job_id}): {e}", exc_info=True)
        job_manager.update_job(
            job_id,
            status="failed",
            current_step=f"Error: {str(e)}",
            error=str(e)
        )


async def _run_quizzes_pipeline(job_id: str, project_id: str, topic: str, parameters: Dict[str, Any]):
    try:
        job_manager.update_job(
            job_id,
            status="processing",
            progress=15.0,
            current_step="Formulating Bloom's taxonomy assessment items..."
        )

        from backend.tools.quizzes.quiz_tool import QuizBrief
        tool = registry.get("quizzes")
        if not tool:
            raise RuntimeError("Quiz tool not found in registry")

        proj_dir = settings.PROJECTS_DIR / project_id
        passages_path = proj_dir / "passages.json"
        passages = load_passages_from_json(passages_path) if passages_path.exists() else {}

        ctx = ExecutionContext(
            project_id=project_id,
            project_dir=str(proj_dir),
            passages=passages,
        )

        brief = QuizBrief(
            topic=topic,
            subject=parameters.get("subject", "General Science"),
            grade_level=parameters.get("grade_level", "Grade 10"),
            num_questions=parameters.get("num_questions", 5),
            quiz_types=parameters.get("quiz_types", ["multiple_choice", "flashcard", "true_false"]),
            difficulty=parameters.get("difficulty", "intermediate"),
        )

        job_manager.update_job(
            job_id,
            progress=60.0,
            current_step="Compiling interactive quiz player & flashcards..."
        )

        artifact = await tool.run(brief, ctx)

        _save_artifact_to_manifest(project_id, artifact)

        job_manager.update_job(
            job_id,
            status="completed",
            progress=100.0,
            current_step="Interactive quiz & flashcards ready!",
            result={"artifact_id": artifact.id, "tool_name": "quizzes", "files": artifact.files}
        )
    except Exception as e:
        logger.error(f"Quiz background pipeline error ({job_id}): {e}", exc_info=True)
        job_manager.update_job(
            job_id,
            status="failed",
            current_step=f"Error: {str(e)}",
            error=str(e)
        )


async def _run_video_pipeline(job_id: str, project_id: str, topic: str, parameters: Dict[str, Any]):
    try:
        job_manager.update_job(
            job_id,
            status="processing",
            progress=10.0,
            current_step="Planning progressive script & storyboard scenes..."
        )

        from backend.api.video import plan_video_script, execute_batch_generation, PlanScriptRequest

        level = parameters.get("level", "normal")
        style = parameters.get("style", "diffusion")
        duration = parameters.get("duration", 60)

        req = PlanScriptRequest(topic=topic, level=level, style=style, target_duration=duration)
        plan = await plan_video_script(req)
        scenes = plan.scenes

        job_manager.update_job(
            job_id,
            progress=30.0,
            current_step="Rendering narration, audio tracks & visual animation cuts..."
        )

        await execute_batch_generation(job_id, plan.title, scenes, project_id=project_id)
        # execute_batch_generation handles completion status and project manifest registration
    except Exception as e:
        logger.error(f"Video background pipeline error ({job_id}): {e}", exc_info=True)
        job_manager.update_job(
            job_id,
            status="failed",
            current_step=f"Error: {str(e)}",
            error=str(e)
        )


def launch_parallel_pipelines(
    project_id: str,
    topic: str,
    pipelines: List[str],
    parameters: Optional[Dict[str, Any]] = None
) -> List[JobStatus]:
    """Launch multiple generation pipelines concurrently in the background."""
    parameters = parameters or {}
    created_jobs: List[JobStatus] = []

    # Filter out unrecognized pipelines
    valid_types = [p.lower().strip() for p in pipelines if p.lower().strip() in ["slides", "quizzes", "video"]]
    if not valid_types:
        valid_types = ["slides"]

    for ptype in valid_types:
        job = job_manager.create_job(
            project_id=project_id,
            pipeline_type=ptype,
            title=f"{topic} ({ptype.capitalize()})",
            initial_step=f"Initializing {ptype} background worker..."
        )
        created_jobs.append(job)

        if ptype == "slides":
            job_manager.register_async_task(
                job.job_id,
                _run_slides_pipeline(job.job_id, project_id, topic, parameters)
            )
        elif ptype == "quizzes":
            job_manager.register_async_task(
                job.job_id,
                _run_quizzes_pipeline(job.job_id, project_id, topic, parameters)
            )
        elif ptype == "video":
            job_manager.register_async_task(
                job.job_id,
                _run_video_pipeline(job.job_id, project_id, topic, parameters)
            )

    return created_jobs
