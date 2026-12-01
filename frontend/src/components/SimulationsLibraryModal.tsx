import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Search,
  FlaskConical,
  Loader2,
  AlertCircle,
  ExternalLink,
  PlusCircle,
  Eye,
  ChevronDown,
  BookOpen,
} from 'lucide-react';
import {
  SimulationEntry,
  SimulationCatalogResponse,
  Artifact,
  fetchSimulationsCatalog,
  updateProjectSimulations,
  SimulationArtifactData,
  resolveSimulationUrl,
  resolveSimulationThumbnail,
} from '../api';

// ── Helpers ───────────────────────────────────────────────────────────────────
const SUBJECT_TABS = ['All', 'Physics', 'Chemistry', 'Biology', 'Earth Science', 'Mathematics'];

const SUBJECT_COLORS: Record<string, string> = {
  physics: 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300',
  chemistry: 'bg-purple-100 text-purple-700 dark:bg-purple-900/50 dark:text-purple-300',
  biology: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300',
  'earth science': 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300',
  mathematics: 'bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300',
};
const subjectColor = (s: string) =>
  SUBJECT_COLORS[s.toLowerCase()] ?? 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300';

function SimThumbnailLg({ sim }: { sim: SimulationEntry }) {
  const [err, setErr] = useState(false);
  const thumbUrl = resolveSimulationThumbnail(sim);
  if (!thumbUrl || err) {
    return (
      <div
        className={`w-full h-full flex items-center justify-center text-2xl font-bold uppercase ${subjectColor(sim.subject as string)}`}
      >
        {(sim.subject as string).slice(0, 2)}
      </div>
    );
  }
  return (
    <img
      src={thumbUrl}
      alt={sim.title}
      className="w-full h-full object-cover"
      onError={() => setErr(true)}
    />
  );
}

// ── Props ─────────────────────────────────────────────────────────────────────
export interface SimulationsLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** If provided, "Attach" actions update this artifact in the chapter */
  artifact?: Artifact;
  projectId?: string;
  onOpenInStudio?: (sim: SimulationEntry, artifact?: Artifact) => void;
  onArtifactUpdated?: (updated: Artifact) => void;
  isDarkMode?: boolean;
}

// ── Component ─────────────────────────────────────────────────────────────────
export const SimulationsLibraryModal: React.FC<SimulationsLibraryModalProps> = ({
  isOpen,
  onClose,
  artifact,
  projectId,
  onOpenInStudio,
  onArtifactUpdated,
  isDarkMode,
}) => {
  const [catalog, setCatalog] = useState<SimulationCatalogResponse | null>(null);
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [query, setQuery] = useState('');
  const [subjectTab, setSubjectTab] = useState('All');
  const [sourceFilter, setSourceFilter] = useState('All Sources');
  const [sourceDropOpen, setSourceDropOpen] = useState(false);
  const [previewSim, setPreviewSim] = useState<SimulationEntry | null>(null);
  const [previewLoad, setPreviewLoad] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attaching, setAttaching] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);

  // Load catalog on open
  useEffect(() => {
    if (!isOpen) return;
    if (catalog) return;
    setLoadState('loading');
    fetchSimulationsCatalog()
      .then((r) => {
        setCatalog(r);
        setLoadState('idle');
      })
      .catch(() => setLoadState('error'));
  }, [isOpen, catalog]);

  // Auto-focus search
  useEffect(() => {
    if (isOpen) setTimeout(() => searchRef.current?.focus(), 100);
  }, [isOpen]);

  // Escape key
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewSim) setPreviewSim(null);
        else onClose();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [previewSim, onClose]);

  // Derive available sources from catalog
  const availableSources = useMemo(() => {
    if (!catalog) return [];
    const srcs = Array.from(new Set(catalog.simulations.map((s) => s.source.toUpperCase())));
    return ['All Sources', ...srcs];
  }, [catalog]);

  // Filter simulations
  const filtered = useMemo(() => {
    if (!catalog) return [];
    const q = query.toLowerCase();
    return catalog.simulations.filter((s) => {
      const matchesQ =
        !q ||
        s.title.toLowerCase().includes(q) ||
        (s.title_es ?? '').toLowerCase().includes(q) ||
        s.topics.some((t) => t.toLowerCase().includes(q));
      const matchesSub =
        subjectTab === 'All' ||
        s.subject.toLowerCase() === subjectTab.toLowerCase() ||
        (subjectTab === 'Earth Science' && s.subject.toLowerCase() === 'earth');
      const matchesSrc =
        sourceFilter === 'All Sources' || s.source.toUpperCase() === sourceFilter;
      return matchesQ && matchesSub && matchesSrc;
    });
  }, [catalog, query, subjectTab, sourceFilter]);

  // Check if a sim is already attached to the artifact
  const attachedIds = useMemo(() => {
    if (!artifact) return new Set<string>();
    const data = artifact.source_data as SimulationArtifactData | undefined;
    return new Set((data?.simulations ?? []).map((s) => s.id));
  }, [artifact]);

  const handleAttach = useCallback(
    async (sim: SimulationEntry) => {
      if (!artifact || !projectId) {
        // Standalone – open directly in studio
        onOpenInStudio?.(sim, undefined);
        return;
      }
      setAttaching(sim.id);
      try {
        const data = artifact.source_data as SimulationArtifactData | undefined;
        const existing: SimulationEntry[] = data?.simulations ?? [];
        if (existing.some((s) => s.id === sim.id)) {
          // already attached – open in studio
          onOpenInStudio?.(sim, artifact);
          return;
        }
        const updated = await updateProjectSimulations(projectId, {
          artifact_id: artifact.id,
          simulation_ids: [...existing.map((s) => s.id), sim.id],
        });
        onArtifactUpdated?.(updated);
        onOpenInStudio?.(sim, updated);
      } catch {
        // silent on error
      } finally {
        setAttaching(null);
      }
    },
    [artifact, projectId, onOpenInStudio, onArtifactUpdated],
  );

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-0 z-[200] flex items-end sm:items-center justify-center p-0 sm:p-4 ${isDarkMode ? 'dark' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Simulations Library"
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Panel */}
      <div className="relative w-full sm:max-w-[94vw] xl:max-w-[1520px] h-[92dvh] sm:h-[88vh] bg-white dark:bg-[#1C1A18] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-[#E8E2D8] dark:border-[#32302C]">
        {/* Header */}
        <div className="shrink-0 flex items-center gap-3 px-4 md:px-6 py-4 border-b border-[#E8E2D8] dark:border-[#32302C]">
          <div className="w-9 h-9 rounded-xl bg-[#FF5C00] text-white flex items-center justify-center">
            <FlaskConical className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#18181B] dark:text-[#F5F2EB]">
              Simulations Library
            </h2>
            <p className="text-xs text-slate-400">
              {catalog ? `${catalog.total} simulations across ${availableSources.length - 1} source${availableSources.length > 2 ? 's' : ''}` : 'Loading catalog…'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="ml-auto p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filters */}
        <div className="shrink-0 flex flex-col gap-2 px-4 md:px-6 py-3 border-b border-[#E8E2D8] dark:border-[#32302C] bg-slate-50/60 dark:bg-black/10">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              placeholder="Search simulations by title or topic…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111010] text-sm text-[#18181B] dark:text-[#F5F2EB] placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#FF5C00]/30 focus:border-[#FF5C00]"
            />
          </div>

          {/* Subject tabs + source filter row */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex gap-1 flex-wrap flex-1">
              {SUBJECT_TABS.map((tab) => (
                <button
                  key={tab}
                  onClick={() => setSubjectTab(tab)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${
                    subjectTab === tab
                      ? 'bg-[#FF5C00] text-white shadow-sm'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-[#FF5C00]/50'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {/* Source dropdown */}
            <div className="relative">
              <button
                onClick={() => setSourceDropOpen((v) => !v)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-[#FF5C00]/50 transition-colors whitespace-nowrap"
              >
                {sourceFilter}
                <ChevronDown className={`w-3 h-3 transition-transform ${sourceDropOpen ? 'rotate-180' : ''}`} />
              </button>
              {sourceDropOpen && (
                <div className="absolute right-0 top-full mt-1 z-10 bg-white dark:bg-[#1C1A18] border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg py-1 min-w-[140px]">
                  {availableSources.map((src) => (
                    <button
                      key={src}
                      onClick={() => { setSourceFilter(src); setSourceDropOpen(false); }}
                      className={`w-full text-left px-3 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors ${sourceFilter === src ? 'text-[#FF5C00] font-semibold' : 'text-slate-700 dark:text-slate-200'}`}
                    >
                      {src}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Card grid */}
          <div className={`flex-1 overflow-y-auto p-4 md:p-6 ${previewSim ? 'hidden md:block md:w-1/2' : 'w-full'}`}>
            {loadState === 'loading' && (
              <div className="flex flex-col items-center justify-center h-48 gap-3 text-slate-400">
                <Loader2 className="w-7 h-7 animate-spin text-[#FF5C00]" />
                <p className="text-sm">Loading simulations catalog…</p>
              </div>
            )}
            {loadState === 'error' && (
              <div className="flex flex-col items-center justify-center h-48 gap-3 text-slate-400">
                <AlertCircle className="w-7 h-7 text-red-400" />
                <p className="text-sm">Failed to load catalog. Check server connection.</p>
              </div>
            )}
            {loadState === 'idle' && filtered.length === 0 && (
              <div className="flex flex-col items-center justify-center h-48 gap-2 text-slate-400">
                <FlaskConical className="w-7 h-7" />
                <p className="text-sm">No simulations match your filters.</p>
              </div>
            )}
            {loadState === 'idle' && filtered.length > 0 && (
              <>
                <p className="text-xs text-slate-400 mb-3">
                  Showing {filtered.length} simulation{filtered.length !== 1 ? 's' : ''}
                </p>
                <div className={`grid gap-3.5 ${previewSim ? 'grid-cols-2 xl:grid-cols-3' : 'grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'}`}>
                  {filtered.map((sim) => {
                    const isAttached = attachedIds.has(sim.id);
                    const isPreviewActive = previewSim?.id === sim.id;
                    return (
                      <div
                        key={sim.id}
                        className={`group rounded-xl border overflow-hidden flex flex-col cursor-pointer transition-all hover:shadow-md ${
                          isPreviewActive
                            ? 'border-[#FF5C00] shadow-md'
                            : 'border-slate-200 dark:border-slate-700 hover:border-[#FF5C00]/60'
                        } bg-white dark:bg-[#111010]`}
                        onClick={() => {
                          setPreviewSim(sim);
                          setPreviewLoad('loading');
                        }}
                      >
                        {/* Thumbnail */}
                        <div className="h-28 overflow-hidden bg-slate-100 dark:bg-slate-800">
                          <SimThumbnailLg sim={sim} />
                        </div>
                        {/* Info */}
                        <div className="p-3 flex flex-col gap-2 flex-1">
                          <p className="text-xs font-semibold text-[#18181B] dark:text-[#F5F2EB] leading-tight line-clamp-2">
                            {sim.title}
                          </p>
                          <div className="flex flex-wrap gap-1">
                            <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-medium ${subjectColor(sim.subject as string)}`}>
                              {sim.subject}
                            </span>
                            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 font-mono">
                              {sim.license}
                            </span>
                          </div>
                          <div className="mt-auto flex gap-1.5 pt-1">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewSim(sim);
                                setPreviewLoad('loading');
                              }}
                              className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-500 hover:border-[#FF5C00]/60 hover:text-[#FF5C00] transition-colors"
                            >
                              <Eye className="w-3 h-3" />
                              Preview
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAttach(sim);
                              }}
                              disabled={attaching === sim.id}
                              className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-[10px] font-semibold transition-colors ${
                                isAttached
                                  ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-700'
                                  : 'bg-[#FF5C00] text-white hover:bg-[#E04E00]'
                              }`}
                            >
                              {attaching === sim.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : isAttached ? (
                                <>Open →</>
                              ) : (
                                <>
                                  <PlusCircle className="w-3 h-3" />
                                  {artifact ? 'Attach' : 'Open →'}
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Inline preview pane (desktop split) */}
          {previewSim && (
            <div className="w-full md:w-1/2 border-l border-[#E8E2D8] dark:border-[#32302C] flex flex-col bg-[#F4F1EC] dark:bg-[#111010]">
              {/* Preview header */}
              <div className="shrink-0 flex items-center gap-2 px-4 py-2.5 border-b border-[#E8E2D8] dark:border-[#32302C] bg-white dark:bg-[#1C1A18]">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-[#18181B] dark:text-[#F5F2EB] truncate">{previewSim.title}</p>
                  <p className="text-[10px] text-slate-400 capitalize">{previewSim.source} · {previewSim.license}</p>
                </div>
                <a
                  href={resolveSimulationUrl(previewSim)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-[#FF5C00] transition-colors"
                  title="Open in new tab"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  onClick={() => setPreviewSim(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 transition-colors"
                  aria-label="Close preview"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Rounded stage frame for seamless PhET/external embed */}
              <div className="relative flex-1 m-2 rounded-xl overflow-hidden border border-[#E8E2D8] dark:border-[#32302C] bg-[#0B0F19]">
                {previewLoad === 'loading' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 z-10 bg-[#F4F1EC] dark:bg-[#111010]">
                    <Loader2 className="w-6 h-6 animate-spin text-[#FF5C00]" />
                    <p className="text-xs text-slate-400">Loading preview…</p>
                  </div>
                )}
                <iframe
                  key={previewSim.id}
                  src={resolveSimulationUrl(previewSim)}
                  title={previewSim.title}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                  allow="fullscreen"
                  className="w-full h-full border-0"
                  onLoad={() => setPreviewLoad('ready')}
                  onError={() => setPreviewLoad('error')}
                />
              </div>

              {/* Preview footer */}
              <div className="shrink-0 flex items-center flex-wrap gap-2 px-4 py-2.5 border-t border-[#E8E2D8] dark:border-[#32302C] bg-white dark:bg-[#1C1A18]">
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${subjectColor(previewSim.subject as string)}`}>
                  {previewSim.subject}
                </span>
                {previewSim.has_teacher_guide && (
                  <span className="flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400">
                    <BookOpen className="w-3 h-3" />
                    Teacher Guide
                  </span>
                )}
                {previewSim.topics.slice(0, 3).map((t) => (
                  <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                    {t}
                  </span>
                ))}
                <button
                  onClick={() => handleAttach(previewSim)}
                  disabled={attaching === previewSim.id}
                  className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FF5C00] text-white text-xs font-semibold hover:bg-[#E04E00] transition-colors"
                >
                  {attaching === previewSim.id ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <>
                      <PlusCircle className="w-3 h-3" />
                      {attachedIds.has(previewSim.id) ? 'Open in Studio →' : artifact ? 'Attach to Chapter' : 'Open in Studio →'}
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default SimulationsLibraryModal;
