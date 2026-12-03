import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Search,
  FlaskConical,
  AlertCircle,
  ExternalLink,
  PlusCircle,
  Eye,
  ChevronDown,
  BookOpen,
  Upload,
  Link2,
  Trash2,
  ArrowLeft,
  ArrowRight,
} from 'lucide-react';
import {
  SimulationEntry,
  SimulationCatalogResponse,
  SimulationSubject,
  Artifact,
  fetchSimulationsCatalog,
  updateProjectSimulations,
  addCustomSimulationUrl,
  uploadCustomSimulationZip,
  deleteCustomSimulation,
  SimulationArtifactData,
  resolveSimulationUrl,
  resolveSimulationThumbnail,
} from '../api';
import { OmnixConfigLoader, OmnixLoader, OmnixOverlayLoader } from './ui/OmnixLoader';
import { getSimulationSubjectMeta } from '../lib/simulationMeta';

// ── Helpers ───────────────────────────────────────────────────────────────────
const SUBJECT_TABS = ['All', 'Physics', 'Chemistry', 'Biology', 'Earth Science', 'Mathematics'];

function SimThumbnailLg({ sim }: { sim: SimulationEntry }) {
  const [err, setErr] = useState(false);
  const thumbUrl = resolveSimulationThumbnail(sim);
  const meta = getSimulationSubjectMeta(sim.subject as string);
  const SubjectIcon = meta.Icon;
  if (!thumbUrl || err) {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center gap-1.5 ${meta.bgClass}`}
      >
        <SubjectIcon className={`w-8 h-8 ${meta.textClass}`} />
        <span className="text-xs font-mono text-content-muted capitalize">{sim.subject}</span>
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
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Add custom simulation state
  const [showAddForm, setShowAddForm] = useState(false);
  const [addMode, setAddMode] = useState<'zip' | 'url'>('zip');
  const [customTitle, setCustomTitle] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customThumbUrl, setCustomThumbUrl] = useState('');
  const [customSubject, setCustomSubject] = useState<SimulationSubject>('physics');
  const [customTopics, setCustomTopics] = useState('');
  const [customGrades, setCustomGrades] = useState('Grade 9, Grade 10, Grade 11, Grade 12');
  const [customSource, setCustomSource] = useState('community');
  const [customEntryPoint, setCustomEntryPoint] = useState('');
  const [customLicense, setCustomLicense] = useState('MIT');
  const [customFile, setCustomFile] = useState<File | null>(null);
  const [submittingCustom, setSubmittingCustom] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerDownOutsideRef = useRef(false);

  const refreshCatalog = useCallback(async () => {
    setLoadState('loading');
    try {
      const r = await fetchSimulationsCatalog();
      setCatalog(r);
      setLoadState('idle');
    } catch {
      setLoadState('error');
    }
  }, []);

  // Load catalog on open
  useEffect(() => {
    if (!isOpen) return;
    if (catalog) return;
    refreshCatalog();
  }, [isOpen, catalog, refreshCatalog]);

  // Sync native <dialog> top-layer modal state
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Auto-focus search
  useEffect(() => {
    if (isOpen && !showAddForm) {
      const id = setTimeout(() => searchRef.current?.focus(), 60);
      return () => clearTimeout(id);
    }
  }, [isOpen, showAddForm]);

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

  const resetAddForm = useCallback(() => {
    setCustomTitle('');
    setCustomUrl('');
    setCustomThumbUrl('');
    setCustomTopics('');
    setCustomEntryPoint('');
    setCustomFile(null);
    setCustomError(null);
  }, []);

  const handleSubmitCustom = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      setCustomError(null);
      const trimmedTitle = customTitle.trim();
      if (!trimmedTitle) {
        setCustomError('Please enter a simulation title.');
        return;
      }

      setSubmittingCustom(true);
      try {
        let created: SimulationEntry;
        if (addMode === 'zip') {
          if (!customFile) {
            setCustomError('Please select a .zip archive containing your HTML5 simulation.');
            setSubmittingCustom(false);
            return;
          }
          created = await uploadCustomSimulationZip({
            file: customFile,
            title: trimmedTitle,
            subject: customSubject,
            topics: customTopics,
            grade_levels: customGrades,
            source: customSource.trim() || 'community',
            entry_point: customEntryPoint.trim() || undefined,
            license: customLicense.trim() || 'MIT',
          });
        } else {
          const trimmedUrl = customUrl.trim();
          if (!/^https:\/\//i.test(trimmedUrl)) {
            setCustomError('External simulation URL must start with https://');
            setSubmittingCustom(false);
            return;
          }
          const topicsList = customTopics
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);
          const gradesList = customGrades
            .split(',')
            .map((g) => g.trim())
            .filter(Boolean);
          created = await addCustomSimulationUrl({
            title: trimmedTitle,
            url: trimmedUrl,
            subject: customSubject,
            topics: topicsList,
            grade_levels: gradesList,
            source: customSource.trim() || 'community',
            thumbnail_url: customThumbUrl.trim() || undefined,
            license: customLicense.trim() || 'Custom',
          });
        }

        const updatedCatalog = await fetchSimulationsCatalog();
        setCatalog(updatedCatalog);
        setLoadState('idle');
        setSubjectTab('All');
        setSourceFilter('All Sources');
        setQuery('');
        setPreviewSim(created);
        setPreviewLoad('loading');
        setShowAddForm(false);
        resetAddForm();
      } catch (err: any) {
        setCustomError(err?.message || 'Failed to add custom simulation');
      } finally {
        setSubmittingCustom(false);
      }
    },
    [
      addMode,
      customEntryPoint,
      customFile,
      customGrades,
      customLicense,
      customSource,
      customSubject,
      customThumbUrl,
      customTitle,
      customTopics,
      customUrl,
      resetAddForm,
    ],
  );

  const handleDeleteCustom = useCallback(
    async (sim: SimulationEntry) => {
      setDeletingId(sim.id);
      try {
        await deleteCustomSimulation(sim.id);
        if (previewSim?.id === sim.id) setPreviewSim(null);
        await refreshCatalog();
      } catch {
        // ignore delete failure silently
      } finally {
        setDeletingId(null);
      }
    },
    [previewSim, refreshCatalog],
  );

  const isOutsideDialog = (e: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="sim-library-title"
      onCancel={(e) => {
        e.preventDefault();
        if (showAddForm) setShowAddForm(false);
        else if (previewSim) setPreviewSim(null);
        else onClose();
      }}
      onPointerDown={(e) => {
        pointerDownOutsideRef.current = isOutsideDialog(e, e.currentTarget);
      }}
      onPointerUp={(e) => {
        if (pointerDownOutsideRef.current && isOutsideDialog(e, e.currentTarget)) {
          onClose();
        }
        pointerDownOutsideRef.current = false;
      }}
      className={`omnix-dialog open:flex flex-col p-0 w-full max-w-none sm:max-w-[94vw] xl:max-w-[1520px] h-[92dvh] sm:h-[88dvh] max-h-none mt-auto mb-0 sm:my-auto mx-auto bg-white dark:bg-surface text-content dark:text-[#F5F2EB] rounded-t-2xl sm:rounded-xl shadow-2xl overflow-hidden border border-border dark:border-border ${isDarkMode ? 'dark' : ''}`}
    >
      {isOpen && (
      <>
        {/* Header */}
        <div className="shrink-0 flex items-center gap-3 px-4 md:px-6 py-4 border-b border-border dark:border-border">
          <div className="w-9 h-9 rounded-xl bg-brand text-white flex items-center justify-center">
            <FlaskConical className="w-5 h-5" />
          </div>
          <div>
            <h2 id="sim-library-title" className="text-base font-bold text-content dark:text-[#F5F2EB]">
              Simulations Library
            </h2>
            <p className="text-xs text-slate-400">
              {catalog ? `${catalog.total} simulations across ${Math.max(0, availableSources.length - 1)} source${availableSources.length > 2 ? 's' : ''}` : 'Loading catalog…'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCustomError(null);
              setShowAddForm((v) => !v);
            }}
            className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand text-white text-xs font-semibold hover:bg-[#CC4200] transition-colors"
          >
            {showAddForm ? (
              <>
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Library
              </>
            ) : (
              <>
                <PlusCircle className="w-3.5 h-3.5" />
                Add Simulation
              </>
            )}
          </button>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {showAddForm ? (
          <div className="flex-1 overflow-y-auto p-4 md:p-6 bg-slate-50/50 dark:bg-surface-canvas">
            <form
              onSubmit={handleSubmitCustom}
              className="max-w-2xl mx-auto bg-white dark:bg-surface border border-border dark:border-border rounded-xl p-5 md:p-6 space-y-4 shadow-sm"
            >
              <div>
                <h3 className="text-base font-bold text-content dark:text-[#F5F2EB]">
                  Add Custom Simulation
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Upload a self-contained HTML5 simulation (.zip) for offline &amp; Moodle export, or link an external HTTPS simulation.
                </p>
              </div>

              {/* Mode toggle */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => { setAddMode('zip'); setCustomError(null); setCustomLicense('MIT'); }}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-semibold transition-colors ${
                    addMode === 'zip'
                      ? 'bg-white dark:bg-surface text-brand shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-brand'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload ZIP Bundle
                </button>
                <button
                  type="button"
                  onClick={() => { setAddMode('url'); setCustomError(null); setCustomLicense('Custom'); }}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-semibold transition-colors ${
                    addMode === 'url'
                      ? 'bg-white dark:bg-surface text-brand shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-brand'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  External HTTPS URL
                </button>
              </div>

              {customError && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{customError}</span>
                </div>
              )}

              {addMode === 'zip' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-content dark:text-[#F5F2EB] mb-1">
                      Simulation ZIP Archive (.zip) *
                    </label>
                    <label className="flex flex-col items-center justify-center gap-1.5 px-4 py-5 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-brand cursor-pointer bg-slate-50/70 dark:bg-surface-canvas transition-colors">
                      <Upload className="w-5 h-5 text-brand" />
                      <span className="text-xs font-medium text-content dark:text-[#F5F2EB]">
                        {customFile ? customFile.name : 'Click to choose a .zip file (must contain index.html or .html)'}
                      </span>
                      {customFile && (
                        <span className="text-xs text-slate-400">
                          {(customFile.size / 1024).toFixed(1)} KB
                        </span>
                      )}
                      <input
                        type="file"
                        accept=".zip,application/zip"
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0] ?? null;
                          setCustomFile(f);
                          if (f && !customTitle.trim()) {
                            setCustomTitle(f.name.replace(/\.zip$/i, '').replace(/[_-]+/g, ' '));
                          }
                        }}
                      />
                    </label>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-content dark:text-[#F5F2EB] mb-1">
                      Entry HTML File (optional — auto-detects index.html)
                    </label>
                    <input
                      type="text"
                      placeholder="index.html"
                      value={customEntryPoint}
                      onChange={(e) => setCustomEntryPoint(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-surface-canvas text-xs text-content dark:text-[#F5F2EB]"
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-content dark:text-[#F5F2EB] mb-1">
                      Simulation HTTPS URL *
                    </label>
                    <input
                      type="url"
                      required
                      placeholder="https://phet.colorado.edu/sims/html/pendulum-lab/latest/pendulum-lab_en.html"
                      value={customUrl}
                      onChange={(e) => setCustomUrl(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-surface-canvas text-xs text-content dark:text-[#F5F2EB]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-content dark:text-[#F5F2EB] mb-1">
                      Thumbnail HTTPS URL (optional)
                    </label>
                    <input
                      type="url"
                      placeholder="https://example.com/preview.png"
                      value={customThumbUrl}
                      onChange={(e) => setCustomThumbUrl(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-surface-canvas text-xs text-content dark:text-[#F5F2EB]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-content dark:text-[#F5F2EB] mb-1">
                    Title *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Double-Slit Wave Interference Lab"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-surface-canvas text-xs text-content dark:text-[#F5F2EB]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-content dark:text-[#F5F2EB] mb-1">
                    Subject *
                  </label>
                  <select
                    value={customSubject}
                    onChange={(e) => setCustomSubject(e.target.value as SimulationSubject)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-surface-canvas text-xs text-content dark:text-[#F5F2EB]"
                  >
                    <option value="physics">Physics</option>
                    <option value="chemistry">Chemistry</option>
                    <option value="biology">Biology</option>
                    <option value="earth">Earth Science</option>
                    <option value="mathematics">Mathematics</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-content dark:text-[#F5F2EB] mb-1">
                  Topics / Keywords (comma-separated, used for chapter matching)
                </label>
                <input
                  type="text"
                  placeholder="waves, interference, diffraction, wavelength, optics"
                  value={customTopics}
                  onChange={(e) => setCustomTopics(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-surface-canvas text-xs text-content dark:text-[#F5F2EB]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-content dark:text-[#F5F2EB] mb-1">
                    Grade Levels
                  </label>
                  <input
                    type="text"
                    value={customGrades}
                    onChange={(e) => setCustomGrades(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-surface-canvas text-xs text-content dark:text-[#F5F2EB]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-content dark:text-[#F5F2EB] mb-1">
                    Source Tag
                  </label>
                  <input
                    type="text"
                    value={customSource}
                    onChange={(e) => setCustomSource(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-surface-canvas text-xs text-content dark:text-[#F5F2EB]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-content dark:text-[#F5F2EB] mb-1">
                    License
                  </label>
                  <input
                    type="text"
                    value={customLicense}
                    onChange={(e) => setCustomLicense(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-surface-canvas text-xs text-content dark:text-[#F5F2EB]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border dark:border-border">
                <button
                  type="button"
                  onClick={() => { setShowAddForm(false); setCustomError(null); }}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingCustom}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-brand text-white text-xs font-semibold hover:bg-[#CC4200] disabled:opacity-60 transition-colors"
                >
                  {submittingCustom ? (
                    <>
                      <OmnixLoader size="sm" tone="current" />
                      Saving…
                    </>
                  ) : (
                    <>
                      <PlusCircle className="w-3.5 h-3.5" />
                      {addMode === 'zip' ? 'Upload & Add Simulation' : 'Add HTTPS Simulation'}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <>

        {/* Filters */}
        <div className="shrink-0 flex flex-col gap-2 px-4 md:px-6 py-3 border-b border-border dark:border-border bg-slate-50/60 dark:bg-black/10">
          {/* Search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              placeholder="Search simulations by title or topic…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-surface-canvas text-sm text-content dark:text-[#F5F2EB] placeholder-content-muted focus:outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand"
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
                      ? 'bg-brand text-white shadow-sm'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-brand/50'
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
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-brand/50 transition-colors whitespace-nowrap"
              >
                {sourceFilter}
                <ChevronDown className={`w-3 h-3 transition-transform ${sourceDropOpen ? 'rotate-180' : ''}`} />
              </button>
              {sourceDropOpen && (
                <div className="absolute right-0 top-full mt-1 z-10 bg-white dark:bg-surface border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg py-1 min-w-[140px]">
                  {availableSources.map((src) => (
                    <button
                      key={src}
                      onClick={() => { setSourceFilter(src); setSourceDropOpen(false); }}
                      className={`w-full text-left px-3 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors ${sourceFilter === src ? 'text-brand font-semibold' : 'text-slate-700 dark:text-slate-200'}`}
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
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Card grid (container-query driven so cards scale cleanly alongside preview split) */}
          <div
            className={`@container flex-1 overflow-y-auto p-4 md:p-5 ${
              previewSim ? 'hidden md:block md:w-[42%] lg:w-[40%] md:flex-none' : 'w-full'
            }`}
          >
            {loadState === 'loading' && (
              <div className="flex flex-col items-center justify-center h-52">
                <OmnixConfigLoader label="Loading simulations catalog…" />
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
                <div className="grid gap-3.5 grid-cols-1 @xs:grid-cols-2 @lg:grid-cols-3 @2xl:grid-cols-4">
                  {filtered.map((sim) => {
                    const isAttached = attachedIds.has(sim.id);
                    const isPreviewActive = previewSim?.id === sim.id;
                    return (
                      <div
                        key={sim.id}
                        className={`group rounded-xl border overflow-hidden flex flex-col cursor-pointer transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                          isPreviewActive
                            ? 'border-brand shadow-md'
                            : 'border-slate-200 dark:border-slate-700 hover:border-brand/60'
                        } bg-white dark:bg-surface-canvas`}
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
                          <p className="text-xs font-semibold text-content dark:text-[#F5F2EB] leading-tight line-clamp-2">
                            {sim.title}
                          </p>
                          <div className="flex flex-wrap gap-1">
                            <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium capitalize ${getSimulationSubjectMeta(sim.subject as string).pillClass}`}>
                              {sim.subject}
                            </span>
                            <span className="text-xs px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 font-mono">
                              {sim.license}
                            </span>
                            {sim.is_custom && (
                              <span className="text-xs px-1.5 py-0.5 rounded-full bg-brand/10 text-brand font-medium">
                                Custom
                              </span>
                            )}
                          </div>
                          <div className="mt-auto flex gap-1.5 pt-1">
                            {sim.is_custom && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteCustom(sim);
                                }}
                                disabled={deletingId === sim.id}
                                title="Delete custom simulation"
                                aria-label={`Delete ${sim.title}`}
                                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-500 hover:border-red-300 transition-colors"
                              >
                                {deletingId === sim.id ? (
                                  <OmnixLoader size="xs" />
                                ) : (
                                  <Trash2 className="w-3 h-3" />
                                )}
                              </button>
                            )}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewSim(sim);
                                setPreviewLoad('loading');
                              }}
                              className="flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-500 hover:border-brand/60 hover:text-brand transition-colors"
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
                              className={`flex-1 flex items-center justify-center gap-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                                isAttached
                                  ? 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-700'
                                  : 'bg-brand text-white hover:bg-[#E04E00]'
                              }`}
                            >
                              {attaching === sim.id ? (
                                <OmnixLoader size="xs" tone="current" />
                              ) : isAttached ? (
                                <>
                                  <span>Open</span>
                                  <ArrowRight className="w-3 h-3" />
                                </>
                              ) : artifact ? (
                                <>
                                  <PlusCircle className="w-3 h-3" />
                                  <span>Attach</span>
                                </>
                              ) : (
                                <>
                                  <span>Open</span>
                                  <ArrowRight className="w-3 h-3" />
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

          {/* Inline preview pane (desktop split, wider stage for embedded simulation UI) */}
          {previewSim && (
            <div className="omnix-sidechat-enter w-full md:w-[58%] lg:w-[60%] border-l border-border dark:border-border flex flex-col bg-surface-subtle dark:bg-surface-canvas">
              {/* Preview header */}
              <div className="shrink-0 flex items-center gap-2 px-4 py-2.5 border-b border-border dark:border-border bg-white dark:bg-surface">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-content dark:text-[#F5F2EB] truncate">{previewSim.title}</p>
                  <p className="text-xs text-slate-400 capitalize">{previewSim.source} · {previewSim.license}</p>
                </div>
                <a
                  href={resolveSimulationUrl(previewSim, { embed: false })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-brand transition-colors"
                  aria-label="Open in new tab"
                  title="Open in new tab"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewSim(null)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 transition-colors"
                  aria-label="Close preview"
                  title="Close preview"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Rounded stage frame for seamless PhET/external embed */}
              <div className="relative flex-1 m-2 rounded-xl overflow-hidden border border-border dark:border-border bg-surface-canvas dark:bg-[#0B0F19]">
                <OmnixOverlayLoader
                  show={previewLoad === 'loading'}
                  mode="inline"
                  text="Loading simulation preview…"
                  extraInfo={previewSim.title}
                />
                <iframe
                  key={previewSim.id}
                  src={resolveSimulationUrl(previewSim, { embed: true })}
                  title={previewSim.title}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                  allow="fullscreen"
                  className="w-full h-full border-0 block"
                  onLoad={() => setPreviewLoad('ready')}
                  onError={() => setPreviewLoad('error')}
                />
              </div>

              {/* Preview footer */}
              <div className="shrink-0 flex items-center flex-wrap gap-2 px-4 py-2.5 border-t border-border dark:border-border bg-white dark:bg-surface">
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize ${getSimulationSubjectMeta(previewSim.subject as string).pillClass}`}>
                  {previewSim.subject}
                </span>
                {previewSim.has_teacher_guide && (
                  <span className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                    <BookOpen className="w-3 h-3" />
                    Teacher Guide
                  </span>
                )}
                {previewSim.topics.slice(0, 3).map((t) => (
                  <span key={t} className="text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                    {t}
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => handleAttach(previewSim)}
                  disabled={attaching === previewSim.id}
                  className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand text-white text-xs font-semibold hover:bg-brand-hover transition-colors"
                >
                  {attaching === previewSim.id ? (
                    <OmnixLoader size="xs" tone="current" />
                  ) : attachedIds.has(previewSim.id) || !artifact ? (
                    <>
                      <span>Open in Studio</span>
                      <ArrowRight className="w-3 h-3" />
                    </>
                  ) : (
                    <>
                      <PlusCircle className="w-3 h-3" />
                      <span>Attach to Chapter</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
        </>
        )}
      </>
      )}
    </dialog>
  );
};

export default SimulationsLibraryModal;
