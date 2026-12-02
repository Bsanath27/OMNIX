import React, { useState, useEffect, useMemo } from 'react';
import {
  Artifact,
  ProjectManifest,
  updateProjectSlides,
  exportProjectPptx,
  suggestSlideEdits,
  SuggestEditsResponse,
  refineSingleCard,
  generateSlideScript,
  compileSlideFromOutline,
  generateAIImage,
} from '../api';
// @ts-ignore
import { templateV2UiToHtml, templateV2UiToHtmlFragment } from '../lib/presenton_renderer.mjs';
import { hydrateTemplateLayout } from '../lib/templateHydration';
import { loadTemplateFonts, useThemeFonts } from '../lib/fontLoader';
import {
  Maximize2,
  Download,
  ChevronLeft,
  ChevronRight,
  Plus,
  Play,
  Sparkles,
  Lightbulb,
  MessageSquare,
  ShieldCheck,
  Check,
  Loader2,
  RotateCcw,
  RotateCw,
  Save,
  Trash2,
  Copy,
  ArrowLeft,
  Columns,
  LayoutGrid,
  FileText,
  SlidersHorizontal,
  ChevronDown as ChevronDownIcon,
  ChevronUp,
  PanelLeftClose,
  PanelLeftOpen,
  TrendingUp,
  Clock,
  ArrowRight,
  Repeat,
  Image as ImageIcon,
  BarChart3,
  RefreshCw,
  GitCompare,
  ArrowUpRight,
  Triangle,
  Quote,
  Mic,
  GripVertical,
  X,
} from 'lucide-react';
import { RightEditPanel, ActiveRightPanel } from './RightEditPanel';
import { RightPanelRenderer } from './RightPanelRenderer';
import { SlideElementFloatingToolbar } from './SlideElementFloatingToolbar';
import { SlideTemplateLibraryModal } from './SlideTemplateLibraryModal';
import { ChartStudioPanel, MediaAssetPickerDrawer, SpeakerNotesDrawer, AIImageStudioModal } from './panels';
import { themes } from '../lib/presentonThemes';
import { ensureTailwindBrowserScript } from '../lib/tailwind-browser';

interface SlideStudioViewProps {
  project: ProjectManifest | null;
  artifact: Artifact | null;
  passages?: Record<string, string>;
  isDarkMode?: boolean;
  onBack: () => void;
  onArtifactUpdated?: (art: Artifact) => void;
}

import {
  cleanSlideHtml,
  buildDynamicSlidesFromProject,
  THEME_ALIAS_MAP,
  resolvePresentonTheme,
  PRESENTON_STUDIO_THEMES,
  SlideThemeTokens,
  resolveSlideVisual,
} from './slides/slideStudioHelpers';
import { SlideArchetypeRenderer } from './slides/SlideArchetypeRenderer';
import { SlidePresenterModal } from './slides/SlidePresenterModal';

export {
  THEME_ALIAS_MAP,
  resolvePresentonTheme,
  PRESENTON_STUDIO_THEMES,
  resolveSlideVisual,
};
export type { SlideThemeTokens };


export const SlideStudioView: React.FC<SlideStudioViewProps> = ({
  project,
  artifact: initialArtifact,
  passages: _passages = {},
  isDarkMode: initialDarkMode = true,
  onBack,
  onArtifactUpdated,
}) => {
  const [isDarkMode] = useState(initialDarkMode);
  // Resolve active theme from artifact source data or URL param with graceful fallback
  const [activeThemeKey, setActiveThemeKey] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('theme') || initialArtifact?.source_data?.theme || 'verdant';
  });
  const [isLayoutMenuOpen, setIsLayoutMenuOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('menu') === 'layout';
    }
    return false;
  });
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search);
      if (p.get('sidebar') === '0' || p.get('sidebar') === 'false') return false;
    }
    return true;
  });
  const [activeToolPanel, setActiveToolPanel] = useState<ActiveRightPanel>(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('tool');
      if (p && ['text', 'elements', 'charts', 'diagrams', 'theme', 'copilot', 'templates', 'media', 'notes'].includes(p)) {
        return p as ActiveRightPanel;
      }
    }
    return null;
  });
  const [presentationTitle, setPresentationTitle] = useState<string>(() => {
    return initialArtifact?.source_data?.title || project?.outline?.title || project?.name || 'Presentation';
  });
  const [currentSlideIndex, setCurrentSlideIndex] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const s = parseInt(params.get('slide') || '0', 10);
    return isNaN(s) ? 0 : Math.max(0, s);
  });
  const [selectedCardIndex, setSelectedCardIndex] = useState<number | null>(null);

  useEffect(() => {
    setSelectedCardIndex(null);
  }, [currentSlideIndex]);

  useEffect(() => {
    ensureTailwindBrowserScript();
  }, []);
  const [isNotesOpen, setIsNotesOpen] = useState(false);
  const [isMediaPickerOpen, setIsMediaPickerOpen] = useState(false);
  const [isAIStudioOpen, setIsAIStudioOpen] = useState(false);
  const [isSpeakerNotesDrawerOpen, setIsSpeakerNotesDrawerOpen] = useState(false);
  const [isChartStudioOpen, setIsChartStudioOpen] = useState(false);
  const [isPromptInspectorOpen, setIsPromptInspectorOpen] = useState(false);
  const [isRegeneratingImage, setIsRegeneratingImage] = useState(false);

  // Slides data
  const [currentArtifact, setCurrentArtifact] = useState<Artifact | null>(initialArtifact);
  const [editableSlides, setEditableSlides] = useState<any[]>(() => {
    if (initialArtifact?.source_data?.slides?.length) {
      return JSON.parse(JSON.stringify(initialArtifact.source_data.slides));
    }
    return buildDynamicSlidesFromProject(project, _passages);
  });

  // State for AI Refinements & Editing
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState<SuggestEditsResponse | null>(null);
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [isProjectorMode, setIsProjectorMode] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(85);
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);

  // Dual-Engine Slide Rendering State (Bespoke 1280x720 Direct HTML vs Structured Cards)
  const [slideViewMode, setSlideViewMode] = useState<'bespoke' | 'cards'>('cards');
  const [isRegeneratingSlide, setIsRegeneratingSlide] = useState(false);
  const canvasCardRef = React.useRef<HTMLDivElement>(null);
  const [canvasCardWidth, setCanvasCardWidth] = useState<number>(960);

  useEffect(() => {
    if (!canvasCardRef.current) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width) {
          setCanvasCardWidth(entry.contentRect.width);
        }
      }
    });
    ro.observe(canvasCardRef.current);
    return () => ro.disconnect();
  }, []);

  const canvasScale = Math.min(1, Math.max(0.2, (canvasCardWidth || 960) / 1280));

  // Free-form Drag and Drop positioning state
  const [draggingCardIndex, setDraggingCardIndex] = useState<number | null>(null);
  const [cardOffsets, setCardOffsets] = useState<Record<string, { x: number; y: number }>>({});

  const handleStartCardDrag = (cIdx: number, e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setDraggingCardIndex(cIdx);
    const key = `${currentSlideIndex}_${cIdx}`;
    const initialOffset = cardOffsets[key] || { x: 0, y: 0 };
    const startX = e.clientX;
    const startY = e.clientY;

    const onPointerMove = (moveEvt: PointerEvent) => {
      const dx = moveEvt.clientX - startX;
      const dy = moveEvt.clientY - startY;
      setCardOffsets((prev) => ({
        ...prev,
        [key]: {
          x: Math.round(initialOffset.x + dx),
          y: Math.round(initialOffset.y + dy),
        },
      }));
    };

    const onPointerUp = () => {
      setDraggingCardIndex(null);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const handleResetCardOffsets = () => {
    setCardOffsets((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((k) => {
        if (k.startsWith(`${currentSlideIndex}_`)) {
          delete next[k];
        }
      });
      return next;
    });
  };

  const hasCurrentSlideOffsets = Object.keys(cardOffsets).some(
    (k) => k.startsWith(`${currentSlideIndex}_`) && (cardOffsets[k].x !== 0 || cardOffsets[k].y !== 0)
  );

  const getCardDragProps = (cIdx: number) => {
    const key = `${currentSlideIndex}_${cIdx}`;
    const offset = cardOffsets[key] || { x: 0, y: 0 };
    const isDragging = draggingCardIndex === cIdx;
    return {
      style: {
        transform: `translate(${offset.x}px, ${offset.y}px)`,
        zIndex: isDragging ? 50 : selectedCardIndex === cIdx ? 25 : 1,
        transition: isDragging ? 'none' : 'transform 0.15s ease-out, box-shadow 0.15s ease-out',
      },
      isMoved: offset.x !== 0 || offset.y !== 0,
      dragHandle: (
        <div
          onPointerDown={(e) => handleStartCardDrag(cIdx, e)}
          className="cursor-grab active:cursor-grabbing p-1 rounded hover:bg-black/15 dark:hover:bg-white/15 text-slate-400 hover:text-brand transition-colors"
          title="Drag to freely reposition on canvas"
        >
          <GripVertical className="w-3.5 h-3.5" />
        </div>
      ),
    };
  };

  useEffect(() => {
    if (initialArtifact?.source_data?.slides?.length) {
      setCurrentArtifact(initialArtifact);
      setEditableSlides(JSON.parse(JSON.stringify(initialArtifact.source_data.slides)));
      if (initialArtifact.source_data.theme) {
        setActiveThemeKey(initialArtifact.source_data.theme);
      }
    } else if (project) {
      setEditableSlides(buildDynamicSlidesFromProject(project, _passages));
    }
  }, [initialArtifact, project]);

  const rawTheme = resolvePresentonTheme(activeThemeKey);
  useThemeFonts(rawTheme, activeThemeKey);

  const themeTokens = useMemo(() => {
    const isDark = rawTheme.mode === 'dark';
    const colors = rawTheme.colors;

    return {
      raw: rawTheme,
      name: rawTheme.name,
      canvasBg: rawTheme.background?.override || colors.background,
      canvasBorder: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
      accentColor: colors.accent || colors.primary,
      primaryColor: colors.primary,
      titleColor: colors.heading || colors.text,
      subtitleColor: isDark ? '#94A3B8' : '#64748B',
      badgeBg: colors.smartLayout ? `${colors.smartLayout}20` : (colors.accent ? `${colors.accent}1a` : 'rgba(255,92,0,0.12)'),
      badgeText: colors.accent || colors.primary,
      cardBg: colors.cardBackground || colors.background,
      cardBorder: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
      cardTitleColor: colors.heading || colors.text,
      cardBodyColor: colors.text || (isDark ? '#E2E8F0' : '#334155'),
      headingFont: rawTheme.fonts.heading || 'system-ui, sans-serif',
      bodyFont: rawTheme.fonts.body || 'system-ui, sans-serif',
      slideRadius: rawTheme.borderRadius?.slide || '1.25rem',
      cardRadius: rawTheme.borderRadius?.card || '1rem',
      slideShadow: rawTheme.shadows?.slide || '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
      cardShadow: rawTheme.shadows?.card || '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
      smartLayout: colors.smartLayout,
      isDark,
    };
  }, [activeThemeKey, rawTheme]);

  const activeTheme = themeTokens;

  const activeSlide = editableSlides[currentSlideIndex] || editableSlides[0];

  // Slide modification handlers
  // Switch slide layout archetype on the fly (Presenton style)
  const handleSwitchLayout = (newArchetype: string) => {
    setEditableSlides((prev) => {
      const updated = [...prev];
      const target = { ...updated[currentSlideIndex] };
      target.archetype = newArchetype;
      const bullets = target.bullets || [];

      if (newArchetype === 'hero_visual_split') {
        if (!target.cards || target.cards.length < 2) {
          target.cards = [
            { badge: 'Core Mechanism', title: 'Primary Principle', body: bullets[0] || 'Foundational conceptual process explained with scientific clarity.' },
            { badge: 'Observable Proof', title: 'Empirical Application', body: bullets[1] || 'Experimental observation confirming the theoretical framework.' },
          ];
        }
        if (!target.image_query) {
          target.image_query = `${target.title} scientific 3d illustration`;
        }
      } else if (newArchetype === 'chart_data') {
        target.cards = [
          {
            badge: 'Empirical Data',
            title: 'Quantitative Measurements',
            body: bullets[0] || 'Empirical comparison observed under controlled curriculum parameters.',
            isChart: true,
            chartData: [
              { label: 'Wavelength 450nm (Blue)', value: 92 },
              { label: 'Wavelength 550nm (Green)', value: 18 },
              { label: 'Wavelength 680nm (Red)', value: 85 },
              { label: 'Dark Respiration Baseline', value: 24 },
            ]
          }
        ];
        target.chart_data = [
          { label: 'Wavelength 450nm (Blue)', value: 92 },
          { label: 'Wavelength 550nm (Green)', value: 18 },
          { label: 'Wavelength 680nm (Red)', value: 85 },
          { label: 'Dark Respiration Baseline', value: 24 },
        ];
      } else if (newArchetype === 'timeline') {
        target.cards = [
          { badge: 'Phase 01', stat: 'Week 1', title: 'Initiation & Hypothesis', body: bullets[0] || 'Establish baseline parameters and research assumptions.' },
          { badge: 'Phase 02', stat: 'Week 3', title: 'Empirical Testing', body: bullets[1] || 'Run controlled trials and document observation variances.' },
          { badge: 'Phase 03', stat: 'Week 6', title: 'Synthesis & Proof', body: bullets[2] || 'Evaluate statistical significance and confirm thesis.' },
        ];
      } else if (newArchetype === 'sequence_steps') {
        target.cards = [
          { badge: 'Step 01', title: 'Problem Discovery', body: bullets[0] || 'Isolate the core physical variable and establish boundary conditions.' },
          { badge: 'Step 02', title: 'Mechanistic Execution', body: bullets[1] || 'Apply the primary governing law and compute deterministic values.' },
          { badge: 'Step 03', title: 'Mastery Verification', body: bullets[2] || 'Confirm equilibrium and cross-validate against textbook standards.' },
        ];
      } else if (newArchetype === 'stat_callout') {
        target.cards = [
          { badge: 'Key Metric', stat: '94.8%', title: 'Curriculum Mastery', body: bullets[0] || 'Empirical comprehension gain measured across structured textbook modules.' },
          { badge: 'Velocity', stat: '3.2x', title: 'Synthesis Speed', body: bullets[1] || 'Faster retention rate achieved through multi-card bento decomposition.' },
        ];
      } else if (newArchetype === 'process_cycle') {
        target.cards = [
          { badge: 'Node 01', title: 'Intake & Perception', body: bullets[0] || 'Absorption of initial textbook postulates and definitions.' },
          { badge: 'Node 02', title: 'Relational Synthesis', body: bullets[1] || 'Mapping components into interconnected functional structures.' },
          { badge: 'Node 03', title: 'Feedback Loop', body: bullets[2] || 'Formative checkpoint verifying zero conceptual hallucination.' },
          { badge: 'Node 04', title: 'Equilibrium', body: bullets[3] || 'Continuous iterative refinement ensuring sustained mastery.' },
        ];
      } else if (newArchetype === 'split_comparison' && (!target.cards || target.cards.length < 2)) {
        target.cards = [
          { badge: 'Condition A', title: 'Baseline Paradigm', body: bullets[0] || 'Fragmented instruction with manual lesson assembly.' },
          { badge: 'Condition B', title: 'Grounded Intelligence', body: bullets[1] || 'Deterministic textbook alignment with instant smart layouts.' },
        ];
      } else if (newArchetype === 'card_grid_3' && (!target.cards || target.cards.length < 3)) {
        target.cards = [
          { badge: 'Part 1', title: 'Core Principle', body: bullets[0] || 'Primary foundational mechanism.' },
          { badge: 'Part 2', title: 'Observation', body: bullets[1] || 'Experimental evidence and proof.' },
          { badge: 'Part 3', title: 'Application', body: bullets[2] || 'Classroom exercise and derivation.' },
        ];
      } else if (newArchetype === 'before_after') {
        target.cards = [
          {
            badge: 'BEFORE / TRADITIONAL',
            title: 'Fragmented Classroom Assembly',
            body: bullets[0] || 'Manual lesson preparation with fragmented textbook chapters and disconnected assessment targets.',
            points: ['High teacher cognitive fatigue', 'Frequent conceptual omissions', 'Disconnected question pools']
          },
          {
            badge: 'AFTER / TRANSFORMED',
            title: 'Grounded Intelligence & Sync',
            body: bullets[1] || 'Deterministic textbook grounding compiles 16:9 presentation slides with verified citations in seconds.',
            points: ['Zero-hallucination textbook citations', 'Instant 105+ Presenton smart layouts', 'Live teacher delivery co-pilot']
          }
        ];
      } else if (newArchetype === 'pros_cons') {
        target.cards = [
          {
            badge: 'PROS & ADVANTAGES',
            title: 'Pedagogical Strengths',
            body: bullets[0] || 'Structured visual decomposition significantly improves learner comprehension.',
            points: ['Accelerated concept comprehension', 'Empirical scientific proof', 'Consistent state exam alignment']
          },
          {
            badge: 'CONS & BOUNDARIES',
            title: 'Boundary Constraints',
            body: bullets[1] || 'Requires foundational grasp of preliminary mathematical and scientific axioms.',
            points: ['Prerequisite knowledge dependency', 'Higher initial cognitive load', 'Demands guided teacher walkthrough']
          }
        ];
      } else if (newArchetype === 'pyramid_hierarchy') {
        target.cards = [
          { badge: 'TIER 03 • PEAK MASTERY', title: 'System Synthesis & Autonomous Application', body: bullets[2] || 'Transfer knowledge to solve novel unseen examination scenarios.' },
          { badge: 'TIER 02 • CORE MECHANICS', title: 'Mathematical Laws & Empirical Relationships', body: bullets[1] || 'Governing relationships and quantitative calculations.' },
          { badge: 'TIER 01 • FOUNDATIONAL DEFINITIONS', title: 'Core Nomenclature, Axioms, and Observable Postulates', body: bullets[0] || 'Core definitions, units, and observable baseline concepts.' }
        ];
      } else if (newArchetype === 'staircase_progression') {
        target.cards = [
          { badge: '01 Foundation', title: 'Conceptual Priming', body: bullets[0] || 'Establish key vocabulary and fundamental physical units.' },
          { badge: '02 Application', title: 'Mechanistic Derivation', body: bullets[1] || 'Apply empirical formulas to derive observable values.' },
          { badge: '03 Peak Mastery', title: 'Autonomous Synthesis', body: bullets[2] || 'Cross-disciplinary connection to advanced state curriculum.' }
        ];
      } else if (newArchetype === 'snake_roadmap') {
        target.cards = [
          { badge: 'Phase 01', title: 'Problem Framing', body: bullets[0] || 'Isolate variables and articulate central inquiry.' },
          { badge: 'Phase 02', title: 'Laboratory Trials', body: bullets[1] || 'Conduct controlled empirical observations.' },
          { badge: 'Phase 03', title: 'Data Modelling', body: bullets[2] || 'Analyze variances and calibrate predictive curves.' },
          { badge: 'Phase 04', title: 'Curriculum Proof', body: bullets[3] || 'Publish validated findings aligned with grade benchmarks.' }
        ];
      } else if (newArchetype === 'circular_hub') {
        target.cards = [
          { badge: 'Satellite A', title: 'Direct Observation', body: bullets[0] || 'Empirical evidence captured in textbook labs.' },
          { badge: 'Satellite B', title: 'Governing Formula', body: bullets[1] || 'Mathematical equation linking input variables.' },
          { badge: 'Satellite C', title: 'Physical Constraints', body: bullets[2] || 'Conservation laws and boundary limits.' },
          { badge: 'Satellite D', title: 'Practical Application', body: bullets[3] || 'Everyday technology utilizing this principle.' }
        ];
      } else if (newArchetype === 'editorial_quote') {
        target.cards = [
          { badge: 'Core Maxim', title: bullets[0] || 'Scientific inquiry begins with direct observation, but only achieves permanence when unified under universal physical law.', body: 'Foundational curriculum thesis on scientific inquiry.' }
        ];
      } else if (newArchetype === 'bento_4') {
        target.cards = [
          { badge: 'Part 01', title: 'Primary Axiom', body: bullets[0] || 'Foundational premise of the governing theory.' },
          { badge: 'Part 02', title: 'System Variable', body: bullets[1] || 'Key observable physical parameter.' },
          { badge: 'Part 03', title: 'Empirical Law', body: bullets[2] || 'Mathematical relationship describing the reaction.' },
          { badge: 'Part 04', title: 'Real Application', body: bullets[3] || 'Practical manifestation in engineering and life.' }
        ];
      } else if (newArchetype === 'stats_grid') {
        target.cards = [
          { badge: 'Retention', stat: '94.8%', title: 'Comprehension Gain', body: 'Measurable mastery over traditional textbook delivery.' },
          { badge: 'Speed', stat: '3.2x', title: 'Learning Velocity', body: 'Accelerated pedagogical assimilation with smart layouts.' },
          { badge: 'Accuracy', stat: '100%', title: 'Grounding Sync', body: 'Deterministic verification against textbook source passages.' }
        ];
      } else if (newArchetype === 'image_hero_full') {
        if (!target.image_query) target.image_query = `${target.title} scientific 3d visualization`;
        target.cards = [
          { badge: 'Visual Feature Insight', title: target.title, body: bullets[0] || 'A comprehensive macroscopic visual exploration of the core physical phenomenon.' }
        ];
      } else if (newArchetype === 'bullet_list' && (!target.cards || target.cards.length < 3)) {
        target.cards = [
          { badge: 'Point 01', title: 'Fundamental Postulate', body: bullets[0] || 'Governing principle established by physical laws.' },
          { badge: 'Point 02', title: 'Operational Constraint', body: bullets[1] || 'Boundary conditions determining practical limits.' },
          { badge: 'Point 03', title: 'Pedagogical Takeaway', body: bullets[2] || 'Critical concept for high-retention examinations.' },
        ];
      }

      updated[currentSlideIndex] = target;
      return updated;
    });
    setIsLayoutMenuOpen(false);
  };

  // Apply a template (either from 16 Design Packs or smart archetype)
  const handleApplyTemplate = (layoutIdOrArchetype: string, packId?: string, layoutObject?: any) => {
    if (layoutObject && packId) {
      try {
        loadTemplateFonts(packId);
        const hydrated = hydrateTemplateLayout(layoutObject, activeSlide);
        let html = templateV2UiToHtmlFragment(hydrated, { width: 1280, height: 720 }) || templateV2UiToHtml(hydrated, { width: 1280, height: 720 });
        if (html) {
          html = html.replace(/http:\/\/127\.0\.0\.1:5001\/static\//g, `/templates/${packId}/static/`);
          html = html.replace(/\/templates\/[a-zA-Z0-9_-]+\/templates\/[a-zA-Z0-9_-]+\/static\//g, `/templates/${packId}/static/`);
          html = html.replace(/(?<!\/templates\/[a-zA-Z0-9_-]+)\/static\//g, `/templates/${packId}/static/`);
          setEditableSlides((prev) => {
            const updated = [...prev];
            updated[currentSlideIndex] = {
              ...updated[currentSlideIndex],
              template_layout_id: layoutIdOrArchetype,
              html_content: html,
            };
            return updated;
          });
          setSlideViewMode('bespoke');
          setIsLayoutMenuOpen(false);
          return;
        }
      } catch (e) {
        console.warn('Failed to render layout to HTML:', e);
      }
    }
    handleSwitchLayout(layoutIdOrArchetype);
  };

  // Regenerate current slide with Dual-Engine (Direct HTML + Structured Cards)
  const handleRegenerateActiveSlide = async () => {
    if (!project?.project_id) return;
    setIsRegeneratingSlide(true);
    try {
      const outlineBullets = (activeSlide?.cards?.map((c: any) => c.body || c.title) || activeSlide?.bullets || ['Core thesis', 'Observable evidence', 'Synthesis']).slice(0, 4);
      const outlineItem = {
        id: `slide_${currentSlideIndex}`,
        slide_number: currentSlideIndex + 1,
        title: activeSlide?.title || 'Slide',
        content: activeSlide?.title || 'Slide',
        bullets: outlineBullets,
      };
      const res = await compileSlideFromOutline(
        project.project_id,
        [outlineItem],
        activeThemeKey,
        currentArtifact?.id,
        'smart_dual',
        activeThemeKey
      );
      const newSlide = res?.source_data?.slides?.[0];
      if (newSlide) {
        setEditableSlides((prev) => {
          const updated = [...prev];
          updated[currentSlideIndex] = {
            ...updated[currentSlideIndex],
            ...newSlide,
          };
          return updated;
        });
        if (newSlide.html_content) {
          setSlideViewMode('bespoke');
        }
      }
    } catch (err) {
      console.error('Failed to regenerate slide:', err);
    } finally {
      setIsRegeneratingSlide(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('templateModal') === '1') {
      setIsTemplateModalOpen(true);
    }
    const cardParam = params.get('card');
    if (cardParam !== null) {
      setSelectedCardIndex(parseInt(cardParam, 10));
    }
    const layout = params.get('layout');
    if (layout) {
      const timer = setTimeout(() => {
        handleSwitchLayout(layout);
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [currentSlideIndex, initialArtifact]);

  const handleUpdateSlideField = (field: string, value: any) => {
    setEditableSlides((prev) => {
      const updated = [...prev];
      if (updated[currentSlideIndex]) {
        updated[currentSlideIndex] = { ...updated[currentSlideIndex], [field]: value };
      }
      return updated;
    });
  };

  const handleUpdateCardField = (cardIdx: number, field: string, value: any) => {
    setEditableSlides((prev) => {
      const updated = [...prev];
      const slide = { ...updated[currentSlideIndex] };
      const cards = [...(slide.cards || [])];
      if (cards[cardIdx]) {
        cards[cardIdx] = { ...cards[cardIdx], [field]: value };
      }
      slide.cards = cards;
      updated[currentSlideIndex] = slide;
      return updated;
    });
  };

  const handleAddCardToActiveSlide = (newCard: any) => {
    setEditableSlides((prev) => {
      const updated = [...prev];
      const slide = { ...updated[currentSlideIndex] };
      const cards = [...(slide.cards || []), newCard];
      slide.cards = cards;
      updated[currentSlideIndex] = slide;
      return updated;
    });
  };

  const handleDuplicateCard = (cIdx: number) => {
    setEditableSlides((prev) => {
      const updated = [...prev];
      const slide = { ...updated[currentSlideIndex] };
      if (!Array.isArray(slide.cards) || !slide.cards[cIdx]) return prev;
      const cardToDupe = { ...slide.cards[cIdx] };
      const cards = [...slide.cards];
      cards.splice(cIdx + 1, 0, cardToDupe);
      slide.cards = cards;
      updated[currentSlideIndex] = slide;
      return updated;
    });
  };

  const handleDeleteCard = (cIdx: number) => {
    setEditableSlides((prev) => {
      const updated = [...prev];
      const slide = { ...updated[currentSlideIndex] };
      if (!Array.isArray(slide.cards)) return prev;
      const cards = slide.cards.filter((_: any, i: number) => i !== cIdx);
      slide.cards = cards;
      updated[currentSlideIndex] = slide;
      return updated;
    });
  };

  const handleAddNewSlide = () => {
    const subject = project?.outline?.subject || 'Curriculum';
    const grade = project?.outline?.grade_level || 'Grade 10';
    const newSlide = {
      slide_number: editableSlides.length + 1,
      title: "New Concept Presentation",
      subtitle: `${subject.toUpperCase()} · ${grade.toUpperCase()} · LECTURE MODULE`,
      badge: `CONCEPT 0${editableSlides.length + 1}`,
      postulate: "KEY POSTULATE",
      standard: `${subject} Standard`,
      archetype: "card_grid_3",
      cards: [
        { badge: "Part 1", title: "Primary Mechanism", body: "Concise description of the foundational concept." },
        { badge: "Part 2", title: "Observable Result", body: "Classroom observation and experimental proof." },
      ],
      speaker_notes: `Guide students through the core intuition of this concept before showing mathematical derivations or practical applications.`,
      est_delivery: "3m 30s",
    };
    setEditableSlides((prev) => [...prev, newSlide]);
    setCurrentSlideIndex(editableSlides.length);
  };

  const handleDuplicateSlide = (idx: number) => {
    const target = editableSlides[idx];
    if (!target) return;
    const duplicated = {
      ...JSON.parse(JSON.stringify(target)),
      title: `${target.title} (Copy)`,
      slide_number: editableSlides.length + 1,
    };
    const next = [...editableSlides];
    next.splice(idx + 1, 0, duplicated);
    setEditableSlides(next);
    setCurrentSlideIndex(idx + 1);
  };

  const handleDeleteSlide = (idx: number) => {
    if (editableSlides.length <= 1) return;
    const next = editableSlides.filter((_, i) => i !== idx);
    setEditableSlides(next);
    setCurrentSlideIndex((prev) => Math.min(prev, next.length - 1));
  };

  // Recompile PPTX
  const handleSaveAndRecompile = async () => {
    if (!project) return;
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      const updatedArt = await updateProjectSlides(project.project_id, {
        artifact_id: currentArtifact?.id,
        theme: activeThemeKey,
        slides: editableSlides,
      });
      setCurrentArtifact(updatedArt);
      setSaveSuccess(true);
      if (onArtifactUpdated) onArtifactUpdated(updatedArt);
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err) {
      console.error('Failed to save slides:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // On-Demand PPTX Export
  const handleExportPptx = async () => {
    if (!project) return;
    setIsExporting(true);
    try {
      const blob = await exportProjectPptx(project.project_id, {
        slides: editableSlides,
        theme: activeThemeKey,
        project_title: project.name || 'presentation',
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const cleanTitle = (project.name || 'presentation')
        .replace(/[^a-zA-Z0-9_\-\s]/g, '')
        .trim()
        .replace(/\s+/g, '_');
      a.download = `${cleanTitle || 'presentation'}.pptx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (err: any) {
      console.error('Failed to export PPTX:', err);
      // Fallback: direct download link with backend auto-compiler
      const targetPptx = currentArtifact?.files?.find((f) => f.endsWith('.pptx')) || 'slides/slides.pptx';
      const fallbackUrl = `/api/projects/${project.project_id}/download/${targetPptx}`;
      window.open(fallbackUrl, '_blank');
    } finally {
      setIsExporting(false);
    }
  };

  // AI Suggestion Trigger
  const handleTriggerRefinement = async (instruction: string, promptText?: string) => {
    if (!project) return;
    setIsSuggesting(true);
    try {
      const res = await suggestSlideEdits(project.project_id, activeSlide, instruction, promptText);
      setActiveSuggestion(res);
      setCopilotPrompt('');
    } catch (err) {
      console.error('Refinement failed:', err);
    } finally {
      setIsSuggesting(false);
    }
  };

  const handleApplySuggestion = () => {
    if (!activeSuggestion) return;
    setEditableSlides((prev) => {
      const updated = [...prev];
      updated[currentSlideIndex] = {
        ...updated[currentSlideIndex],
        ...activeSuggestion.suggested_slide,
      };
      return updated;
    });
    setActiveSuggestion(null);
  };

  // Targeted Single Card AI Refinement
  const handleRefineSingleCard = async (cardIndex: number, promptText: string) => {
    if (!project || !activeSlide) return;
    setIsSuggesting(true);
    try {
      const res = await refineSingleCard(project.project_id, activeSlide, cardIndex, 'custom', promptText);
      if (res && res.suggested_card) {
        setEditableSlides((prev) => {
          const updated = [...prev];
          const curSlide = { ...updated[currentSlideIndex] };
          const cards = [...(curSlide.cards || [])];
          if (cards[cardIndex]) {
            cards[cardIndex] = { ...cards[cardIndex], ...res.suggested_card };
            curSlide.cards = cards;
            updated[currentSlideIndex] = curSlide;
          }
          return updated;
        });
      }
    } catch (err) {
      console.error('Single card refinement failed:', err);
    } finally {
      setIsSuggesting(false);
    }
  };

  const [isGeneratingScript, setIsGeneratingScript] = useState(false);

  // Live LLM Teacher Lecture Script Synthesis
  const handleGenerateLiveScript = async () => {
    if (!project || !activeSlide) return;
    setIsGeneratingScript(true);
    try {
      const res = await generateSlideScript(project.project_id, {
        slide_number: activeSlide.slide_number || currentSlideIndex + 1,
        title: activeSlide.title,
        subtitle: activeSlide.subtitle,
        archetype: activeSlide.archetype,
        cards: activeSlide.cards,
        bullets: activeSlide.bullets,
        grade_level: project.outline?.grade_level || 'Grade 10',
        subject: project.outline?.subject || 'Science',
      });
      if (res && res.speaker_notes) {
        setEditableSlides((prev) => {
          const updated = [...prev];
          if (updated[currentSlideIndex]) {
            updated[currentSlideIndex] = {
              ...updated[currentSlideIndex],
              speaker_notes: res.speaker_notes,
              est_delivery: res.est_delivery || updated[currentSlideIndex].est_delivery,
            };
          }
          return updated;
        });
      }
    } catch (err) {
      console.error('Failed to generate script:', err);
      alert('Failed to generate teacher script with LLM. Please check connectivity.');
    } finally {
      setIsGeneratingScript(false);
    }
  };

  const renderFloatingToolbar = (cIdx: number, card?: any) => {
    if (selectedCardIndex !== cIdx) return null;
    return (
      <SlideElementFloatingToolbar
        cardIndex={cIdx}
        totalCards={activeSlide?.cards?.length || 1}
        card={card}
        currentArchetype={activeSlide?.archetype}
        onSwitchLayout={(arch) => handleSwitchLayout(arch)}
        onDuplicateCard={(idx) => handleDuplicateCard(idx)}
        onDeleteCard={(idx) => {
          handleDeleteCard(idx);
          setSelectedCardIndex(null);
        }}
        onAIPromptRefine={(prompt, idx) => {
          if (idx !== undefined && idx !== null) {
            handleRefineSingleCard(idx, prompt);
          } else {
            handleTriggerRefinement('custom', prompt);
          }
        }}
        onStartDrag={(e) => handleStartCardDrag(cIdx, e)}
        onClose={() => setSelectedCardIndex(null)}
        isDarkMode={isDarkMode}
      />
    );
  };

  return (
    <div className={`h-screen w-screen flex flex-col overflow-hidden select-none font-sans ${
      isDarkMode ? 'bg-surface-canvas text-[#F5F2EB]' : 'bg-surface-canvas text-content'
    }`}>
      {/* 1. TOP STUDIO HEADER */}
      <header className="h-14 px-4 sm:px-6 bg-[#181715] border-b border-border flex items-center justify-between shrink-0 z-20">
        {/* Left: Navigation & Clean Title */}
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
            title="Return to Home / Chapters"
           aria-label="Return to Home / Chapters">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="p-1.5 rounded-lg bg-[#23211F] hover:bg-[#2F2C28] border border-border text-slate-400 hover:text-white transition-colors"
            title={isSidebarOpen ? "Collapse Filmstrip (⌘B)" : "Show Filmstrip"}
          >
            {isSidebarOpen ? <PanelLeftClose className="w-3.5 h-3.5" /> : <PanelLeftOpen className="w-3.5 h-3.5 text-brand" />}
          </button>

          {/* Inline Editable Presentation Title (Presenton Header Parity) */}
          <div className="flex items-center gap-1.5 ml-1">
            <input
              type="text"
              value={presentationTitle}
              onChange={(e) => setPresentationTitle(e.target.value)}
              className="bg-transparent hover:bg-white/5 focus:bg-white/10 border border-transparent hover:border-[#383531] focus:border-brand/60 rounded-lg px-2.5 py-1 text-sm font-semibold text-slate-100 focus:outline-none transition-colors max-w-xs sm:max-w-md truncate"
              placeholder="Presentation Title"
              title="Click to rename presentation"
            />
          </div>
        </div>

        {/* Center/Right Controls */}
        <div className="flex items-center gap-3">
          {/* Save / Recompile Button */}
          <button
            onClick={handleSaveAndRecompile}
            disabled={isSaving}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#23211F] hover:bg-[#2F2C28] border border-border text-xs font-semibold text-slate-300 hover:text-white transition-colors"
            title="Save and compile changes to presentation"
           aria-label="Save and compile changes to presentation">
            {isSaving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-brand" />
            ) : saveSuccess ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Save className="w-3.5 h-3.5 text-brand" />
            )}
            <span className="hidden sm:inline">{isSaving ? 'Compiling...' : saveSuccess ? 'Saved' : 'Save'}</span>
          </button>

          {/* Presenton Theme Selector */}
          <div className="flex items-center gap-1.5 bg-[#23211F] px-2.5 py-1 rounded-xl border border-border text-xs">
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: activeTheme.accentColor }} />
            <span className="text-slate-400 text-xs font-mono">Theme:</span>
            <select
              value={activeThemeKey}
              onChange={(e) => setActiveThemeKey(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-200 focus:outline-none cursor-pointer max-w-[220px]"
            >
              {Object.entries(themes).map(([key, t]) => (
                <option key={key} value={key} className="bg-surface text-slate-200">
                  {t.name} ({t.fonts.heading} / {t.fonts.body}) {t.mode === 'dark' ? '• Dark' : '• Light'}
                </option>
              ))}
            </select>
          </div>

          {/* Presenton-Style Fullscreen Present Mode */}
          <button
            onClick={() => setIsProjectorMode(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#23211F] hover:bg-[#2F2C28] border border-border text-xs font-semibold text-slate-200 hover:text-white transition-colors"
            title="Present Presentation (Fullscreen)"
          >
            <Play className="w-3.5 h-3.5 text-brand fill-current" />
            <span className="hidden sm:inline">Present</span>
          </button>

          {/* Primary Action: Download .pptx */}
          <button
            onClick={handleExportPptx}
            disabled={isExporting}
            className="bg-brand hover:bg-brand-hover active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold text-xs px-4 py-2 rounded-xl flex items-center gap-2 shadow-sm shadow-orange-500/20 transition-colors cursor-pointer"
            title="Compile and download high-fidelity 16:9 PowerPoint presentation"
           aria-label="Compile and download high-fidelity 16:9 PowerPoint presentation">
            {isExporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{isExporting ? 'Exporting PPTX...' : 'Download .pptx'}</span>
          </button>
        </div>
      </header>

      {/* 2. MAIN WORKSPACE BODY (Presenton 3-Pane Architecture: Filmstrip + Stage + Floating Tool Dock) */}
      <div className="flex-1 flex overflow-hidden">
        {/* ========================================================
            PANE 1: SLIDES FILMSTRIP SIDEBAR (Presenton Parity)
        ======================================================== */}
        {isSidebarOpen ? (
          <div className="w-44 bg-white/70 dark:bg-[#181715]/90 backdrop-blur-md border-r border-black/5 dark:border-border flex flex-col justify-between shrink-0 p-2 select-none transition-colors duration-300">
          <div className="space-y-1.5 flex-1 flex flex-col overflow-hidden">
            {/* Filmstrip Header */}
            <div className="flex items-center justify-between pb-1 px-1 border-b border-black/5 dark:border-border">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Slides <span className="text-slate-400 font-mono">({editableSlides.length})</span>
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  onClick={handleAddNewSlide}
                  className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 text-brand transition-colors"
                  title="Add New Slide"
                 aria-label="Add New Slide">
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setIsSidebarOpen(false)}
                  className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
                  title="Collapse Filmstrip"
                >
                  <PanelLeftClose className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Ordered Slide Thumbnails List */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
              {editableSlides.map((slide, idx) => {
                const isSelected = idx === currentSlideIndex;
                const formattedNumber = String(idx + 1).padStart(2, '0');
                return (
                  <div
                    key={idx}
                    onClick={() => setCurrentSlideIndex(idx)}
                    className={`group relative p-2 rounded-xl text-left cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-black/5 dark:bg-[#262421] ring-2 ring-[#FF5C00] shadow-sm'
                        : 'hover:bg-black/5 dark:hover:bg-white/5 opacity-80 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <div className="flex items-center gap-1.5 flex-1 min-w-0">
                        <span className={`text-xs font-mono font-bold px-1 rounded shrink-0 ${
                          isSelected ? 'bg-brand text-white' : 'bg-black/10 dark:bg-white/10 text-slate-500'
                        }`}>
                          {formattedNumber}
                        </span>
                        <h5 className="text-xs font-semibold truncate leading-tight flex-1 min-w-0 text-slate-800 dark:text-slate-200">
                          {slide.title || `Slide ${idx + 1}`}
                        </h5>
                      </div>
                    </div>

                    {/* Miniature visual thumbnail preview reflecting theme */}
                    <div
                      className="h-16 w-full rounded-lg p-1.5 flex flex-col justify-between overflow-hidden border shadow-inner relative"
                      style={{
                        backgroundColor: activeTheme.canvasBg,
                        borderColor: isSelected ? activeTheme.accentColor : activeTheme.cardBorder,
                      }}
                    >
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span style={{ color: activeTheme.subtitleColor }} className="truncate max-w-[70px]">
                          SL{idx + 1}
                        </span>
                        <span className="text-xs px-1 rounded font-bold" style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.badgeText }}>
                          16:9
                        </span>
                      </div>
                      <div className="w-3/4 h-1 rounded" style={{ backgroundColor: activeTheme.accentColor }} />
                      
                      {/* Dynamic Miniature Layout snippet */}
                      {slide.archetype === 'hero_visual_split' ? (
                        <div className="flex gap-1 h-4">
                          <div className="w-7/12 rounded border" style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }} />
                          <div className="w-5/12 rounded bg-brand/30 border border-brand/50" />
                        </div>
                      ) : slide.archetype === 'chart_data' ? (
                        <div className="grid grid-cols-2 gap-1 h-4">
                          <div className="rounded border" style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }} />
                          <div className="flex flex-col justify-between py-0.5">
                            <div className="h-0.5 w-full bg-blue-500 rounded" />
                            <div className="h-0.5 w-2/3 bg-blue-400 rounded" />
                            <div className="h-0.5 w-4/5 bg-blue-500 rounded" />
                          </div>
                        </div>
                      ) : slide.archetype === 'before_after' || slide.archetype === 'pros_cons' ? (
                        <div className="grid grid-cols-2 gap-1 h-4">
                          <div className="rounded border border-rose-500/40 bg-rose-500/10" />
                          <div className="rounded border border-emerald-500/40 bg-emerald-500/10" />
                        </div>
                      ) : slide.archetype === 'pyramid_hierarchy' ? (
                        <div className="flex flex-col items-center justify-between h-4 py-0.5">
                          <div className="w-1/3 h-0.5 bg-brand rounded" />
                          <div className="w-2/3 h-0.5 bg-white/40 rounded" />
                          <div className="w-full h-0.5 bg-white/20 rounded" />
                        </div>
                      ) : slide.archetype === 'staircase_progression' ? (
                        <div className="flex items-end gap-0.5 h-4">
                          <div className="w-1/3 h-1.5 rounded-t bg-white/20" />
                          <div className="w-1/3 h-2.5 rounded-t bg-white/40" />
                          <div className="w-1/3 h-full rounded-t bg-brand" />
                        </div>
                      ) : slide.archetype === 'bento_4' ? (
                        <div className="grid grid-cols-2 grid-rows-2 gap-0.5 h-4">
                          <div className="rounded bg-white/10" />
                          <div className="rounded bg-white/10" />
                          <div className="rounded bg-white/10" />
                          <div className="rounded bg-white/10" />
                        </div>
                      ) : slide.archetype === 'split_comparison' ? (
                        <div className="grid grid-cols-2 gap-1">
                          <div className="h-4 rounded border" style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }} />
                          <div className="h-4 rounded border" style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }} />
                        </div>
                      ) : slide.archetype === 'hero_title' || idx === 0 ? (
                        <div className="grid grid-cols-12 gap-1">
                          <div className="col-span-7 h-4 rounded border" style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }} />
                          <div className="col-span-5 flex flex-col gap-0.5">
                            <div className="h-1.5 rounded border" style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }} />
                            <div className="h-1.5 rounded border" style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }} />
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-3 gap-0.5">
                          <div className="h-4 rounded border" style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }} />
                          <div className="h-4 rounded border" style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }} />
                          <div className="h-4 rounded border" style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }} />
                        </div>
                      )}
                    </div>

                    {/* Hover Actions */}
                    <div className="absolute right-1.5 top-1.5 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 bg-black/70 p-0.5 rounded border border-white/20">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDuplicateSlide(idx);
                        }}
                        className="text-white hover:text-brand p-0.5"
                        title="Duplicate"
                      >
                        <Copy className="w-2.5 h-2.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteSlide(idx);
                        }}
                        className="text-white hover:text-red-400 p-0.5"
                        title="Delete"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Filmstrip Footer: Drag to Order & Scale Slider */}
          <div className="pt-3 border-t border-border space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 font-mono">
              <span className="flex items-center gap-1">
                <span className="font-bold">::</span> Drag to order
              </span>
              <span>Scale</span>
            </div>
            <input
              type="range"
              min="50"
              max="120"
              value={zoomLevel}
              onChange={(e) => setZoomLevel(Number(e.target.value))}
              className="w-full accent-[#FF5C00] h-1 bg-[#2B2926] rounded-lg cursor-pointer"
            />
          </div>
        </div>
        ) : (
          /* Slim Collapsed Filmstrip Tab Bar */
          <div className="w-9 bg-[#181715] border-r border-border flex flex-col items-center justify-between py-3 shrink-0 select-none z-10">
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
              title="Expand Slides Filmstrip"
            >
              <PanelLeftOpen className="w-4 h-4 text-brand" />
            </button>
            <span className="text-xs font-mono text-slate-500 [writing-mode:vertical-lr] rotate-180 tracking-wider uppercase font-semibold">
              Slides ({editableSlides.length})
            </span>
            <div className="w-1.5 h-1.5 rounded-full bg-brand/40" />
          </div>
        )}

        {/* ========================================================
            PANE 2: 16:9 PRESENTATION STAGE & SPEAKER NOTES
        ======================================================== */}
        <div
          onClick={() => {
            setSelectedCardIndex(null);
            if (activeToolPanel) setActiveToolPanel(null);
          }}
          className={`flex-1 min-w-0 flex flex-col justify-between overflow-y-auto overflow-x-auto p-3 sm:p-5 select-text transition-colors duration-200 ${
            isDarkMode ? 'bg-[#121214]' : 'bg-[#EDEEEF]'
          }`}
        >
          {/* Canvas Subheader Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 mb-2 text-xs border-b border-black/5 dark:border-white/10">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-brand animate-pulse" />
              <span className="text-xs font-bold uppercase tracking-wider text-brand">
                CURRICULUM MODE: ACTIVE
              </span>
              <span className="text-slate-400 dark:text-slate-600">|</span>
              <span className="text-slate-500 dark:text-slate-400 text-xs font-mono">
                Grounding Sync: Verified Stable
              </span>
              <span className="text-slate-500 dark:text-slate-400 text-xs">|</span>
              <span className="px-2 py-0.5 rounded-md bg-white/70 dark:bg-surface border border-black/10 dark:border-border text-xs font-mono font-bold text-slate-400">
                SLIDE {String(currentSlideIndex + 1).padStart(2, '0')} / {String(editableSlides.length).padStart(2, '0')}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-white/70 dark:bg-surface border border-black/10 dark:border-border text-xs font-mono font-bold text-emerald-500 flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" />
                <span>{activeSlide?.standard || 'Curriculum Standard'}</span>
              </span>
            </div>

            <div className="flex items-center gap-3 text-slate-500 dark:text-slate-400 text-xs font-mono">
              <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/70 dark:bg-surface border border-black/10 dark:border-border shadow-xs">
                <Maximize2 className="w-3 h-3 text-brand" />
                <span>16:9 Widescreen</span>
              </div>
              <div className="flex items-center gap-1">
                <button onClick={() => setZoomLevel(prev => Math.max(50, prev - 10))} className="p-1 hover:text-brand transition-colors"><RotateCcw className="w-3 h-3" /></button>
                <button onClick={() => setZoomLevel(prev => Math.min(150, prev + 10))} className="p-1 hover:text-brand transition-colors"><RotateCw className="w-3 h-3" /></button>
              </div>
              <div className="flex items-center gap-1">
                <span>{zoomLevel}%</span>
              </div>
            </div>
          </div>

          {/* Presenton Centered Floating Action Pill */}
          <div className="flex items-center justify-center mb-3 relative z-30">
            <div className="flex items-center gap-1 px-3 py-1 rounded-full bg-white/90 dark:bg-surface/90 backdrop-blur-md border border-black/10 dark:border-white/10 shadow-lg text-xs">
              {/* Left: Layout Switcher Button & Dropdown */}
              <div className="relative">
                <button
                  onClick={() => setIsLayoutMenuOpen(!isLayoutMenuOpen)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 font-semibold text-slate-800 dark:text-slate-200 transition-colors"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-brand" />
                  <span>
                    {activeSlide?.archetype === 'hero_visual_split' ? 'Split Visual Hero' :
                     activeSlide?.archetype === 'chart_data' ? 'Data Chart Hero' :
                     activeSlide?.archetype === 'before_after' ? 'Before & After' :
                     activeSlide?.archetype === 'pros_cons' ? 'Pros & Cons' :
                     activeSlide?.archetype === 'pyramid_hierarchy' ? 'Hierarchy Pyramid' :
                     activeSlide?.archetype === 'staircase_progression' ? 'Staircase Steps' :
                     activeSlide?.archetype === 'snake_roadmap' ? 'Snake Roadmap' :
                     activeSlide?.archetype === 'circular_hub' ? 'Circular Hub' :
                     activeSlide?.archetype === 'editorial_quote' ? 'Editorial Quote' :
                     activeSlide?.archetype === 'bento_4' ? '4-Card Bento' :
                     activeSlide?.archetype === 'stats_grid' ? 'KPI Stats Grid' :
                     activeSlide?.archetype === 'image_hero_full' ? 'Full-Bleed Image' :
                     activeSlide?.archetype === 'split_comparison' ? '2-Column Split' :
                     activeSlide?.archetype === 'hero_title' || activeSlide?.archetype === 'hero_stat' ? 'Title Slide' :
                     activeSlide?.archetype === 'bullet_list' ? 'Concept List' :
                     activeSlide?.archetype === 'timeline' ? 'Timeline Track' :
                     activeSlide?.archetype === 'sequence_steps' ? 'Sequence Steps' :
                     activeSlide?.archetype === 'stat_callout' ? 'Stat Hero' :
                     activeSlide?.archetype === 'process_cycle' ? 'Process Cycle' :
                     '3-Card Grid'}
                  </span>
                  <ChevronDownIcon className="w-3 h-3 text-slate-400" />
                </button>

                {isLayoutMenuOpen && (
                  <div className="absolute left-0 top-full mt-2 w-64 max-h-96 overflow-y-auto rounded-xl bg-white dark:bg-surface border border-black/10 dark:border-[#383531] shadow-2xl p-2 z-50 space-y-1">
                    <div className="px-2 py-1 text-xs font-mono uppercase tracking-wider text-slate-400 font-bold">
                      Layout Archetypes
                    </div>
                    <div className="h-px bg-black/10 dark:bg-white/10 mb-1" />

                    {[
                      { id: 'hero_visual_split', label: 'Split Visual Hero', icon: ImageIcon, desc: '60% content + 40% photo visual' },
                      { id: 'image_hero_full', label: 'Full-Bleed Image', icon: ImageIcon, desc: 'Full photographic hero with insight overlay' },
                      { id: 'chart_data', label: 'Data Chart Hero', icon: BarChart3, desc: 'Interactive visual data chart with metrics' },
                      { id: 'before_after', label: 'Before & After', icon: GitCompare, desc: 'Problem state vs transformed solution' },
                      { id: 'pros_cons', label: 'Pros & Cons', icon: Check, desc: 'Structured evaluation matrix' },
                      { id: 'pyramid_hierarchy', label: 'Hierarchy Pyramid', icon: Triangle, desc: '3-tier ascending mastery pyramid' },
                      { id: 'staircase_progression', label: 'Staircase Steps', icon: ArrowUpRight, desc: 'Ascending elevation steps' },
                      { id: 'snake_roadmap', label: 'Snake Roadmap', icon: Clock, desc: 'S-curve meandering roadmap' },
                      { id: 'circular_hub', label: 'Circular Hub', icon: Repeat, desc: 'Center core thesis with satellite nodes' },
                      { id: 'stats_grid', label: 'KPI Stats Grid', icon: TrendingUp, desc: 'Oversized metrics & progress bars' },
                      { id: 'stat_callout', label: 'Stat Hero Callout', icon: TrendingUp, desc: 'Dual giant numeric proof points' },
                      { id: 'bento_4', label: '4-Card Quad Bento', icon: LayoutGrid, desc: 'Balanced 2x2 multi-concept grid' },
                      { id: 'editorial_quote', label: 'Editorial Quote', icon: Quote, desc: 'Large typography pullquote' },
                      { id: 'hero_title', label: 'Title / Hero Slide', icon: FileText, desc: 'Large headline & curriculum thesis' },
                      { id: 'bullet_list', label: 'Concept List', icon: FileText, desc: 'Vertical sequential checklist items' },
                      { id: 'card_grid_3', label: '3-Card Bento Grid', icon: LayoutGrid, desc: 'Balanced 3 concept cards' },
                      { id: 'split_comparison', label: '2-Column Comparison', icon: Columns, desc: 'Side-by-side contrast' },
                      { id: 'timeline', label: 'Timeline Track', icon: Clock, desc: 'Chronological phases & milestone track' },
                      { id: 'sequence_steps', label: 'Sequence Chevrons', icon: ArrowRight, desc: 'Step-by-step process flow with arrows' },
                      { id: 'process_cycle', label: 'Process Cycle', icon: Repeat, desc: 'Closed-loop continuous workflow' },
                    ].map((archetype) => {
                      const ArchIcon = archetype.icon;
                      const isCurrent = (activeSlide?.archetype || 'card_grid_3') === archetype.id;
                      return (
                        <button
                          key={archetype.id}
                          onClick={() => handleSwitchLayout(archetype.id)}
                          className={`w-full flex items-start gap-2.5 p-2 rounded-xl text-left transition-colors ${
                            isCurrent
                              ? 'bg-brand/15 text-brand font-bold'
                              : 'hover:bg-black/5 dark:hover:bg-white/5 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <ArchIcon className="w-4 h-4 text-brand mt-0.5 shrink-0" />
                          <div>
                            <div className="font-bold text-xs">{archetype.label}</div>
                            <div className="text-xs text-slate-400">{archetype.desc}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {hasCurrentSlideOffsets && (
                <>
                  <div className="h-4 w-px bg-black/10 dark:bg-white/10" />
                  <button
                    onClick={handleResetCardOffsets}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand/15 text-brand hover:bg-brand/25 border border-brand/30 text-xs font-mono font-bold transition-colors shadow-xs"
                    title="Reset moved cards back to original layout grid"
                   aria-label="Reset moved cards back to original layout grid">
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Grid</span>
                  </button>
                </>
              )}

              <div className="h-4 w-px bg-black/10 dark:bg-white/10" />

              {/* View Mode Toggle: Bespoke (HTML) vs Cards (Interactive) */}
              <div className="flex items-center bg-black/5 dark:bg-white/5 rounded-lg p-0.5 border border-black/5 dark:border-white/5">
                <button
                  onClick={() => setSlideViewMode('bespoke')}
                  className={`px-2.5 py-1 rounded-md font-bold text-xs transition-colors flex items-center gap-1.5 ${
                    slideViewMode === 'bespoke'
                      ? 'bg-brand text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-black dark:hover:text-white'
                  }`}
                  title="View authentic Presenton 1280x720 Direct Template HTML"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Bespoke HTML</span>
                </button>
                <button
                  onClick={() => setSlideViewMode('cards')}
                  className={`px-2.5 py-1 rounded-md font-bold text-xs transition-colors flex items-center gap-1.5 ${
                    slideViewMode === 'cards'
                      ? 'bg-brand text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-black dark:hover:text-white'
                  }`}
                  title="View interactive card archetype layout editor"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Interactive Cards</span>
                </button>
              </div>

              <div className="h-4 w-px bg-black/10 dark:bg-white/10" />

              {/* Regenerate Slide Button */}
              <button
                onClick={handleRegenerateActiveSlide}
                disabled={isRegeneratingSlide}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-black/5 dark:bg-white/5 hover:bg-brand/15 text-slate-700 dark:text-slate-300 hover:text-brand text-xs font-semibold border border-black/5 dark:border-white/5 transition-colors"
                title="Regenerate full slide with Dual-Engine (Direct HTML + Structured Cards)"
               aria-label="Regenerate full slide with Dual-Engine (Direct HTML + Structured Cards)">
                <RefreshCw className={`w-3.5 h-3.5 ${isRegeneratingSlide ? 'animate-spin text-brand' : ''}`} />
                <span>{isRegeneratingSlide ? 'Regen...' : 'Regen'}</span>
              </button>

              <div className="h-4 w-px bg-black/10 dark:bg-white/10" />

              <button
                onClick={() => setIsAIStudioOpen(true)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gradient-to-r from-[#FF5C00]/15 to-amber-500/15 hover:from-[#FF5C00]/25 hover:to-amber-500/25 text-brand font-semibold text-xs border border-brand/25 transition-colors shadow-xs"
                title="Open AI Image Studio (Diffusion, Wikimedia, Styles)"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Visual</span>
              </button>

              {(activeSlide?.image_url || activeSlide?.image_prompt || activeSlide?.image_query) && (
                <button
                  onClick={() => setIsPromptInspectorOpen(true)}
                  className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-orange-500/10 hover:bg-orange-500/20 text-brand font-mono text-xs border border-orange-500/20 transition-colors max-w-[210px] truncate"
                  title={`Click to inspect & edit image prompt: ${activeSlide.image_prompt || activeSlide.image_query || activeSlide.title}`}
                >
                  <span className="px-1 py-0.2 rounded bg-brand text-white text-xs font-bold uppercase shrink-0">
                    {activeSlide.image_role || 'Visual'}
                  </span>
                  <span className="truncate">
                    {activeSlide.image_prompt || activeSlide.image_query || activeSlide.title}
                  </span>
                </button>
              )}

              <div className="h-4 w-px bg-black/10 dark:bg-white/10" />

              <button
                onClick={() => handleDuplicateSlide(currentSlideIndex)}
                className="p-1.5 hover:text-brand text-slate-500 dark:text-slate-400 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                title="Duplicate Current Slide"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => handleDeleteSlide(currentSlideIndex)}
                disabled={editableSlides.length <= 1}
                className="p-1.5 hover:text-red-500 text-slate-500 dark:text-slate-400 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-20 transition-colors"
                title="Delete Current Slide"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>

              <div className="h-4 w-px bg-black/10 dark:bg-white/10" />

              <button
                onClick={handleAddNewSlide}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand hover:bg-brand-hover text-white font-bold text-xs shadow-sm transition-colors"
                title="Add New Slide"
               aria-label="Add New Slide">
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>

          {/* 16:9 Center Slide Canvas (Presenton-Style Floating Card on Neutral Backdrop) */}
          <div
            ref={canvasCardRef}
            className={`my-auto w-full max-w-4xl xl:max-w-5xl min-w-[560px] md:min-w-[640px] aspect-video min-h-[360px] md:min-h-[400px] mx-auto flex flex-col justify-between relative overflow-hidden transition-colors duration-300 border ${
              slideViewMode === 'cards' ? 'p-5 sm:p-7' : 'p-0'
            }`}
            style={{
              background: activeTheme.canvasBg,
              borderColor: activeTheme.canvasBorder,
              borderRadius: activeTheme.slideRadius,
              boxShadow: activeTheme.slideShadow,
              fontFamily: activeTheme.bodyFont,
            }}
          >
            {slideViewMode === 'bespoke' && (activeSlide?.html_content || activeSlide?.raw_html) ? (
              <div className="absolute inset-0 flex items-center justify-center overflow-hidden bg-transparent">
                <div
                  style={{
                    width: 1280,
                    height: 720,
                    transform: `scale(${canvasScale})`,
                    transformOrigin: 'center center',
                    flexShrink: 0,
                  }}
                >
                  <div
                    data-tailwind-runtime-scope="true"
                    className="w-full h-full relative overflow-hidden shadow-2xl"
                    dangerouslySetInnerHTML={{ __html: cleanSlideHtml(activeSlide.html_content || activeSlide.raw_html, activeThemeKey) }}
                  />
                </div>
              </div>
            ) : (
              <>
                {/* Corner Ambient Glow */}
                <div
                  className="absolute top-0 right-0 w-80 h-80 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20 opacity-25"
                  style={{ backgroundColor: activeTheme.accentColor }}
                />

            <div className="relative z-10 space-y-2.5">
              {/* Clean Editorial Kicker (Presenton Style - Uncluttered Canvas - Click to Edit) */}
              <div className="flex items-center justify-between text-xs font-mono">
                <input
                  type="text"
                  value={activeSlide?.subtitle || ''}
                  placeholder={`${(project?.outline?.subject || 'Curriculum').toUpperCase()} · ${(project?.outline?.grade_level || 'Grade 10').toUpperCase()}`}
                  onChange={(e) => handleUpdateSlideField('subtitle', e.target.value)}
                  className="font-bold uppercase tracking-widest text-xs font-mono opacity-80 bg-transparent border-none focus:outline-none focus:opacity-100 hover:bg-black/5 dark:hover:bg-white/5 rounded px-1 transition-colors w-full cursor-text"
                  style={{ color: activeTheme.accentColor }}
                />
              </div>

              {/* Large Bold Slide Title (Clean Editorial Typography, Click to Edit) */}
              <textarea
                rows={activeSlide?.title && activeSlide.title.length > 40 ? 2 : 1}
                value={activeSlide?.title || ''}
                onChange={(e) => handleUpdateSlideField('title', e.target.value)}
                placeholder="Enter slide title..."
                className="w-full text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-tight bg-transparent border-none focus:outline-none resize-none leading-tight hover:bg-black/5 dark:hover:bg-white/5 rounded-lg px-1 transition-colors cursor-text"
                style={{ color: activeTheme.titleColor, fontFamily: activeTheme.headingFont }}
              />

              <SlideArchetypeRenderer
                activeSlide={activeSlide}
                activeTheme={activeTheme}
                currentSlideIndex={currentSlideIndex}
                selectedCardIndex={selectedCardIndex}
                setSelectedCardIndex={setSelectedCardIndex}
                getCardDragProps={getCardDragProps}
                handleUpdateSlideField={handleUpdateSlideField}
                handleUpdateCardField={handleUpdateCardField}
                handleDuplicateCard={handleDuplicateCard}
                handleDeleteCard={handleDeleteCard}
                setActiveToolPanel={setActiveToolPanel}
                setIsPromptInspectorOpen={setIsPromptInspectorOpen}
                setIsMediaPickerOpen={setIsMediaPickerOpen}
                setIsAIStudioOpen={setIsAIStudioOpen}
                setIsChartStudioOpen={setIsChartStudioOpen}
                renderFloatingToolbar={renderFloatingToolbar}
              />
            </div>
              </>
            )}

            {/* Bottom Slide Paging Dots */}
            <div className="relative z-10 pt-3 flex items-center justify-between text-xs" style={{ color: activeTheme.subtitleColor }}>
              <button
                disabled={currentSlideIndex === 0}
                onClick={() => setCurrentSlideIndex(currentSlideIndex - 1)}
                className="hover:opacity-100 opacity-70 disabled:opacity-20 flex items-center gap-1 font-semibold transition-opacity"
              >
                <ChevronLeft className="w-4 h-4" /> Prev
              </button>
              <div className="flex items-center gap-1.5">
                {editableSlides.map((_, i) => (
                  <span
                    key={i}
                    onClick={() => setCurrentSlideIndex(i)}
                    className={`w-2 h-2 rounded-full cursor-pointer transition-colors ${
                      i === currentSlideIndex ? 'scale-125' : 'opacity-30 hover:opacity-60'
                    }`}
                    style={{ backgroundColor: activeTheme.accentColor }}
                  />
                ))}
              </div>
              <button
                disabled={currentSlideIndex === editableSlides.length - 1}
                onClick={() => setCurrentSlideIndex(currentSlideIndex + 1)}
                className="hover:opacity-100 opacity-70 disabled:opacity-20 flex items-center gap-1 font-semibold transition-opacity"
              >
                Next <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Teacher Speaker Notes Collapsible Drawer Bar (Presenton Uncluttered Stage Parity) */}
          <div className="mt-3 max-w-4xl lg:max-w-5xl w-full mx-auto">
            <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-white/80 dark:bg-surface/80 backdrop-blur-md border border-black/10 dark:border-border shadow-sm text-xs">
              <button
                onClick={() => setIsNotesOpen(!isNotesOpen)}
                className="flex items-center gap-2 text-slate-700 dark:text-slate-300 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
              >
                <Lightbulb className="w-3.5 h-3.5 text-brand" />
                <span className="font-semibold text-xs">Speaker Notes</span>
                <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-emerald-950/60 text-emerald-400 border border-emerald-500/30">
                  Grounded
                </span>
                <span className="text-xs font-mono text-slate-500">
                  {activeSlide?.est_delivery || "3m 45s"}
                </span>
                <ChevronUp className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isNotesOpen ? 'rotate-180' : ''}`} />
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsSpeakerNotesDrawerOpen(true)}
                  className="text-xs font-semibold text-slate-300 hover:text-white flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-subtle hover:bg-[#2e2d2a] border border-[#383531] transition-colors cursor-pointer"
                  title="Open Dedicated Presenter Delivery Guide Drawer"
                >
                  <Mic className="w-3 h-3 text-brand" />
                  <span>Delivery Drawer</span>
                </button>

                <button
                  disabled={isGeneratingScript}
                  onClick={handleGenerateLiveScript}
                  className="text-xs font-semibold text-brand hover:text-orange-400 disabled:opacity-50 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-500/10 hover:bg-orange-500/20 border border-orange-500/30 transition-colors cursor-pointer"
                  title="Use LLM to generate an authentic classroom teacher lecture script"
                 aria-label="Use LLM to generate an authentic classroom teacher lecture script">
                  {isGeneratingScript ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin text-brand" />
                      <span>Synthesizing...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3 h-3 text-brand" />
                      <span>AI Generate Script</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Expandable Notes Drawer */}
            {isNotesOpen && (
              <div className="mt-2 p-3.5 rounded-xl bg-white dark:bg-surface border border-black/10 dark:border-border shadow-lg space-y-2 animate-in fade-in slide-in-from-bottom-2 duration-200">
                <textarea
                  rows={3}
                  value={activeSlide?.speaker_notes || ''}
                  onChange={(e) => handleUpdateSlideField('speaker_notes', e.target.value)}
                  placeholder="Enter teacher lecture notes or click 'AI Generate Script' above..."
                  className="w-full text-xs text-slate-800 dark:text-slate-200 bg-black/5 dark:bg-surface-canvas p-3 rounded-xl border border-black/10 dark:border-border focus:border-brand focus:outline-none leading-relaxed resize-y"
                />
                {activeSlide?.discussion_prompt && (
                  <div className="flex items-start gap-2 p-2 rounded-xl bg-orange-500/10 border border-orange-500/20 text-xs text-orange-200">
                    <MessageSquare className="w-3.5 h-3.5 text-brand shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <span className="font-bold text-xs uppercase tracking-wider text-brand block">
                        Formative Discussion Prompt
                      </span>
                      <p className="text-xs text-slate-800 dark:text-slate-200">{activeSlide.discussion_prompt}</p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ========================================================
            PANE 3: PRESENTON FLOATING TOOL DOCK & INTERACTIVE DRAWERS
        ======================================================== */}
        <div className="flex shrink-0 relative">
          <RightPanelRenderer
            activePanel={activeToolPanel}
            setActivePanel={setActiveToolPanel}
            activeThemeKey={activeThemeKey}
            setActiveThemeKey={setActiveThemeKey}
            themes={PRESENTON_STUDIO_THEMES}
            activeSlide={activeSlide}
            onUpdateSlideField={handleUpdateSlideField}
            onAddCard={handleAddCardToActiveSlide}
            onSetArchetype={(arch) => handleSwitchLayout(arch)}
            onOpenTemplateLibrary={() => setIsTemplateModalOpen(true)}
            isSuggesting={isSuggesting}
            onTriggerRefinement={(type, promptText) => handleTriggerRefinement(type, promptText)}
            coPilotPrompt={copilotPrompt}
            setCoPilotPrompt={setCopilotPrompt}
            onApplyCustomRefinement={() => {
              if (copilotPrompt.trim()) {
                handleTriggerRefinement('custom', copilotPrompt.trim());
              }
            }}
            activeSuggestion={activeSuggestion}
            onApplySuggestion={handleApplySuggestion}
            onDismissSuggestion={() => setActiveSuggestion(null)}
            isGeneratingScript={isGeneratingScript}
            onGenerateScript={handleGenerateLiveScript}
            isDarkMode={isDarkMode}
          />
          <RightEditPanel
            activePanel={activeToolPanel}
            setActivePanel={setActiveToolPanel}
            zoomLevel={zoomLevel}
            setZoomLevel={setZoomLevel}
            onResetZoom={() => setZoomLevel(100)}
            isDarkMode={isDarkMode}
          />
        </div>
      </div>

      {/* ========================================================
          FULL-SCREEN CLASSROOM PROJECTOR MODAL
      ======================================================== */}
      <SlidePresenterModal
        isOpen={isProjectorMode}
        onClose={() => setIsProjectorMode(false)}
        editableSlides={editableSlides}
        currentSlideIndex={currentSlideIndex}
        setCurrentSlideIndex={setCurrentSlideIndex}
        activeSlide={activeSlide}
      />
      {/* 4. PRESENTON 105+ TEMPLATE LIBRARY MODAL */}
      <SlideTemplateLibraryModal
        isOpen={isTemplateModalOpen}
        onClose={() => setIsTemplateModalOpen(false)}
        activeArchetype={activeSlide?.archetype}
        onSelectTemplate={(newArch, packId, layout) => handleApplyTemplate(newArch, packId, layout)}
        onInsertNewSlideWithTemplate={(newArch) => {
          handleAddNewSlide();
          setTimeout(() => {
            handleSwitchLayout(newArch);
          }, 50);
        }}
        isDarkMode={isDarkMode}
      />

      {/* PRESENTON MEDIA & ICON ASSET PICKER DRAWER */}
      <MediaAssetPickerDrawer
        isOpen={isMediaPickerOpen}
        onClose={() => setIsMediaPickerOpen(false)}
        onSelectImage={(imageUrl, query) => {
          handleUpdateSlideField('image_url', imageUrl);
          if (query) handleUpdateSlideField('image_query', query);
        }}
        onSelectIcon={(iconName) => {
          handleAddCardToActiveSlide({
            badge: 'CONCEPT',
            title: iconName,
            body: `Curated vector iconography illustrating foundational ${iconName.toLowerCase()} concept.`,
          });
        }}
        currentImageQuery={activeSlide?.image_query || activeSlide?.title}
        currentImageUrl={activeSlide?.image_url}
      />

      {/* PRESENTON SPEAKER NOTES DELIVERY GUIDE DRAWER */}
      <SpeakerNotesDrawer
        isOpen={isSpeakerNotesDrawerOpen}
        onClose={() => setIsSpeakerNotesDrawerOpen(false)}
        activeSlide={activeSlide}
        projectId={project?.project_id}
        gradeLevel={project?.outline?.grade_level}
        subject={project?.outline?.subject}
        onUpdateNotes={(notes) => handleUpdateSlideField('speaker_notes', notes)}
        onUpdateDiscussionPrompt={(prompt) => handleUpdateSlideField('discussion_prompt', prompt)}
      />

      {/* PRESENTON AI IMAGE STUDIO & REGENERATE MODAL */}
      <AIImageStudioModal
        isOpen={isAIStudioOpen}
        onClose={() => setIsAIStudioOpen(false)}
        slideTitle={activeSlide?.title || 'Slide Visual'}
        currentQuery={activeSlide?.image_query || activeSlide?.title}
        currentImageUrl={activeSlide?.image_url}
        onApplyImage={(imageUrl, query) => {
          handleUpdateSlideField('image_url', imageUrl);
          if (query) handleUpdateSlideField('image_query', query);
          if (activeSlide && activeSlide.archetype !== 'hero_visual_split' && activeSlide.archetype !== 'image_hero_full') {
            handleSwitchLayout('hero_visual_split');
          }
        }}
        onRemoveImage={() => {
          handleUpdateSlideField('image_url', null);
          handleUpdateSlideField('image_query', null);
          if (activeSlide?.archetype === 'hero_visual_split') {
            handleSwitchLayout('card_grid_3');
          }
        }}
        isDarkMode={isDarkMode}
      />

      {/* PRESENTON INTERACTIVE CHART & DATA STUDIO MODAL */}
      {isChartStudioOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-xl animate-in zoom-in-95 duration-200">
            <ChartStudioPanel
              chartData={
                activeSlide?.chart_data || [
                  { label: 'Wavelength 450nm (Blue)', value: 92 },
                  { label: 'Wavelength 550nm (Green)', value: 18 },
                  { label: 'Wavelength 680nm (Red)', value: 85 },
                  { label: 'Dark Respiration Baseline', value: 24 },
                ]
              }
              chartType={(activeSlide?.chart_type as any) || 'horizontal_bars'}
              onChangeChartData={(data) => handleUpdateSlideField('chart_data', data)}
              onChangeChartType={(type) => handleUpdateSlideField('chart_type', type)}
              onClose={() => setIsChartStudioOpen(false)}
            />
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* IMAGE PROMPT & PLACEHOLDER ROLE INSPECTOR MODAL            */}
      {/* ============================================================ */}
      {isPromptInspectorOpen && activeSlide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
          <div
            className={`relative w-full max-w-xl rounded-xl border shadow-2xl overflow-hidden p-6 space-y-5 ${
              isDarkMode ? 'bg-[#121316] border-white/10 text-white' : 'bg-white border-slate-200 text-slate-900'
            }`}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b pb-4 border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center text-brand">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-base leading-tight">Slide Visual & Diffusion Prompt</h3>
                  <p className="text-xs text-slate-400 font-mono">
                    Slide {currentSlideIndex + 1}: {activeSlide.title}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsPromptInspectorOpen(false)}
                className="p-1.5 rounded-xl hover:bg-white/10 text-slate-400 hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Visual Preview Banner */}
            <div className="relative aspect-video rounded-xl overflow-hidden border border-white/10 bg-black/80 flex items-center justify-center shadow-inner group">
              {activeSlide.image_url ? (
                <img
                  src={activeSlide.image_url}
                  alt={activeSlide.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center p-4 text-slate-500">
                  <ImageIcon className="w-8 h-8 mx-auto mb-1 opacity-40 text-brand" />
                  <span className="text-xs font-mono">No visual generated yet</span>
                </div>
              )}
              <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-black/75 backdrop-blur-md text-xs font-mono font-bold text-orange-400 border border-orange-500/30 uppercase tracking-wider">
                Role: {activeSlide.image_role || 'hero'}
              </div>
            </div>

            {/* Placeholder Role Selector */}
            <div className="space-y-1.5">
              <label className="text-xs font-mono font-semibold text-brand uppercase tracking-wider block">
                Image Placeholder Role
              </label>
              <div className="grid grid-cols-4 gap-1.5 text-xs">
                {[
                  { id: 'hero', label: 'Hero', desc: 'Focal banner / title centerpiece' },
                  { id: 'subsection', label: 'Subsection', desc: 'Process / split cutaway diagram' },
                  { id: 'background', label: 'Background', desc: 'Ambient atmospheric texture' },
                  { id: 'diagram_schematic', label: 'Schematic', desc: 'Labeled technical blueprint' },
                  { id: 'comparison_split', label: 'Comparison', desc: 'Side-by-side contrast' },
                  { id: 'worked_example', label: 'Real Example', desc: 'Lab / practical application' },
                  { id: 'tertiary', label: 'Tertiary', desc: 'Supporting card visual' },
                  { id: 'filler', label: 'Filler', desc: 'Abstract geometric motif' },
                ].map((r) => {
                  const isSelected = (activeSlide.image_role || 'hero') === r.id;
                  return (
                    <button
                      key={r.id}
                      onClick={() => handleUpdateSlideField('image_role', r.id)}
                      className={`p-2 rounded-xl border text-center transition-colors ${
                        isSelected
                          ? 'bg-brand/15 border-brand text-brand font-bold shadow-xs'
                          : 'bg-black/20 border-white/10 text-slate-400 hover:text-white'
                      }`}
                      title={r.desc}
                    >
                      <div className="font-semibold text-xs truncate">{r.label}</div>
                      <div className="text-xs opacity-70 truncate">{r.id}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Image Diffusion Prompt Editor */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-mono font-semibold text-brand uppercase tracking-wider">
                  AI Diffusion Prompt
                </label>
                <span className="text-xs text-slate-400 font-mono">
                  Synthesized via Sana Neural Diffusion
                </span>
              </div>
              <textarea
                rows={3}
                value={activeSlide.image_prompt || activeSlide.image_query || `${activeSlide.title} scientific diagram`}
                onChange={(e) => {
                  handleUpdateSlideField('image_prompt', e.target.value);
                  handleUpdateSlideField('image_query', e.target.value);
                }}
                className={`w-full text-xs p-3 rounded-xl border font-mono resize-none focus:outline-none focus:ring-1 focus:ring-brand ${
                  isDarkMode ? 'bg-black/40 border-white/10 text-white' : 'bg-slate-50 border-slate-300 text-slate-900'
                }`}
                placeholder="Enter diffusion prompt describing subject, lighting, angle, and details..."
              />
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-between pt-2 border-t border-white/10">
              <button
                onClick={() => {
                  setIsPromptInspectorOpen(false);
                  setIsAIStudioOpen(true);
                }}
                className="px-3.5 py-2 rounded-xl border border-white/10 text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/5 transition flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-brand" />
                Advanced AI Studio
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsPromptInspectorOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white transition"
                >
                  Close
                </button>
                <button
                  onClick={async () => {
                    setIsRegeneratingImage(true);
                    try {
                      const promptToUse = activeSlide.image_prompt || activeSlide.image_query || activeSlide.title;
                      const roleToUse = activeSlide.image_role || 'hero';
                      const res = await generateAIImage(promptToUse, 'scientific', activeSlide.title, roleToUse);
                      if (res && res.url) {
                        handleUpdateSlideField('image_url', res.url);
                        handleUpdateSlideField('image_prompt', res.prompt || promptToUse);
                      }
                    } catch (err: any) {
                      alert(`Regeneration failed: ${err.message}`);
                    } finally {
                      setIsRegeneratingImage(false);
                    }
                  }}
                  disabled={isRegeneratingImage}
                  className="px-5 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold shadow-md shadow-orange-500/25 flex items-center gap-1.5 transition disabled:opacity-50"
                >
                  {isRegeneratingImage ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Synthesizing...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-3.5 h-3.5" /> Re-prompt Visual
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
