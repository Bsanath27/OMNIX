export interface DoctorComponent {
  status: 'ok' | 'warning' | 'missing' | 'info';
  message: string;
}

export interface DoctorReport {
  status: 'ok' | 'degraded';
  app_name: string;
  app_version: string;
  components: Record<string, DoctorComponent>;
}

export interface LlmModeState {
  active_provider: string;
  google_configured: boolean;
  google_model: string;
  ollama_running: boolean;
  ollama_models: string[];
  ollama_model: string;
  presenton_running: boolean;
  presenton_synced?: boolean;
}

export async function getLlmMode(): Promise<LlmModeState> {
  const res = await fetch('/api/doctor/llm-mode');
  if (!res.ok) throw new Error('Failed to load LLM mode');
  return res.json();
}

export async function setLlmMode(provider: 'google' | 'ollama', ollamaModel?: string): Promise<LlmModeState> {
  const res = await fetch('/api/doctor/llm-mode', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider, ollama_model: ollamaModel }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to switch LLM provider' }));
    throw new Error(err.detail || 'Failed to switch LLM provider');
  }
  return res.json();
}

export interface GroundingRef {
  passage_id: string;
  quote: string;
  verified: boolean;
}

export interface Artifact {
  id: string;
  tool_name: string;
  project_id: string;
  status: 'draft' | 'generating' | 'needs_review' | 'approved' | 'reprompted' | 'failed';
  files: string[];
  source_data: Record<string, any>;
  grounding_refs: GroundingRef[];
  cost_estimate_usd: number;
  error_message?: string;
  created_at: string;
  updated_at: string;
}

export interface ConceptItem {
  concept: string;
  explanation: string;
  grounding?: GroundingRef;
}

export interface VocabularyItem {
  term: string;
  definition: string;
  grounding?: GroundingRef;
}

export interface ChapterOutline {
  title: string;
  subject: string;
  grade_level: string;
  summary: string;
  learning_objectives: string[];
  concepts: ConceptItem[];
  vocabulary: VocabularyItem[];
}

export interface ProjectManifest {
  project_id: string;
  name: string;
  source_filename?: string;
  created_at: string;
  updated_at: string;
  outline?: ChapterOutline;
  artifacts?: Record<string, Artifact>;
}

export interface ToolMetadata {
  name: string;
  description: string;
  brief_schema?: Record<string, any>;
}

export async function fetchDoctor(): Promise<DoctorReport> {
  const res = await fetch('/api/doctor');
  if (!res.ok) throw new Error('Failed to fetch doctor diagnostics');
  return res.json();
}

export async function fetchProjects(): Promise<ProjectManifest[]> {
  const res = await fetch('/api/projects');
  if (!res.ok) throw new Error('Failed to fetch projects');
  return res.json();
}

export async function fetchProject(projectId: string): Promise<ProjectManifest> {
  const res = await fetch(`/api/projects/${projectId}`);
  if (!res.ok) throw new Error('Failed to fetch project');
  return res.json();
}

export async function createProject(name: string): Promise<ProjectManifest> {
  const formData = new FormData();
  formData.append('name', name);
  const res = await fetch('/api/projects', {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) throw new Error('Failed to create project');
  return res.json();
}

export async function deleteProject(projectId: string): Promise<boolean> {
  const res = await fetch(`/api/projects/${projectId}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error('Failed to delete project');
  return true;
}

export async function uploadChapterFile(projectId: string, file: File): Promise<any> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(`/api/projects/${projectId}/upload`, {
    method: 'POST',
    body: formData,
  });
  if (!res.ok) throw new Error('Failed to upload file');
  return res.json();
}

export async function fetchPassages(projectId: string): Promise<Record<string, string>> {
  const res = await fetch(`/api/projects/${projectId}/passages`);
  if (!res.ok) return {};
  return res.json();
}

export async function runTool(toolName: string, projectId: string, brief: Record<string, any>): Promise<Artifact> {
  const res = await fetch(`/api/tools/${toolName}/run?project_id=${projectId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(brief),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Tool execution failed' }));
    throw new Error(err.detail || 'Tool execution failed');
  }
  return res.json();
}

export async function fetchTools(): Promise<ToolMetadata[]> {
  const res = await fetch('/api/tools');
  if (!res.ok) return [];
  return res.json();
}

export async function updateProjectSlides(
  projectId: string,
  payload: { artifact_id?: string; theme?: string; slides: any[] }
): Promise<Artifact> {
  const res = await fetch(`/api/projects/${projectId}/slides`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to update slides' }));
    throw new Error(err.detail || 'Failed to update slides');
  }
  return res.json();
}

export async function exportProjectPptx(
  projectId: string,
  payload: { slides: any[]; theme?: string; project_title?: string }
): Promise<Blob> {
  const res = await fetch(`/api/projects/${projectId}/export-pptx`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to export PowerPoint presentation' }));
    throw new Error(err.detail || 'Failed to export PowerPoint presentation');
  }
  return res.blob();
}

export async function exportOfflineBundle(projectId: string): Promise<Blob> {
  const res = await fetch(`/api/projects/${projectId}/export-bundle`, {
    method: 'POST',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to export offline classroom bundle' }));
    throw new Error(err.detail || 'Failed to export offline classroom bundle');
  }
  return res.blob();
}

export interface SuggestEditsResponse {
  project_id?: string;
  original_slide: Record<string, any>;
  suggested_slide: Record<string, any>;
  explanation: string;
}

export interface RefineCardResponse {
  project_id: string;
  card_index: number;
  original_card: Record<string, any>;
  suggested_card: Record<string, any>;
  explanation: string;
}

export async function suggestSlideEdits(
  projectId: string,
  slide: Record<string, any>,
  instruction: string,
  customPrompt?: string
): Promise<SuggestEditsResponse> {
  const res = await fetch(`/api/projects/${projectId}/slides/suggest-edits`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slide,
      instruction,
      custom_prompt: customPrompt,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to generate slide edit suggestion' }));
    throw new Error(err.detail || 'Failed to generate slide edit suggestion');
  }
  return res.json();
}

export async function refineSingleCard(
  projectId: string,
  slide: Record<string, any>,
  cardIndex: number,
  instruction: string,
  customPrompt?: string
): Promise<RefineCardResponse> {
  const res = await fetch(`/api/projects/${projectId}/slides/refine-card`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      slide,
      card_index: cardIndex,
      instruction,
      custom_prompt: customPrompt,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to refine card' }));
    throw new Error(err.detail || 'Failed to refine card');
  }
  return res.json();
}

export interface SlideOutlineItem {
  id: string;
  slide_number: number;
  title: string;
  content: string;
  bullets: string[];
}

export interface GenerateSlideOutlineResponse {
  project_id: string;
  prompt: string;
  outlines: SlideOutlineItem[];
}

export async function generateSlideOutline(
  projectId: string,
  prompt?: string,
  numSlides: number = 6,
  language: string = 'en'
): Promise<GenerateSlideOutlineResponse> {
  const res = await fetch(`/api/projects/${projectId}/slides/generate-outline`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, num_slides: numSlides, language }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to generate slide outline' }));
    throw new Error(err.detail || 'Failed to generate slide outline');
  }
  return res.json();
}

export async function compileSlideFromOutline(
  projectId: string,
  outlines: SlideOutlineItem[],
  theme: string = 'solar',
  artifactId?: string,
  mode: 'smart_dual' | 'direct_html' | 'cards' = 'smart_dual',
  templateId?: string
): Promise<Artifact> {
  const res = await fetch(`/api/projects/${projectId}/slides/compile-from-outline`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ outlines, theme, artifact_id: artifactId, mode, template_id: templateId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to compile slides from outline' }));
    throw new Error(err.detail || 'Failed to compile slides from outline');
  }
  return res.json();
}

export interface PresentonCatalogTemplate {
  id: string;
  name: string;
  description: string;
  layout_count: number;
  theme: Record<string, any>;
  fonts: Record<string, any>;
  thumbnail: string;
}

export async function fetchPresentonCatalog(): Promise<{ templates: PresentonCatalogTemplate[]; total_layouts: number }> {
  const res = await fetch('/api/templates/catalog');
  if (!res.ok) {
    throw new Error('Failed to fetch template catalog');
  }
  return res.json();
}

export async function fetchTemplateDetails(templateId: string): Promise<any> {
  const res = await fetch(`/api/templates/catalog/${templateId}`);
  if (!res.ok) {
    throw new Error(`Failed to fetch template ${templateId}`);
  }
  return res.json();
}

export interface SlideTemplateItem {
  id: string;
  name: string;
  description: string;
  layout_count?: number;
  thumbnail: string;
  themeKey: string;
  tags?: string[];
}

export async function fetchSlideTemplates(): Promise<SlideTemplateItem[]> {
  try {
    const res = await fetch('/api/projects/slides/templates');
    if (res.ok) {
      const data = await res.json();
      return data.templates || [];
    }
  } catch (err) {
    console.warn('Failed to fetch slide templates from API, using default list:', err);
  }
  return [];
}

export interface GenerateSlideScriptResponse {
  slide_number: number;
  title: string;
  speaker_notes: string;
  discussion_prompt?: string;
  est_delivery: string;
}

export async function generateSlideScript(
  projectId: string,
  slideData: {
    slide_number?: number;
    title: string;
    subtitle?: string;
    archetype?: string;
    cards?: any[];
    bullets?: string[];
    grade_level?: string;
    subject?: string;
  }
): Promise<GenerateSlideScriptResponse> {
  const res = await fetch(`/api/projects/${projectId}/slides/generate-script`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(slideData),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to generate slide script' }));
    throw new Error(err.detail || 'Failed to generate slide script');
  }
  return res.json();
}

export async function resolveImage(
  query: string,
  title: string = '',
  role: string = 'hero',
  prompt: string = ''
): Promise<{ url: string; file_path: string; source: string; query: string; role?: string; prompt?: string }> {
  const params = new URLSearchParams({ query, title, role, prompt });
  const res = await fetch(`/api/images/resolve?${params.toString()}`);
  if (!res.ok) {
    throw new Error('Failed to resolve image');
  }
  return res.json();
}

export async function generateAIImage(
  prompt: string,
  style: 'scientific' | '3d_concept' | 'vector_art' | 'photorealistic' = 'scientific',
  title: string = '',
  role?: string
): Promise<{ url: string; file_path: string; source: string; prompt: string; style: string; role?: string }> {
  const res = await fetch('/api/images/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, style, title, role }),
  });
  if (!res.ok) {
    throw new Error('Failed to generate AI image');
  }
  return res.json();
}

export interface CapabilityRouteResponse {
  capability: 'slides' | 'quizzes' | 'video' | 'diagrams' | 'simulations';
  topic: string;
  title: string;
  explanation: string;
  parameters: Record<string, any>;
}

export async function routeCapabilityPrompt(
  prompt: string,
  preferredCapability: string = 'all',
  projectId?: string
): Promise<CapabilityRouteResponse> {
  const res = await fetch('/api/tools/route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      preferred_capability: preferredCapability,
      project_id: projectId,
    }),
  });
  if (!res.ok) {
    throw new Error('Failed to route prompt');
  }
  return res.json();
}

// ---------------- Video Studio Types & APIs (Leap-style Workflow) ----------------

export interface SceneItem {
  id: number;
  title: string;
  narration: string;
  visual_concept: string;
  diffusion_prompt: string;
  animation_type: 'diffusion' | 'manim';
  duration_seconds: number;
  status: 'pending' | 'approved' | 'denied';
  image_url?: string;
  video_url?: string;
}

export interface PlanScriptResponse {
  title: string;
  summary: string;
  target_duration: number;
  scenes: SceneItem[];
}

export interface VideoJobStatus {
  job_id: string;
  title: string;
  status: 'processing' | 'completed' | 'failed';
  progress: number;
  current_step: string;
  video_url?: string;
  thumbnail_url?: string;
  error?: string;
  duration?: number;
  shots_count?: number;
}

export async function planVideoScript(
  topic: string,
  level: string = 'normal',
  style: string = 'diffusion',
  targetDuration: number = 60
): Promise<PlanScriptResponse> {
  const res = await fetch('/api/video/plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      topic,
      level,
      style,
      target_duration: targetDuration,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to plan script' }));
    throw new Error(err.detail || 'Failed to plan video script');
  }
  return res.json();
}

export async function regenerateVideoScene(
  scene: SceneItem,
  feedback?: string
): Promise<SceneItem> {
  const res = await fetch('/api/video/regenerate-scene', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scene, feedback }),
  });
  if (!res.ok) {
    throw new Error('Failed to regenerate scene');
  }
  return res.json();
}

export async function generateSceneImage(
  sceneId: number,
  prompt: string,
  title?: string
): Promise<{ scene_id: number; image_url: string; source: string }> {
  const res = await fetch('/api/video/scene-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scene_id: sceneId, prompt, title }),
  });
  if (!res.ok) {
    throw new Error('Failed to generate shot image');
  }
  return res.json();
}

export async function renderSingleShot(
  scene: SceneItem,
  customImageUrl?: string
): Promise<{ scene_id: number; video_url: string; duration: number; narration: string; title: string }> {
  const res = await fetch('/api/video/render-single-shot', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scene, custom_image_url: customImageUrl }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to render shot' }));
    throw new Error(err.detail || 'Failed to render individual shot');
  }
  return res.json();
}

export async function startBatchVideoGeneration(
  title: string,
  scenes: SceneItem[],
  projectId?: string
): Promise<{ job_id: string; status: string }> {
  const res = await fetch('/api/video/batch-generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, scenes, project_id: projectId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to start generation' }));
    throw new Error(err.detail || 'Failed to start batch generation');
  }
  return res.json();
}

export interface PipelineJobStatus {
  job_id: string;
  project_id: string;
  pipeline_type: 'slides' | 'quizzes' | 'video' | 'diagrams';
  title: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  progress: number;
  current_step: string;
  created_at: string;
  updated_at: string;
  result?: any;
  error?: string;
}

export async function launchBatchPipelines(
  projectId: string,
  topic: string,
  pipelines: string[],
  parameters?: Record<string, any>
): Promise<PipelineJobStatus[]> {
  const res = await fetch('/api/jobs/batch-run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      project_id: projectId,
      topic,
      pipelines,
      parameters,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to launch pipelines' }));
    throw new Error(err.detail || 'Failed to launch pipelines');
  }
  return res.json();
}

export async function fetchProjectJobs(projectId?: string): Promise<PipelineJobStatus[]> {
  const url = projectId ? `/api/jobs?project_id=${encodeURIComponent(projectId)}` : '/api/jobs';
  const res = await fetch(url);
  if (!res.ok) {
    return [];
  }
  return res.json();
}

export async function fetchJob(jobId: string): Promise<PipelineJobStatus> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`);
  if (!res.ok) {
    throw new Error(`Job '${jobId}' not found`);
  }
  return res.json();
}

export async function getVideoJobStatus(jobId: string): Promise<VideoJobStatus> {
  const res = await fetch(`/api/video/jobs/${jobId}`);
  if (!res.ok) {
    throw new Error('Failed to fetch job status');
  }
  return res.json();
}

export interface GeneratedVideo {
  id: string;
  filename: string;
  title: string;
  video_url: string;
  thumbnail_url?: string;
  size_bytes: number;
  duration_seconds: number;
  created_at: string;
}

export async function fetchGeneratedVideos(): Promise<GeneratedVideo[]> {
  try {
    const res = await fetch('/api/video/list');
    if (!res.ok) {
      return [];
    }
    return res.json();
  } catch (err) {
    console.error('Failed to fetch generated videos', err);
    return [];
  }
}

export async function deleteGeneratedVideo(filename: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/video/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    });
    return res.ok;
  } catch (err) {
    console.error('Failed to delete generated video', err);
    return false;
  }
}

// ---------------- Interactive Simulations APIs ----------------

export type SimulationSubject = 'physics' | 'chemistry' | 'biology' | 'earth' | 'mathematics';

export interface SimulationEntry {
  id: string;
  source: string;
  title: string;
  title_es?: string | null;
  subject: SimulationSubject | string;
  topics: string[];
  grade_levels: string[];
  entry_point: string;
  thumbnail?: string | null;
  has_teacher_guide: boolean;
  has_quiz: boolean;
  languages: string[];
  tech: string;
  license: string;
  is_custom?: boolean;
}

export interface SimulationCatalogResponse {
  version: string;
  simulations: SimulationEntry[];
  total: number;
}

export interface SimulationArtifactData {
  title: string;
  simulations: SimulationEntry[];
  match_scores: Record<string, number>;
  matcher_mode: string;
}

/** Resolve either a local `/sims/...` or `/custom-sims/...` asset path or a remote `https://` simulation URL. */
export function resolveSimulationUrl(
  sim: SimulationEntry,
  options: { embed?: boolean } = { embed: true }
): string {
  if (/^https?:\/\//i.test(sim.entry_point)) {
    return sim.entry_point;
  }
  const base = sim.is_custom ? '/custom-sims' : '/sims';
  const rawUrl = `${base}/${sim.source}/${sim.entry_point}`;
  if (options.embed !== false && sim.source === 'macedonia' && !sim.is_custom) {
    const sep = rawUrl.includes('?') ? '&' : '?';
    return `${rawUrl}${sep}embed=1`;
  }
  return rawUrl;
}

/** Resolve either a local `/sims/...` or `/custom-sims/...` thumbnail path or a remote `https://` thumbnail URL. */
export function resolveSimulationThumbnail(sim: SimulationEntry): string | null {
  if (!sim.thumbnail) return null;
  if (/^https?:\/\//i.test(sim.thumbnail)) {
    return sim.thumbnail;
  }
  const base = sim.is_custom ? '/custom-sims' : '/sims';
  return `${base}/${sim.source}/${sim.thumbnail}`;
}

export async function fetchSimulationsCatalog(params?: {
  subject?: string;
  source?: string;
  q?: string;
}): Promise<SimulationCatalogResponse> {
  const searchParams = new URLSearchParams();
  const subj = params?.subject?.trim() || '';
  const src = params?.source?.trim() || '';
  const query = params?.q?.trim() || '';

  if (subj) searchParams.set('subject', subj);
  if (src) searchParams.set('source', src);
  if (query) searchParams.set('q', query);

  const qs = searchParams.toString();
  try {
    const res = await fetch(`/api/simulations/catalog${qs ? `?${qs}` : ''}`);
    if (res.ok) {
      return res.json();
    }
  } catch {
    // Fall back to static catalog when backend route is unavailable
  }

  const fallbackRes = await fetch('/sims/catalog.json');
  if (!fallbackRes.ok) {
    throw new Error('Failed to fetch simulations catalog');
  }
  const fallbackData = (await fallbackRes.json()) as Partial<SimulationCatalogResponse>;
  const allSimulations = Array.isArray(fallbackData.simulations) ? fallbackData.simulations : [];

  const subjLower = subj.toLowerCase();
  const srcLower = src.toLowerCase();
  const queryLower = query.toLowerCase();
  const queryTokens = queryLower ? queryLower.split(/\s+/).filter(Boolean) : [];

  const filtered = allSimulations.filter((entry) => {
    if (subjLower && entry.subject.toLowerCase() !== subjLower) {
      return false;
    }
    if (srcLower && entry.source.toLowerCase() !== srcLower) {
      return false;
    }
    if (queryLower) {
      const haystack = [
        entry.id,
        entry.title,
        entry.title_es || '',
        entry.subject,
        ...(Array.isArray(entry.topics) ? entry.topics : []),
      ]
        .join(' ')
        .toLowerCase();
      const hasSubstring = haystack.includes(queryLower);
      const hasAllTokens = queryTokens.length > 0 && queryTokens.every((tok) => haystack.includes(tok));
      if (!hasSubstring && !hasAllTokens) {
        return false;
      }
    }
    return true;
  });

  return {
    version: fallbackData.version || '1.0.0',
    simulations: filtered,
    total: filtered.length,
  };
}

export async function updateProjectSimulations(
  projectId: string,
  payload: { artifact_id?: string; simulation_ids: string[] }
): Promise<Artifact> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/simulations`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to update project simulations' }));
    throw new Error(err.detail || 'Failed to update project simulations');
  }
  return res.json();
}

export async function addCustomSimulationUrl(payload: {
  title: string;
  url: string;
  subject: SimulationSubject;
  topics?: string[];
  grade_levels?: string[];
  source?: string;
  slug?: string;
  thumbnail_url?: string;
  tech?: string;
  license?: string;
}): Promise<SimulationEntry> {
  const res = await fetch('/api/simulations/custom/url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to add custom simulation URL' }));
    throw new Error(err.detail || 'Failed to add custom simulation URL');
  }
  return res.json();
}

export async function uploadCustomSimulationZip(payload: {
  file: File;
  title: string;
  subject: SimulationSubject;
  topics?: string;
  grade_levels?: string;
  source?: string;
  slug?: string;
  entry_point?: string;
  tech?: string;
  license?: string;
}): Promise<SimulationEntry> {
  const form = new FormData();
  form.append('file', payload.file);
  form.append('title', payload.title);
  form.append('subject', payload.subject);
  if (payload.topics) form.append('topics', payload.topics);
  if (payload.grade_levels) form.append('grade_levels', payload.grade_levels);
  if (payload.source) form.append('source', payload.source);
  if (payload.slug) form.append('slug', payload.slug);
  if (payload.entry_point) form.append('entry_point', payload.entry_point);
  if (payload.tech) form.append('tech', payload.tech);
  if (payload.license) form.append('license', payload.license);

  const res = await fetch('/api/simulations/custom/zip', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to upload custom simulation ZIP' }));
    throw new Error(err.detail || 'Failed to upload custom simulation ZIP');
  }
  return res.json();
}

export async function deleteCustomSimulation(simId: string): Promise<SimulationEntry> {
  const encoded = simId.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`/api/simulations/custom/${encoded}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to delete custom simulation' }));
    throw new Error(err.detail || 'Failed to delete custom simulation');
  }
  return res.json();
}

// ── Remote A40 GPU Observability & On-Demand 3D Generation ──────────────────
export interface GpuDeviceInfo {
  index: number;
  name: string;
  vram_used_mb: number;
  vram_free_mb: number;
  vram_total_mb: number;
  utilization_pct: number;
  temperature_c: number;
}

export interface GpuProcessInfo {
  gpu_uuid: string;
  pid: number;
  process_name: string;
  vram_used_mb: number;
}

export interface GpuModelRun {
  run_id: string;
  workload: string;
  model: string;
  target: 'gpu' | 'cloud';
  reason: string;
  status: 'running' | 'completed' | 'failed';
  elapsed_seconds?: number;
  error?: string;
}

export interface GpuStatusResponse {
  ssh_host: string;
  policy: 'auto' | 'gpu_only' | 'cloud_only';
  idle_unload_seconds: number;
  tunnel_online: boolean;
  error?: string | null;
  gpus: GpuDeviceInfo[];
  processes: GpuProcessInfo[];
  workers: Record<string, {
    status?: string;
    model?: string;
    model_loaded?: boolean;
    state?: string;
    gpu_free_mb?: number;
    idle_seconds?: number | null;
    idle_unload_seconds?: number;
  }>;
  active_runs: GpuModelRun[];
  recent_runs: GpuModelRun[];
}

export interface Model3DPartMeta {
  name: string;
  faces: number;
  vertices: number;
  centroid: number[];
  explode_vector: number[];
}

export interface Generate3DResponse {
  id: string;
  model: string;
  input_mode?: string;
  views_used?: number;
  elapsed_seconds: number;
  simplify?: number;
  texture_size?: number;
  ss_steps?: number;
  slat_steps?: number;
  vertices?: number;
  faces?: number;
  segmented: boolean;
  segmentation_mode?: string;
  parts_count: number;
  parts: Model3DPartMeta[];
  download_url: string;
  cutout_url?: string;
  edit_mode?: 'image_edit' | 'merged_prompt';
  merged_prompt?: string;
  route?: {
    target: string;
    model: string;
    reason: string;
    free_vram_mb: number;
    gpu_util_pct: number;
  };
}

export interface Generate3DOptions {
  seed?: number;
  simplify?: number;
  textureSize?: number;
  ssSteps?: number;
  slatSteps?: number;
  segmentParts?: boolean;
  numParts?: number;
  autoMultiview?: boolean;
  engine?: 'trellis' | 'hunyuan3d';
}

export async function fetchGpuStatus(refresh = false): Promise<GpuStatusResponse> {
  const res = await fetch(`/api/gpu/status${refresh ? '?refresh=true' : ''}`);
  if (!res.ok) throw new Error('Failed to fetch GPU status');
  return res.json();
}

export async function setGpuPolicy(policy: 'auto' | 'gpu_only' | 'cloud_only'): Promise<GpuStatusResponse> {
  const res = await fetch('/api/gpu/policy', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ policy }),
  });
  if (!res.ok) throw new Error('Failed to update GPU policy');
  return res.json();
}

export async function unloadTrellisVram(): Promise<{ status: string; gpu_free_mb?: number }> {
  const res = await fetch('/api/gpu/unload/trellis', { method: 'POST' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Failed to unload TRELLIS' }));
    throw new Error(typeof err.detail === 'string' ? err.detail : 'Failed to unload TRELLIS');
  }
  return res.json();
}

export async function generate3DModel(
  files: File | File[],
  opts?: Generate3DOptions
): Promise<Generate3DResponse> {
  const fileList = Array.isArray(files) ? files : [files];
  const form = new FormData();
  for (const f of fileList.slice(0, 4)) {
    form.append('files', f);
  }
  form.append('seed', String(opts?.seed ?? 42));
  form.append('simplify', String(opts?.simplify ?? 0.7));
  form.append('texture_size', String(opts?.textureSize ?? 1024));
  form.append('ss_steps', String(opts?.ssSteps ?? 25));
  form.append('slat_steps', String(opts?.slatSteps ?? 25));
  form.append('segment_parts', String(opts?.segmentParts ?? false));
  form.append('num_parts', String(opts?.numParts ?? 4));
  form.append('auto_multiview', String(opts?.autoMultiview ?? false));
  if (opts?.engine) form.append('engine', opts.engine);

  const res = await fetch('/api/tools/3d/generate', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: '3D generation failed' }));
    const msg =
      typeof err.detail === 'string'
        ? err.detail
        : err.detail?.message || '3D generation failed';
    throw new Error(msg);
  }
  return res.json();
}

export async function generateTextTo3D(
  prompt: string,
  opts?: Generate3DOptions
): Promise<Generate3DResponse> {
  const res = await fetch('/api/tools/3d/text-to-3d', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt,
      seed: opts?.seed ?? 42,
      simplify: opts?.simplify ?? 0.7,
      texture_size: opts?.textureSize ?? 1024,
      ss_steps: opts?.ssSteps ?? 25,
      slat_steps: opts?.slatSteps ?? 25,
      segment_parts: opts?.segmentParts ?? false,
      num_parts: opts?.numParts ?? 4,
      auto_multiview: opts?.autoMultiview ?? false,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Text-to-3D failed' }));
    const msg =
      typeof err.detail === 'string'
        ? err.detail
        : err.detail?.message || 'Text-to-3D failed';
    throw new Error(msg);
  }
  return res.json();
}

// ── Shared Project Chat History ──────────────────────────────────────────────
export interface ProjectChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  capability?: string;
  timestamp: string;
}

export async function fetchProjectChat(projectId: string): Promise<ProjectChatMessage[]> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/chat`);
  if (!res.ok) return [];
  return res.json();
}

export async function appendProjectChat(
  projectId: string,
  msg: ProjectChatMessage
): Promise<ProjectChatMessage[]> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(msg),
  });
  if (!res.ok) return [];
  return res.json();
}

export async function clearProjectChat(projectId: string): Promise<void> {
  await fetch(`/api/projects/${encodeURIComponent(projectId)}/chat`, { method: 'DELETE' });
}

export interface Recent3DModelItem {
  id: string;
  filename: string;
  size_kb: number;
  updated_at: number;
  has_cutout: boolean;
  has_input: boolean;
  download_url: string;
  thumbnail_url?: string | null;
}

export async function edit3DModel(params: {
  editInstruction: string;
  previousModelId?: string;
  previousPrompt?: string;
  opts?: Generate3DOptions;
}): Promise<Generate3DResponse> {
  const res = await fetch('/api/tools/3d/edit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      edit_instruction: params.editInstruction,
      previous_model_id: params.previousModelId || null,
      previous_prompt: params.previousPrompt || null,
      seed: params.opts?.seed ?? 42,
      simplify: params.opts?.simplify ?? 0.7,
      texture_size: params.opts?.textureSize ?? 1024,
      ss_steps: params.opts?.ssSteps ?? 25,
      slat_steps: params.opts?.slatSteps ?? 25,
      segment_parts: params.opts?.segmentParts ?? false,
      num_parts: params.opts?.numParts ?? 4,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: '3D edit failed' }));
    const msg =
      typeof err.detail === 'string'
        ? err.detail
        : err.detail?.message || '3D edit failed';
    throw new Error(msg);
  }
  return res.json();
}

export async function fetchRecent3DModels(limit = 8): Promise<Recent3DModelItem[]> {
  try {
    const res = await fetch(`/api/tools/3d/recent?limit=${limit}`);
    if (!res.ok) return [];
    return res.json();
  } catch {
    return [];
  }
}

export interface Staged3DPreview {
  preview_id: string;
  image_url: string;
  prompt: string;
  mode: string;
}

export async function preview3DReference(params: {
  prompt: string;
  previousModelId?: string;
  previousPreviewId?: string;
  previousPrompt?: string;
  strength?: number;
  seed?: number;
}): Promise<Staged3DPreview> {
  const res = await fetch('/api/tools/3d/preview-reference', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      prompt: params.prompt,
      previous_model_id: params.previousModelId || null,
      previous_preview_id: params.previousPreviewId || null,
      previous_prompt: params.previousPrompt || null,
      strength: params.strength ?? 0.62,
      seed: params.seed ?? 42,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Preview generation failed' }));
    throw new Error(typeof err.detail === 'string' ? err.detail : 'Preview generation failed');
  }
  return res.json();
}

export async function build3DFromPreview(
  previewId: string,
  opts?: Generate3DOptions
): Promise<Generate3DResponse> {
  const res = await fetch('/api/tools/3d/build-from-preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      preview_id: previewId,
      seed: opts?.seed ?? 42,
      simplify: opts?.simplify ?? 0.7,
      texture_size: opts?.textureSize ?? 1024,
      ss_steps: opts?.ssSteps ?? 25,
      slat_steps: opts?.slatSteps ?? 25,
      segment_parts: opts?.segmentParts ?? false,
      num_parts: opts?.numParts ?? 4,
      auto_multiview: opts?.autoMultiview ?? false,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: '3D build from preview failed' }));
    const msg =
      typeof err.detail === 'string'
        ? err.detail
        : err.detail?.message || '3D build from preview failed';
    throw new Error(msg);
  }
  return res.json();
}






