import React, { useEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  Send,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  Trash2,
  Loader2,
} from 'lucide-react';

export interface StudioChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  capability?: string;
  timestamp: string;
}

export interface StudioSideChatProps {
  messages: StudioChatMessage[];
  activeCapabilityLabel: string;
  placeholder?: string;
  isBusy?: boolean;
  isDarkMode?: boolean;
  onSendMessage: (text: string) => void;
  onClearHistory?: () => void;
}

/**
 * Single reusable Lovable-style collapsible Side Chat panel carried across
 * Slide Studio (Presenton), 3D Studio, Video Studio, and Simulations Studio
 * so educator conversation context is never lost.
 */
export const StudioSideChat: React.FC<StudioSideChatProps> = ({
  messages,
  activeCapabilityLabel,
  placeholder = 'Ask for changes or carry forward your lesson...',
  isBusy = false,
  isDarkMode = false,
  onSendMessage,
  onClearHistory,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isBusy]);

  const handleSubmit = () => {
    const clean = draft.trim();
    if (!clean || isBusy) return;
    setDraft('');
    onSendMessage(clean);
  };

  if (collapsed) {
    return (
      <aside
        className={`w-11 shrink-0 border-r flex flex-col items-center py-3 gap-3 z-20 ${
          isDarkMode
            ? 'bg-[#181715] border-[#32302C] text-slate-300'
            : 'bg-white border-[#E8E2D8] text-slate-600'
        }`}
      >
        <button
          onClick={() => setCollapsed(false)}
          title="Expand OMNIX Side Chat"
          className="p-2 rounded-lg hover:bg-[#FF5C00]/10 hover:text-[#FF5C00] transition-colors"
        >
          <PanelLeftOpen className="w-4 h-4" />
        </button>
        <div className="relative">
          <MessageSquare className="w-4 h-4 text-[#FF5C00]" />
          {messages.length > 0 && (
            <span className="absolute -top-1.5 -right-2 text-[9px] font-bold bg-[#FF5C00] text-white rounded-full px-1">
              {messages.length}
            </span>
          )}
        </div>
      </aside>
    );
  }

  return (
    <aside
      className={`omnix-sidechat-enter w-80 xl:w-96 shrink-0 border-r flex flex-col h-full overflow-hidden z-20 ${
        isDarkMode
          ? 'bg-[#181715] border-[#32302C] text-[#F5F2EB]'
          : 'bg-white border-[#E8E2D8] text-[#18181B]'
      }`}
    >
      {/* Header */}
      <div
        className={`px-3.5 py-2.5 border-b flex items-center justify-between shrink-0 ${
          isDarkMode ? 'border-[#32302C]' : 'border-[#E8E2D8]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-lg bg-[#FF5C00]/15 text-[#FF5C00] flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold leading-tight truncate">OMNIX Copilot</p>
            <p className="text-[10px] text-slate-400 truncate">{activeCapabilityLabel}</p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {onClearHistory && messages.length > 0 && (
            <button
              onClick={onClearHistory}
              title="Clear chat history"
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => setCollapsed(true)}
            title="Collapse Side Chat for Fullscreen Projection"
            className="p-1.5 rounded-lg text-slate-400 hover:text-[#FF5C00] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Messages Stream */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 gap-2 text-slate-400">
            <MessageSquare className="w-6 h-6 text-[#FF5C00]/60" />
            <p className="font-semibold text-slate-600 dark:text-slate-300">
              Context-Aware Studio Chat
            </p>
            <p className="text-[11px] leading-relaxed">
              Your main conversation carries here automatically. Prompt refinements, switch detail levels, or iterate on outputs right here.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col gap-1 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[90%] rounded-2xl px-3 py-2 leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-[#FF5C00] text-white rounded-br-sm'
                    : isDarkMode
                      ? 'bg-[#252320] text-slate-100 border border-[#32302C] rounded-bl-sm'
                      : 'bg-[#FAF7F2] text-slate-800 border border-[#E8E2D8] rounded-bl-sm'
                }`}
              >
                {msg.content}
              </div>
              <span className="text-[9px] text-slate-400 px-1 flex items-center gap-1.5">
                {msg.capability && (
                  <span className="uppercase font-mono text-[#FF5C00]/80">{msg.capability}</span>
                )}
                <span>{msg.timestamp}</span>
              </span>
            </div>
          ))
        )}

        {isBusy && (
          <div className="flex items-center gap-2 text-[11px] text-[#FF5C00] px-2 py-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Applying change with full chat context…</span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Composer (shared view-transition target with Home main prompt box) */}
      <div
        className={`p-2.5 border-t shrink-0 ${
          isDarkMode ? 'border-[#32302C] bg-[#151413]' : 'border-[#E8E2D8] bg-[#FAF7F2]/70'
        }`}
      >
        <div
          style={{ viewTransitionName: 'omnix-chat-box' } as React.CSSProperties}
          className={`flex items-end gap-1.5 rounded-xl border p-1.5 ${
            isDarkMode
              ? 'bg-[#1E1D1B] border-[#32302C] focus-within:border-[#FF5C00]'
              : 'bg-white border-[#E8E2D8] focus-within:border-[#FF5C00]'
          }`}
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
            className="flex-1 bg-transparent resize-none text-xs px-1.5 py-1 focus:outline-none placeholder-slate-400"
          />
          <button
            onClick={handleSubmit}
            disabled={isBusy || !draft.trim()}
            className="p-2 rounded-lg bg-[#FF5C00] hover:bg-[#e05200] disabled:opacity-40 text-white transition-colors shrink-0"
            title="Send to active studio"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};
