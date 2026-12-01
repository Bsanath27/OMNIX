import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Trash2,
  Loader2,
  X,
  Check,
  Mic,
  MessageSquare,
} from 'lucide-react';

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
  isBusy = false,
  busyLabel = 'Refining with full context…',
  isDarkMode = false,
  onSendMessage,
  onClearHistory,
}) => {
  const [isOpen, setIsOpen] = useState(true);
  const [draft, setDraft] = useState('');
  const [strictMatch, setStrictMatch] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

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
              ? 'bg-[#181715] border-[#2B2926] text-slate-100'
              : 'bg-white border-[#E8E2D8] text-[#18181B]'
          }`}
        >
          {/* Toast Notification (Presenton pattern) */}
          {toast && (
            <div className="absolute top-3 left-4 right-4 z-30 bg-[#FF5C00] text-white text-xs font-medium px-3 py-1.5 rounded-lg shadow-lg flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{toast}</span>
            </div>
          )}

          {/* Drawer Header */}
          <div
            className={`p-3.5 border-b flex items-center justify-between shrink-0 ${
              isDarkMode ? 'border-[#2B2926]' : 'border-[#E8E2D8]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-5 h-5 rounded-lg bg-[#FF5C00]/20 text-[#FF5C00] border border-[#FF5C00]/40 flex items-center justify-center shrink-0">
                <Sparkles className="w-3.5 h-3.5" />
              </div>
              <h3 className="font-bold text-sm truncate">{activeCapabilityLabel}</h3>
            </div>
            <div className="flex items-center gap-1">
              {onClearHistory && messages.length > 0 && (
                <button
                  onClick={() => {
                    onClearHistory();
                    triggerToast('Cleared chat history');
                  }}
                  title="Clear history"
                  className="p-1 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                onClick={() => setIsOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
                title="Close Co-Pilot Drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Drawer Body: Quick Refinements 2x2 Grid + Carried Conversation Stream */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            <div
              className={`flex items-center justify-between pb-2 border-b text-[10px] text-slate-400 ${
                isDarkMode ? 'border-[#2B2926]' : 'border-[#E8E2D8]'
              }`}
            >
              <span>Context Synced</span>
              <span>{messages.length} turns</span>
            </div>

            {/* 2x2 Quick Refinements Grid (exact SlideEditPanels anatomy) */}
            {quickActions.length > 0 && (
              <div className="space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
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
                            ? 'bg-[#23211F] hover:bg-[#2F2C28] border-[#32302C] hover:border-[#FF5C00] text-slate-200'
                            : 'bg-[#FAF7F2] hover:bg-orange-50/70 border-[#E8E2D8] hover:border-[#FF5C00] text-slate-800'
                        }`}
                      >
                        <Icon className={`w-3.5 h-3.5 shrink-0 ${act.iconColorClass || 'text-[#FF5C00]'}`} />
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
                  <MessageSquare className="w-5 h-5 text-[#FF5C00]/60" />
                  <p className="text-[11px] leading-relaxed">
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
                          ? 'bg-[#FF5C00] text-white'
                          : isDarkMode
                            ? 'bg-[#201F1C] text-slate-200 border border-[#2B2926]'
                            : 'bg-[#FAF7F2] text-slate-800 border border-[#E8E2D8]'
                      }`}
                    >
                      {msg.content}
                    </div>
                    <span className="text-[9px] text-slate-400 px-1 flex items-center gap-1">
                      {msg.capability && (
                        <span className="uppercase font-mono text-[#FF5C00]/80">{msg.capability}</span>
                      )}
                      <span>{msg.timestamp}</span>
                    </span>
                  </div>
                ))
              )}

              {isBusy && (
                <div className="flex items-center gap-2 text-[11px] font-semibold text-[#FF5C00] bg-[#FF5C00]/10 border border-[#FF5C00]/30 rounded-xl px-2.5 py-2 animate-pulse">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>{busyLabel}</span>
                </div>
              )}
              <div ref={endRef} />
            </div>
          </div>

          {/* Custom AI Refinement Prompt (exact SlideEditPanels footer + View Transition morph target) */}
          <div
            className={`p-3.5 border-t space-y-2 shrink-0 ${
              isDarkMode ? 'border-[#2B2926] bg-[#161513]' : 'border-[#E8E2D8] bg-[#FAF7F2]/60'
            }`}
          >
            <div
              style={{ viewTransitionName: 'omnix-chat-box' } as React.CSSProperties}
              className="relative"
            >
              <textarea
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                placeholder={placeholder}
                className={`w-full rounded-xl p-2.5 pr-8 text-xs focus:outline-none focus:border-[#FF5C00] resize-none border ${
                  isDarkMode
                    ? 'bg-[#201F1C] border-[#2B2926] text-slate-100 placeholder-slate-500'
                    : 'bg-white border-[#E8E2D8] text-[#18181B] placeholder-slate-400'
                }`}
              />
              <button
                onClick={handleToggleVoice}
                className={`absolute right-2 bottom-2.5 p-1 rounded-lg transition-colors ${
                  isListening
                    ? 'bg-red-500/20 text-red-500 animate-pulse'
                    : 'text-slate-400 hover:text-[#FF5C00]'
                }`}
                title={isListening ? 'Listening...' : 'Voice input'}
              >
                <Mic className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={strictMatch}
                  onChange={(e) => setStrictMatch(e.target.checked)}
                  className="rounded border-slate-400 accent-[#FF5C00]"
                />
                <span>Strict Textbook Match</span>
              </label>
              <button
                disabled={isBusy || !draft.trim()}
                onClick={() => handleSubmit()}
                className="px-3 py-1.5 rounded-xl bg-[#FF5C00] hover:bg-[#E05200] disabled:opacity-40 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm transition-colors"
              >
                {isBusy ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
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
            ? 'bg-[#141312] border-[#2B2926]'
            : 'bg-[#FAF7F2] border-[#E8E2D8]'
        }`}
      >
        <div className="flex flex-col items-center gap-2">
          {/* Primary Co-Pilot AI Button with orange badge */}
          <button
            onClick={() => setIsOpen((v) => !v)}
            className={`relative p-2.5 rounded-xl border transition-all ${
              isOpen
                ? 'bg-[#FF5C00]/20 border-[#FF5C00]/60 text-[#FF5C00] shadow-sm'
                : isDarkMode
                  ? 'bg-[#1C1B19] border-[#2B2926] text-slate-400 hover:text-white hover:border-slate-500'
                  : 'bg-white border-[#E8E2D8] text-slate-500 hover:text-[#FF5C00] hover:border-[#FF5C00]/50'
            }`}
            title={`${activeCapabilityLabel} (AI)`}
          >
            <Sparkles className="w-4 h-4" />
            <span
              className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#FF5C00] ring-2 ${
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
                onClick={() => {
                  tool.onClick();
                  triggerToast(tool.label);
                }}
                className={`p-2.5 rounded-xl border transition-all ${
                  isDarkMode
                    ? 'bg-[#1C1B19] border-[#2B2926] text-slate-400 hover:text-white hover:border-slate-500 hover:bg-[#252422]'
                    : 'bg-white border-[#E8E2D8] text-slate-500 hover:text-[#FF5C00] hover:border-[#FF5C00]/50'
                }`}
                title={tool.label}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        {/* Turn counter indicator at bottom of rail */}
        <span className="text-[10px] font-mono text-slate-400" title="Carried chat turns">
          {messages.length}
        </span>
      </div>
    </div>
  );
};
