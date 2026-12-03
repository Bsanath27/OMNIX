import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Trash2,
  X,
  Check,
  Mic,
  MessageSquare,
} from 'lucide-react';
import { OmnixActivityDots, OmnixLoader } from './ui/OmnixLoader';

export interface StudioChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  capability?: string;
  timestamp: string;
}

export interface StudioQuickAction {
  id: string;
  label: string;
  prompt: string;
  icon: React.ComponentType<{ className?: string }>;
  iconColorClass?: string;
}

export interface StudioRailTool {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
}

export interface StudioSideChatProps {
  messages: StudioChatMessage[];
  activeCapabilityLabel: string;
  placeholder?: string;
  quickActions?: StudioQuickAction[];
  railTools?: StudioRailTool[];
  defaultOpen?: boolean;
  isBusy?: boolean;
  busyLabel?: string;
  isDarkMode?: boolean;
  onSendMessage: (text: string) => void;
  onClearHistory?: () => void;
}

/**
 * Unified OMNIX Right Tool Rail (w-12) + Right Co-Pilot Drawer (w-80).
 * Follows the exact Presenton SlideEditPanels.tsx component anatomy, tokens,
 * 2x2 Quick Refinements grid, voice input, Strict Textbook Match toggle,
 * and shared View Transition morph target across 3D, Video, and Simulations.
 */
export const StudioSideChat: React.FC<StudioSideChatProps> = ({
  messages,
  activeCapabilityLabel,
  placeholder = 'Ask Co-Pilot to adjust or refine this output...',
  quickActions = [],
  railTools = [],
  defaultOpen = true,
  isBusy = false,
  busyLabel = 'Refining with full context…',
  isDarkMode = false,
  onSendMessage,
  onClearHistory,
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [draft, setDraft] = useState('');
  const [strictMatch, setStrictMatch] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setIsOpen(defaultOpen);
  }, [defaultOpen]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [draft, isOpen]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isBusy]);

  const triggerToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 1800);
  };

  const handleSubmit = (overrideText?: string) => {
    const clean = (overrideText ?? draft).trim();
    if (!clean || isBusy) return;
    if (!overrideText) setDraft('');
    onSendMessage(clean);
  };

  const handleToggleVoice = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      triggerToast('Voice input requires Chrome or Safari Speech API');
      return;
    }
    if (isListening) {
      setIsListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    setIsListening(true);
    rec.onresult = (e: any) => {
      const spoken = e.results?.[0]?.[0]?.transcript || '';
      if (spoken) setDraft((prev) => (prev ? `${prev} ${spoken}` : spoken));
      setIsListening(false);
    };
    rec.onerror = () => setIsListening(false);
    rec.onend = () => setIsListening(false);
    rec.start();
  };

  return (
    <div className="flex h-full shrink-0 z-20 select-none">
      {/* Slide-Out Right Co-Pilot Drawer (matches SlideEditPanels.tsx w-80) */}
      {isOpen && (
        <aside
          className={`relative omnix-sidechat-enter w-72 xl:w-80 border-l flex flex-col justify-between h-full overflow-hidden ${
            isDarkMode
              ? 'bg-[#181715] border-border text-slate-100'
              : 'bg-white border-border text-content'
          }`}
        >
          {/* Toast Notification (Presenton pattern) */}
          {toast && (
            <div className="absolute top-3 left-4 right-4 z-30 bg-brand text-white text-xs font-medium px-3 py-1.5 rounded-lg shadow-lg flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{toast}</span>
            </div>
          )}

          {/* Drawer Header */}
          <div
            className={`p-3.5 border-b flex items-center justify-between shrink-0 ${
              isDarkMode ? 'border-border' : 'border-border'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-5 h-5 rounded-lg bg-brand/20 text-brand border border-brand/40 flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5" />
              </div>
              <h3 className="font-bold text-sm truncate">{activeCapabilityLabel}</h3>
            </div>
            <div className="flex items-center gap-1">
              {onClearHistory && messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    triggerToast('Cleared chat history');
                  }}
                  aria-label="Clear chat history"
                  title="Clear history"
                  className="p-1 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                aria-label="Close Co-Pilot Drawer"
                title="Close Co-Pilot Drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Drawer Body: Quick Refinements 2x2 Grid + Carried Conversation Stream */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            <div
              className={`flex items-center justify-between pb-2 border-b text-xs text-slate-400 ${
                isDarkMode ? 'border-border' : 'border-border'
              }`}
            >
              <span>Context Synced</span>
              <span>{messages.length} turns</span>
            </div>

            {/* 2x2 Quick Refinements Grid (exact SlideEditPanels anatomy) */}
            {quickActions.length > 0 && (
              <div className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  QUICK REFINEMENTS
                </span>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {quickActions.slice(0, 4).map((act) => {
                    const Icon = act.icon;
                    return (
                      <button
                        key={act.id}
                        disabled={isBusy}
                        onClick={() => {
                          triggerToast(act.label);
                          handleSubmit(act.prompt);
                        }}
                        className={`px-2.5 py-2 rounded-xl border text-left flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                          isDarkMode
                            ? 'bg-[#23211F] hover:bg-[#2F2C28] border-border hover:border-brand text-slate-200'
                            : 'bg-surface-canvas hover:bg-orange-50/70 border-border hover:border-brand text-slate-800'
                        }`}
                      >
                        <Icon className={`w-3.5 h-3.5 shrink-0 ${act.iconColorClass || 'text-brand'}`} />
                        <span className="truncate font-medium">{act.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Carried-Forward Chat Thread */}
            <div className="space-y-2.5">
              {messages.length === 0 ? (
                <div className="py-6 flex flex-col items-center justify-center text-center px-3 gap-1.5 text-slate-400">
                  <MessageSquare className="w-5 h-5 text-brand/60" />
                  <p className="text-xs leading-relaxed">
                    Your main chat carries here automatically. Prompt changes or click a quick refinement above.
                  </p>
                </div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col gap-0.5 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[92%] rounded-xl px-2.5 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                        msg.role === 'user'
                          ? 'bg-brand text-white'
                          : isDarkMode
                            ? 'bg-surface-subtle text-slate-200 border border-border'
                            : 'bg-surface-canvas text-slate-800 border border-border'
                      }`}
                    >
                      {msg.content}
                    </div>
                    <span className="text-xs text-slate-400 px-1 flex items-center gap-1">
                      {msg.capability && (
                        <span className="uppercase font-mono text-brand/80">{msg.capability}</span>
                      )}
                      <span>{msg.timestamp}</span>
                    </span>
                  </div>
                ))
              )}

              {isBusy && (
                <div className="flex items-center gap-2 text-xs font-semibold text-brand bg-brand/10 border border-brand/30 rounded-xl px-2.5 py-2">
                  <OmnixActivityDots />
                  <span>{busyLabel}</span>
                </div>
              )}
              <div ref={endRef} />
            </div>
          </div>

          {/* Custom AI Refinement Prompt (compact auto-growing composer) */}
          <div
            className={`p-3 border-t space-y-2 shrink-0 ${
              isDarkMode ? 'border-border bg-[#161513]' : 'border-border bg-surface-canvas/60'
            }`}
          >
            <div className="relative">
              <textarea
                ref={textareaRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                placeholder={placeholder}
                aria-label="Refinement prompt"
                className={`w-full min-h-[38px] max-h-24 rounded-xl py-2 pl-2.5 pr-8 text-xs leading-relaxed focus:outline-none focus:border-brand resize-none border overflow-y-auto ${
                  isDarkMode
                    ? 'bg-surface-subtle border-border text-slate-100 placeholder-slate-500'
                    : 'bg-white border-border text-content placeholder-content-muted'
                }`}
              />
              <button
                type="button"
                onClick={handleToggleVoice}
                className={`absolute right-2 bottom-2 p-1 rounded-lg transition-colors ${
                  isListening
                    ? 'bg-red-500/20 text-red-500'
                    : 'text-slate-400 hover:text-brand'
                }`}
                aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
                title={isListening ? 'Listening...' : 'Voice input'}
              >
                <Mic className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer truncate">
                <input
                  type="checkbox"
                  checked={strictMatch}
                  onChange={(e) => setStrictMatch(e.target.checked)}
                  className="rounded border-slate-400 accent-[#CC4200]"
                />
                <span className="truncate">Strict match</span>
              </label>
              <button
                type="button"
                disabled={isBusy || !draft.trim()}
                onClick={() => handleSubmit()}
                className="px-3 py-1.5 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-40 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm transition-colors shrink-0"
              >
                {isBusy ? (
                  <>
                    <OmnixLoader size="xs" tone="current" />
                    <span>Refining...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3" />
                    <span>Refine</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Right-Edge Tool Icon Rail (exact SlideEditPanels w-12 rail) */}
      <div
        className={`w-12 border-l flex flex-col items-center justify-between py-3.5 shrink-0 ${
          isDarkMode
            ? 'bg-[#141312] border-border'
            : 'bg-surface-canvas border-border'
        }`}
      >
        <div className="flex flex-col items-center gap-2">
          {/* Primary Co-Pilot AI Button with orange badge */}
          <button
            type="button"
            onClick={() => setIsOpen((v) => !v)}
            className={`relative p-2.5 rounded-xl border transition-colors ${
              isOpen
                ? 'bg-brand/20 border-brand/60 text-brand shadow-sm'
                : isDarkMode
                  ? 'bg-surface border-border text-slate-400 hover:text-white hover:border-slate-500'
                  : 'bg-white border-border text-slate-500 hover:text-brand hover:border-brand/50'
            }`}
            aria-label={isOpen ? `Hide ${activeCapabilityLabel}` : `Open ${activeCapabilityLabel}`}
            aria-expanded={isOpen}
            title={`${activeCapabilityLabel} (AI)`}
          >
            <Sparkles className="w-4 h-4" />
            <span
              className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-brand ring-2 ${
                isDarkMode ? 'ring-[#141312]' : 'ring-[#FAF7F2]'
              }`}
            />
          </button>

          {/* Capability-specific Tool Rail Buttons */}
          {railTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  tool.onClick();
                  triggerToast(tool.label);
                }}
                className={`p-2.5 rounded-xl border transition-colors ${
                  isDarkMode
                    ? 'bg-surface border-border text-slate-400 hover:text-white hover:border-slate-500 hover:bg-surface-subtle'
                    : 'bg-white border-border text-slate-500 hover:text-brand hover:border-brand/50'
                }`}
                aria-label={tool.label}
                title={tool.label}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        {/* Turn counter indicator at bottom of rail */}
        <span className="text-xs font-mono text-slate-400" title="Carried chat turns">
          {messages.length}
        </span>
      </div>
    </div>
  );
};
