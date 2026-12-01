import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  FlaskConical,
  Maximize2,
  Minimize2,
  ExternalLink,
  BookOpen,
  Plus,
  X,
  Loader2,
  AlertCircle,
  ChevronRight,
  Library,
} from 'lucide-react';
import {
  SimulationEntry,
  SimulationArtifactData,
  Artifact,
  updateProjectSimulations,
  resolveSimulationUrl,
  resolveSimulationThumbnail,
} from '../api';

// ── Subject colours ──────────────────────────────────────────────────────────
const SUBJECT_COLORS: Record<string, string> = {
  physics: 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300',
  chemistry: 'bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300',
  biology: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300',
  'earth science': 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300',
  mathematics: 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300',
};
const subjectColor = (s: string) =>
  SUBJECT_COLORS[s.toLowerCase()] ?? 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300';

// ── Thumbnail helper ─────────────────────────────────────────────────────────
function SimThumbnail({ sim }: { sim: SimulationEntry }) {
  const [err, setErr] = useState(false);
  const thumbUrl = resolveSimulationThumbnail(sim);
  if (!thumbUrl || err) {
    return (
      <div
        className={`w-10 h-10 rounded-lg flex items-center justify-center text-xs font-bold uppercase shrink-0 ${subjectColor(sim.subject as string)}`}
      >
        {(sim.subject as string).slice(0, 2)}
      </div>
    );
  }
  return (
    <img
      src={thumbUrl}
      alt={sim.title}
      className="w-10 h-10 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700 bg-slate-900"
      onError={() => setErr(true)}
    />
  );
}

// ── Props ────────────────────────────────────────────────────────────────────
export interface SimulationStudioViewProps {
  artifact: Artifact;
  initialSimId?: string;
  projectId?: string;
  isDarkMode?: boolean;
  onBack?: () => void;
  onOpenLibrary?: () => void;
  onArtifactUpdated?: (updated: Artifact) => void;
}

// ── Component ────────────────────────────────────────────────────────────────
export const SimulationStudioView: React.FC<SimulationStudioViewProps> = ({
  artifact,
  initialSimId,
  projectId,
  isDarkMode,
  onBack,
  onOpenLibrary,
  onArtifactUpdated,
}) => {
  // ── derive simulation list from artifact data ──────────────────────────────
  const simData = artifact.source_data as SimulationArtifactData | undefined;
  const allSims: SimulationEntry[] = Array.isArray(simData?.simulations)
    ? simData!.simulations
    : [];

  const initialIndex = Math.max(
    0,
    allSims.findIndex((s) => s.id === initialSimId),
  );
  const [activeIdx, setActiveIdx] = useState(initialIndex);
  const activeSim: SimulationEntry | undefined = allSims[activeIdx];

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [iframeState, setIframeState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  // reset iframe state whenever active simulation changes
  useEffect(() => {
    setIframeState('loading');
  }, [activeIdx]);

  // fullscreen listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!isFullscreen) {
      iframeRef.current?.requestFullscreen?.();
    } else {
      document.exitFullscreen?.();
    }
  }, [isFullscreen]);

  const handleRemoveSim = useCallback(
    async (simId: string) => {
      if (!projectId) return;
      setRemoving(simId);
      try {
        const remaining = allSims.filter((s) => s.id !== simId);
        const updated = await updateProjectSimulations(projectId, {
          artifact_id: artifact.id,
          simulation_ids: remaining.map((s) => s.id),
        });
        if (activeIdx >= remaining.length) setActiveIdx(Math.max(0, remaining.length - 1));
        onArtifactUpdated?.(updated);
      } catch {
        // silent – offline or no project
      } finally {
        setRemoving(null);
      }
    },
    [allSims, artifact.id, projectId, activeIdx, onArtifactUpdated],
  );

  // ── Empty state ────────────────────────────────────────────────────────────
  if (allSims.length === 0) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] dark:bg-[#151413] flex flex-col items-center justify-center gap-6 p-8 text-[#18181B] dark:text-[#F5F2EB]">
        <div className="w-16 h-16 rounded-2xl bg-[#FF5C00]/10 flex items-center justify-center">
          <FlaskConical className="w-8 h-8 text-[#FF5C00]" />
        </div>
        <div className="text-center space-y-1">
          <p className="text-xl font-bold">No simulations attached</p>
          <p className="text-sm text-slate-500">
            Browse the catalog to add interactive STEM simulations to this chapter.
          </p>
        </div>
        <div className="flex gap-3">
          {onBack && (
            <button
              onClick={onBack}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              ← Back
            </button>
          )}
          {onOpenLibrary && (
            <button
              onClick={onOpenLibrary}
              className="px-4 py-2 rounded-lg bg-[#FF5C00] text-white text-sm font-semibold hover:bg-[#E04E00] transition-colors"
            >
              Browse Library
            </button>
          )}
        </div>
      </div>
    );
  }

  // ── Main Studio ───────────────────────────────────────────────────────────
  return (
    <div
      className={`h-screen flex flex-col bg-[#FAF7F2] dark:bg-[#151413] text-[#18181B] dark:text-[#F5F2EB] transition-colors overflow-hidden ${isDarkMode ? 'dark' : ''}`}
    >
      {/* ── Header ── */}
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 md:px-6 py-3 border-b border-[#E8E2D8] dark:border-[#32302C] bg-white/80 dark:bg-[#1C1A18]/80 backdrop-blur-sm">
        <div className="flex items-center gap-3 min-w-0">
          {onBack && (
            <button
              onClick={onBack}
              className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-[#FF5C00] transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Back to Chapter</span>
            </button>
          )}
          <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 shrink-0 hidden sm:block" />
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#FF5C00] text-white flex items-center justify-center shrink-0">
              <FlaskConical className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-sm truncate leading-tight">
                {activeSim?.title ?? 'Simulation Studio'}
              </p>
              {activeSim && (
                <p className="text-xs text-slate-400 dark:text-slate-500 leading-tight truncate">
                  {activeSim.source.toUpperCase()} · {activeSim.license}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenLibrary && (
            <button
              onClick={onOpenLibrary}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Library className="w-3.5 h-3.5" />
              Browse Library
            </button>
          )}
          <button
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* ── Body: sidebar + viewport ── */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left sidebar */}
        <aside className="w-56 md:w-64 xl:w-72 2xl:w-80 shrink-0 border-r border-[#E8E2D8] dark:border-[#32302C] bg-white dark:bg-[#1C1A18] flex flex-col overflow-hidden">
          <div className="px-3 py-2 border-b border-[#E8E2D8] dark:border-[#32302C]">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
              {allSims.length} Simulation{allSims.length !== 1 ? 's' : ''}
            </p>
          </div>

          <ul className="flex-1 overflow-y-auto py-1">
            {allSims.map((sim, idx) => {
              const isActive = idx === activeIdx;
              return (
                <li key={sim.id}>
                  <button
                    onClick={() => setActiveIdx(idx)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left transition-colors group relative ${
                      isActive
                        ? 'bg-[#FF5C00]/8 dark:bg-[#FF5C00]/10 border-r-2 border-[#FF5C00]'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <SimThumbnail sim={sim} />
                    <div className="flex-1 min-w-0">
                      <p
                        className={`text-xs font-medium leading-tight truncate ${isActive ? 'text-[#FF5C00]' : 'text-slate-700 dark:text-slate-200'}`}
                      >
                        {sim.title}
                      </p>
                      <p className="text-[10px] text-slate-400 capitalize truncate">{sim.subject}</p>
                    </div>
                    {projectId && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveSim(sim.id);
                        }}
                        disabled={removing === sim.id}
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:text-red-500 transition-all"
                        title="Remove"
                      >
                        {removing === sim.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <X className="w-3 h-3" />
                        )}
                      </button>
                    )}
                    {isActive && <ChevronRight className="w-3 h-3 text-[#FF5C00] shrink-0" />}
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Add from Library CTA */}
          {onOpenLibrary && (
            <div className="p-3 border-t border-[#E8E2D8] dark:border-[#32302C]">
              <button
                onClick={onOpenLibrary}
                className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-500 hover:border-[#FF5C00] hover:text-[#FF5C00] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add from Library
              </button>
            </div>
          )}
        </aside>

        {/* Main iframe viewport */}
        <main className="flex-1 flex flex-col overflow-hidden bg-[#F4F1EC] dark:bg-[#111010]">
          {activeSim ? (
            <>
              {/* Rounded lab stage container avoids edge/chrome clash with external sims like PhET */}
              <div className="relative flex-1 m-2 sm:m-3 rounded-xl overflow-hidden border border-[#E8E2D8] dark:border-[#32302C] shadow-sm bg-[#0B0F19]">
                {iframeState === 'loading' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#F4F1EC] dark:bg-[#111010] z-10">
                    <Loader2 className="w-8 h-8 text-[#FF5C00] animate-spin" />
                    <p className="text-sm text-slate-500">
                      Loading {activeSim.source === 'phet' ? 'PhET Interactive Simulation' : 'simulation'}…
                    </p>
                  </div>
                )}
                {iframeState === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#F4F1EC] dark:bg-[#111010] z-10">
                    <AlertCircle className="w-8 h-8 text-red-400" />
                    <p className="text-sm text-slate-500">Failed to load simulation.</p>
                    <a
                      href={resolveSimulationUrl(activeSim)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-[#FF5C00] underline"
                    >
                      Open in new tab ↗
                    </a>
                  </div>
                )}
                <iframe
                  ref={iframeRef}
                  key={activeSim.id}
                  src={resolveSimulationUrl(activeSim)}
                  title={activeSim.title}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups"
                  allow="fullscreen"
                  className="w-full h-full border-0"
                  onLoad={() => setIframeState('ready')}
                  onError={() => setIframeState('error')}
                />
              </div>

              {/* Compact bottom metadata strip (minimal height so it doesn't compete with PhET's bottom bar) */}
              <footer className="shrink-0 flex flex-wrap items-center gap-2 px-4 py-1.5 border-t border-[#E8E2D8] dark:border-[#32302C] bg-white/90 dark:bg-[#1C1A18]/90 text-[11px]">
                <span
                  className={`px-2 py-0.5 rounded-full font-medium text-[10px] ${subjectColor(activeSim.subject as string)}`}
                >
                  {activeSim.subject}
                </span>

                {activeSim.source === 'phet' && (
                  <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300 font-medium text-[10px]">
                    PhET · CC-BY 4.0
                  </span>
                )}

                {activeSim.grade_levels?.length > 0 && (
                  <span className="text-slate-400">
                    Grades: {activeSim.grade_levels.join(', ')}
                  </span>
                )}

                {activeSim.topics?.slice(0, 4).map((t) => (
                  <span
                    key={t}
                    className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px]"
                  >
                    {t}
                  </span>
                ))}

                {activeSim.has_teacher_guide && (
                  <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 ml-auto">
                    <BookOpen className="w-3 h-3" />
                    Teacher Guide
                  </span>
                )}

                <a
                  href={resolveSimulationUrl(activeSim)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-slate-400 hover:text-[#FF5C00] transition-colors ml-auto"
                  title="Open in new tab"
                >
                  <ExternalLink className="w-3 h-3" />
                  New tab
                </a>
              </footer>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <p className="text-sm text-slate-400">Select a simulation from the sidebar</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default SimulationStudioView;
