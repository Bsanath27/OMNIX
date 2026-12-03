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
  AlertCircle,
  ChevronRight,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { OmnixLoader, OmnixOverlayLoader } from './ui/OmnixLoader';
import {
  SimulationEntry,
  SimulationArtifactData,
  Artifact,
  updateProjectSimulations,
  resolveSimulationUrl,
  resolveSimulationThumbnail,
} from '../api';
import { getSimulationSubjectMeta } from '../lib/simulationMeta';

// ── Thumbnail helper ─────────────────────────────────────────────────────────
function SimThumbnail({ sim }: { sim: SimulationEntry }) {
  const [err, setErr] = useState(false);
  const thumbUrl = resolveSimulationThumbnail(sim);
  const meta = getSimulationSubjectMeta(sim.subject as string);
  const SubjectIcon = meta.Icon;
  if (!thumbUrl || err) {
    return (
      <div
        className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${meta.pillClass}`}
      >
        <SubjectIcon className="w-4 h-4" />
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
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) return false;
    return allSims.length > 1;
  });

  // Auto-collapse sidebar when only a single simulation is active
  useEffect(() => {
    if (allSims.length <= 1) {
      setSidebarOpen(false);
    }
  }, [allSims.length]);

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
      <div className="min-h-dvh bg-surface-canvas dark:bg-surface-canvas flex flex-col items-center justify-center gap-6 p-8 text-content dark:text-[#F5F2EB]">
        <div className="w-16 h-16 rounded-xl bg-brand/10 flex items-center justify-center">
          <FlaskConical className="w-8 h-8 text-brand" />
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
              type="button"
              onClick={onBack}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-600 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
          )}
          {onOpenLibrary && (
            <button
              type="button"
              onClick={onOpenLibrary}
              className="px-4 py-2 rounded-lg bg-brand text-white text-sm font-semibold hover:bg-brand-hover transition-colors"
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
      className={`h-dvh flex flex-col bg-surface-canvas dark:bg-surface-canvas text-content dark:text-[#F5F2EB] transition-colors overflow-hidden ${isDarkMode ? 'dark' : ''}`}
    >
      {/* ── Header ── */}
      <header className="shrink-0 flex items-center justify-between gap-3 px-3 sm:px-5 py-2.5 border-b border-border dark:border-border bg-white/80 dark:bg-surface/80 backdrop-blur-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Chapter"
              className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-brand transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Back</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label={sidebarOpen ? 'Collapse simulations list' : 'Show simulations list'}
            aria-expanded={sidebarOpen}
            title={sidebarOpen ? 'Hide list' : `Show simulations (${allSims.length})`}
            className="p-1.5 rounded-lg border border-border text-content-muted hover:text-brand hover:border-brand/50 transition-colors shrink-0"
          >
            {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>
          <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 shrink-0 hidden sm:block" />
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-brand text-white flex items-center justify-center shrink-0">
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
              type="button"
              onClick={onOpenLibrary}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Library className="w-3.5 h-3.5" />
              Browse Library
            </button>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* ── Body: collapsible sidebar + viewport ── */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {sidebarOpen && (
          <div
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 bg-black/40 z-20 lg:hidden"
            aria-hidden="true"
          />
        )}

        {/* Left sidebar (desktop inline when open, <lg slide-over drawer) */}
        {sidebarOpen && (
          <aside className="omnix-drawer-left-enter fixed inset-y-0 left-0 z-30 w-64 lg:static lg:z-auto lg:w-60 xl:w-64 shrink-0 border-r border-border dark:border-border bg-white dark:bg-surface flex flex-col overflow-hidden shadow-xl lg:shadow-none">
            <div className="px-3 py-2 border-b border-border dark:border-border flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wide">
                {allSims.length} Simulation{allSims.length !== 1 ? 's' : ''}
              </p>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Close simulations list"
                className="lg:hidden p-1 rounded-md text-content-muted hover:text-content"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <ul className="flex-1 overflow-y-auto py-1">
              {allSims.map((sim, idx) => {
                const isActive = idx === activeIdx;
                return (
                  <li
                    key={sim.id}
                    className={`group relative flex items-center gap-1 pr-2 transition-colors ${
                      isActive
                        ? 'bg-brand/10 border-r-2 border-brand'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveIdx(idx);
                        if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                          setSidebarOpen(false);
                        }
                      }}
                      className="flex-1 min-w-0 flex items-center gap-2.5 px-3 py-2.5 text-left"
                    >
                      <SimThumbnail sim={sim} />
                      <div className="flex-1 min-w-0">
                        <p
                          className={`text-xs font-medium leading-tight truncate ${isActive ? 'text-brand' : 'text-slate-700 dark:text-slate-200'}`}
                        >
                          {sim.title}
                        </p>
                        <p className="text-xs text-slate-400 capitalize truncate">{sim.subject}</p>
                      </div>
                      {isActive && <ChevronRight className="w-3 h-3 text-brand shrink-0" />}
                    </button>
                    {projectId && (
                      <button
                        type="button"
                        onClick={() => handleRemoveSim(sim.id)}
                        disabled={removing === sim.id}
                        aria-label={`Remove ${sim.title}`}
                        title="Remove"
                        className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded hover:text-red-500 transition-opacity duration-150 shrink-0"
                      >
                        {removing === sim.id ? (
                          <OmnixLoader size="xs" />
                        ) : (
                          <X className="w-3 h-3" />
                        )}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>

            {/* Add from Library CTA */}
            {onOpenLibrary && (
              <div className="p-3 border-t border-border dark:border-border">
                <button
                  type="button"
                  onClick={onOpenLibrary}
                  className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 text-xs font-medium text-slate-500 hover:border-brand hover:text-brand transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add from Library
                </button>
              </div>
            )}
          </aside>
        )}

        {/* Main iframe viewport */}
        <main className="@container flex-1 min-w-0 flex flex-col overflow-hidden bg-surface-subtle dark:bg-surface-canvas">
          {activeSim ? (
            <>
              {/* Rounded lab stage container maximizes viewport width & adapts to light/dark mode */}
              <div className="relative flex-1 m-0 sm:m-2 rounded-none sm:rounded-xl overflow-hidden border-0 sm:border border-border dark:border-border shadow-sm bg-surface-canvas dark:bg-[#0B0F19]">
                <OmnixOverlayLoader
                  show={iframeState === 'loading'}
                  mode="inline"
                  text={`Loading ${activeSim.source === 'phet' ? 'PhET Interactive Simulation' : 'Interactive STEM Lab'}…`}
                  extraInfo={activeSim.title}
                />
                {iframeState === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface-subtle dark:bg-surface-canvas z-10">
                    <AlertCircle className="w-8 h-8 text-red-400" />
                    <p className="text-sm text-slate-500">Failed to load simulation.</p>
                    <a
                      href={resolveSimulationUrl(activeSim, { embed: false })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-brand underline"
                    >
                      <span>Open in new tab</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
                <iframe
                  ref={iframeRef}
                  key={activeSim.id}
                  src={resolveSimulationUrl(activeSim, { embed: true })}
                  title={activeSim.title}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-popups"
                  allow="fullscreen"
                  className="w-full h-full border-0 block"
                  onLoad={() => setIframeState('ready')}
                  onError={() => setIframeState('error')}
                />
              </div>

              {/* Compact bottom metadata strip */}
              <footer className="shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 py-1.5 border-t border-border dark:border-border bg-white/90 dark:bg-surface/90 text-xs">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span
                    className={`px-2 py-0.5 rounded-full font-medium text-xs capitalize ${getSimulationSubjectMeta(activeSim.subject as string).pillClass}`}
                  >
                    {activeSim.subject}
                  </span>

                  {activeSim.source === 'phet' && (
                    <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300 font-medium text-xs">
                      PhET · CC-BY 4.0
                    </span>
                  )}

                  {activeSim.grade_levels?.length > 0 && (
                    <span className="hidden @lg:inline text-slate-400 truncate">
                      Grades: {activeSim.grade_levels.join(', ')}
                    </span>
                  )}

                  {activeSim.topics?.slice(0, 3).map((t) => (
                    <span
                      key={t}
                      className="hidden @md:inline px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs"
                    >
                      {t}
                    </span>
                  ))}
                </div>

                <div className="flex items-center gap-3 shrink-0 ml-auto">
                  {activeSim.has_teacher_guide && (
                    <span className="hidden sm:flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                      <BookOpen className="w-3 h-3" />
                      Teacher Guide
                    </span>
                  )}

                  <a
                    href={resolveSimulationUrl(activeSim, { embed: false })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-slate-500 hover:text-brand transition-colors"
                    title="Open in new tab"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>New tab</span>
                  </a>
                </div>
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
