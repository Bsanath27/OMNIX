import React, { useEffect, useState, useRef } from 'react';
import { flushSync } from 'react-dom';
import {
  fetchProjects,
  fetchProject,
  createProject,
  deleteProject,
  uploadChapterFile,
  fetchPassages,
  fetchTools,
  runTool,
  routeCapabilityPrompt,
  getLlmMode,
  setLlmMode,
  fetchProjectChat,
  appendProjectChat,
  clearProjectChat,
  fetchSimulationsCatalog,
  fetchRecent3DModels,
  SimulationEntry,
  Recent3DModelItem,
  LlmModeState,
  ProjectManifest,
  Artifact,
  ToolMetadata,
} from '../api';
import { ArtifactCard } from './ArtifactCard';
import { DoctorBanner } from './DoctorBanner';
import {
  Home,
  Wrench,
  BookOpen,
  Settings,
  Menu,
  X,
  Plus,
  Search,
  CheckCircle2,
  Sun,
  Moon,
  Copy,
  ChevronRight,
  Presentation,
  Video,
  FileQuestion,
  Network,
  FileText,
  ExternalLink,
  ShieldCheck,
  Cpu,
  Palette,
  ArrowRight,
  Sparkles,
  Loader2,
  Download,
  Paperclip,
  Trash2,
  Film,
} from 'lucide-react';
import { PresentonNativeEmbed } from './PresentonNativeEmbed';
import { VideoStudioView } from './video/VideoStudioView';
import { SimulationStudioView } from './SimulationStudioView';
import { SimulationsLibraryModal } from './SimulationsLibraryModal';
import { Model3DStudioView } from './Model3DStudioView';
import { StudioSideChat, StudioChatMessage } from './StudioSideChat';
import { MediaThumb } from './ui/MediaThumb';
import { FlaskConical, Box, Scissors, RefreshCw, Eye, Library, PanelLeftClose, PanelLeftOpen } from 'lucide-react';

type NavView = 'home' | 'tools' | 'library' | 'settings' | 'studio' | 'video' | 'simulations' | 'model3d';
type CapabilityType = 'all' | 'slides' | 'video' | 'quizzes' | 'diagrams' | 'simulations';

export function parseNavFromLocation(pathname: string, search: string = ''): { view: NavView; projectId?: string } {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  if (params.get('view') === 'studio') return { view: 'studio' };
  if (clean === '/tools') return { view: 'tools' };
  if (clean === '/chapters' || clean === '/library') return { view: 'library' };
  if (clean === '/settings') return { view: 'settings' };
  if (clean === '/slides' || clean === '/studio') return { view: 'studio' };
  if (clean === '/video') return { view: 'video' };
  if (clean === '/3d' || clean === '/model3d') return { view: 'model3d' };
  if (clean === '/simulations') return { view: 'simulations' };
  const chapterMatch = clean.match(/^\/c\/([^/?#]+)/);
  if (chapterMatch) return { view: 'library', projectId: chapterMatch[1] };
  return { view: 'home' };
}

function navViewToPath(view: NavView): string {
  switch (view) {
    case 'tools': return '/tools';
    case 'library': return '/library';
    case 'settings': return '/settings';
    case 'studio': return '/slides';
    case 'video': return '/video';
    case 'model3d': return '/3d';
    case 'simulations': return '/simulations';
    default: return '/';
  }
}

export const ChapterDashboard: React.FC = () => {
  // Theme state: defaults to clean modern minimalist light mode (#F8FAFC / #FFFFFF)
  // Animated cycling placeholder text for the prompt capsule
  const PLACEHOLDERS = [
    "What would you like to teach? e.g. 'Photosynthesis in Grade 10 Biology'...",
    "e.g. 'Create an interactive quiz on Newton's Laws with 5 questions'...",
    "e.g. 'Explain the Human Circulatory System and Blood Flow'...",
    "e.g. 'Mindmap of Organic Chemistry reaction mechanisms'...",
  ];
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const [placeholderKey, setPlaceholderKey] = useState(0);

  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search);
      if (p.get('dark') === '1' || p.get('dark') === 'true') return true;
      if (p.get('light') === '1') return false;
      const saved = localStorage.getItem('omnix_theme');
      if (saved) return saved === 'dark';
      return false; // Default to clean modern minimalist light mode
    }
    return false;
  });

  // Global Navigation & View state (synced with browser pathname for deep-link support)
  const [activeView, setActiveViewRaw] = useState<NavView>(() => {
    if (typeof window !== 'undefined') {
      return parseNavFromLocation(window.location.pathname, window.location.search).view;
    }
    return 'home';
  });

  // Keep browser history in sync with activeView and support Back/Forward navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const parsed = parseNavFromLocation(window.location.pathname, window.location.search);
      setActiveViewRaw(parsed.view);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Seamless View Transition: morphs Home prompt box into StudioSideChat composer
  const setActiveView = (next: NavView) => {
    if (typeof window !== 'undefined') {
      const targetPath = navViewToPath(next);
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
    }
    const startVT =
      typeof document !== 'undefined'
        ? (document as any).startViewTransition?.bind(document)
        : null;
    if (startVT && next !== activeView) {
      startVT(() => {
        flushSync(() => {
          setActiveViewRaw(next);
        });
      });
    } else {
      setActiveViewRaw(next);
    }
  };
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem('omnix_sidebar_collapsed');
    if (saved !== null) return saved === 'true';
    return window.innerWidth >= 768 && window.innerWidth < 1024;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    localStorage.setItem('omnix_sidebar_collapsed', String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (!isMobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileNavOpen]);
  const [_selectedSlideArtifact, setSelectedSlideArtifact] = useState<Artifact | null>(null);

  // Sync theme with document element
  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (isDarkMode) {
        document.documentElement.classList.add('dark');
        localStorage.setItem('omnix_theme', 'dark');
      } else {
        document.documentElement.classList.remove('dark');
        localStorage.setItem('omnix_theme', 'light');
      }
    }
  }, [isDarkMode]);


  // Project & Ingestion states
  const [projects, setProjects] = useState<ProjectManifest[]>([]);
  const [selectedProject, setSelectedProject] = useState<ProjectManifest | null>(null);
  const [newProjectName, setNewProjectName] = useState('');
  const [projectSearch, setProjectSearch] = useState('');
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'slides' | 'grounded' | 'quizzes'>('all');
  const [isUploading, setIsUploading] = useState(false);

  // Passages & search states
  const [passages, setPassages] = useState<Record<string, string>>({});
  const [passageSearch, setPassageSearch] = useState('');
  const [copiedPassageId, setCopiedPassageId] = useState<string | null>(null);

  // Conversational prompt & capability states
  const [selectedCapability, setSelectedCapability] = useState<CapabilityType>('all');
  const [promptText, setPromptText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  // File attached for current creation prompt
  const [attachedFile, setAttachedFile] = useState<File | null>(null);

  // Simulations state
  const [simArtifact, setSimArtifact] = useState<Artifact | undefined>(undefined);
  const [simInitialId, setSimInitialId] = useState<string | undefined>(undefined);
  const [showSimLibrary, setShowSimLibrary] = useState(false);

  // Persistent Conversation Thread carried across ALL studios (Presenton, 3D, Video, Simulations)
  const [chatMessages, setChatMessages] = useState<StudioChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem('omnix_chat_history_v1');
      return saved ? (JSON.parse(saved) as StudioChatMessage[]) : [];
    } catch {
      return [];
    }
  });
  const [sideChatBusy, setSideChatBusy] = useState(false);
  const [sideChatBusyLabel, setSideChatBusyLabel] = useState('Refining with full context…');
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotSeq, setCopilotSeq] = useState(0);
  const [studio3DPrompt, setStudio3DPrompt] = useState('');
  const [studio3DSeq, setStudio3DSeq] = useState(0);
  const [initial3DGlbUrl, setInitial3DGlbUrl] = useState<string | undefined>(undefined);
  const [initial3DGlbLabel, setInitial3DGlbLabel] = useState<string | undefined>(undefined);
  const [videoTopic, setVideoTopic] = useState('');

  // Home Visual Asset Showcase state (live simulations + A40 3D models + curated decks/videos/quizzes)
  const [showcaseTab, setShowcaseTab] = useState<'featured' | 'simulations' | '3d' | 'slides' | 'video' | 'quizzes'>('featured');
  const [showcaseSims, setShowcaseSims] = useState<SimulationEntry[]>([]);
  const [showcase3D, setShowcase3D] = useState<Recent3DModelItem[]>([]);

  useEffect(() => {
    fetchSimulationsCatalog()
      .then((res) => {
        const withThumbs = (res.simulations || []).filter((s) => !!s.thumbnail);
        setShowcaseSims(withThumbs.slice(0, 8));
      })
      .catch(() => null);
    fetchRecent3DModels(6)
      .then((models) => setShowcase3D(models))
      .catch(() => null);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('omnix_chat_history_v1', JSON.stringify(chatMessages.slice(-40)));
    } catch {
      // ignore storage quota
    }
  }, [chatMessages]);

  // Sync shared project chat_history.json whenever active project changes
  useEffect(() => {
    const pid = selectedProject?.project_id;
    if (!pid) return;
    fetchProjectChat(pid)
      .then((serverMsgs) => {
        if (serverMsgs.length > 0) setChatMessages(serverMsgs);
      })
      .catch(() => null);
  }, [selectedProject?.project_id]);

  const appendChat = (role: 'user' | 'assistant', content: string, capability?: string) => {
    const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const msg: StudioChatMessage = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      role,
      content,
      capability,
      timestamp: now,
    };
    setChatMessages((prev) => [...prev.slice(-39), msg]);
    if (selectedProject?.project_id) {
      appendProjectChat(selectedProject.project_id, msg).catch(() => null);
    }
  };

  const handleClearChat = () => {
    setChatMessages([]);
    if (selectedProject?.project_id) {
      clearProjectChat(selectedProject.project_id).catch(() => null);
    }
  };

  const buildChatContext = () =>
    chatMessages
      .slice(-8)
      .map((m) => `${m.role === 'user' ? 'Teacher' : 'OMNIX'}: ${m.content}`)
      .join('\n');

  const handleSideChatSend = async (text: string) => {
    appendChat('user', text, activeView);
    if (activeView === 'studio') {
      setCopilotPrompt(text);
      setCopilotSeq((s) => s + 1);
      appendChat('assistant', `Sent to OMNIX Slide Studio (Presenton) with full chat context: "${text}"`, 'slides');
      return;
    }
    if (activeView === 'model3d') {
      setStudio3DPrompt(text);
      setStudio3DSeq((s) => s + 1);
      return;
    }
    if (activeView === 'video') {
      setVideoTopic(text);
      appendChat('assistant', `Updated Video Studio topic with context: "${text}"`, 'video');
      return;
    }
    if (activeView === 'simulations') {
      setSideChatBusy(true);
      try {
        let proj = selectedProject;
        if (!proj) proj = await handleCreateProject(text.slice(0, 40));
        if (proj) {
          const updatedArt = await runTool('simulations', proj.project_id, {
            topic: text,
            subject: proj.outline?.subject || 'General Science',
            grade_level: proj.outline?.grade_level || 'Grade 10',
          });
          setSimArtifact(updatedArt);
          setSimInitialId(undefined);
          setArtifacts((prev) => [updatedArt, ...prev]);
          const count = (updatedArt.source_data?.simulations as any[])?.length ?? 0;
          appendChat('assistant', `Matched ${count} interactive simulation(s) for "${text}".`, 'simulations');
        }
      } catch (err: any) {
        appendChat('assistant', `Simulation update failed: ${err?.message || 'error'}`, 'simulations');
      } finally {
        setSideChatBusy(false);
      }
    }
  };

  // Cycle placeholder text every 3.5s when textarea is empty
  useEffect(() => {
    if (promptText.trim()) return;
    const timer = setInterval(() => {
      setPlaceholderIdx(i => (i + 1) % PLACEHOLDERS.length);
      setPlaceholderKey(k => k + 1);
    }, 3500);
    return () => clearInterval(timer);
  }, [promptText]);

  // Tools dynamic metadata
  const [registeredTools, setRegisteredTools] = useState<ToolMetadata[]>([]);
  const [llmMode, setLlmModeState] = useState<LlmModeState | null>(null);
  const [isSwitchingLlm, setIsSwitchingLlm] = useState(false);
  const [llmSwitchMsg, setLlmSwitchMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const libraryFileInputRef = useRef<HTMLInputElement | null>(null);

  // Load projects and dynamic tools on startup
  useEffect(() => {
    loadProjects();
    fetchTools().then(setRegisteredTools).catch(() => []);
    getLlmMode().then(setLlmModeState).catch(() => null);
  }, []);

  useEffect(() => {
    if (activeView === 'settings') {
      getLlmMode().then(setLlmModeState).catch(() => null);
    }
  }, [activeView]);

  const handleSwitchLlm = async (provider: 'google' | 'ollama', ollamaModel?: string) => {
    setIsSwitchingLlm(true);
    setLlmSwitchMsg(null);
    try {
      const updated = await setLlmMode(provider, ollamaModel);
      setLlmModeState(updated);
      setLlmSwitchMsg(
        `Switched to ${provider === 'google' ? `Gemini (${updated.google_model})` : `Local Ollama (${updated.ollama_model})`}` +
        (updated.presenton_synced ? ' · Presenton synced' : '')
      );
    } catch (err: any) {
      setLlmSwitchMsg(err?.message || 'Failed to switch model provider');
    } finally {
      setIsSwitchingLlm(false);
    }
  };

  // When project changes, load its passages and artifacts
  useEffect(() => {
    if (selectedProject) {
      fetchPassages(selectedProject.project_id).then(setPassages);
      fetchProject(selectedProject.project_id).then((p) => {
        if (p.artifacts) {
          const sorted = Object.values(p.artifacts).sort(
            (a, b) => new Date(b.updated_at || b.created_at || 0).getTime() - new Date(a.updated_at || a.created_at || 0).getTime()
          );
          setArtifacts(sorted);
          const latestSlide = sorted.find((a) => a.tool_name === 'slides');
          if (latestSlide) setSelectedSlideArtifact(latestSlide);
        }
      });
    } else {
      setPassages({});
      setArtifacts([]);
    }
  }, [selectedProject?.project_id]);

  const loadProjects = async () => {
    try {
      const data = await fetchProjects();
      setProjects(data);
      const urlParams = new URLSearchParams(window.location.search);
      const parsedPath = parseNavFromLocation(window.location.pathname, window.location.search);
      const projParam = urlParams.get('project') || parsedPath.projectId;
      const viewParam = urlParams.get('view');
      const darkParam = urlParams.get('dark');

      if (darkParam === '1' || darkParam === 'true') {
        setIsDarkMode(true);
      }

      // Do NOT auto-bind to a legacy chapter on home page:
      // Only select a project if explicitly requested in URL query params or if directly opening studio
      let matchedProj = data.find((p) => p.project_id === projParam) || null;
      if (!matchedProj && viewParam === 'studio') {
        matchedProj = data.find((p) => Object.values(p.artifacts || {}).some(a => a.tool_name === 'slides')) || null;
      }

      if (matchedProj) {
        setSelectedProject(matchedProj);
        if (matchedProj.artifacts) {
          const slideArts = Object.values(matchedProj.artifacts)
            .filter((a) => a.tool_name === 'slides')
            .sort(
              (a, b) =>
                new Date(b.updated_at || b.created_at || 0).getTime() -
                new Date(a.updated_at || a.created_at || 0).getTime()
            );
          if (slideArts[0]) setSelectedSlideArtifact(slideArts[0]);
        }
      } else {
        setSelectedProject(null);
      }

      if (viewParam === 'studio') {
        setActiveView('studio');
      }
    } catch (err) {
      console.error('Failed to load projects', err);
    }
  };

  const handleCreateProject = async (name: string) => {
    if (!name.trim()) return null;
    try {
      const p = await createProject(name.trim());
      setProjects((prev) => [p, ...prev]);
      setSelectedProject(p);
      return p;
    } catch (err) {
      console.error('Failed to create project', err);
      return null;
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || !e.target.files[0]) return;
    const file = e.target.files[0];
    setIsUploading(true);
    try {
      let targetProj = selectedProject;
      if (!targetProj) {
        const fallbackName = file.name.replace(/\.[^/.]+$/, '');
        targetProj = await handleCreateProject(fallbackName);
      }
      if (targetProj) {
        await uploadChapterFile(targetProj.project_id, file);
        const updated = await fetchProject(targetProj.project_id);
        setSelectedProject(updated);
        const newPassages = await fetchPassages(targetProj.project_id);
        setPassages(newPassages);
      }
    } finally {
      setIsUploading(false);
      if (libraryFileInputRef.current) libraryFileInputRef.current.value = '';
    }
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setAttachedFile(e.target.files[0]);
    }
  };

  const copyPassageRef = (pId: string) => {
    navigator.clipboard.writeText(`[${pId}]`);
    setCopiedPassageId(pId);
    setTimeout(() => setCopiedPassageId(null), 1500);
  };

  const handleSendPrompt = async (forcedTopic?: string) => {
    const rawPrompt = (forcedTopic || promptText).trim();
    if (!rawPrompt && !attachedFile && !selectedProject) {
      alert('Please type what you would like to teach or ask OMNIX.');
      return;
    }

    const inputToRoute = rawPrompt || attachedFile?.name.replace(/\.[^/.]+$/, '') || selectedProject?.name || 'Classroom Presentation';
    setIsGenerating(true);

    try {
      // 1. Invoke the Main LLM router to classify intent and extract clean topic
      const decision = await routeCapabilityPrompt(
        inputToRoute,
        selectedCapability,
        selectedProject?.project_id
      );

      const topicToUse = decision.topic || inputToRoute;

      // 2. Auto-provision project workspace if none is currently selected
      let currentProj = selectedProject;
      if (!currentProj) {
        currentProj = await handleCreateProject(topicToUse.slice(0, 40));
      }

      if (attachedFile && currentProj) {
        await uploadChapterFile(currentProj.project_id, attachedFile);
        const updated = await fetchProject(currentProj.project_id);
        setSelectedProject(updated);
        const newPassages = await fetchPassages(currentProj.project_id);
        setPassages(newPassages);
        setAttachedFile(null);
      }

      // 3. Intelligently route to the target capability engine (and carry main chat forward!)
      appendChat('user', inputToRoute, decision.capability);

      if (decision.capability === 'slides') {
        setSelectedProject(currentProj);
        setPromptText(topicToUse);
        appendChat('assistant', `Opening Slide Studio (Presenton) for "${topicToUse}". Use this side chat to request slide edits anytime.`, 'slides');
        setActiveView('studio');
        return;
      }

      if (decision.capability === 'video') {
        setSelectedProject(currentProj);
        setPromptText(topicToUse);
        setVideoTopic(topicToUse);
        appendChat('assistant', `Opening Video Studio for "${topicToUse}".`, 'video');
        setActiveView('video');
        return;
      }

      // Simulations: run tool then open Studio
      if (decision.capability === 'simulations') {
        if (!currentProj) throw new Error('Project workspace could not be initialized.');
        const newArtifact = await runTool('simulations', currentProj.project_id, {
          topic: topicToUse,
          subject: currentProj.outline?.subject || 'General Science',
          grade_level: currentProj.outline?.grade_level || 'Grade 10',
        });
        setSimArtifact(newArtifact);
        setSimInitialId(undefined);
        appendChat('assistant', `Matched interactive STEM simulations for "${topicToUse}".`, 'simulations');
        setActiveView('simulations');
        setArtifacts((prev) => [newArtifact, ...prev]);
        setPromptText('');
        return;
      }

      // Otherwise, execute the tool directly (quizzes, video, diagrams)
      if (!currentProj) {
        throw new Error('Project workspace could not be initialized.');
      }

      let brief: any = {
        topic: topicToUse,
        subject: currentProj.outline?.subject || 'General Science',
        grade_level: currentProj.outline?.grade_level || 'Grade 10',
        ...(decision.parameters || {}),
      };

      if (decision.capability === 'quizzes') {
        brief = {
          ...brief,
          num_questions: decision.parameters?.num_questions || 5,
          quiz_types: ['multiple_choice', 'flashcard', 'true_false'],
          difficulty: decision.parameters?.difficulty || 'intermediate',
        };
      }

      const newArtifact = await runTool(decision.capability, currentProj.project_id, brief);
      setArtifacts((prev) => [newArtifact, ...prev]);
      setPromptText('');
      loadProjects();
    } catch (err: any) {
      alert(`Generation failed: ${err.message}`);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDeleteProject = async (projectId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this project?')) return;
    try {
      await deleteProject(projectId);
      setProjects((prev) => prev.filter((p) => p.project_id !== projectId));
      if (selectedProject?.project_id === projectId) {
        setSelectedProject(null);
        setArtifacts([]);
        setPassages({});
      }
    } catch (err: any) {
      alert(`Failed to delete project: ${err.message}`);
    }
  };

  const filteredPassages = Object.entries(passages).filter(([id, text]) => {
    const q = passageSearch.toLowerCase();
    return id.toLowerCase().includes(q) || text.toLowerCase().includes(q);
  });

  const filteredProjects = projects.filter((p) => {
    const q = projectSearch.toLowerCase();
    const matchesSearch = p.name.toLowerCase().includes(q) || (p.source_filename && p.source_filename.toLowerCase().includes(q));
    if (!matchesSearch) return false;

    if (libraryFilter === 'slides') {
      return (
        p.project_id.startsWith('pres-') ||
        (p.artifacts && Object.values(p.artifacts).some((a) => a.tool_name === 'slides'))
      );
    }
    if (libraryFilter === 'grounded') {
      return Boolean(p.source_filename);
    }
    if (libraryFilter === 'quizzes') {
      return Boolean(p.artifacts && Object.values(p.artifacts).some((a) => a.tool_name === 'quizzes'));
    }
    return true;
  });

  // Render Home View: Replit / Lovable / Bolt AI-First Hero Creator
  const renderHomeView = () => {
    return (
      <div className="flex flex-col min-h-screen relative overflow-hidden">
        {/* Subtle Ambient Radial Backlight Glow (Lovable/Bolt style) */}
        <div className="absolute top-20 left-1/2 -translate-x-1/2 w-[800px] h-[500px] pointer-events-none -z-0 lovable-glow opacity-80" />

        {/* Top Header Bar */}
        <header
          className="h-14 px-6 sm:px-10 border-b border-border bg-surface-canvas/85 backdrop-blur-md flex items-center justify-between sticky top-0 z-30 transition-colors"
        >
          {/* Left: Minimal workspace indicator */}
          <div className="flex items-center gap-2 text-caption text-content-muted">
            <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
            <span className="font-medium text-content">Workspace Ready</span>
          </div>

          {/* Right Header Controls */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsDarkMode(!isDarkMode)}
              aria-label={isDarkMode ? "Switch to Light Theme" : "Switch to Dark Theme"}
              className="p-2 rounded-lg border border-border bg-surface text-content hover:bg-surface-subtle shadow-subtle transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              title="Toggle Light/Dark Theme"
            >
              {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-content-muted" />}
            </button>

            <input
              type="file"
              ref={fileInputRef}
              accept=".pdf,.docx,.txt"
              onChange={handleFileSelected}
              className="hidden"
            />
          </div>
        </header>

        {/* Centered Bolt / Lovable Hero Stage */}
        <main className="w-full max-w-5xl xl:max-w-6xl mx-auto px-5 sm:px-8 py-5 sm:py-6 text-center space-y-5 z-10 min-w-0">
          {/* Hero Header (Sub-badge removed, better high-impact title and subtitle per feedback) */}
          <div className="space-y-2.5">
            <h1 className="text-3xl sm:text-4xl lg:text-[2.65rem] font-black tracking-tight text-slate-900 dark:text-white leading-[1.12]">
              What would you like to teach{" "}
              <span className="bg-gradient-to-r from-[#FF5C00] via-orange-500 to-amber-500 bg-clip-text text-transparent">
                today?
              </span>
            </h1>
            <p className="text-sm max-w-xl mx-auto text-slate-600 dark:text-slate-400 leading-relaxed font-normal">
              Type any lesson topic, concept, or test question. OMNIX automatically routes and builds your presentation slides, interactive assessments, or visual explainers.
            </p>
          </div>

          {/* The Iconic Bolt / Lovable Floating Prompt Capsule */}
          {/* Floating Prompt Capsule (morphs seamlessly into StudioSideChat composer via View Transitions) */}
          <div
            style={{ viewTransitionName: 'omnix-chat-box' } as React.CSSProperties}
            className="relative w-full max-w-2xl xl:max-w-3xl mx-auto group"
          >
            {/* Ambient Backlight Glow behind Capsule */}
            <div className="absolute -inset-1 rounded-xl bg-gradient-to-r from-[#FF5C00]/20 via-amber-500/15 to-orange-600/20 blur-xl opacity-75 group-hover:opacity-100 transition-opacity -z-10" />

            <div
              className={`p-3 sm:p-4 rounded-xl border shadow-2xl transition-all ${isDarkMode
                ? "bg-slate-900/90 border-slate-700/80 backdrop-blur-xl"
                : "bg-white/95 border-slate-200/90 backdrop-blur-xl shadow-slate-200/50"
                }`}
            >
              {/* Text Input Field */}
              <div className="px-2 pt-1 pb-2">
                <textarea
                  rows={2}
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSendPrompt();
                    }
                  }}
                  key={placeholderKey}
                  placeholder={PLACEHOLDERS[placeholderIdx]}
                  className="w-full bg-transparent text-sm sm:text-base focus:outline-none placeholder:text-content-muted placeholder:transition-all placeholder:duration-500 resize-none leading-relaxed placeholder-animate"
                />
              </div>

              {/* Bottom Capsule Control Row */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/80 gap-2">
                {/* Left Attachment Button & Attached Document Badge */}
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="p-2 rounded-xl text-slate-400 hover:text-brand hover:bg-orange-50 dark:hover:bg-slate-800 transition-colors"
                    title="Attach Reference Document (PDF / DOCX)"
                  >
                    <Plus className="w-4 h-4" />
                  </button>

                  {attachedFile && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-orange-50 dark:bg-orange-950/30 border border-brand/30 text-xs font-medium text-brand">
                      <Paperclip className="w-3 h-3" />
                      <span className="truncate max-w-[140px]">{attachedFile.name}</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setAttachedFile(null);
                        }}
                        className="hover:text-red-500 p-0.5 rounded"
                        title="Remove attached file"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Right: Single Canonical Composer Mode Selector (ADR-003) & Primary Build CTA */}
                <div className="flex items-center gap-2 flex-wrap justify-end">
                  <div
                    role="radiogroup"
                    aria-label="Output mode"
                    className="flex items-center gap-1 p-0.5 rounded-lg bg-surface-subtle border border-border"
                  >
                    {[
                      { id: "all" as CapabilityType, label: "Auto", icon: Sparkles },
                      { id: "slides" as CapabilityType, label: "Slides", icon: Presentation },
                      { id: "video" as CapabilityType, label: "Video", icon: Video },
                      { id: "quizzes" as CapabilityType, label: "Quizzes", icon: FileQuestion },
                      { id: "simulations" as CapabilityType, label: "Sims", icon: FlaskConical },
                    ].map((cap) => {
                      const Icon = cap.icon;
                      const isSelected = selectedCapability === cap.id;
                      return (
                        <button
                          key={cap.id}
                          type="button"
                          role="radio"
                          aria-checked={isSelected}
                          onClick={() => setSelectedCapability(cap.id)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${isSelected
                            ? "bg-surface text-content ring-1 ring-brand/60 shadow-subtle font-semibold"
                            : "text-content-muted hover:text-content hover:bg-surface/60"
                            }`}
                        >
                          <Icon className={`w-3.5 h-3.5 ${isSelected ? "text-brand" : "text-content-subtle"}`} />
                          <span>{cap.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {selectedCapability !== "all" && (
                    <button
                      type="button"
                      onClick={() => setSelectedCapability("all")}
                      aria-label="Reset output mode to Auto"
                      title="Reset to Auto routing"
                      className="p-1.5 rounded-lg text-content-muted hover:text-content hover:bg-surface-subtle transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleSendPrompt()}
                    disabled={isGenerating}
                    className="px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover active:bg-brand-active text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-brand transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                  >
                    {isGenerating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5" />
                    )}
                    <span>{isGenerating ? "Building..." : "Build"}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Teacher-Ready Templates (Bento Cards) */}
          <div className="pt-4 text-left space-y-3 w-full">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  Teacher-ready templates
                </h3>
                <p className="text-xs text-slate-500">
                  Click any template to load prompt into creator box above.
                </p>
              </div>

              <button
                onClick={() => setActiveView("studio")}
                className="text-xs font-semibold text-brand hover:underline flex items-center gap-1"
              >
                <span>Open Full Slide Studio</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Fluid responsive template grid (1/2/3 columns, line-clamp-2 titles) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {/* SLIDES */}
              <button
                onClick={() => {
                  setSelectedCapability("slides");
                  setPromptText("Create a 6-slide classroom lecture presentation with clear learning objectives, core concepts, and teacher speaker notes for each slide.");
                }}
                className={`flex items-start gap-3 p-3 rounded-xl border text-left group transition-all ${isDarkMode
                  ? "bg-surface border-slate-800 hover:border-brand/50 hover:bg-surface-subtle"
                  : "bg-white border-slate-200/90 hover:border-brand/50 hover:bg-orange-50/40 shadow-xs"
                  }`}
              >
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-brand/10 mt-0.5">
                  <Presentation className="w-4 h-4 text-brand" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-brand">Slides</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-brand group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-2 text-content">Classroom Lecture Deck</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-2 mt-0.5">6 slides with speaker notes & textbook citations.</p>
                </div>
              </button>

              {/* VIDEO */}
              <button
                onClick={() => {
                  setSelectedCapability("video");
                  setPromptText("Generate a 2D Manim physics animation with synchronized Kokoro TTS voiceover explaining key equations.");
                }}
                className={`flex items-start gap-3 p-3 rounded-xl border text-left group transition-all ${isDarkMode
                  ? "bg-surface border-slate-800 hover:border-blue-500/50 hover:bg-surface-subtle"
                  : "bg-white border-slate-200/90 hover:border-blue-500/50 hover:bg-blue-50/30 shadow-xs"
                  }`}
              >
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-blue-500/10 mt-0.5">
                  <Video className="w-4 h-4 text-blue-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-blue-500">Video</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-blue-500 group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-2 text-content">STEM Animated Explainer</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-2 mt-0.5">2D Manim animations with synchronized voiceover.</p>
                </div>
              </button>

              {/* QUIZZES */}
              <button
                onClick={() => {
                  setSelectedCapability("quizzes");
                  setPromptText("Create a 4-question formative assessment with multiple choice, true/false, and flashcard revision cards.");
                }}
                className={`flex items-start gap-3 p-3 rounded-xl border text-left group transition-all ${isDarkMode
                  ? "bg-surface border-slate-800 hover:border-emerald-500/50 hover:bg-surface-subtle"
                  : "bg-white border-slate-200/90 hover:border-emerald-500/50 hover:bg-emerald-50/30 shadow-xs"
                  }`}
              >
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-emerald-500/10 mt-0.5">
                  <FileQuestion className="w-4 h-4 text-emerald-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-500">Quizzes</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-emerald-500 group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-2 text-content">Interactive Quiz & Cards</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-2 mt-0.5">Offline MCQs, true/false, and revision flashcards.</p>
                </div>
              </button>

              {/* DIAGRAMS */}
              <button
                onClick={() => {
                  setSelectedCapability("diagrams");
                  setPromptText("Build a structured concept flowchart organizing the main topics and subordinate definitions.");
                }}
                className={`flex items-start gap-3 p-3 rounded-xl border text-left group transition-all ${isDarkMode
                  ? "bg-surface border-slate-800 hover:border-purple-500/50 hover:bg-surface-subtle"
                  : "bg-white border-slate-200/90 hover:border-purple-500/50 hover:bg-purple-50/30 shadow-xs"
                  }`}
              >
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-purple-500/10 mt-0.5">
                  <Network className="w-4 h-4 text-purple-500" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-purple-500">Diagrams</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-purple-500 group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-2 text-content">Concept Mind Map</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-2 mt-0.5">Visual flowchart linking key domain concepts.</p>
                </div>
              </button>

              {/* SIMULATIONS */}
              <button
                onClick={() => {
                  setSelectedCapability("simulations");
                  setPromptText("Find interactive STEM simulations for this chapter so students can explore concepts with adjustable parameters.");
                }}
                className={`flex items-start gap-3 p-3 rounded-xl border text-left group transition-all ${isDarkMode
                  ? "bg-surface border-slate-800 hover:border-brand/50 hover:bg-surface-subtle"
                  : "bg-white border-slate-200/90 hover:border-brand/50 hover:bg-orange-50/40 shadow-xs"
                  }`}
              >
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-brand/10 mt-0.5">
                  <FlaskConical className="w-4 h-4 text-brand" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-brand">Simulations</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-brand group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-2 text-content">Interactive STEM Lab</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-2 mt-0.5">Adjustable classroom labs for physics & math.</p>
                </div>
              </button>

              {/* 3D STUDIO */}
              <button
                onClick={() => setActiveView("model3d")}
                className={`flex items-start gap-3 p-3 rounded-xl border text-left group transition-all ${isDarkMode
                  ? "bg-surface border-slate-800 hover:border-amber-500/50 hover:bg-surface-subtle"
                  : "bg-white border-slate-200/90 hover:border-amber-500/50 hover:bg-amber-50/40 shadow-xs"
                  }`}
              >
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-amber-500/10 mt-0.5">
                  <Box className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">3D Models</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-amber-500 group-hover:translate-x-0.5 transition-all shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-2 text-content">3D Studio (FLUX + TRELLIS)</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-2 mt-0.5">Preview images & build interactive 3D models.</p>
                </div>
              </button>
            </div>
          </div>

          {/* Visual Asset Library Sneak Peek (4-column gallery matching OMNIX Warm Academic / Warm Obsidian theme) */}
          {(() => {
            type ShowcaseCard = {
              id: string;
              title: string;
              subtitle: string;
              category: 'simulations' | '3d' | 'slides' | 'video' | 'quizzes';
              badge: string;
              imageUrl?: string;
              accentBg: string;
              onClick: () => void;
            };

            const simCards: ShowcaseCard[] = showcaseSims.slice(0, 4).map((sim) => ({
              id: `sim_${sim.id}`,
              title: sim.title,
              subtitle: `${sim.subject} · Interactive Lab`,
              category: 'simulations',
              badge: 'SIMULATION',
              imageUrl: sim.thumbnail ? `/sims/${sim.source}/${sim.thumbnail}` : undefined,
              accentBg: 'from-blue-600/25 to-emerald-600/25',
              onClick: () => {
                const syntheticArt: Artifact = {
                  id: `showcase_${sim.id}`,
                  tool_name: 'simulations',
                  project_id: selectedProject?.project_id || 'showcase',
                  status: 'approved',
                  files: [],
                  source_data: {
                    title: sim.title,
                    simulations: showcaseSims.length > 0 ? showcaseSims : [sim],
                    match_scores: {},
                    matcher_mode: 'showcase',
                  },
                  grounding_refs: [],
                  cost_estimate_usd: 0,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                };
                setSimArtifact(syntheticArt);
                setSimInitialId(sim.id);
                setActiveView('simulations');
              },
            }));

            const model3DCards: ShowcaseCard[] =
              showcase3D.length > 0
                ? showcase3D.slice(0, 4).map((m, idx) => ({
                    id: `3d_${m.id}`,
                    title: `3D Asset #${idx + 1} (${m.id.slice(0, 6)})`,
                    subtitle: `${m.size_kb} KB · A40 TRELLIS .glb`,
                    category: '3d',
                    badge: '3D MODEL',
                    imageUrl: m.thumbnail_url || undefined,
                    accentBg: 'from-[#FF5C00]/25 to-amber-500/20',
                    onClick: () => {
                      setInitial3DGlbUrl(m.download_url);
                      setInitial3DGlbLabel(`3D Asset ${m.id.slice(0, 6)}`);
                      setActiveView('model3d');
                    },
                  }))
                : [
                    {
                      id: '3d_demo_heart',
                      title: 'Human Heart Cross-Section',
                      subtitle: 'High-Fidelity PBR · A40 TRELLIS',
                      category: '3d',
                      badge: '3D MODEL',
                      accentBg: 'from-[#FF5C00] via-[#E04E00] to-[#18181B]',
                      onClick: () => {
                        setStudio3DPrompt('Detailed anatomical human heart 3D educational model');
                        setActiveView('model3d');
                      },
                    },
                    {
                      id: '3d_demo_cell',
                      title: 'Eukaryotic Plant Cell',
                      subtitle: 'Cutaway Ready · Classroom 3D',
                      category: '3d',
                      badge: '3D MODEL',
                      accentBg: 'from-emerald-700 via-teal-800 to-[#151413]',
                      onClick: () => {
                        setStudio3DPrompt('3D educational model of a eukaryotic plant cell');
                        setActiveView('model3d');
                      },
                    },
                  ];

            const curatedCards: ShowcaseCard[] = [
              {
                id: 'slide_newton',
                title: "Newton's Laws of Motion",
                subtitle: '6-Slide Academic Deck · Presenton',
                category: 'slides',
                badge: 'SLIDES',
                accentBg: 'from-[#FF5C00] to-[#B83B00]',
                onClick: () => {
                  setPromptText("Newton's Laws of Motion classroom lecture deck with diagrams and speaker notes");
                  setSelectedCapability('slides');
                  setActiveView('studio');
                },
              },
              {
                id: 'video_wave',
                title: 'Wave Interference & Optics',
                subtitle: 'Manim STEM Explainer · Kokoro TTS',
                category: 'video',
                badge: 'VIDEO',
                accentBg: 'from-[#18181B] via-[#1E293B] to-[#2563EB]',
                onClick: () => {
                  setVideoTopic('Wave Interference and Young Double Slit Experiment');
                  setActiveView('video');
                },
              },
              {
                id: 'quiz_chem',
                title: 'Chemical Bonding Check',
                subtitle: 'Offline HTML5 Quiz & Flashcards',
                category: 'quizzes',
                badge: 'QUIZ',
                accentBg: 'from-[#FAF7F2] via-orange-100 to-amber-200',
                onClick: () => {
                  setSelectedCapability('quizzes');
                  setPromptText('Create a 5-question interactive quiz and flashcards on Chemical Bonding');
                },
              },
              {
                id: 'slide_thermo',
                title: 'Laws of Thermodynamics',
                subtitle: 'Editorial Visual Theme · Grounded',
                category: 'slides',
                badge: 'SLIDES',
                accentBg: 'from-[#1E1D1B] via-[#32302C] to-[#FF5C00]/80',
                onClick: () => {
                  setPromptText('Laws of Thermodynamics with entropy examples and teacher notes');
                  setSelectedCapability('slides');
                  setActiveView('studio');
                },
              },
            ];

            const allCards: ShowcaseCard[] = [
              ...simCards.slice(0, 2),
              ...model3DCards.slice(0, 2),
              ...curatedCards,
              ...simCards.slice(2),
              ...model3DCards.slice(2),
            ];

            const visibleCards = (
              showcaseTab === 'featured'
                ? allCards
                : allCards.filter((c) => c.category === showcaseTab)
            ).slice(0, 8);

            const tabs: { id: typeof showcaseTab; label: string }[] = [
              { id: 'featured', label: 'Featured' },
              { id: 'simulations', label: 'Simulations' },
              { id: '3d', label: '3D Models' },
              { id: 'slides', label: 'Slides' },
              { id: 'video', label: 'Videos' },
              { id: 'quizzes', label: 'Quizzes' },
            ];

            return (
              <section className="pt-4 text-left space-y-4 w-full min-w-0">
                {/* Header + Filter Pills (matching reference layout in OMNIX tokens) */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <h3 className="text-base sm:text-lg font-bold tracking-tight text-content dark:text-[#F5F2EB]">
                    Get started with ready assets
                  </h3>
                  <div className="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="Asset categories">
                    {tabs.map((tab) => {
                      const active = showcaseTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setShowcaseTab(tab.id)}
                          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                            active
                              ? 'bg-surface text-content border-brand ring-1 ring-brand/40 shadow-subtle'
                              : 'bg-surface text-content-muted border-border hover:border-border-strong hover:text-content'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4-Column Replit-Style Visual Card Grid (16:9 unobstructed thumbnail + hover CTA + clean body + hairline footer) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {visibleCards.map((card) => {
                    const sourceLabel =
                      card.category === 'simulations'
                        ? 'Macedonia Lab'
                        : card.category === '3d'
                          ? 'A40 TRELLIS'
                          : card.category === 'slides'
                            ? 'Slide Studio'
                            : card.category === 'video'
                              ? 'Manim + Kokoro'
                              : 'H5P Offline';
                    const ctaLabel =
                      card.category === 'simulations'
                        ? 'Launch Lab'
                        : card.category === '3d'
                          ? 'Open 3D View'
                          : 'Use Template';
                    return (
                      <div
                        key={card.id}
                        onClick={card.onClick}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            card.onClick();
                          }
                        }}
                        className={`group rounded-xl border overflow-hidden text-left flex flex-col cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl ${
                          isDarkMode
                            ? 'bg-surface border-border hover:border-brand/60'
                            : 'bg-white border-border hover:border-brand/60 shadow-sm'
                        }`}
                      >
                        {/* Zone 1: Clean 16:9 Upper Preview Container with Corner Badge & Hover Action Overlay */}
                        <div
                          className={`relative aspect-video w-full overflow-hidden ${
                            card.category === '3d'
                              ? 'bg-white dark:bg-surface-canvas'
                              : isDarkMode
                                ? 'bg-surface-canvas'
                                : 'bg-surface-canvas'
                          }`}
                        >
                          <span className="absolute top-2 left-2 z-10 text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#18181B]/75 text-white backdrop-blur-sm">
                            {card.badge}
                          </span>
                          {card.imageUrl ? (
                            <MediaThumb
                              src={card.imageUrl}
                              alt={card.title}
                              fit={card.category === '3d' ? 'contain' : 'cover'}
                              className="w-full h-full"
                              imgClassName="transition-transform duration-200 group-hover:scale-105"
                              fallbackLabel={card.title}
                            />
                          ) : (
                            /* Crisp Miniature App-Frame Preview for Slides / Video / Quiz */
                            <div className={`w-full h-full bg-gradient-to-br ${card.accentBg} p-3.5 flex flex-col justify-end transition-transform duration-300 group-hover:scale-105`}>
                              <div className="rounded-lg bg-white/15 backdrop-blur-sm border border-white/20 p-2.5 space-y-1.5">
                                <div className="h-1.5 w-1/3 rounded bg-brand" />
                                <div className="h-2 w-4/5 rounded bg-white/80" />
                                <div className="h-1.5 w-3/5 rounded bg-white/45" />
                              </div>
                            </div>
                          )}

                          {/* Replit-style Hover Scrim + Centered Orange CTA Pill */}
                          <div className="absolute inset-0 bg-black/40 backdrop-blur-[1px] opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center z-10">
                            <span className="px-3.5 py-1.5 rounded-xl bg-brand text-white text-xs font-bold shadow-lg flex items-center gap-1.5">
                              <span>{ctaLabel}</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </span>
                          </div>
                        </div>

                        {/* Zone 2: Full-Width Clean Card Body Below Thumbnail */}
                        <div className="p-3.5 flex-1 flex flex-col gap-0.5">
                          <h4 className="font-semibold text-xs sm:text-sm tracking-tight leading-snug text-content dark:text-[#F5F2EB] line-clamp-1">
                            {card.title}
                          </h4>
                          <p className="text-xs text-content-muted dark:text-content-muted line-clamp-1">
                            {card.subtitle}
                          </p>
                        </div>

                        {/* Zone 3: Hairline Footer Attribution Bar */}
                        <div
                          className={`px-3.5 py-2.5 border-t flex items-center justify-between text-xs ${
                            isDarkMode
                              ? 'border-border text-slate-400'
                              : 'border-border/80 text-content-muted'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="w-5 h-5 rounded-full bg-brand/15 text-brand flex items-center justify-center shrink-0">
                              {card.category === 'simulations' && <FlaskConical className="w-3 h-3" />}
                              {card.category === '3d' && <Box className="w-3 h-3" />}
                              {card.category === 'slides' && <Presentation className="w-3 h-3" />}
                              {card.category === 'video' && <Video className="w-3 h-3" />}
                              {card.category === 'quizzes' && <FileQuestion className="w-3 h-3" />}
                            </span>
                            <span className="font-medium truncate">{sourceLabel}</span>
                          </div>
                          <span className="text-xs font-mono text-slate-400 group-hover:text-brand transition-colors shrink-0">
                            Open →
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Subtle bottom fade peek + centered Browse all CTA */}
                <div className="relative pt-2 flex justify-center">
                  <button
                    onClick={() => {
                      if (showcaseTab === '3d') setActiveView('model3d');
                      else if (showcaseTab === 'slides') setActiveView('studio');
                      else if (showcaseTab === 'video') setActiveView('video');
                      else setShowSimLibrary(true);
                    }}
                    className="px-5 py-2 rounded-xl border border-brand text-brand hover:bg-brand hover:text-white text-xs font-semibold transition-colors shadow-sm"
                  >
                    Browse all
                  </button>
                </div>
              </section>
            );
          })()}

          {/* Recent Deliverables (Replit / Bolt Style Cards) */}
          {artifacts.length > 0 && (
            <div className="pt-4 text-left space-y-3 w-full">
              <div className="flex items-center justify-between">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  Your Deliverables ({artifacts.length})
                </h3>
                <span className="text-xs text-slate-400 font-mono">Ready for classroom projection</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3.5">
                {artifacts.slice(0, 4).map((art) => {
                  const isSlide = art.tool_name === "slides";
                  const isSimulation = art.tool_name === "simulations";
                  const slideCount = art.source_data?.slides?.length || 4;
                  const pptxFile = art.files.find((f) => f.endsWith(".pptx"));
                  const htmlFile = art.files.find((f) => f.endsWith(".html"));
                  const simCount = (art.source_data?.simulations as any[])?.length ?? 0;

                  return (
                    <div
                      key={art.id}
                      className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 bolt-card ${isDarkMode ? "bg-slate-900/80 border-slate-800" : "bg-white border-slate-200 shadow-sm"
                        }`}
                    >
                      <div className="flex items-center gap-3 truncate">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isSlide ? "bg-brand/10 text-brand" : isSimulation ? "bg-brand/10 text-brand" : "bg-blue-500/10 text-blue-500"
                            }`}
                        >
                          {isSlide ? <Presentation className="w-4 h-4" /> : isSimulation ? <FlaskConical className="w-4 h-4" /> : <FileQuestion className="w-4 h-4" />}
                        </div>
                        <div className="truncate">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {art.source_data?.title || (isSlide ? `${selectedProject?.name || "Curriculum"} Deck` : isSimulation ? "Interactive Simulations" : "Assessment")}
                          </p>
                          <p className="text-xs text-slate-400 truncate">
                            {isSlide ? `${slideCount} Slides • Grounded` : isSimulation ? `${simCount} Simulation${simCount !== 1 ? 's' : ''} matched` : "Interactive Assessment"}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isSlide && (
                          <button
                            onClick={() => {
                              setSelectedSlideArtifact(art);
                              setActiveView("studio");
                            }}
                            className="px-2.5 py-1 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold"
                          >
                            Studio →
                          </button>
                        )}
                        {isSimulation && (
                          <button
                            onClick={() => {
                              setSimArtifact(art);
                              setSimInitialId(undefined);
                              setActiveView("simulations");
                            }}
                            className="px-2.5 py-1 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold"
                          >
                            Studio →
                          </button>
                        )}
                        {pptxFile && selectedProject && (
                          <a
                            href={`/api/projects/${selectedProject.project_id}/files/${pptxFile}`}
                            download
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-black dark:hover:text-white"
                            title="Download .pptx"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {htmlFile && selectedProject && (
                          <a
                            href={`/api/projects/${selectedProject.project_id}/files/${htmlFile}`}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-black dark:hover:text-white"
                            title="Play Quiz"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </main>

        {/* Clean Modern Minimalist Footer */}
        <footer className="py-6 text-center text-xs text-slate-400 border-t border-slate-200/60 dark:border-slate-800/60 mt-auto z-10">
          OMNIX · IIT Madras / Commonwealth of Learning (COL) Training of Trainers Programme
        </footer>
      </div>
    );
  };


  // Render Tools Catalog View
  const renderToolsView = () => {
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
                className={`p-5 rounded-xl border transition-all flex flex-col justify-between ${isDarkMode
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
              <p className="text-xs text-slate-500">115+ science simulations · 8 math courses · MIT licensed</p>
            </div>
          </div>
          <button
            onClick={() => setShowSimLibrary(true)}
            className="text-xs px-4 py-2 rounded-lg bg-brand hover:bg-brand-hover text-white font-semibold flex items-center gap-1.5 transition-colors"
          >
            <FlaskConical className="w-3.5 h-3.5" />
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

  // Render Library View: Dedicated 2-Column Pedagogical Workspace for Projects & Deliverables
  const renderLibraryView = () => {
    const slideArtifact = selectedProject ? (
      artifacts.find(a => a.tool_name === 'slides') ||
      (selectedProject.artifacts && Object.values(selectedProject.artifacts).find(a => a.tool_name === 'slides'))
    ) : null;
    const presentonUrl = slideArtifact?.source_data?.presenton_url || (
      slideArtifact?.source_data?.presentation_id
        ? `http://localhost:5001/presentation?id=${slideArtifact.source_data.presentation_id}`
        : null
    );

    return (
      <div className="max-w-[1680px] w-full mx-auto px-4 sm:px-8 lg:px-10 py-6 sm:py-10 space-y-6 flex-1 flex flex-col">
        {/* Header bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b" style={{ borderColor: isDarkMode ? '#32302C' : '#E8E2D8' }}>
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="w-6 h-6 text-brand" />
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                Projects & <span className="text-brand">Deliverables Library</span>
              </h2>
            </div>
            <p className={`text-xs sm:text-sm mt-1 ${isDarkMode ? 'text-content-muted' : 'text-content-muted'}`}>
              Keep track of all created projects, launch slide presentations, inspect passages, and review learning materials.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => libraryFileInputRef.current?.click()}
              className="text-xs px-4 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white font-semibold flex items-center gap-1.5 shadow-sm transition-transform active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>{isUploading ? 'Extracting File...' : 'Attach Document'}</span>
            </button>
            <input
              type="file"
              ref={libraryFileInputRef}
              accept=".pdf,.docx,.txt"
              onChange={handleFileUpload}
              className="hidden"
            />
          </div>
        </div>

        {/* 2-Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1 items-start">
          {/* Column 1: Projects Management (Left 4 cols) */}
          <div className={`lg:col-span-4 rounded-xl border p-5 space-y-4 ${isDarkMode ? 'bg-surface/70 border-border' : 'bg-white/80 border-border shadow-sm'
            }`}>
            <div className="flex items-center justify-between">
              <span className={`text-xs font-bold uppercase tracking-wider ${isDarkMode ? 'text-content-muted' : 'text-content-muted'}`}>
                All Projects ({projects.length})
              </span>
            </div>

            {/* Quick Filter Tabs */}
            <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold">
              <button
                onClick={() => setLibraryFilter('all')}
                className={`flex-1 py-1 rounded-lg transition-all ${libraryFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 shadow-sm text-brand'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
              >
                All
              </button>
              <button
                onClick={() => setLibraryFilter('slides')}
                className={`flex-1 py-1 rounded-lg transition-all flex items-center justify-center gap-1 ${libraryFilter === 'slides'
                  ? 'bg-white dark:bg-slate-800 shadow-sm text-brand'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
              >
                <Presentation className="w-3 h-3" />
                <span>Slides</span>
              </button>
              <button
                onClick={() => setLibraryFilter('grounded')}
                className={`flex-1 py-1 rounded-lg transition-all flex items-center justify-center gap-1 ${libraryFilter === 'grounded'
                  ? 'bg-white dark:bg-slate-800 shadow-sm text-brand'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
              >
                <BookOpen className="w-3 h-3" />
                <span>Docs</span>
              </button>
              <button
                onClick={() => setLibraryFilter('quizzes')}
                className={`flex-1 py-1 rounded-lg transition-all flex items-center justify-center gap-1 ${libraryFilter === 'quizzes'
                  ? 'bg-white dark:bg-slate-800 shadow-sm text-brand'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
              >
                <FileQuestion className="w-3 h-3" />
                <span>Quiz</span>
              </button>
            </div>

            {/* New Project Title Input */}
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Create new project title..."
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleCreateProject(newProjectName);
                    setNewProjectName('');
                  }
                }}
                className={`flex-1 text-xs px-3 py-2 rounded-xl border focus:outline-none focus:ring-1 focus:ring-brand ${isDarkMode ? 'bg-surface-canvas border-border' : 'bg-surface-canvas border-border'
                  }`}
              />
              <button
                onClick={() => {
                  handleCreateProject(newProjectName);
                  setNewProjectName('');
                }}
                className="px-3 py-2 bg-brand text-white rounded-xl hover:bg-brand-hover transition-colors"
                title="Create Project"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            {/* Projects Search Filter */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                placeholder="Search projects..."
                value={projectSearch}
                onChange={(e) => setProjectSearch(e.target.value)}
                className={`w-full text-xs pl-8 pr-2.5 py-1.5 rounded-xl border focus:outline-none focus:ring-1 focus:ring-brand ${isDarkMode ? 'bg-surface-canvas border-border' : 'bg-surface-canvas border-border'
                  }`}
              />
            </div>

            {/* Projects List */}
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {filteredProjects.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400 border border-dashed rounded-xl">
                  No projects match the selected filter.
                </div>
              ) : (
                filteredProjects.map((p) => {
                  const isSelected = selectedProject?.project_id === p.project_id;
                  const hasSlides = p.project_id.startsWith('pres-') || (p.artifacts && Object.values(p.artifacts).some((a) => a.tool_name === 'slides'));
                  const hasQuizzes = p.artifacts && Object.values(p.artifacts).some((a) => a.tool_name === 'quizzes');

                  return (
                    <div
                      key={p.project_id}
                      onClick={() => setSelectedProject(p)}
                      className={`p-3 rounded-xl border cursor-pointer transition-all group ${isSelected
                        ? 'bg-brand/10 border-brand shadow-sm'
                        : isDarkMode
                          ? 'bg-surface-canvas/50 border-border hover:border-slate-500'
                          : 'bg-surface-canvas/60 border-border hover:border-slate-400'
                        }`}
                    >
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <h4 className={`text-xs font-bold truncate flex-1 ${isSelected ? 'text-brand' : ''
                          }`}>
                          {p.name}
                        </h4>
                        <button
                          onClick={(e) => handleDeleteProject(p.project_id, e)}
                          className="opacity-0 group-hover:opacity-100 text-slate-400 hover:text-red-500 transition-opacity p-0.5 rounded"
                          title="Delete Project"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Content Badges */}
                      <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                        {hasSlides && (
                          <span className="text-xs px-1.5 py-0.5 rounded bg-orange-500/10 text-brand border border-brand/20 font-semibold flex items-center gap-0.5">
                            <Presentation className="w-2.5 h-2.5" /> Slides
                          </span>
                        )}
                        {p.source_filename && (
                          <span className="text-xs px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 font-mono flex items-center gap-0.5">
                            <CheckCircle2 className="w-2.5 h-2.5" /> Grounded
                          </span>
                        )}
                        {hasQuizzes && (
                          <span className="text-xs px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-500 border border-blue-500/20 font-semibold flex items-center gap-0.5">
                            <FileQuestion className="w-2.5 h-2.5" /> Quiz
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span className="truncate max-w-[150px] font-mono">
                          {p.source_filename ? p.source_filename : hasSlides ? 'Slide Deck' : 'Curriculum Project'}
                        </span>
                        <span>{new Date(p.created_at).toLocaleDateString()}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Column 2: Selected Project Summary, Passages Explorer & Deliverables (Right 8 cols) */}
          <div className="lg:col-span-8 space-y-6">
            {selectedProject ? (
              <>
                {/* Selected Project Header Card */}
                <div className={`p-5 rounded-xl border ${isDarkMode ? 'bg-surface/70 border-border' : 'bg-white/80 border-border shadow-sm'
                  }`}>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-bold tracking-tight">{selectedProject.name}</h3>
                        {selectedProject.source_filename && (
                          <span className="px-2 py-0.5 rounded-full text-xs bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 font-mono flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Indexed & Grounded
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-xs text-slate-400 mt-1 font-mono">
                        <span>Source: {selectedProject.source_filename || 'Prompt-Created Project'}</span>
                        <span>·</span>
                        <span>{Object.keys(passages).length} Indexed Passages</span>
                        <span>·</span>
                        <span>{artifacts.length} Deliverables</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {slideArtifact && (
                        <button
                          onClick={() => {
                            setSelectedSlideArtifact(slideArtifact);
                            setActiveView('studio');
                          }}
                          className="text-xs px-3.5 py-2 rounded-xl bg-brand hover:bg-brand-hover text-white font-semibold flex items-center gap-1.5 transition-transform active:scale-95 shadow-sm"
                        >
                          <Presentation className="w-3.5 h-3.5" />
                          <span>Open in Slide Studio</span>
                        </button>
                      )}

                      {presentonUrl && (
                        <a
                          href={presentonUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-brand text-slate-700 dark:text-slate-300 hover:text-brand flex items-center gap-1 transition-colors"
                          title="Open directly in Presenton port 5001"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Presenton (5001)</span>
                        </a>
                      )}

                      <button
                        onClick={() => {
                          setPromptText(`Generate complete classroom deliverables for ${selectedProject.name}`);
                          setActiveView('home');
                        }}
                        className="text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-black dark:hover:text-white flex items-center gap-1.5 transition-colors"
                      >
                        <span>Use in Prompt</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Searchable Passages Explorer (if document was uploaded) */}
                {selectedProject.source_filename && (
                  <div className={`p-5 rounded-xl border space-y-4 ${isDarkMode ? 'bg-surface/70 border-border' : 'bg-white/80 border-border shadow-sm'
                    }`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-bold tracking-tight flex items-center gap-2">
                          <FileText className="w-4 h-4 text-brand" />
                          <span>Deterministic Grounded Passages</span>
                        </h4>
                        <p className={`text-xs mt-0.5 ${isDarkMode ? 'text-content-muted' : 'text-content-muted'}`}>
                          Passage citations cite exact sentences with zero vector-database overhead.
                        </p>
                      </div>

                      {/* Passage Search */}
                      <div className="relative w-full sm:w-64">
                        <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                        <input
                          type="text"
                          placeholder="Filter passages by text or ID..."
                          value={passageSearch}
                          onChange={(e) => setPassageSearch(e.target.value)}
                          className={`w-full text-xs pl-8 pr-3 py-1.5 rounded-xl border focus:outline-none focus:ring-1 focus:ring-brand ${isDarkMode ? 'bg-surface-canvas border-border' : 'bg-surface-canvas border-border'
                            }`}
                        />
                      </div>
                    </div>

                    {Object.keys(passages).length > 0 ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[360px] overflow-y-auto pr-1">
                        {filteredPassages.map(([pId, text]) => (
                          <div
                            key={pId}
                            onClick={() => copyPassageRef(pId)}
                            className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${isDarkMode
                              ? 'bg-surface-canvas/60 border-border hover:border-brand'
                              : 'bg-surface-canvas/60 border-border hover:border-brand'
                              }`}
                            title="Click to copy citation tag [Pxx-Sxx]"
                          >
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="font-mono text-xs text-brand font-bold">{pId}</span>
                              <span className="text-xs text-slate-400 flex items-center gap-1 font-mono">
                                <Copy className="w-3 h-3" />
                                {copiedPassageId === pId ? 'Copied Citation!' : 'Copy Tag'}
                              </span>
                            </div>
                            <p className={`text-xs line-clamp-3 leading-relaxed ${isDarkMode ? 'text-content-muted' : 'text-slate-600'}`}>
                              {text}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-8 text-center text-xs text-slate-400 border border-dashed rounded-xl">
                        No passages extracted yet. Upload a PDF or DOCX file to extract grounded passages.
                      </div>
                    )}
                  </div>
                )}

                {/* Deliverables Section for Selected Project */}
                {artifacts.length > 0 ? (
                  <div className={`p-5 rounded-xl border space-y-4 ${isDarkMode ? 'bg-surface/70 border-border' : 'bg-white/80 border-border shadow-sm'
                    }`}>
                    <h4 className="text-sm font-bold tracking-tight">
                      Project Deliverables ({artifacts.length})
                    </h4>
                    <div className="space-y-4">
                      {artifacts.map((art) => (
                        <ArtifactCard key={art.id} artifact={art}
                          onOpenSimulationStudio={(artifact, simId) => {
                            setSimArtifact(artifact);
                            setSimInitialId(simId);
                            setActiveView('simulations');
                          }}
                          onBrowseSimulations={() => setShowSimLibrary(true)}
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className={`p-8 text-center rounded-xl border border-dashed ${isDarkMode ? 'border-border text-slate-400' : 'border-border text-slate-500'
                    }`}>
                    <Presentation className="w-8 h-8 mx-auto text-slate-400 mb-2 opacity-50" />
                    <p className="font-semibold text-xs">Ready for Deliverable Generation</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Use this project to generate structured presentation decks, interactive quizzes, or videos.
                    </p>
                    <div className="flex items-center justify-center gap-2 mt-4">
                      <button
                        onClick={() => {
                          setPromptText(`Create a 6-slide presentation on ${selectedProject.name}`);
                          setActiveView('home');
                        }}
                        className="text-xs px-3 py-1.5 rounded-xl bg-brand text-white font-medium hover:bg-brand-hover transition-colors"
                      >
                        Create Presentation
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className={`p-12 text-center rounded-xl border border-dashed ${isDarkMode ? 'border-border text-slate-400' : 'border-border text-slate-500'
                }`}>
                <BookOpen className="w-10 h-10 mx-auto text-slate-400 mb-3 opacity-40" />
                <p className="font-semibold text-sm">No project selected</p>
                <p className="text-xs mt-1">Select an existing project on the left or create a new one to inspect its deliverables.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // Render Settings View
  const renderSettingsView = () => (
    <div className="max-w-5xl xl:max-w-6xl 2xl:max-w-7xl w-full mx-auto px-6 lg:px-10 py-8 sm:py-12 space-y-8 flex-1">
      <div>
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
          Settings & <span className="text-brand">Diagnostics</span>
        </h2>
        <p className={`text-xs sm:text-sm mt-1 ${isDarkMode ? 'text-content-muted' : 'text-content-muted'}`}>
          System health inspection, visual theme preferences, and deterministic pipeline configuration.
        </p>
      </div>

      {/* System Health Diagnostics */}
      <div
        className={`rounded-xl border overflow-hidden ${isDarkMode ? 'bg-surface/70 border-border' : 'bg-white/80 border-border shadow-sm'
          }`}
      >
        <div
          className="p-4 border-b flex items-center justify-between"
          style={{ borderColor: isDarkMode ? '#32302C' : '#E8E2D8' }}
        >
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-brand" />
            <h3 className="font-bold text-xs uppercase tracking-wider">System Capability Status</h3>
          </div>
          <span className="text-xs font-mono text-emerald-500 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
            /api/doctor
          </span>
        </div>
        <div>
          <DoctorBanner />
        </div>
      </div>

      {/* AI Model Provider Switcher (Cloud API vs Local Model) */}
      <div
        className={`p-5 rounded-xl border space-y-4 ${isDarkMode ? 'bg-surface/70 border-border' : 'bg-white/80 border-border shadow-sm'
          }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-brand" />
            <h3 className="font-bold text-xs uppercase tracking-wider">AI Model Provider (API vs Local)</h3>
          </div>
          {llmSwitchMsg && (
            <span className="text-xs font-mono text-emerald-500">{llmSwitchMsg}</span>
          )}
        </div>
        <p className={`text-xs ${isDarkMode ? 'text-content-muted' : 'text-content-muted'}`}>
          Choose between Cloud API (Google Gemini) and your Local Ollama model for OMNIX &amp; Presenton slide generation.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            disabled={isSwitchingLlm || !llmMode?.google_configured}
            onClick={() => handleSwitchLlm('google')}
            className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all flex items-center justify-between disabled:opacity-50 ${llmMode?.active_provider === 'google'
              ? isDarkMode ? 'border-brand bg-brand/10 shadow-sm' : 'border-brand bg-orange-50/50 shadow-sm'
              : isDarkMode ? 'border-border hover:border-slate-500' : 'border-border hover:border-slate-400'
              }`}
          >
            <div>
              <p className="text-xs font-bold">Cloud API · Google Gemini</p>
              <p className="text-xs text-slate-400 font-mono">
                {llmMode?.google_model || 'gemini-3.1-flash-lite-preview'} · {llmMode?.google_configured ? 'Key Ready' : 'No Key'}
              </p>
            </div>
            {llmMode?.active_provider === 'google' && <CheckCircle2 className="w-4 h-4 text-brand shrink-0" />}
          </button>

          <div
            onClick={() => !isSwitchingLlm && llmMode?.ollama_running && handleSwitchLlm('ollama', llmMode?.ollama_model)}
            className={`p-3.5 rounded-xl border transition-all flex flex-col gap-2 ${llmMode?.ollama_running ? 'cursor-pointer' : 'opacity-60'} ${llmMode?.active_provider === 'ollama'
              ? isDarkMode ? 'border-brand bg-brand/10 shadow-sm' : 'border-brand bg-orange-50/50 shadow-sm'
              : isDarkMode ? 'border-border hover:border-slate-500' : 'border-border hover:border-slate-400'
              }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-bold">Local Model · Ollama</p>
                <p className="text-xs text-slate-400 font-mono">
                  {llmMode?.ollama_running ? 'Running on :11434' : 'Ollama Offline'}
                </p>
              </div>
              {llmMode?.active_provider === 'ollama' && <CheckCircle2 className="w-4 h-4 text-brand shrink-0" />}
            </div>
            {llmMode?.ollama_models && llmMode.ollama_models.length > 0 && (
              <select
                value={llmMode.ollama_model}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => handleSwitchLlm('ollama', e.target.value)}
                disabled={isSwitchingLlm || !llmMode.ollama_running}
                className={`text-xs font-mono px-2 py-1 rounded-lg border outline-none ${isDarkMode ? 'bg-surface-canvas border-border text-slate-200' : 'bg-surface-canvas border-border text-slate-800'}`}
              >
                {llmMode.ollama_models.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Appearance & Themes */}
      <div
        className={`p-5 rounded-xl border space-y-4 ${isDarkMode ? 'bg-surface/70 border-border' : 'bg-white/80 border-border shadow-sm'
          }`}
      >
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-brand" />
          <h3 className="font-bold text-xs uppercase tracking-wider">Appearance & Aesthetic Theme</h3>
        </div>
        <p className={`text-xs ${isDarkMode ? 'text-content-muted' : 'text-content-muted'}`}>
          Select between Lovable Warm Creme and Warm Obsidian color palettes.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div
            onClick={() => setIsDarkMode(false)}
            className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${!isDarkMode
              ? 'border-brand bg-orange-50/50 shadow-sm'
              : 'border-border hover:border-slate-500'
              }`}
          >
            <div className="flex items-center gap-3">
              <Sun className="w-4 h-4 text-amber-500" />
              <div>
                <p className="text-xs font-bold text-black">Warm Creme (Light)</p>
                <p className="text-xs text-slate-500 font-mono">#FAF7F2 · Solar Orange Mesh</p>
              </div>
            </div>
            {!isDarkMode && <CheckCircle2 className="w-4 h-4 text-brand" />}
          </div>

          <div
            onClick={() => setIsDarkMode(true)}
            className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${isDarkMode
              ? 'border-brand bg-brand/10 shadow-sm'
              : 'border-border hover:border-slate-400'
              }`}
          >
            <div className="flex items-center gap-3">
              <Moon className="w-4 h-4 text-amber-400" />
              <div>
                <p className="text-xs font-bold">Warm Obsidian (Dark)</p>
                <p className="text-xs text-slate-400 font-mono">#151413 · Deep Mesh Aura</p>
              </div>
            </div>
            {isDarkMode && <CheckCircle2 className="w-4 h-4 text-brand" />}
          </div>
        </div>
      </div>

      {/* Educational & Pipeline Parameters */}
      <div
        className={`p-5 rounded-xl border space-y-4 ${isDarkMode ? 'bg-surface/70 border-border' : 'bg-white/80 border-border shadow-sm'
          }`}
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-brand" />
          <h3 className="font-bold text-xs uppercase tracking-wider">Pedagogical Governance & Grounding</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div
            className={`p-3 rounded-xl border ${isDarkMode ? 'bg-surface-canvas border-border' : 'bg-surface-canvas border-border'
              }`}
          >
            <span className="text-xs uppercase text-slate-400 font-bold block mb-1">Target Audience</span>
            <span className="font-semibold">IIT Madras / COL Master Trainers</span>
          </div>
          <div
            className={`p-3 rounded-xl border ${isDarkMode ? 'bg-surface-canvas border-border' : 'bg-surface-canvas border-border'
              }`}
          >
            <span className="text-xs uppercase text-slate-400 font-bold block mb-1">Passage Grounding</span>
            <span className="font-semibold text-emerald-500">Zero Vector-DB Deterministic IDs [Pxx-Sxx]</span>
          </div>
          <div
            className={`p-3 rounded-xl border ${isDarkMode ? 'bg-surface-canvas border-border' : 'bg-surface-canvas border-border'
              }`}
          >
            <span className="text-xs uppercase text-slate-400 font-bold block mb-1">TTS Voice Model</span>
            <span className="font-semibold">kokoro-onnx (CPU, Zero-PyTorch Footprint)</span>
          </div>
          <div
            className={`p-3 rounded-xl border ${isDarkMode ? 'bg-surface-canvas border-border' : 'bg-surface-canvas border-border'
              }`}
          >
            <span className="text-xs uppercase text-slate-400 font-bold block mb-1">Classroom Bundle Format</span>
            <span className="font-semibold">Standalone Offline HTML + Media Assets</span>
          </div>
        </div>
      </div>
    </div>
  );

  // Seamless Full-App Presenton Integration (full-width — uses Presenton's built-in right assistant linked via chatContext)
  if (activeView === 'studio') {
    return (
      <div className={`h-screen w-screen overflow-hidden ${isDarkMode ? 'dark' : ''}`}>
        <PresentonNativeEmbed
          project={selectedProject}
          initialPrompt={promptText}
          copilotPrompt={copilotPrompt}
          copilotSeq={copilotSeq}
          chatContext={buildChatContext()}
          isDarkMode={isDarkMode}
          onBack={() => setActiveView('home')}
          onPresentonTurn={(role, content) => appendChat(role, content, 'slides')}
        />
      </div>
    );
  }

  // Interactive Simulation Studio + Unified Right Co-Pilot Rail & Drawer
  if (activeView === 'simulations' && simArtifact) {
    return (
      <div className={`h-screen w-screen flex overflow-hidden ${isDarkMode ? 'dark' : ''}`}>
        <div className="flex-1 min-w-0 h-full overflow-hidden">
          <SimulationStudioView
            artifact={simArtifact}
            initialSimId={simInitialId}
            projectId={selectedProject?.project_id}
            isDarkMode={isDarkMode}
            onBack={() => setActiveView('home')}
            onOpenLibrary={() => setShowSimLibrary(true)}
            onArtifactUpdated={(updated) => setSimArtifact(updated)}
          />
        </div>
        <StudioSideChat
          messages={chatMessages}
          activeCapabilityLabel="Simulations Co-Pilot"
          placeholder="Ask for another topic or lab (e.g. projectile motion, acid-base titration)..."
          quickActions={[
            { id: 'sim_phys', label: 'Physics Lab', prompt: 'physics pendulum waves optics', icon: FlaskConical, iconColorClass: 'text-sky-500' },
            { id: 'sim_chem', label: 'Chemistry Lab', prompt: 'chemistry acid base titration molecules', icon: FlaskConical, iconColorClass: 'text-purple-500' },
            { id: 'sim_bio', label: 'Biology Lab', prompt: 'biology cell genetics evolution', icon: FlaskConical, iconColorClass: 'text-emerald-500' },
            { id: 'sim_math', label: 'Math Visual', prompt: 'mathematics functions calculus geometry', icon: FlaskConical, iconColorClass: 'text-rose-500' },
          ]}
          railTools={[
            { id: 'sim_lib', label: 'Browse All 123 Simulations', icon: Library, onClick: () => setShowSimLibrary(true) },
          ]}
          isBusy={sideChatBusy}
          isDarkMode={isDarkMode}
          onSendMessage={handleSideChatSend}
          onClearHistory={handleClearChat}
        />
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
          }}
          onArtifactUpdated={(updated) => setSimArtifact(updated)}
        />
      </div>
    );
  }

  return (
    <div
      className={`relative min-h-screen transition-colors duration-300 flex flex-col md:flex-row font-sans overflow-x-clip ${isDarkMode ? 'dark textured-canvas-dark text-slate-100' : 'textured-canvas-light text-slate-900'
        }`}
    >
      {/* Global Navigation Sidebar (Responsive: full w-64 desktop, collapsible w-16 icon rail at md+) */}
      <aside
        className={`hidden md:flex flex-col shrink-0 border-r border-border bg-surface z-20 min-h-screen sticky top-0 h-screen justify-between transition-[width,padding] duration-200 ${
          sidebarCollapsed ? 'w-16 p-2.5 items-center' : 'w-64 p-4'
        }`}
      >
        {/* Top: Brand Header + Collapse Toggle */}
        <div className="space-y-6 w-full">
          <div className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between px-1.5'} py-1`}>
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-brand text-white flex items-center justify-center font-bold text-base shadow-subtle shrink-0">
                Ω
              </div>
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <div className="font-bold text-base tracking-tight text-content truncate">OMNIX</div>
                  <p className="text-xs text-content-muted font-medium tracking-tight truncate">IIT Madras · COL</p>
                </div>
              )}
            </div>
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="p-1.5 rounded-lg text-content-muted hover:text-content hover:bg-surface-subtle transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
          </div>

          {sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="w-full flex items-center justify-center p-2 rounded-lg text-content-muted hover:text-content hover:bg-surface-subtle transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}

          {/* Primary Navigation Menu */}
          <nav className="space-y-1" aria-label="Global Navigation">
            {[
              { id: 'home' as NavView, label: 'Home', icon: Home, desc: 'Conversational Studio' },
              { id: 'studio' as NavView, label: 'Slide Studio', icon: Presentation, desc: 'Interactive 16:9 Stage' },
              { id: 'video' as NavView, label: 'Video Studio', icon: Film, desc: 'Diffusion & Manim Video' },
              { id: 'model3d' as NavView, label: '3D Studio', icon: Box, desc: '3D Asset Generation' },
              { id: 'tools' as NavView, label: 'Tools', icon: Wrench, desc: 'Pedagogical Engines' },
              { id: 'library' as NavView, label: 'Library', icon: BookOpen, desc: 'Chapters & Passages' },
              { id: 'settings' as NavView, label: 'Settings', icon: Settings, desc: 'Diagnostics & System' },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveView(item.id)}
                  title={sidebarCollapsed ? item.label : undefined}
                  aria-label={sidebarCollapsed ? item.label : undefined}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center rounded-lg text-body-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                    sidebarCollapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2'
                  } ${
                    isActive
                      ? 'bg-surface-subtle text-content font-semibold border-l-2 border-l-brand shadow-subtle'
                      : 'text-content-muted hover:text-content hover:bg-surface-subtle/70 border-l-2 border-l-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-brand' : 'text-content-subtle'}`} />
                  {!sidebarCollapsed && (
                    <span className="text-left flex-1 truncate">{item.label}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom: Clean White-Labeled Footer */}
        <div className="pt-3 border-t border-border w-full">
          <button
            type="button"
            onClick={() => setActiveView('settings')}
            aria-label="View system services and configuration in Settings"
            title="Services online — open Settings"
            className={`w-full flex items-center rounded-lg text-caption text-content-muted hover:text-content hover:bg-surface-subtle transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
              sidebarCollapsed ? 'justify-center p-2' : 'justify-between px-2 py-1.5'
            }`}
          >
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
              {!sidebarCollapsed && <span>Services online</span>}
            </span>
            {!sidebarCollapsed && <span className="text-content-subtle">Settings</span>}
          </button>
        </div>
      </aside>

      {/* 4. Foreground Application Canvas with Active View Router */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col min-h-screen overflow-x-clip">
        {/* Mobile Navigation Header */}
        <div
          className="md:hidden h-14 px-4 flex items-center justify-between border-b"
          style={{ borderColor: isDarkMode ? '#32302C' : '#E8E2D8' }}
        >
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsMobileNavOpen(true)}
              className={`p-1.5 rounded-lg border ${isDarkMode ? 'bg-surface border-border' : 'bg-white border-border'
                }`}
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="w-6 h-6 rounded-lg bg-brand text-white flex items-center justify-center font-bold text-xs">
              Ω
            </div>
            <span className="font-bold text-sm tracking-tight capitalize">OMNIX · {activeView}</span>
          </div>
          <button
            onClick={() => setIsDarkMode(!isDarkMode)}
            className={`p-1.5 rounded-lg border ${isDarkMode ? 'bg-surface border-border' : 'bg-white border-border'
              }`}
          >
            {isDarkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Mobile Slide-Over Navigation (Strictly 4 Items) */}
        {isMobileNavOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              onClick={() => setIsMobileNavOpen(false)}
              className="fixed inset-0 bg-black/50 backdrop-blur-sm"
            />
            <div
              className={`relative w-72 max-w-[80vw] h-full shadow-2xl z-50 p-5 flex flex-col justify-between border-r ${isDarkMode ? 'bg-surface border-border' : 'bg-white border-border'
                }`}
            >
              <div className="space-y-6">
                <div
                  className="flex items-center justify-between pb-3 border-b"
                  style={{ borderColor: isDarkMode ? '#32302C' : '#E8E2D8' }}
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-xl bg-brand text-white flex items-center justify-center font-bold text-sm shadow-sm">
                      Ω
                    </div>
                    <span className="font-bold text-base tracking-tight">OMNIX</span>
                  </div>
                  <button
                    onClick={() => setIsMobileNavOpen(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-black"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <nav className="space-y-1.5">
                  {[
                    { id: 'home' as NavView, label: 'Home', icon: Home },
                    { id: 'studio' as NavView, label: 'Slide Studio', icon: Presentation },
                    { id: 'video' as NavView, label: 'Video Studio', icon: Film },
                    { id: 'model3d' as NavView, label: '3D Studio', icon: Box },
                    { id: 'tools' as NavView, label: 'Tools', icon: Wrench },
                    { id: 'library' as NavView, label: 'Library', icon: BookOpen },
                    { id: 'settings' as NavView, label: 'Settings', icon: Settings },
                  ].map((item) => {
                    const Icon = item.icon;
                    const isActive = activeView === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => {
                          setActiveView(item.id);
                          setIsMobileNavOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-all ${isActive
                          ? 'bg-brand/15 text-brand font-semibold border border-brand/30'
                          : isDarkMode
                            ? 'text-content-muted hover:text-white hover:bg-surface-subtle'
                            : 'text-content-muted hover:text-content hover:bg-slate-100'
                          }`}
                      >
                        <Icon className={`w-4 h-4 ${isActive ? 'text-brand' : 'opacity-70'}`} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="pt-4 border-t space-y-3" style={{ borderColor: isDarkMode ? '#32302C' : '#E8E2D8' }}>
                <div className="flex items-center justify-between text-xs">
                  <span>Theme</span>
                  <button
                    onClick={() => setIsDarkMode(!isDarkMode)}
                    className="p-1.5 rounded-lg border"
                  >
                    {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* View Switcher Routing */}
        {activeView === 'home' && renderHomeView()}
        {activeView === 'video' && (
          <div className="flex flex-1 h-screen overflow-hidden">
            <div className="flex-1 min-w-0 overflow-y-auto">
              <VideoStudioView
                initialTopic={videoTopic || promptText}
                isDarkMode={isDarkMode}
                onBack={() => setActiveView('home')}
              />
            </div>
            <StudioSideChat
              messages={chatMessages}
              activeCapabilityLabel="Video Co-Pilot"
              placeholder="Ask Co-Pilot to adjust scenes, narration, or visual pacing..."
              quickActions={[
                { id: 'vid_short', label: 'Concise Script', prompt: 'Make the video script shorter and punchier for a 2-minute classroom intro', icon: Scissors, iconColorClass: 'text-brand' },
                { id: 'vid_visual', label: 'More Visuals', prompt: 'Add step-by-step animated visual scenes with clear diagrams', icon: Eye, iconColorClass: 'text-sky-500' },
                { id: 'vid_slow', label: 'Slower Pace', prompt: 'Slow down the narration pace and add comprehension pauses', icon: RefreshCw, iconColorClass: 'text-amber-500' },
                { id: 'vid_summary', label: 'Key Takeaways', prompt: 'Add a final recap scene highlighting the 3 key exam formulas', icon: Sparkles, iconColorClass: 'text-purple-500' },
              ]}
              isBusy={sideChatBusy}
              isDarkMode={isDarkMode}
              onSendMessage={handleSideChatSend}
              onClearHistory={handleClearChat}
            />
          </div>
        )}
        {activeView === 'model3d' && (
          <div className="flex flex-1 h-screen overflow-hidden">
            <div className="flex-1 min-w-0 overflow-y-auto">
              <Model3DStudioView
                isDarkMode={isDarkMode}
                onBack={() => setActiveView('home')}
                externalPrompt={studio3DPrompt}
                externalPromptSeq={studio3DSeq}
                initialGlbUrl={initial3DGlbUrl}
                initialGlbLabel={initial3DGlbLabel}
                onAssistantReply={(reply) => appendChat('assistant', reply, '3d')}
                onBusyChange={(busy, label) => {
                  setSideChatBusy(busy);
                  if (label) setSideChatBusyLabel(label);
                }}
              />
            </div>
            <StudioSideChat
              messages={chatMessages}
              activeCapabilityLabel="3D Co-Pilot"
              placeholder="Ask Co-Pilot to generate a 3D model, switch to Ultra 2K, or slice cutaway..."
              quickActions={[
                { id: '3d_ultra', label: 'Ultra 2K', prompt: 'regenerate at ultra 2k high detail', icon: Sparkles, iconColorClass: 'text-brand' },
                { id: '3d_cut', label: 'Cross-Section', prompt: 'toggle cutaway slice', icon: Scissors, iconColorClass: 'text-amber-500' },
                { id: '3d_rot', label: 'Turntable', prompt: 'toggle turntable rotate', icon: RefreshCw, iconColorClass: 'text-sky-500' },
                { id: '3d_wire', label: 'Wireframe', prompt: 'toggle wireframe', icon: Eye, iconColorClass: 'text-purple-500' },
              ]}
              railTools={[
                { id: 'rail_cut', label: 'Toggle Cross-Section Cutaway', icon: Scissors, onClick: () => handleSideChatSend('toggle cutaway slice') },
                { id: 'rail_rot', label: 'Toggle Turntable Rotate', icon: RefreshCw, onClick: () => handleSideChatSend('toggle turntable rotate') },
                { id: 'rail_wire', label: 'Toggle Wireframe Mode', icon: Eye, onClick: () => handleSideChatSend('toggle wireframe') },
              ]}
              isBusy={sideChatBusy}
              busyLabel={sideChatBusyLabel}
              isDarkMode={isDarkMode}
              onSendMessage={handleSideChatSend}
              onClearHistory={handleClearChat}
            />
          </div>
        )}
        {activeView === 'tools' && renderToolsView()}
        {activeView === 'library' && renderLibraryView()}
        {activeView === 'settings' && renderSettingsView()}
      </div>

      {/* Global Simulations Library Modal (accessible from Home "Browse all", Tools, and Library) */}
      <SimulationsLibraryModal
        isOpen={showSimLibrary}
        onClose={() => setShowSimLibrary(false)}
        artifact={simArtifact}
        projectId={selectedProject?.project_id}
        isDarkMode={isDarkMode}
        onOpenInStudio={(sim, updated) => {
          if (updated) {
            setSimArtifact(updated);
          } else {
            setSimArtifact({
              id: `browse_${sim.id}`,
              tool_name: 'simulations',
              project_id: selectedProject?.project_id || 'showcase',
              status: 'approved',
              files: [],
              source_data: {
                title: sim.title,
                simulations: showcaseSims.some((s) => s.id === sim.id) ? showcaseSims : [sim],
                match_scores: {},
                matcher_mode: 'library',
              },
              grounding_refs: [],
              cost_estimate_usd: 0,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });
          }
          setSimInitialId(sim.id);
          setShowSimLibrary(false);
          setActiveView('simulations');
        }}
        onArtifactUpdated={(updated) => setSimArtifact(updated)}
      />
    </div>
  );
};
