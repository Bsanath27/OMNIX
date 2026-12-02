import React, { useState, useEffect } from 'react';
import { MediaThumb } from '../ui/MediaThumb';
import {
  Sparkles,
  ArrowRight,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Film,
  Download,
  ArrowLeft,
  Sliders,
  Clock,
  Layers,
  Edit3,
  Check,
  AlertCircle,
  Loader2,
  Video as VideoIcon,
  Play,
  Wand2,
  Image as ImageIcon,
  Volume2,
  X,
} from 'lucide-react';
import {
  SceneItem,
  PlanScriptResponse,
  VideoJobStatus,
  planVideoScript,
  regenerateVideoScene,
  startBatchVideoGeneration,
  getVideoJobStatus,
  generateSceneImage,
  renderSingleShot,
} from '../../api';

interface VideoStudioViewProps {
  initialTopic?: string;
  projectId?: string;
  isDarkMode?: boolean;
  onBack: () => void;
}

type Step = 'prompt' | 'script' | 'storyboard' | 'output';

export const VideoStudioView: React.FC<VideoStudioViewProps> = ({
  initialTopic = '',
  projectId,
  isDarkMode = false,
  onBack,
}) => {
  // Wizard Step State
  const [currentStep, setCurrentStep] = useState<Step>('prompt');

  // Step 1: Prompt & Options
  const [topic, setTopic] = useState(initialTopic || '');
  const [level, setLevel] = useState<'ELI5' | 'normal' | 'advanced'>('normal');
  const [style, setStyle] = useState<'diffusion' | 'manim'>('diffusion');
  const [duration, setDuration] = useState<number>(60);
  const [isPlanning, setIsPlanning] = useState(false);

  // Step 2 & 3: Script & Storyboard Data
  const [scriptData, setScriptData] = useState<PlanScriptResponse | null>(null);
  const [scenes, setScenes] = useState<SceneItem[]>([]);
  const [editingNarrationId, setEditingNarrationId] = useState<number | null>(null);
  const [tempNarration, setTempNarration] = useState('');
  const [regeneratingId, setRegeneratingId] = useState<number | null>(null);

  // Re-prompting state for individual shots
  const [editingPromptSceneId, setEditingPromptSceneId] = useState<number | null>(null);
  const [tempPromptText, setTempPromptText] = useState('');
  const [isRePromptingId, setIsRePromptingId] = useState<number | null>(null);

  // Single-shot video preview inspection modal state
  const [inspectingScene, setInspectingScene] = useState<SceneItem | null>(null);
  const [isRenderingSingleId, setIsRenderingSingleId] = useState<number | null>(null);
  const [singleShotVideoUrl, setSingleShotVideoUrl] = useState<string | null>(null);
  const [singleShotError, setSingleShotError] = useState<string | null>(null);

  // Step 4: Batch Job & Output
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<VideoJobStatus | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Restore ongoing video job across page refresh or tab navigation
  useEffect(() => {
    try {
      const savedJobStr = localStorage.getItem('omnix_active_video_job');
      if (savedJobStr) {
        const saved = JSON.parse(savedJobStr);
        if (saved && saved.jobId) {
          setJobId(saved.jobId);
          setIsGenerating(true);
          setCurrentStep('output');
          if (saved.topic && !topic) setTopic(saved.topic);
        }
      }
    } catch (e) {
      console.debug('Could not restore video job from storage:', e);
    }
  }, []);

  // Auto-plan if initial topic provided
  useEffect(() => {
    if (initialTopic && !scriptData && !isPlanning && !jobId) {
      handlePlanScript(initialTopic);
    }
  }, [initialTopic]);

  // Polling for batch generation job
  useEffect(() => {
    if (!jobId || !isGenerating) return;

    const interval = setInterval(async () => {
      try {
        const status = await getVideoJobStatus(jobId);
        setJobStatus(status);
        if (status.status === 'completed') {
          setIsGenerating(false);
          setCurrentStep('output');
          localStorage.removeItem('omnix_active_video_job');
          clearInterval(interval);
        } else if (status.status === 'failed') {
          setIsGenerating(false);
          setErrorMessage(status.error || 'Video generation failed.');
          localStorage.removeItem('omnix_active_video_job');
          clearInterval(interval);
        }
      } catch (err: any) {
        console.error('Job polling error:', err);
      }
    }, 2500);

    return () => clearInterval(interval);
  }, [jobId, isGenerating]);

  // Step 1 -> 2: Plan Script
  const handlePlanScript = async (customTopic?: string) => {
    const topicToUse = customTopic || topic;
    if (!topicToUse.trim()) return;
    setIsPlanning(true);
    setErrorMessage(null);
    try {
      const plan = await planVideoScript(topicToUse, level, style, duration);
      setScriptData(plan);
      // Initialize scenes with pending status
      setScenes(plan.scenes.map((s) => ({ ...s, status: 'approved' })));
      setCurrentStep('script');
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to generate script outline');
    } finally {
      setIsPlanning(false);
    }
  };

  // Step 2: Edit Narration
  const saveNarration = (id: number) => {
    setScenes((prev) =>
      prev.map((s) => (s.id === id ? { ...s, narration: tempNarration } : s))
    );
    setEditingNarrationId(null);
  };

  // Step 3: Confirm / Deny / Regenerate card
  const toggleCardApproval = (id: number) => {
    setScenes((prev) =>
      prev.map((s) =>
        s.id === id
          ? { ...s, status: s.status === 'approved' ? 'denied' : 'approved' }
          : s
      )
    );
  };

  const handleRegenerateScene = async (scene: SceneItem) => {
    setRegeneratingId(scene.id);
    try {
      const updated = await regenerateVideoScene(scene);
      setScenes((prev) => prev.map((s) => (s.id === scene.id ? updated : s)));
    } catch (err: any) {
      alert(`Regeneration failed: ${err.message}`);
    } finally {
      setRegeneratingId(null);
    }
  };

  // Re-prompt image for a specific storyboard shot
  const handleStartEditingPrompt = (scene: SceneItem) => {
    setEditingPromptSceneId(scene.id);
    setTempPromptText(scene.diffusion_prompt || scene.visual_concept || scene.title);
  };

  const handleGenerateSceneImage = async (sceneId: number) => {
    if (!tempPromptText.trim()) return;
    setIsRePromptingId(sceneId);
    try {
      const scene = scenes.find((s) => s.id === sceneId);
      const res = await generateSceneImage(sceneId, tempPromptText, scene?.title);
      setScenes((prev) =>
        prev.map((s) =>
          s.id === sceneId
            ? { ...s, image_url: res.image_url, diffusion_prompt: tempPromptText, video_url: undefined }
            : s
        )
      );
      // If currently inspecting this scene, clear previous cached video so it re-renders with new visual
      if (inspectingScene && inspectingScene.id === sceneId) {
        setInspectingScene((prev) =>
          prev ? { ...prev, image_url: res.image_url, diffusion_prompt: tempPromptText, video_url: undefined } : null
        );
        setSingleShotVideoUrl(null);
      }
      setEditingPromptSceneId(null);
    } catch (err: any) {
      alert(`Image generation failed: ${err.message || 'Error generating image'}`);
    } finally {
      setIsRePromptingId(null);
    }
  };

  // Single-shot video preview inspection
  const handleInspectSingleShot = async (scene: SceneItem) => {
    setInspectingScene(scene);
    setSingleShotError(null);
    if (scene.video_url) {
      setSingleShotVideoUrl(scene.video_url);
      return;
    }
    setIsRenderingSingleId(scene.id);
    setSingleShotVideoUrl(null);
    try {
      const res = await renderSingleShot(scene, scene.image_url);
      setSingleShotVideoUrl(res.video_url);
      setScenes((prev) =>
        prev.map((s) => (s.id === scene.id ? { ...s, video_url: res.video_url } : s))
      );
    } catch (err: any) {
      setSingleShotError(err.message || 'Failed to render shot preview');
    } finally {
      setIsRenderingSingleId(null);
    }
  };

  const handleReRenderSingleShot = async (scene: SceneItem) => {
    setIsRenderingSingleId(scene.id);
    setSingleShotError(null);
    setSingleShotVideoUrl(null);
    try {
      const res = await renderSingleShot(scene, scene.image_url);
      setSingleShotVideoUrl(res.video_url);
      setScenes((prev) =>
        prev.map((s) => (s.id === scene.id ? { ...s, video_url: res.video_url } : s))
      );
    } catch (err: any) {
      setSingleShotError(err.message || 'Failed to re-render shot preview');
    } finally {
      setIsRenderingSingleId(null);
    }
  };

  // Step 3 -> 4: Trigger Batch Generation
  const handleStartGeneration = async () => {
    const approved = scenes.filter((s) => s.status === 'approved');
    if (approved.length === 0) {
      alert('Please approve at least one storyboard scene.');
      return;
    }
    setIsGenerating(true);
    setErrorMessage(null);
    setCurrentStep('output');
    try {
      const res = await startBatchVideoGeneration(scriptData?.title || topic, scenes, projectId);
      setJobId(res.job_id);
      setJobStatus({
        job_id: res.job_id,
        title: scriptData?.title || topic,
        status: 'processing',
        progress: 5.0,
        current_step: 'Preparing scene prompts & audio tracks...',
      });

      // Save to localStorage so browser reload will never drop or cancel the job
      try {
        localStorage.setItem(
          'omnix_active_video_job',
          JSON.stringify({
            jobId: res.job_id,
            topic: scriptData?.title || topic,
            projectId,
          })
        );
      } catch (e) {
        console.debug('Failed to write active video job to localStorage:', e);
      }
    } catch (err: any) {
      setIsGenerating(false);
      setErrorMessage(err.message || 'Failed to start batch generation');
    }
  };

  const approvedCount = scenes.filter((s) => s.status === 'approved').length;
  const totalDurationEst = scenes
    .filter((s) => s.status === 'approved')
    .reduce((acc, s) => acc + s.duration_seconds, 0);

  // Background and theme classes
  const bgMain = isDarkMode ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900';
  const cardBg = isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200/90 shadow-sm';
  const inputBg = isDarkMode ? 'bg-slate-950 border-slate-800 text-white' : 'bg-slate-50 border-slate-200 text-slate-900';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className={`min-h-screen ${bgMain} flex flex-col font-sans transition-colors duration-200`}>
      {/* Top Header & Breadcrumb */}
      <header className={`border-b ${isDarkMode ? 'border-slate-800 bg-slate-950/80' : 'border-slate-200 bg-white/80'} backdrop-blur sticky top-0 z-40 px-6 py-4`}>
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <button
              onClick={onBack}
              className={`p-2 rounded-xl border transition ${
                isDarkMode ? 'border-slate-800 hover:bg-slate-900 text-slate-300' : 'border-slate-200 hover:bg-slate-100 text-slate-600'
              }`}
              title="Return to Dashboard"
             aria-label="Return to Dashboard">
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center space-x-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#FF5C00] to-amber-500 flex items-center justify-center text-white shadow-md shadow-orange-500/20">
                <VideoIcon className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-base font-bold flex items-center gap-2">
                  OMNIX Video Studio
                  <span className="text-xs px-2 py-0.5 rounded-full font-mono bg-orange-500/10 text-brand border border-brand/25 font-semibold">
                    Leap Engine
                  </span>
                </h1>
                <p className={`text-xs ${mutedText}`}>Human-in-the-loop Storyboard & Cloud Diffusion Pipeline</p>
              </div>
            </div>
          </div>

          {/* Step Progress Pill Bar */}
          <div className={`hidden md:flex items-center space-x-1 p-1 rounded-xl border ${isDarkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-100 border-slate-200'} text-xs font-medium`}>
            {[
              { id: 'prompt', label: '1. Prompt', icon: Sparkles },
              { id: 'script', label: '2. Script', icon: Edit3 },
              { id: 'storyboard', label: '3. Storyboard', icon: Layers },
              { id: 'output', label: '4. Video', icon: Film },
            ].map((stepItem) => {
              const isActive = currentStep === stepItem.id;
              const Icon = stepItem.icon;
              return (
                <button
                  key={stepItem.id}
                  disabled={stepItem.id === 'script' && !scriptData}
                  onClick={() => setCurrentStep(stepItem.id as Step)}
                  className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 font-semibold transition ${
                    isActive
                      ? 'bg-brand text-white shadow-sm shadow-orange-500/25'
                      : `${mutedText} hover:text-slate-900 dark:hover:text-slate-200 disabled:opacity-40`
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {stepItem.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Body Content */}
      <main className="max-w-6xl w-full mx-auto p-6 flex-1 space-y-6">
        {errorMessage && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 text-sm flex items-center gap-3">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <p>{errorMessage}</p>
          </div>
        )}

        {/* ============================================================ */}
        {/* STEP 1: PROMPT & PEDAGOGICAL CONFIGURATION (Leap Style)      */}
        {/* ============================================================ */}
        {currentStep === 'prompt' && (
          <div className="max-w-3xl mx-auto space-y-8 py-4">
            <div className="text-center space-y-2">
              <h2 className="text-2xl font-bold tracking-tight">What educational concept would you like to animate?</h2>
              <p className={`text-sm ${mutedText}`}>
                Enter any scientific theory, mathematical theorem, or historical concept. Leap will formulate a progressive storyboard with synchronized narration.
              </p>
            </div>

            <div className={`p-6 rounded-xl border ${cardBg} space-y-6 shadow-xl`}>
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-brand">Video Topic or Question</label>
                <textarea
                  rows={3}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Why doesn't the Moon crash into Earth? Explain Newton's cannonball and orbital velocity..."
                  className={`w-full p-4 rounded-xl border text-sm focus:outline-none focus:ring-2 focus:ring-brand transition resize-none ${inputBg}`}
                />
              </div>

              {/* Suggestions Chips */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={mutedText}>Popular ideas:</span>
                {[
                  "Why the Moon Doesn't Fall to Earth",
                  "Newton's Cannonball Thought Experiment",
                  "Photosynthesis & Solar Energy Conversion",
                  "How Black Holes Warp Spacetime",
                ].map((sug) => (
                  <button
                    key={sug}
                    onClick={() => setTopic(sug)}
                    className={`px-3 py-1.5 rounded-xl border transition ${
                      isDarkMode ? 'border-slate-800 bg-slate-950 hover:border-brand/50 hover:text-brand' : 'border-slate-200 bg-slate-100 hover:border-brand/50 hover:text-brand'
                    }`}
                  >
                    {sug}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-border">
                {/* Level Toggle */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-content-muted flex items-center gap-1.5">
                    <Sliders className="w-3.5 h-3.5 text-brand" /> Explanation Level
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-lg border border-border bg-surface-subtle text-xs">
                    {(['ELI5', 'normal', 'advanced'] as const).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setLevel(lvl)}
                        className={`py-1.5 rounded-md font-semibold capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                          level === lvl
                            ? 'bg-surface text-content ring-1 ring-brand/50 shadow-subtle'
                            : 'text-content-muted hover:text-content'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Style Toggle */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-content-muted flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5 text-brand" /> Visual Style
                  </label>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg border border-border bg-surface-subtle text-xs">
                    <button
                      type="button"
                      onClick={() => setStyle('diffusion')}
                      className={`py-1.5 rounded-md font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                        style === 'diffusion'
                          ? 'bg-surface text-content ring-1 ring-brand/50 shadow-subtle'
                          : 'text-content-muted hover:text-content'
                      }`}
                    >
                      Diffusion DiT
                    </button>
                    <button
                      type="button"
                      onClick={() => setStyle('manim')}
                      className={`py-1.5 rounded-md font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                        style === 'manim'
                          ? 'bg-surface text-content ring-1 ring-brand/50 shadow-subtle'
                          : 'text-content-muted hover:text-content'
                      }`}
                    >
                      Manim STEM
                    </button>
                  </div>
                </div>

                {/* Duration */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-content-muted flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> Target Duration
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-lg border border-border bg-surface-subtle text-xs">
                    {[30, 60, 90].map((dur) => (
                      <button
                        key={dur}
                        type="button"
                        onClick={() => setDuration(dur)}
                        className={`py-1.5 rounded-md font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                          duration === dur
                            ? 'bg-surface text-content ring-1 ring-brand/50 shadow-subtle'
                            : 'text-content-muted hover:text-content'
                        }`}
                      >
                        {dur}s
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <button
                onClick={() => handlePlanScript()}
                disabled={isPlanning || !topic.trim()}
                className="w-full py-3.5 rounded-xl bg-brand hover:bg-brand-hover active:scale-95 text-white font-bold text-sm shadow-lg shadow-orange-500/25 transition flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isPlanning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Planning Pedagogical Scenes with Gemini...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Generate Script & Storyboard
                    <ArrowRight className="w-4 h-4 ml-1" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STEP 2: SCRIPT REVIEW & EDIT                                  */}
        {/* ============================================================ */}
        {currentStep === 'script' && scriptData && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-mono text-brand font-semibold uppercase tracking-wider">Step 2: Script Review</span>
                <h2 className="text-2xl font-bold">{scriptData.title}</h2>
                <p className={`text-sm ${mutedText}`}>{scriptData.summary}</p>
              </div>
              <button
                onClick={() => setCurrentStep('storyboard')}
                className="px-5 py-2.5 rounded-xl bg-brand hover:bg-brand-hover active:scale-95 text-white font-bold text-sm shadow-md shadow-orange-500/25 transition flex items-center gap-2"
              >
                Confirm Script & Build Storyboard
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {scenes.map((scene, idx) => (
                <div
                  key={scene.id}
                  className={`p-4 rounded-xl border ${cardBg} flex flex-col md:flex-row gap-4 items-start justify-between transition`}
                >
                  <div className="flex items-start gap-3 w-full md:w-1/3">
                    <span className="w-7 h-7 rounded-xl bg-orange-500/10 text-brand border border-orange-500/20 flex items-center justify-center font-mono font-bold text-xs flex-shrink-0">
                      {idx + 1}
                    </span>
                    <div>
                      <h4 className="font-semibold text-sm">{scene.title}</h4>
                      <p className={`text-xs ${mutedText} line-clamp-2 mt-0.5`}>{scene.visual_concept}</p>
                    </div>
                  </div>

                  {/* Editable Narration Line */}
                  <div className="w-full md:w-2/3">
                    {editingNarrationId === scene.id ? (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={tempNarration}
                          onChange={(e) => setTempNarration(e.target.value)}
                          className={`w-full p-2.5 rounded-xl border text-xs focus:ring-1 focus:ring-brand ${inputBg}`}
                        />
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => saveNarration(scene.id)}
                            className="px-3.5 py-1.5 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-semibold flex items-center gap-1 shadow-sm shadow-orange-500/20"
                          >
                            <Check className="w-3 h-3" /> Save Line
                          </button>
                          <button
                            onClick={() => setEditingNarrationId(null)}
                            className={`px-3 py-1.5 rounded-xl text-xs ${mutedText}`}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        onClick={() => {
                          setEditingNarrationId(scene.id);
                          setTempNarration(scene.narration);
                        }}
                        className={`p-3 rounded-xl border border-dashed cursor-pointer hover:border-brand/50 transition group flex items-start justify-between ${
                          isDarkMode ? 'border-slate-800 bg-slate-950/50' : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <p className="text-xs italic leading-relaxed">"{scene.narration}"</p>
                        <Edit3 className={`w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-brand transition ml-2 flex-shrink-0`} />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STEP 3: STORYBOARD GRID (CONFIRM / DENY / REGENERATE)        */}
        {/* ============================================================ */}
        {currentStep === 'storyboard' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <span className="text-xs font-mono text-brand font-semibold uppercase tracking-wider">Step 3: Storyboard Approval</span>
                <h2 className="text-2xl font-bold">Review & Approve Storyboard Shots</h2>
                <p className={`text-sm ${mutedText}`}>
                  Confirm or deny shots, or click regenerate on any card to refine its visual prompt before generating videos.
                </p>
              </div>

              {/* Bottom Action Summary Bar */}
              <div className="flex items-center gap-4">
                <div className="text-right text-xs">
                  <span className="font-semibold text-brand">{approvedCount} Approved</span>
                  <span className={mutedText}> / {scenes.length} total</span>
                  <p className={mutedText}>~{totalDurationEst.toFixed(1)}s runtime</p>
                </div>
                <button
                  onClick={handleStartGeneration}
                  disabled={approvedCount === 0 || isGenerating}
                  className="px-6 py-2.5 rounded-xl bg-brand hover:bg-brand-hover active:scale-95 text-white font-bold text-sm shadow-lg shadow-orange-500/25 transition flex items-center gap-2 disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4" />
                  Generate Videos All Together
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Storyboard Grid Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {scenes.map((scene, idx) => {
                const isApproved = scene.status === 'approved';
                const isRegenerating = regeneratingId === scene.id;

                return (
                  <div
                    key={scene.id}
                    className={`rounded-xl border transition-colors flex flex-col justify-between overflow-hidden ${
                      isApproved
                        ? isDarkMode
                          ? 'bg-slate-900 border-slate-800'
                          : 'bg-white border-slate-200 shadow-sm'
                        : isDarkMode
                        ? 'bg-slate-950/40 border-slate-900 opacity-60'
                        : 'bg-slate-100/50 border-slate-200 opacity-60'
                    }`}
                  >
                    {/* Visual Shot Concept Thumbnail */}
                    <div className="relative aspect-video w-full bg-surface-subtle overflow-hidden flex items-center justify-center border-b border-border select-none group/thumb">
                      <MediaThumb
                        src={scene.image_url}
                        alt={scene.title}
                        fit="cover"
                        className="absolute inset-0 w-full h-full"
                        imgClassName="transition-transform duration-300 group-hover/thumb:scale-105"
                        fallbackIcon={<ImageIcon className="w-5 h-5" />}
                        fallbackLabel="Visual shot queued"
                      />

                      {/* Vignette Gradient Overlay */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/60 pointer-events-none" />

                      {/* Film viewfinder safe margins pattern */}
                      <div className="absolute inset-2 border border-white/10 rounded pointer-events-none flex items-center justify-center">
                        <div className="w-3 h-3 border-t border-l border-brand/60 absolute top-1 left-1" />
                        <div className="w-3 h-3 border-t border-r border-brand/60 absolute top-1 right-1" />
                        <div className="w-3 h-3 border-b border-l border-brand/60 absolute bottom-1 left-1" />
                        <div className="w-3 h-3 border-b border-r border-brand/60 absolute bottom-1 right-1" />
                        <span className="text-xs font-mono text-white/30">+</span>
                      </div>

                      {/* Header tags in viewfinder */}
                      <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between text-xs font-mono z-10">
                        <span className="px-1.5 py-0.5 rounded-md bg-black/60 text-orange-300 border border-orange-500/30 backdrop-blur-sm">
                          Shot #{idx + 1} · 704x512
                        </span>
                        <span className="px-1.5 py-0.5 rounded-md bg-black/60 text-amber-300 border border-amber-500/30 capitalize backdrop-blur-sm">
                          {scene.animation_type}
                        </span>
                      </div>

                      {/* Center Play Button Overlay for Single Shot Inspection */}
                      <button
                        onClick={() => handleInspectSingleShot(scene)}
                        className="absolute inset-0 m-auto w-12 h-12 rounded-full bg-brand/90 hover:bg-brand active:scale-90 text-white flex items-center justify-center shadow-xl shadow-orange-500/40 transition-colors transform scale-90 opacity-0 group-hover/thumb:opacity-100 group-hover/thumb:scale-100 z-20 cursor-pointer"
                        title="Inspect Single-Shot Video Cut"
                      >
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </button>

                      {/* Active Loading Overlay */}
                      {(isRePromptingId === scene.id || isRenderingSingleId === scene.id) && (
                        <div className="absolute inset-0 bg-black/80 backdrop-blur-sm z-30 flex flex-col items-center justify-center gap-2 p-3 text-center">
                          <Loader2 className="w-7 h-7 animate-spin text-brand" />
                          <span className="text-xs font-mono font-semibold text-white">
                            {isRePromptingId === scene.id ? 'Generating Visual...' : 'Rendering Shot Preview...'}
                          </span>
                        </div>
                      )}

                      {/* Visual Concept pill */}
                      <div className="absolute bottom-2.5 inset-x-2.5 flex items-center justify-between z-10">
                        <div className="px-2.5 py-1 rounded-lg bg-black/75 backdrop-blur-md border border-white/15 max-w-[80%] shadow-lg">
                          <span className="text-xs font-medium text-white line-clamp-1 leading-tight">
                            {scene.visual_concept}
                          </span>
                        </div>
                        <div className="px-2 py-0.5 rounded-md bg-black/75 text-slate-300 font-mono text-xs border border-white/10">
                          {scene.duration_seconds}s
                        </div>
                      </div>
                    </div>

                    {/* Card Header & Status */}
                    <div className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-lg bg-orange-500/10 text-brand border border-orange-500/20">
                          Shot {idx + 1 < 10 ? `0${idx + 1}` : idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className={`text-xs px-2 py-0.5 rounded-full font-mono ${
                            isApproved ? 'bg-orange-500/10 text-brand border border-orange-500/20' : 'bg-slate-800 text-slate-400'
                          }`}>
                            {isApproved ? 'Approved' : 'Excluded'}
                          </span>
                          <span className="text-xs text-slate-500 font-mono">{scene.duration_seconds}s</span>
                        </div>
                      </div>

                      <h4 className="font-bold text-sm">{scene.title}</h4>
                      <p className="text-sm italic text-content bg-surface-subtle p-3 rounded-lg border border-border border-l-2 border-l-brand">
                        "{scene.narration}"
                      </p>

                      {/* Prompt Editor vs Prompt View */}
                      {editingPromptSceneId === scene.id ? (
                        <div className="space-y-2 p-2.5 rounded-xl bg-orange-500/5 border border-orange-500/20">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-brand flex items-center gap-1 font-mono text-xs">
                              <Wand2 className="w-3 h-3" /> Edit Visual Prompt
                            </span>
                            <button
                              onClick={() => setEditingPromptSceneId(null)}
                              className="text-slate-400 hover:text-white"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <textarea
                            value={tempPromptText}
                            onChange={(e) => setTempPromptText(e.target.value)}
                            rows={3}
                            className={`w-full text-xs p-2 rounded-lg border font-mono resize-none focus:outline-none focus:ring-1 focus:ring-brand ${
                              isDarkMode ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                            }`}
                            placeholder="Enter visual prompt for this shot..."
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              onClick={() => setEditingPromptSceneId(null)}
                              className="px-2.5 py-1 text-xs rounded-lg text-slate-400 hover:text-white"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => handleGenerateSceneImage(scene.id)}
                              disabled={isRePromptingId === scene.id}
                              className="px-3 py-1 text-xs font-bold rounded-lg bg-brand hover:bg-brand-hover text-white flex items-center gap-1.5 shadow-sm"
                            >
                              {isRePromptingId === scene.id ? (
                                <>
                                  <Loader2 className="w-3 h-3 animate-spin" /> Generating...
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3 h-3" /> Re-prompt Visual
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-brand font-semibold uppercase tracking-wider">
                              Diffusion Camera Prompt
                            </span>
                            <button
                              onClick={() => handleStartEditingPrompt(scene)}
                              className="text-xs text-brand hover:text-orange-400 font-semibold flex items-center gap-1 transition"
                              title="Re-prompt this shot's visual"
                            >
                              <Wand2 className="w-3 h-3" /> Re-prompt
                            </button>
                          </div>
                          <p className={`text-xs leading-relaxed line-clamp-3 ${mutedText}`}>
                            {scene.diffusion_prompt}
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Card Action Footer: Confirm / Inspect Video / Script Regenerate */}
                    <div className={`p-3 border-t flex items-center justify-between gap-1 text-xs ${
                      isDarkMode ? 'border-slate-800/80 bg-slate-950/50' : 'border-slate-100 bg-slate-50'
                    }`}>
                      <button
                        onClick={() => toggleCardApproval(scene.id)}
                        className={`px-2.5 py-1.5 rounded-xl font-semibold flex items-center gap-1.5 transition ${
                          isApproved
                            ? 'bg-orange-500/10 text-brand border border-orange-500/20 hover:bg-orange-500/20'
                            : 'bg-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {isApproved ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" /> Confirmed
                          </>
                        ) : (
                          <>
                            <XCircle className="w-3.5 h-3.5" /> Excluded
                          </>
                        )}
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleInspectSingleShot(scene)}
                          disabled={isRenderingSingleId === scene.id}
                          className={`px-2.5 py-1.5 rounded-xl border transition flex items-center gap-1.5 font-medium ${
                            isDarkMode
                              ? 'border-slate-800 hover:bg-slate-800 text-slate-200'
                              : 'border-slate-200 hover:bg-slate-200 text-slate-700'
                          } disabled:opacity-50`}
                          title="Render & inspect this single shot cut before final render"
                        >
                          <Play className="w-3.5 h-3.5 text-brand fill-current" />
                          Inspect Shot
                        </button>

                        <button
                          onClick={() => handleRegenerateScene(scene)}
                          disabled={isRegenerating}
                          className={`p-1.5 rounded-xl border transition flex items-center justify-center ${
                            isDarkMode ? 'border-slate-800 hover:bg-slate-800 text-slate-400 hover:text-white' : 'border-slate-200 hover:bg-slate-200 text-slate-600'
                          } disabled:opacity-50`}
                          title="Regenerate scene beat script"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isRegenerating ? 'animate-spin text-brand' : ''}`} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* STEP 4: VIDEO GENERATION & OUTPUT (Leap VideoOutput Style)   */}
        {/* ============================================================ */}
        {currentStep === 'output' && (
          <div className="max-w-4xl mx-auto space-y-8 py-4">
            {isGenerating ? (
              <div className={`p-10 rounded-xl border ${cardBg} text-center space-y-6 shadow-xl`}>
                <div className="w-16 h-16 rounded-full bg-orange-500/10 border border-orange-500/20 flex items-center justify-center mx-auto text-brand">
                  <Loader2 className="w-8 h-8 animate-spin" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-xl font-bold">Rendering Educational Animation</h3>
                  <p className={`text-sm ${mutedText}`}>{jobStatus?.current_step || 'Processing video clips on cloud GPU...'}</p>
                </div>

                {/* Progress bar */}
                <div className="max-w-md mx-auto space-y-2">
                  <div className="w-full bg-slate-800 rounded-full h-2.5 overflow-hidden">
                    <div
                      className="bg-gradient-to-r from-[#FF5C00] to-amber-500 h-2.5 rounded-full transition-colors duration-500"
                      style={{ width: `${jobStatus?.progress || 10}%` }}
                    />
                  </div>
                  <span className="text-xs font-mono text-slate-400">{jobStatus?.progress || 10}% completed</span>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-mono text-brand font-semibold uppercase tracking-wider">Complete</span>
                    <h2 className="text-2xl font-bold">{scriptData?.title || topic}</h2>
                    <p className={`text-sm ${mutedText}`}>Non-repeating explainer video with synchronized narration.</p>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setCurrentStep('storyboard')}
                      className={`px-4 py-2 rounded-xl border text-sm font-semibold transition ${
                        isDarkMode ? 'border-slate-800 hover:bg-slate-900 text-slate-200' : 'border-slate-200 hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      Back to Storyboard
                    </button>
                    {jobStatus?.video_url && (
                      <a
                        href={jobStatus.video_url}
                        download
                        className="px-5 py-2 rounded-xl bg-brand hover:bg-brand-hover active:scale-95 text-white font-bold text-sm shadow-md shadow-orange-500/25 transition flex items-center gap-2"
                      >
                        <Download className="w-4 h-4" /> Download MP4
                      </a>
                    )}
                  </div>
                </div>

                {/* Master Video Player */}
                <div className="bg-black rounded-xl overflow-hidden shadow-2xl border border-slate-800 aspect-video flex items-center justify-center">
                  {jobStatus?.video_url ? (
                    <video
                      src={jobStatus.video_url}
                      controls
                      autoPlay
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="text-center p-8 text-slate-500 font-mono text-xs">
                      Video file processing completed. Awaiting playback stream...
                    </div>
                  )}
                </div>

                {/* Video Info Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs font-mono">
                  <div className={`p-4 rounded-xl border ${cardBg}`}>
                    <span className={mutedText}>Duration</span>
                    <p className="text-base font-bold text-slate-900 dark:text-white mt-1">
                      {jobStatus?.duration ? `${jobStatus.duration.toFixed(1)}s` : `${duration}s`}
                    </p>
                  </div>
                  <div className={`p-4 rounded-xl border ${cardBg}`}>
                    <span className={mutedText}>Total Shots</span>
                    <p className="text-base font-bold text-brand mt-1">
                      {jobStatus?.shots_count ?? approvedCount} Unique Cuts
                    </p>
                  </div>
                  <div className={`p-4 rounded-xl border ${cardBg}`}>
                    <span className={mutedText}>Resolution</span>
                    <p className="text-base font-bold text-amber-500 mt-1">704x512 @ 25fps</p>
                  </div>
                  <div className={`p-4 rounded-xl border ${cardBg}`}>
                    <span className={mutedText}>Looping</span>
                    <p className="text-base font-bold text-emerald-400 mt-1">0% (Zero Loops)</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* ============================================================ */}
      {/* SINGLE SHOT PREVIEW & INSPECTION MODAL                      */}
      {/* ============================================================ */}
      {inspectingScene && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
          <div
            className={`w-full max-w-2xl rounded-xl border shadow-2xl overflow-hidden p-6 space-y-5 ${
              isDarkMode ? 'bg-slate-900 border-slate-800 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b pb-4 border-slate-700/50">
              <div className="flex items-center gap-2.5">
                <span className="px-2 py-0.5 rounded-lg bg-orange-500/10 text-brand font-mono text-xs font-bold border border-orange-500/20">
                  Shot #{scenes.findIndex((s) => s.id === inspectingScene.id) + 1}
                </span>
                <div>
                  <h3 className="font-bold text-base leading-tight">{inspectingScene.title}</h3>
                  <span className="text-xs text-slate-400 font-mono">
                    Standalone Cut Preview · {inspectingScene.duration_seconds}s
                  </span>
                </div>
              </div>
              <button
                onClick={() => {
                  setInspectingScene(null);
                  setSingleShotVideoUrl(null);
                  setSingleShotError(null);
                }}
                className="p-1.5 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Video Inspection Stage */}
            <div className="relative aspect-video rounded-xl bg-black overflow-hidden border border-slate-800 flex items-center justify-center shadow-inner">
              {isRenderingSingleId === inspectingScene.id ? (
                <div className="text-center p-6 space-y-3">
                  <Loader2 className="w-8 h-8 animate-spin text-brand mx-auto" />
                  <p className="text-sm font-semibold text-white">Rendering Standalone Shot Cut...</p>
                  <p className="text-xs text-slate-400 max-w-sm mx-auto">
                    Synthesizing Edge-TTS voiceover narration, rendering Ken Burns camera motion over the visual, and generating subtitles.
                  </p>
                </div>
              ) : singleShotError ? (
                <div className="text-center p-6 space-y-3">
                  <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
                  <p className="text-sm font-semibold text-rose-400">Rendering Failed</p>
                  <p className="text-xs text-slate-400">{singleShotError}</p>
                  <button
                    onClick={() => handleReRenderSingleShot(inspectingScene)}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold"
                  >
                    Try Again
                  </button>
                </div>
              ) : singleShotVideoUrl ? (
                <video
                  key={singleShotVideoUrl}
                  src={singleShotVideoUrl}
                  controls
                  autoPlay
                  className="w-full h-full object-contain"
                />
              ) : inspectingScene.image_url ? (
                <img
                  src={inspectingScene.image_url}
                  alt={inspectingScene.title}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-slate-500 font-mono text-xs">No media available</div>
              )}
            </div>

            {/* Narration Transcript */}
            <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800/80 space-y-1">
              <span className="text-xs font-mono text-brand font-bold uppercase tracking-wider flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5" /> Spoken Voiceover Narration
              </span>
              <p className="text-xs italic text-slate-200 leading-relaxed">
                "{inspectingScene.narration}"
              </p>
            </div>

            {/* Re-prompt inline inside modal if desired */}
            {editingPromptSceneId === inspectingScene.id && (
              <div className="space-y-2 p-3 rounded-xl bg-orange-500/10 border border-orange-500/25">
                <span className="text-xs font-bold text-brand flex items-center gap-1.5">
                  <Wand2 className="w-3.5 h-3.5" /> Re-prompt Visual & Re-render Shot
                </span>
                <textarea
                  value={tempPromptText}
                  onChange={(e) => setTempPromptText(e.target.value)}
                  rows={2}
                  className="w-full text-xs p-2 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    onClick={() => setEditingPromptSceneId(null)}
                    className="px-3 py-1 text-xs text-slate-400 hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={async () => {
                      await handleGenerateSceneImage(inspectingScene.id);
                      const updatedScene = scenes.find((s) => s.id === inspectingScene.id);
                      if (updatedScene) {
                        handleReRenderSingleShot(updatedScene);
                      }
                    }}
                    disabled={isRePromptingId === inspectingScene.id}
                    className="px-3 py-1.5 text-xs font-bold rounded-xl bg-brand hover:bg-brand-hover text-white flex items-center gap-1.5"
                  >
                    {isRePromptingId === inspectingScene.id ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" /> Regenerating...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3 h-3" /> Update Visual & Re-render Video
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* Modal Footer Controls */}
            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleStartEditingPrompt(inspectingScene)}
                  className="px-3 py-2 rounded-xl border border-slate-700 hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 text-slate-200 transition"
                >
                  <Wand2 className="w-3.5 h-3.5 text-brand" />
                  Re-prompt Visual
                </button>
                <button
                  onClick={() => handleReRenderSingleShot(inspectingScene)}
                  disabled={isRenderingSingleId === inspectingScene.id}
                  className="px-3 py-2 rounded-xl border border-slate-700 hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 text-slate-200 transition disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      isRenderingSingleId === inspectingScene.id ? 'animate-spin text-brand' : ''
                    }`}
                  />
                  Re-render Shot
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setInspectingScene(null);
                    setSingleShotVideoUrl(null);
                    setSingleShotError(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white transition"
                >
                  Close
                </button>
                <button
                  onClick={() => {
                    setScenes((prev) =>
                      prev.map((s) => (s.id === inspectingScene.id ? { ...s, status: 'approved' } : s))
                    );
                    setInspectingScene(null);
                    setSingleShotVideoUrl(null);
                    setSingleShotError(null);
                  }}
                  className="px-5 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold shadow-md shadow-orange-500/25 flex items-center gap-1.5 transition"
                >
                  <Check className="w-4 h-4" /> Approve Shot
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
