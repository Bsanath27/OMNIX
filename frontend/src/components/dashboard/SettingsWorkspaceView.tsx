import React from 'react';
import { Palette, Sun, Moon, Cpu, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { DoctorBanner } from '../DoctorBanner';

export interface SettingsWorkspaceViewProps {
  isDarkMode: boolean;
  setIsDarkMode: (dark: boolean) => void;
  llmMode: any;
  isSwitchingLlm: boolean;
  llmSwitchMsg: string | null;
  handleSwitchLlm: (provider: 'google' | 'ollama', ollamaModel?: string) => Promise<void>;
}

export const SettingsWorkspaceView: React.FC<SettingsWorkspaceViewProps> = ({
  isDarkMode,
  setIsDarkMode,
  llmMode,
  isSwitchingLlm,
  llmSwitchMsg,
  handleSwitchLlm,
}) => {
  return (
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
            className={`p-3.5 rounded-xl border text-left cursor-pointer transition-colors flex items-center justify-between disabled:opacity-50 ${llmMode?.active_provider === 'google'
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
            className={`p-3.5 rounded-xl border transition-colors flex flex-col gap-2 ${llmMode?.ollama_running ? 'cursor-pointer' : 'opacity-60'} ${llmMode?.active_provider === 'ollama'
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
                {llmMode.ollama_models.map((m: string) => (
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
            className={`p-3.5 rounded-xl border cursor-pointer transition-colors flex items-center justify-between ${!isDarkMode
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
            className={`p-3.5 rounded-xl border cursor-pointer transition-colors flex items-center justify-between ${isDarkMode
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
};
