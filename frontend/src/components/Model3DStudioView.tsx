import React, { useState } from 'react';
import {
  Box,
  Upload,
  Sparkles,
  Download,
  Maximize2,
  Minimize2,
  QrCode,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowLeft,
  Layers,
  Eye,
  X,
} from 'lucide-react';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { Tabs } from './ui/Tabs';
import { StatusDot } from './ui/StatusDot';

export interface Model3DStudioViewProps {
  isDarkMode?: boolean;
  onBack?: () => void;
}

type InputMode = 'image' | 'text';
type EngineChoice = 'triposr' | 'trellis2';
type RenderMode = 'rendered' | 'wireframe';

interface MockTaskItem {
  id: string;
  title: string;
  engine: EngineChoice;
  status: 'completed' | 'processing' | 'failed';
  stats: string;
}

/**
 * Standalone OMNIX 3D Model Studio UI component (T-000075).
 * Styled with OMNIX Warm Academic / Warm Obsidian tokens and projection-ready typography.
 * Not integrated into the main OMNIX router or backend endpoints yet.
 */
export const Model3DStudioView: React.FC<Model3DStudioViewProps> = ({
  onBack,
}) => {
  const [inputMode, setInputMode] = useState<InputMode>('image');
  const [engine, setEngine] = useState<EngineChoice>('triposr');
  const [renderMode, setRenderMode] = useState<RenderMode>('rendered');
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [showArModal, setShowArModal] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [textPrompt, setTextPrompt] = useState('');
  const [generationState, setGenerationState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [selectedTaskId, setSelectedTaskId] = useState<string>('t-1');

  const [tasks] = useState<MockTaskItem[]>([
    { id: 't-1', title: 'Pendulum Clock', engine: 'trellis2', status: 'completed', stats: '100.8k verts • 1.8 MB .glb' },
    { id: 't-2', title: 'Plant Cell Cutaway', engine: 'triposr', status: 'completed', stats: '41.8k verts • 1.6 MB .glb' },
    { id: 't-3', title: 'Steam Engine', engine: 'triposr', status: 'completed', stats: '29.4k verts • 1.1 MB .glb' },
  ]);

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFileName(file.name);
      setGenerationState('idle');
    }
  };

  const handlePreviewGenerate = () => {
    if (inputMode === 'image' && !selectedFileName) {
      setGenerationState('error');
      return;
    }
    if (inputMode === 'text' && !textPrompt.trim()) {
      setGenerationState('error');
      return;
    }
    setGenerationState('running');
    setTimeout(() => setGenerationState('done'), 1200);
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] dark:bg-[#151413] text-[#18181B] dark:text-[#F5F2EB] p-4 md:p-6 transition-colors">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E8E2D8] dark:border-[#32302C]">
          <div className="flex items-center gap-3">
            {onBack && (
              <Button variant="ghost" size="sm" onClick={onBack} leftIcon={<ArrowLeft className="w-4 h-4" />}>
                Back
              </Button>
            )}
            <div className="w-10 h-10 rounded-xl bg-[#FF5C00] text-white flex items-center justify-center shadow-sm">
              <Box className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">3D Model Studio</h1>
              <p className="text-sm text-[#716D64] dark:text-[#9CA3AF]">
                Generate classroom-ready .glb models &amp; WebXR previews
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white dark:bg-[#1E1D1B] border border-[#E8E2D8] dark:border-[#32302C] text-sm">
              <StatusDot status="ready" />
              <span>Ready</span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsFocusMode((v) => !v)}
              leftIcon={isFocusMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            >
              {isFocusMode ? 'Exit Focus' : 'Focus'}
            </Button>
          </div>
        </header>

        {/* Main 2-Column Studio Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Panel: Input & Engine Selection */}
          {!isFocusMode && (
            <Card className="lg:col-span-5 bg-white dark:bg-[#1E1D1B] border-[#E8E2D8] dark:border-[#32302C] rounded-2xl space-y-5">
              <Tabs
                items={[
                  { id: 'image', label: 'Image → 3D', icon: <Upload className="w-4 h-4" /> },
                  { id: 'text', label: 'Text → 3D', icon: <Sparkles className="w-4 h-4" /> },
                ]}
                activeId={inputMode}
                onChange={(id) => {
                  setInputMode(id as InputMode);
                  setGenerationState('idle');
                }}
              />

              {inputMode === 'image' ? (
                <div className="space-y-2.5">
                  <label className="block text-base font-medium">Reference Image</label>
                  <label className="flex flex-col items-center justify-center p-6 rounded-xl border-2 border-dashed border-[#E8E2D8] dark:border-[#32302C] hover:border-[#FF5C00] bg-[#FAF7F2] dark:bg-[#151413] cursor-pointer transition-colors text-center">
                    <Upload className="w-6 h-6 text-[#FF5C00] mb-2" />
                    <span className="text-base font-medium">
                      {selectedFileName ?? 'Drop or choose an image'}
                    </span>
                    <span className="text-sm text-[#716D64] dark:text-[#9CA3AF] mt-1">
                      PNG, JPG, or WEBP • Unlabeled objects produce cleaner meshes
                    </span>
                    <input type="file" accept="image/*" className="hidden" onChange={handleFilePick} />
                  </label>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <label className="block text-base font-medium">Object Description</label>
                  <textarea
                    rows={4}
                    value={textPrompt}
                    onChange={(e) => setTextPrompt(e.target.value)}
                    placeholder="Describe a single object on a plain background (no text labels)..."
                    className="w-full rounded-xl p-3.5 text-base bg-[#FAF7F2] dark:bg-[#151413] border border-[#E8E2D8] dark:border-[#32302C] focus:outline-none focus:ring-2 focus:ring-[#FF5C00]"
                  />
                </div>
              )}

              {/* Engine Picker */}
              <div className="space-y-2.5">
                <label className="block text-base font-medium">Generation Engine</label>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setEngine('triposr')}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all ${
                      engine === 'triposr'
                        ? 'border-[#FF5C00] bg-[#FF5C00]/5 ring-1 ring-[#FF5C00]'
                        : 'border-[#E8E2D8] dark:border-[#32302C] hover:border-[#FF5C00]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-base font-semibold">TripoSR — Fast Preview</span>
                      <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-[#FF5C00] text-white">~25s</span>
                    </div>
                    <p className="text-sm text-[#716D64] dark:text-[#9CA3AF] mt-1">
                      Runs on Apple Metal &amp; NVIDIA • Ideal for quick drafts
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setEngine('trellis2')}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all ${
                      engine === 'trellis2'
                        ? 'border-[#FF5C00] bg-[#FF5C00]/5 ring-1 ring-[#FF5C00]'
                        : 'border-[#E8E2D8] dark:border-[#32302C] hover:border-[#FF5C00]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-base font-semibold">TRELLIS.2 — High-Detail PBR</span>
                      <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-[#FAF7F2] dark:bg-[#151413] border border-[#E8E2D8] dark:border-[#32302C]">
                        PBR Atlas
                      </span>
                    </div>
                    <p className="text-sm text-[#716D64] dark:text-[#9CA3AF] mt-1">
                      Sharp mechanical geometry &amp; UV-mapped textures
                    </p>
                  </button>
                </div>
              </div>

              {generationState === 'error' && (
                <div className="flex items-center gap-2.5 p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {inputMode === 'image'
                      ? 'Please select a reference image first.'
                      : 'Please enter an object description first.'}
                  </span>
                </div>
              )}

              <Button
                variant="primary"
                size="lg"
                className="w-full bg-[#FF5C00] hover:bg-[#e55300] text-white"
                onClick={handlePreviewGenerate}
                isLoading={generationState === 'running'}
                leftIcon={generationState === 'running' ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
              >
                {generationState === 'running' ? 'Generating .glb...' : 'Generate 3D Model'}
              </Button>
            </Card>
          )}

          {/* Right Panel: 3D Viewport, WebXR & Task History */}
          <Card
            className={`${
              isFocusMode ? 'lg:col-span-12' : 'lg:col-span-7'
            } bg-white dark:bg-[#1E1D1B] border-[#E8E2D8] dark:border-[#32302C] rounded-2xl flex flex-col justify-between min-h-[520px] space-y-4`}
          >
            {/* Viewport Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E8E2D8] dark:border-[#32302C]">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={renderMode === 'rendered' ? 'primary' : 'secondary'}
                  className={renderMode === 'rendered' ? 'bg-[#FF5C00] text-white' : ''}
                  onClick={() => setRenderMode('rendered')}
                  leftIcon={<Eye className="w-4 h-4" />}
                >
                  PBR
                </Button>
                <Button
                  size="sm"
                  variant={renderMode === 'wireframe' ? 'primary' : 'secondary'}
                  className={renderMode === 'wireframe' ? 'bg-[#FF5C00] text-white' : ''}
                  onClick={() => setRenderMode('wireframe')}
                  leftIcon={<Layers className="w-4 h-4" />}
                >
                  Wireframe
                </Button>
                <Button size="sm" variant="ghost" leftIcon={<RotateCcw className="w-4 h-4" />}>
                  Reset View
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowArModal(true)}
                  leftIcon={<QrCode className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />}
                >
                  WebXR / AR
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  className="bg-[#FF5C00] hover:bg-[#e55300] text-white"
                  leftIcon={<Download className="w-4 h-4" />}
                >
                  Export .GLB
                </Button>
              </div>
            </div>

            {/* 3D Preview Stage (placeholder for <model-viewer> when integrated) */}
            <div className="flex-1 rounded-xl bg-[#FAF7F2] dark:bg-[#151413] border border-[#E8E2D8] dark:border-[#32302C] flex flex-col items-center justify-center p-6 text-center min-h-[300px]">
              <Box className="w-12 h-12 text-[#FF5C00] mb-3 opacity-85" />
              <p className="text-base font-medium">
                {tasks.find((t) => t.id === selectedTaskId)?.title ?? '3D Viewport'} ({renderMode.toUpperCase()})
              </p>
              <p className="text-sm text-[#716D64] dark:text-[#9CA3AF] mt-1">
                {tasks.find((t) => t.id === selectedTaskId)?.stats}
              </p>
            </div>

            {/* Recent Models Strip */}
            <div className="pt-3 border-t border-[#E8E2D8] dark:border-[#32302C]">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#716D64] dark:text-[#9CA3AF]">
                  Recent Models
                </span>
                {generationState === 'done' && (
                  <span className="inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Preview ready
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {tasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => setSelectedTaskId(task.id)}
                    className={`text-left p-3 rounded-xl border transition-all ${
                      selectedTaskId === task.id
                        ? 'border-[#FF5C00] bg-[#FF5C00]/5'
                        : 'border-[#E8E2D8] dark:border-[#32302C] hover:border-[#FF5C00]/50'
                    }`}
                  >
                    <div className="text-sm font-semibold truncate">{task.title}</div>
                    <div className="text-xs text-[#716D64] dark:text-[#9CA3AF] mt-0.5">
                      {task.engine === 'trellis2' ? 'TRELLIS.2' : 'TripoSR'} • {task.status}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* WebXR / AR QR Modal */}
      {showArModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#1E1D1B] border border-[#E8E2D8] dark:border-[#32302C] rounded-2xl p-6 max-w-sm w-full space-y-4 text-center shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Open in WebXR / AR</h2>
              <button
                type="button"
                onClick={() => setShowArModal(false)}
                className="p-1 rounded-lg hover:bg-[#FAF7F2] dark:hover:bg-[#151413]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-[#716D64] dark:text-[#9CA3AF]">
              Scan with an Android (WebXR) or iOS (Quick Look) device to inspect the 3D model in the classroom.
            </p>
            <div className="w-36 h-36 mx-auto rounded-xl border border-[#E8E2D8] dark:border-[#32302C] flex items-center justify-center bg-[#FAF7F2] dark:bg-[#151413]">
              <QrCode className="w-20 h-20 text-[#18181B] dark:text-[#F5F2EB]" />
            </div>
            <Button
              variant="primary"
              className="w-full bg-[#FF5C00] hover:bg-[#e55300] text-white"
              onClick={() => setShowArModal(false)}
            >
              Done
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
