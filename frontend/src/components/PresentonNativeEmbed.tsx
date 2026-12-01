import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Loader2,
  ArrowLeft,
  RotateCcw,
  Presentation,
  RefreshCw,
} from 'lucide-react';
import { ProjectManifest } from '../api';

export interface PresentonNativeEmbedProps {
  project?: ProjectManifest | null;
  initialPrompt?: string;
  copilotPrompt?: string;
  copilotSeq?: number;
  chatContext?: string;
  isDarkMode?: boolean;
  onBack: () => void;
  onPresentonTurn?: (role: 'user' | 'assistant', content: string) => void;
}

export const PresentonNativeEmbed: React.FC<PresentonNativeEmbedProps> = ({
  project,
  initialPrompt = '',
  copilotPrompt = '',
  copilotSeq = 0,
  chatContext = '',
  isDarkMode: _isDarkMode = true,
  onBack,
  onPresentonTurn,
}) => {
  const [iframeUrl, setIframeUrl] = useState<string>('about:blank');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [serviceStatus, setServiceStatus] = useState<'checking' | 'running' | 'offline'>('checking');
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const lastPromptRef = useRef<string>('');
  const lastCopilotSeqRef = useRef<number>(0);

  const topicTitle = copilotPrompt || initialPrompt || project?.name || 'Presentation';

  const withCacheBust = (url: string) => {
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}_omnix=${Date.now()}`;
  };

  // Create presentation with prompt + carried conversation context in Presenton
  const createAndLaunchDeck = useCallback(
    async (promptToUse: string) => {
      setIsLoading(true);
      setServiceStatus('checking');
      try {
        const enrichedContent = chatContext
          ? `${promptToUse}\n\nConversation context:\n${chatContext}`
          : promptToUse;
        const res = await fetch('/api/tools/slides/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content: enrichedContent,
            n_slides: 7,
            language: 'en-US',
            generation_mode: 'standard',
            project_id: project?.project_id || undefined,
          }),
        });

        const data = await res.json();
        if (data.success && data.presentation_id) {
          setIframeUrl(withCacheBust(data.url));
          setServiceStatus('running');
        } else {
          setIframeUrl(withCacheBust('http://localhost:5001/templates'));
          setServiceStatus('running');
        }
      } catch {
        setServiceStatus('offline');
        setIsLoading(false);
      }
    },
    [chatContext, project?.project_id]
  );

  const initStudio = useCallback(async () => {
    setServiceStatus('checking');
    setIsLoading(true);
    try {
      const statusRes = await fetch('/api/tools/presenton/status');
      const statusData = await statusRes.json();
      if (statusData.status !== 'running') {
        setServiceStatus('offline');
        setIsLoading(false);
        return;
      }
    } catch {
      setServiceStatus('offline');
      setIsLoading(false);
      return;
    }

    const existingSlideArt = project?.artifacts
      ? Object.values(project.artifacts).find(
          (a) => a.tool_name === 'slides' && a.source_data?.presentation_id
        )
      : null;

    if (existingSlideArt?.source_data?.presentation_id && !initialPrompt.trim()) {
      const presId = existingSlideArt.source_data.presentation_id;
      setIframeUrl(withCacheBust(`http://localhost:5001/presentation?id=${presId}`));
      setServiceStatus('running');
      setIsLoading(false);
      return;
    }

    const promptToCarry = initialPrompt.trim() || project?.name || 'Classroom Presentation';
    if (lastPromptRef.current === promptToCarry && iframeUrl !== 'about:blank') {
      setServiceStatus('running');
      setIsLoading(false);
      return;
    }
    lastPromptRef.current = promptToCarry;
    createAndLaunchDeck(promptToCarry);
  }, [createAndLaunchDeck, iframeUrl, initialPrompt, project]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OMNIX_NAVIGATE_BACK') {
        onBack();
      } else if (event.data?.type === 'OMNIX_PRESENTON_TURN' && event.data?.content) {
        onPresentonTurn?.(
          event.data.role === 'assistant' ? 'assistant' : 'user',
          String(event.data.content)
        );
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onBack, onPresentonTurn]);

  useEffect(() => {
    initStudio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt, project?.project_id]);

  // Forward Side Chat copilot instructions directly to Presenton iframe + regenerate with context
  useEffect(() => {
    if (!copilotSeq || copilotSeq === lastCopilotSeqRef.current || !copilotPrompt.trim()) return;
    lastCopilotSeqRef.current = copilotSeq;

    // 1. Broadcast to Presenton copilot listener if embedded iframe is live
    try {
      iframeRef.current?.contentWindow?.postMessage(
        {
          type: 'OMNIX_COPILOT_PROMPT',
          prompt: copilotPrompt.trim(),
          context: chatContext,
        },
        '*'
      );
    } catch {
      // cross-origin safe fallback
    }

    // 2. If Presenton is running, trigger a fresh context-aware presentation update
    if (serviceStatus === 'running') {
      createAndLaunchDeck(copilotPrompt.trim());
    }
  }, [copilotSeq, copilotPrompt, chatContext, serviceStatus, createAndLaunchDeck]);

  const handleReload = () => {
    setIsLoading(true);
    if (iframeRef.current) {
      iframeRef.current.src = iframeRef.current.src;
    }
  };

  // Pure Presenton default — never fall back to the legacy SlideStudioView
  if (serviceStatus === 'offline') {
    return (
      <div className="relative h-full w-full flex flex-col bg-[#FAF7F2] dark:bg-[#151413] text-[#18181B] dark:text-[#F5F2EB] overflow-hidden">
        <header className="h-12 px-4 border-b border-[#E8E2D8] dark:border-[#32302C] bg-white/80 dark:bg-[#1E1D1B]/80 flex items-center justify-between shrink-0">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-[#FF5C00] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#FF5C00]" />
            <span>Back to OMNIX</span>
          </button>
          <span className="text-xs font-mono text-amber-600 dark:text-amber-400">
            Slide Engine Offline (Port 5001)
          </span>
        </header>

        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center gap-4 max-w-lg mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-[#FF5C00]/10 text-[#FF5C00] flex items-center justify-center">
            <Presentation className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-bold">OMNIX Slide Studio (Presenton) is Offline</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Slide Studio defaults purely to the integrated Presenton engine on port <code className="font-mono">5001</code>.
            Start Docker Desktop and run:
          </p>
          <pre className="w-full text-left text-xs font-mono bg-slate-900 text-emerald-400 rounded-xl px-4 py-3 overflow-x-auto">
            docker start presenton
          </pre>
          <div className="flex items-center gap-3 pt-2">
            <button
              onClick={initStudio}
              className="px-4 py-2 rounded-xl bg-[#FF5C00] hover:bg-[#e05200] text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry Connection
            </button>
            <button
              onClick={onBack}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full flex flex-col bg-slate-950 text-slate-100 overflow-hidden font-sans select-none">
      {/* Top Header Bar */}
      <header className="h-12 px-4 border-b border-slate-800 bg-[#111318] flex items-center justify-between shrink-0 z-30">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-850 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#FF5C00]" />
            <span>Back to OMNIX</span>
          </button>
          <div className="h-4 w-px bg-slate-800" />
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#FF5C00]" />
            <h2 className="text-xs font-bold text-white truncate max-w-md">
              {topicTitle}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-emerald-400 bg-emerald-950/60 border border-emerald-800/40 px-2.5 py-0.5 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Slide Engine Active (Port 5001)
          </span>
          <button
            onClick={handleReload}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
            title="Reload Studio Frame"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Full-App Embed Frame (100% Height & Width) */}
      <div className="relative flex-1 w-full h-full bg-slate-950 overflow-hidden">
        {isLoading && (
          <div className="absolute inset-0 bg-slate-950 flex flex-col items-center justify-center z-10 gap-3">
            <Loader2 className="w-8 h-8 text-[#FF5C00] animate-spin" />
            <p className="text-xs text-slate-300 font-semibold">
              Loading OMNIX Slide Studio with prompt: &ldquo;{topicTitle}&rdquo;
            </p>
            <p className="text-[11px] text-slate-400">Opening Theme Selection...</p>
          </div>
        )}

        <iframe
          ref={iframeRef}
          src={iframeUrl}
          title="OMNIX Slide Studio"
          className="w-full h-full border-0"
          onLoad={() => {
            setIsLoading(false);
            if (chatContext) {
              try {
                iframeRef.current?.contentWindow?.postMessage(
                  { type: 'OMNIX_CHAT_CONTEXT', context: chatContext },
                  '*'
                );
              } catch {
                // cross-origin safe
              }
            }
          }}
          allow="clipboard-read; clipboard-write; fullscreen"
        />
      </div>
    </div>
  );
};
