import React from 'react';
import {
  Presentation,
  Video,
  FileQuestion,
  Network,
  FlaskConical,
  Sparkles,
  Library,
  ShieldCheck,
  Cpu,
  FileText,
  ExternalLink,
} from 'lucide-react';
import { Artifact, ProjectManifest } from '../../api';
import { SimulationsLibraryModal } from '../SimulationsLibraryModal';
import { NavView, CapabilityType } from './dashboardRouting';

export interface ToolsCatalogViewProps {
  isDarkMode: boolean;
  setActiveView: (view: NavView) => void;
  setSelectedCapability: (cap: CapabilityType) => void;
  setPromptText: (text: string) => void;
  showSimLibrary: boolean;
  setShowSimLibrary: (open: boolean) => void;
  simArtifact: Artifact | undefined;
  setSimArtifact: (art: Artifact | undefined) => void;
  setSimInitialId: (id: string | undefined) => void;
  simCatalogTotal?: number;
  selectedProject: ProjectManifest | null;
  registeredTools: any[];
}

export const ToolsCatalogView: React.FC<ToolsCatalogViewProps> = ({
  isDarkMode,
  setActiveView,
  setSelectedCapability,
  setPromptText,
  showSimLibrary,
  setShowSimLibrary,
  simArtifact,
  setSimArtifact,
  setSimInitialId,
  simCatalogTotal,
  selectedProject,
  registeredTools,
}) => {
  void Sparkles; void ShieldCheck; void Cpu; void setPromptText;
    const coreTools = [
      {
        id: 'slides',
        title: 'Slide Deck Generator',
        badge: 'F5 · python-pptx',
        icon: Presentation,
        description:
          'Transform textbook sections into academic 16:9 presentation decks with speaker notes, visual diagrams, and strict passage grounding citations.',
        capability: 'slides' as CapabilityType,
        features: ['6-Slide Academic Layout', 'Speaker Notes', 'Passage Grounding [Pxx-Sxx]'],
      },
      {
        id: 'video',
        title: 'STEM Explainer Video',
        badge: 'F7 · Manim + Kokoro',
        icon: Video,
        description:
          'Deterministic audio-synchronized 2D mathematical animations using the STEM scene template registry and zero-PyTorch CPU Kokoro-ONNX voiceover.',
        capability: 'video' as CapabilityType,
        features: ['STEM Scene Registry', 'Kokoro-ONNX CPU TTS', 'Audio-First Sync'],
      },
      {
        id: 'quizzes',
        title: 'Interactive Quizzes & Flashcards',
        badge: 'F8 · Pure-Python H5P',
        icon: FileQuestion,
        description:
          'Generate self-contained, offline-playable HTML5 classroom quizzes, formative checks, and flashcards directly grounded in textbook passages.',
        capability: 'quizzes' as CapabilityType,
        features: ['Multiple Choice', 'True/False', 'Flashcards', 'Offline HTML5 Player'],
      },
      {
        id: 'diagrams',
        title: 'Mermaid & Markmap Diagrams',
        badge: 'F6 · Syntax Generator',
        icon: Network,
        description:
          'Extract pedagogical concept maps, sequential process flows, and hierarchical taxonomies rendered deterministically via web diagram standards.',
        capability: 'diagrams' as CapabilityType,
        features: ['Concept Flowcharts', 'Hierarchical Mindmaps', 'SVG Export'],
      },
      {
        id: 'ingestion',
        title: 'Document Ingestion & Grounding',
        badge: 'F1 · pypdf & docx',
        icon: FileText,
        description:
          'Deterministic text chunking and passage indexing producing passages.json with zero vector-database overhead and instantaneous lookups.',
        capability: 'all' as CapabilityType,
        features: ['PDF/DOCX Extraction', 'Zero Vector-DB Overhead', 'Deterministic IDs'],
      },
    ];

    return (
      <div className="max-w-7xl 2xl:max-w-[1600px] w-full mx-auto px-6 lg:px-10 py-8 sm:py-12 space-y-8 flex-1">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Capability <span className="text-brand">Tools</span> Catalog
            </h2>
            {registeredTools.length > 0 && (
              <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-brand/10 text-brand border border-brand/20">
                {registeredTools.length} Dynamic Engines Online
              </span>
            )}
          </div>
          <p className={`text-xs sm:text-sm mt-1 max-w-xl ${isDarkMode ? 'text-content-muted' : 'text-content-muted'}`}>
            Deterministic pedagogical engines for transforming textbook chapters into interactive classroom packages.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {coreTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <div
                key={tool.id}
                className={`p-5 rounded-xl border transition-colors flex flex-col justify-between ${isDarkMode
                  ? 'bg-surface/70 border-border hover:border-brand/50'
                  : 'bg-white/80 border-border hover:border-brand/50 shadow-sm'
                  }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="w-9 h-9 rounded-xl bg-brand/10 text-brand flex items-center justify-center font-bold">
                      <Icon className="w-5 h-5" />
                    </div>
                    <span
                      className={`text-xs font-mono px-2 py-0.5 rounded-full border ${isDarkMode
                        ? 'bg-surface-canvas border-border text-content-muted'
                        : 'bg-surface-canvas border-border text-content-muted'
                        }`}
                    >
                      {tool.badge}
                    </span>
                  </div>
                  <div>
                    <h3 className="font-bold text-sm tracking-tight">{tool.title}</h3>
                    <p className={`text-xs mt-1.5 leading-relaxed ${isDarkMode ? 'text-content-muted' : 'text-content-muted'}`}>
                      {tool.description}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {tool.features.map((f, i) => (
                      <span
                        key={i}
                        className={`text-xs px-2 py-0.5 rounded-md ${isDarkMode ? 'bg-surface-canvas text-content-muted' : 'bg-slate-100 text-slate-600'
                          }`}
                      >
                        ✓ {f}
                      </span>
                    ))}
                  </div>
                </div>

                <div
                  className="pt-5 mt-4 border-t flex items-center justify-between"
                  style={{ borderColor: isDarkMode ? '#32302C' : '#E8E2D8' }}
                >
                  <span className="text-xs text-slate-400 font-mono">Status: Ready</span>
                  <button
                    onClick={() => {
                      setSelectedCapability(tool.capability);
                      setActiveView('home');
                    }}
                    className="text-xs px-3 py-1.5 rounded-lg bg-brand hover:bg-brand-hover text-white font-medium flex items-center gap-1 transition-transform active:scale-95"
                  >
                    <span>Use in Prompt</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Browse Simulations CTA */}
        <div className={`flex items-center justify-between p-5 rounded-xl border mt-4 ${isDarkMode ? 'bg-surface border-border' : 'bg-white border-slate-200 shadow-sm'}`}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand/10 flex items-center justify-center">
              <FlaskConical className="w-5 h-5 text-brand" />
            </div>
            <div>
              <p className="text-sm font-bold">Interactive STEM Simulations</p>
              <p className="text-xs text-slate-500">
                {simCatalogTotal
                  ? `${simCatalogTotal} interactive science & math simulations · MIT licensed`
                  : 'Interactive science & math simulations · MIT licensed'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowSimLibrary(true)}
            className="text-xs px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Library className="w-3.5 h-3.5" />
            Browse Library
          </button>
        </div>

        <SimulationsLibraryModal
          isOpen={showSimLibrary}
          onClose={() => setShowSimLibrary(false)}
          artifact={simArtifact}
          projectId={selectedProject?.project_id}
          isDarkMode={isDarkMode}
          onOpenInStudio={(sim, updated) => {
            if (updated) setSimArtifact(updated);
            setSimInitialId(sim.id);
            setShowSimLibrary(false);
            setActiveView('simulations');
          }}
          onArtifactUpdated={(updated) => setSimArtifact(updated)}
        />
      </div>
    );
};
