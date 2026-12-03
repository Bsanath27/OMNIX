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
  resolveSimulationThumbnail,
  fetchRecent3DModels,
  exportOfflineBundle,
  SimulationEntry,
  Recent3DModelItem,
  LlmModeState,
  ProjectManifest,
  Artifact,
  ToolMetadata,
} from '../api';
import {
  Home,
  Wrench,
  BookOpen,
  Settings,
  Menu,
  X,
  Plus,
  Sun,
  Moon,
  ChevronRight,
  Presentation,
  Video,
  FileQuestion,
  Network,
  ExternalLink,
  ArrowRight,
  Sparkles,
  Download,
  Paperclip,
  Film,
} from 'lucide-react';
import { PresentonNativeEmbed } from './PresentonNativeEmbed';
import { VideoStudioView } from './video/VideoStudioView';
import { SimulationStudioView } from './SimulationStudioView';
import { SimulationsLibraryModal } from './SimulationsLibraryModal';
import { Model3DStudioView } from './Model3DStudioView';
import { StudioSideChat, StudioChatMessage } from './StudioSideChat';
import { MediaThumb } from './ui/MediaThumb';
import { IconButton } from './ui/IconButton';
import { OmnixLoader, OmnixOverlayLoader } from './ui/OmnixLoader';
import { FlaskConical, Atom, Dna, Calculator, Box, Scissors, RefreshCw, Eye, Library, PanelLeftClose, PanelLeftOpen } from 'lucide-react';

import { NavView, CapabilityType, parseNavFromLocation, navViewToPath } from './dashboard/dashboardRouting';
import { ToolsCatalogView } from './dashboard/ToolsCatalogView';
import { LibraryWorkspaceView } from './dashboard/LibraryWorkspaceView';
import { SettingsWorkspaceView } from './dashboard/SettingsWorkspaceView';
export { parseNavFromLocation };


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
  const [isPromptFocused, setIsPromptFocused] = useState(false);
  const homePromptRef = useRef<HTMLTextAreaElement | null>(null);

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
    if (startVT && next !== activeView && next !== 'simulations' && activeView !== 'simulations') {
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
  const [isProjectsLoading, setIsProjectsLoading] = useState(true);

  // Passages & search states
  const [passages, setPassages] = useState<Record<string, string>>({});
  const [passageSearch, setPassageSearch] = useState('');
  const [copiedPassageId, setCopiedPassageId] = useState<string | null>(null);

  // Conversational prompt & capability states
  const [selectedCapability, setSelectedCapability] = useState<CapabilityType>('all');
  const [promptText, setPromptText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genPhase, setGenPhase] = useState<'routing' | 'workspace' | 'ingesting' | 'building'>('routing');
  const [genTargetLabel, setGenTargetLabel] = useState<string>('');
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  // File attached for current creation prompt
  const [attachedFile, setAttachedFile] = useState<File | null>(null);

  // Simulations state
  const [simArtifact, setSimArtifact] = useState<Artifact | undefined>(undefined);
  const [simInitialId, setSimInitialId] = useState<string | undefined>(undefined);
  const [showSimLibrary, setShowSimLibrary] = useState(false);
  const [simCatalogTotal, setSimCatalogTotal] = useState<number | undefined>(undefined);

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
        setSimCatalogTotal(res.total || res.simulations?.length || undefined);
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

  // Cycle placeholder text every 3.5s when empty & unfocused (no textarea remount)
  useEffect(() => {
    if (promptText.trim() || isPromptFocused) return;
    const timer = setInterval(() => {
      setPlaceholderIdx((i) => (i + 1) % PLACEHOLDERS.length);
    }, 3500);
    return () => clearInterval(timer);
  }, [promptText, isPromptFocused]);

  // Auto-resize Home prompt textarea without blowing up vertical hero height
  useEffect(() => {
    const el = homePromptRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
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
    setIsProjectsLoading(true);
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
    } finally {
      setIsProjectsLoading(false);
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
    setGenPhase('routing');
    setGenTargetLabel(selectedCapability === 'all' ? '' : selectedCapability);
    setIsGenerating(true);

    try {
      // 1. Invoke the Main LLM router to classify intent and extract clean topic
      const decision = await routeCapabilityPrompt(
        inputToRoute,
        selectedCapability,
        selectedProject?.project_id
      );

      const topicToUse = decision.topic || inputToRoute;
      setGenTargetLabel(decision.capability);

      // 2. Auto-provision project workspace if none is currently selected
      let currentProj = selectedProject;
      if (!currentProj) {
        setGenPhase('workspace');
        currentProj = await handleCreateProject(topicToUse.slice(0, 40));
      }

      if (attachedFile && currentProj) {
        setGenPhase('ingesting');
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
        setGenPhase('building');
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

      setGenPhase('building');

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
            <IconButton
              variant="secondary"
              onClick={() => setIsDarkMode(!isDarkMode)}
              aria-label={isDarkMode ? "Switch to Light Theme" : "Switch to Dark Theme"}
              title="Toggle Light/Dark Theme"
            >
              {isDarkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-content-muted" />}
            </IconButton>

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
        <main className="w-full max-w-5xl xl:max-w-6xl mx-auto px-5 sm:px-8 py-4 sm:py-5 text-center space-y-4 z-10 min-w-0">
          {/* Hero Header */}
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight text-slate-900 dark:text-white leading-[1.12]">
              What would you like to teach{" "}
              <span className="bg-gradient-to-r from-[#FF5C00] via-orange-500 to-amber-500 bg-clip-text text-transparent">
                today?
              </span>
            </h1>
            <p className="text-xs sm:text-sm max-w-xl mx-auto text-slate-600 dark:text-slate-400 leading-relaxed font-normal">
              Type any lesson topic, concept, or test question. OMNIX automatically routes and builds your presentation slides, interactive assessments, or visual explainers.
            </p>
          </div>

          {/* Floating Prompt Capsule (compact auto-growing height) */}
          <div className="relative w-full max-w-2xl xl:max-w-3xl mx-auto group">
            {/* Ambient Backlight Glow behind Capsule */}
            <div className="absolute -inset-1 rounded-xl bg-gradient-to-r from-[#FF5C00]/20 via-amber-500/15 to-orange-600/20 blur-xl opacity-75 group-hover:opacity-100 transition-opacity -z-10" />

            <div
              className={`p-2.5 sm:p-3 rounded-xl border shadow-2xl transition-colors ${isDarkMode
                ? "bg-slate-900/90 border-slate-700/80 backdrop-blur-xl"
                : "bg-white/95 border-slate-200/90 backdrop-blur-xl shadow-slate-200/50"
                }`}
            >
              {/* Text Input Field (non-remounting overlay placeholder + auto-growing textarea) */}
              <div className="relative px-2 pt-0.5 pb-1.5">
                {!promptText && !isPromptFocused && (
                  <span
                    key={placeholderIdx}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-2 top-0.5 text-left text-sm sm:text-base text-content-muted leading-relaxed truncate placeholder-animate"
                  >
                    {PLACEHOLDERS[placeholderIdx]}
                  </span>
                )}
                <textarea
                  ref={homePromptRef}
                  rows={1}
                  value={promptText}
                  onFocus={() => setIsPromptFocused(true)}
                  onBlur={() => setIsPromptFocused(false)}
                  onChange={(e) => setPromptText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSendPrompt();
                    }
                  }}
                  aria-label="Lesson topic or prompt"
                  placeholder={isPromptFocused ? PLACEHOLDERS[placeholderIdx] : ''}
                  className="w-full min-h-[38px] max-h-32 bg-transparent text-sm sm:text-base focus:outline-none placeholder:text-content-muted resize-none leading-relaxed overflow-y-auto"
                />
              </div>

              {/* Bottom Capsule Control Row */}
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800/80 gap-2">
                {/* Left Attachment Button & Attached Document Badge */}
                <div className="flex items-center gap-1.5">
                  <IconButton
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Attach Reference Document (PDF / DOCX)"
                    className="hover:text-brand"
                  >
                    <Plus className="w-4 h-4" />
                  </IconButton>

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
                      <OmnixLoader size="sm" tone="current" />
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
          <div className="pt-2 text-left space-y-2.5 w-full">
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
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {/* SLIDES */}
              <button
                onClick={() => {
                  setSelectedCapability("slides");
                  setPromptText("Create a 6-slide classroom lecture presentation with clear learning objectives, core concepts, and teacher speaker notes for each slide.");
                }}
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left group transition-colors ${isDarkMode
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
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-brand group-hover:translate-x-0.5 transition-transform duration-200 shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-1 text-content">Classroom Lecture Deck</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-1 mt-0.5">6 slides with speaker notes & textbook citations.</p>
                </div>
              </button>

              {/* VIDEO */}
              <button
                onClick={() => {
                  setSelectedCapability("video");
                  setPromptText("Generate a 2D Manim physics animation with synchronized Kokoro TTS voiceover explaining key equations.");
                }}
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left group transition-colors ${isDarkMode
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
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-blue-500 group-hover:translate-x-0.5 transition-transform duration-200 shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-1 text-content">STEM Animated Explainer</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-1 mt-0.5">2D Manim animations with synchronized voiceover.</p>
                </div>
              </button>

              {/* QUIZZES */}
              <button
                onClick={() => {
                  setSelectedCapability("quizzes");
                  setPromptText("Create a 4-question formative assessment with multiple choice, true/false, and flashcard revision cards.");
                }}
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left group transition-colors ${isDarkMode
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
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-emerald-500 group-hover:translate-x-0.5 transition-transform duration-200 shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-1 text-content">Interactive Quiz & Cards</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-1 mt-0.5">Offline MCQs, true/false, and revision flashcards.</p>
                </div>
              </button>

              {/* DIAGRAMS */}
              <button
                onClick={() => {
                  setSelectedCapability("diagrams");
                  setPromptText("Build a structured concept flowchart organizing the main topics and subordinate definitions.");
                }}
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left group transition-colors ${isDarkMode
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
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-purple-500 group-hover:translate-x-0.5 transition-transform duration-200 shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-1 text-content">Concept Mind Map</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-1 mt-0.5">Visual flowchart linking key domain concepts.</p>
                </div>
              </button>

              {/* SIMULATIONS */}
              <button
                onClick={() => {
                  setSelectedCapability("simulations");
                  setPromptText("Find interactive STEM simulations for this chapter so students can explore concepts with adjustable parameters.");
                }}
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left group transition-colors ${isDarkMode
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
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-brand group-hover:translate-x-0.5 transition-transform duration-200 shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-1 text-content">Interactive STEM Lab</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-1 mt-0.5">Adjustable classroom labs for physics & math.</p>
                </div>
              </button>

              {/* 3D STUDIO */}
              <button
                onClick={() => setActiveView("model3d")}
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border text-left group transition-colors ${isDarkMode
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
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-amber-500 group-hover:translate-x-0.5 transition-transform duration-200 shrink-0" />
                  </div>
                  <h4 className="text-body-sm font-semibold leading-snug line-clamp-1 text-content">3D Studio (FLUX + TRELLIS)</h4>
                  <p className="text-xs text-content-muted leading-snug line-clamp-1 mt-0.5">Preview images & build interactive 3D models.</p>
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
              imageUrl: resolveSimulationThumbnail(sim) ?? undefined,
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
                        className={`group rounded-xl border overflow-hidden text-left flex flex-col cursor-pointer transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:shadow-xl ${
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
                          <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-400 group-hover:text-brand transition-colors shrink-0">
                            <span>Open</span>
                            <ArrowRight className="w-3 h-3" />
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
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  Your Deliverables ({artifacts.length})
                </h3>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-slate-400 font-mono">Ready for classroom projection</span>
                  {selectedProject && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const blob = await exportOfflineBundle(selectedProject.project_id);
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = `${selectedProject.project_id}_offline_bundle.zip`;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          URL.revokeObjectURL(url);
                        } catch (err: any) {
                          console.error("Offline bundle export failed:", err);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors ${
                        isDarkMode
                          ? "bg-slate-800 border-slate-700 text-slate-200 hover:border-brand"
                          : "bg-white border-slate-200 text-slate-700 hover:border-brand"
                      }`}
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Offline / Moodle Zip
                    </button>
                  )}
                </div>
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
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold"
                          >
                            <span>Studio</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                        {isSimulation && (
                          <button
                            onClick={() => {
                              setSimArtifact(art);
                              setSimInitialId(undefined);
                              setActiveView("simulations");
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-bold"
                          >
                            <span>Studio</span>
                            <ArrowRight className="w-3 h-3" />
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
  const renderToolsView = () => (
    <ToolsCatalogView
      isDarkMode={isDarkMode}
      setActiveView={setActiveView}
      setSelectedCapability={setSelectedCapability}
      setPromptText={setPromptText}
      showSimLibrary={showSimLibrary}
      setShowSimLibrary={setShowSimLibrary}
      simArtifact={simArtifact}
      setSimArtifact={setSimArtifact}
      setSimInitialId={setSimInitialId}
      simCatalogTotal={simCatalogTotal}
      selectedProject={selectedProject}
      registeredTools={registeredTools}
    />
  );

  const renderLibraryView = () => (
    <LibraryWorkspaceView
      isDarkMode={isDarkMode}
      projects={projects}
      filteredProjects={filteredProjects}
      selectedProject={selectedProject}
      setSelectedProject={setSelectedProject}
      newProjectName={newProjectName}
      setNewProjectName={setNewProjectName}
      projectSearch={projectSearch}
      setProjectSearch={setProjectSearch}
      libraryFilter={libraryFilter}
      setLibraryFilter={setLibraryFilter}
      isUploading={isUploading}
      isProjectsLoading={isProjectsLoading}
      passages={passages}
      filteredPassages={filteredPassages}
      passageSearch={passageSearch}
      setPassageSearch={setPassageSearch}
      copiedPassageId={copiedPassageId}
      copyPassageRef={copyPassageRef}
      artifacts={artifacts}
      libraryFileInputRef={libraryFileInputRef}
      handleFileUpload={handleFileUpload}
      handleCreateProject={handleCreateProject}
      handleDeleteProject={handleDeleteProject}
      setPromptText={setPromptText}
      setActiveView={setActiveView}
      setSelectedSlideArtifact={setSelectedSlideArtifact}
      setSimArtifact={setSimArtifact}
      setSimInitialId={setSimInitialId}
      setShowSimLibrary={setShowSimLibrary}
    />
  );

  const renderSettingsView = () => (
    <SettingsWorkspaceView
      isDarkMode={isDarkMode}
      setIsDarkMode={setIsDarkMode}
      llmMode={llmMode}
      isSwitchingLlm={isSwitchingLlm}
      llmSwitchMsg={llmSwitchMsg}
      handleSwitchLlm={handleSwitchLlm}
    />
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
  if (activeView === 'simulations') {
    const activeSimArtifact: Artifact = simArtifact ?? {
      id: 'catalog_simulations',
      tool_name: 'simulations',
      project_id: selectedProject?.project_id || 'showcase',
      status: 'approved',
      files: [],
      source_data: {
        title: 'Interactive STEM Simulations',
        simulations: showcaseSims,
        match_scores: {},
        matcher_mode: 'catalog',
      },
      grounding_refs: [],
      cost_estimate_usd: 0,
      created_at: '',
      updated_at: '',
    };

    return (
      <div className={`h-dvh w-full flex overflow-hidden ${isDarkMode ? 'dark' : ''}`}>
        <div className="flex-1 min-w-0 h-full overflow-hidden">
          <SimulationStudioView
            artifact={activeSimArtifact}
            initialSimId={simInitialId}
            projectId={selectedProject?.project_id}
            isDarkMode={isDarkMode}
            onBack={() => setActiveView('home')}
            onOpenLibrary={() => setShowSimLibrary(true)}
            onArtifactUpdated={(updated) => setSimArtifact(updated)}
          />
        </div>
        <StudioSideChat
          defaultOpen={false}
          messages={chatMessages}
          activeCapabilityLabel="Simulations Co-Pilot"
          placeholder="Ask for another topic or lab (e.g. projectile motion, acid-base titration)..."
          quickActions={[
            { id: 'sim_phys', label: 'Physics Lab', prompt: 'physics pendulum waves optics', icon: Atom, iconColorClass: 'text-sky-500' },
            { id: 'sim_chem', label: 'Chemistry Lab', prompt: 'chemistry acid base titration molecules', icon: FlaskConical, iconColorClass: 'text-purple-500' },
            { id: 'sim_bio', label: 'Biology Lab', prompt: 'biology cell genetics evolution', icon: Dna, iconColorClass: 'text-emerald-500' },
            { id: 'sim_math', label: 'Math Visual', prompt: 'mathematics functions calculus geometry', icon: Calculator, iconColorClass: 'text-rose-500' },
          ]}
          railTools={[
            {
              id: 'sim_lib',
              label: simCatalogTotal ? `Browse All ${simCatalogTotal} Simulations` : 'Browse Simulation Library',
              icon: Library,
              onClick: () => setShowSimLibrary(true),
            },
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
            if (updated) {
              setSimArtifact(updated);
            } else if (!simArtifact) {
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
              { id: 'simulations' as NavView, label: 'Simulations', icon: FlaskConical, desc: 'Interactive STEM Labs' },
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
                    { id: 'simulations' as NavView, label: 'Simulations', icon: FlaskConical },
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
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors ${isActive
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

      {/* Global Presenton-parity OverlayLoader during generation */}
      <OmnixOverlayLoader
        show={isGenerating}
        showProgress
        showElapsed
        floor={genPhase === 'routing' ? 6 : genPhase === 'workspace' ? 28 : genPhase === 'ingesting' ? 45 : 68}
        ceiling={genPhase === 'routing' ? 26 : genPhase === 'workspace' ? 44 : genPhase === 'ingesting' ? 66 : 99}
        duration={genPhase === 'building' ? 18 : 6}
        text={
          genPhase === 'routing'
            ? 'Routing classroom request…'
            : genPhase === 'workspace'
            ? 'Preparing chapter workspace…'
            : genPhase === 'ingesting'
            ? 'Indexing chapter passages…'
            : `Crafting ${genTargetLabel || 'classroom'} materials…`
        }
        extraInfo={
          genPhase === 'routing'
            ? 'Analyzing topic & selecting the best pedagogical engine'
            : genPhase === 'ingesting'
            ? 'Extracting deterministic passage citations [Pxx-Sxx]'
            : genTargetLabel
            ? `Building ${genTargetLabel} package from chapter context`
            : 'Synthesizing grounded classroom deliverables'
        }
      />
    </div>
  );
};
