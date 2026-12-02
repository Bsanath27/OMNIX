import React from 'react';
import {
  Plus,
  Sparkles,
  Check,
  Trash2,
  Copy,
  TrendingUp,
  ArrowRight,
  Image as ImageIcon,
  BarChart3,
  RefreshCw,
  ShieldAlert,
  ArrowUpRight,
} from 'lucide-react';
import { BarChart, Bar, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { resolveSlideVisual } from './slideStudioHelpers';

export interface SlideArchetypeRendererProps {
  activeSlide: any;
  activeTheme: any;
  currentSlideIndex: number;
  selectedCardIndex: number | null;
  setSelectedCardIndex: (idx: number | null) => void;
  getCardDragProps: (cIdx: number) => any;
  handleUpdateSlideField: (field: string, value: any) => void;
  handleUpdateCardField: (cardIdx: number, field: string, value: any) => void;
  handleDuplicateCard: (cardIdx: number) => void;
  handleDeleteCard: (cardIdx: number) => void;
  setActiveToolPanel: (panel: any) => void;
  setIsPromptInspectorOpen: (open: boolean) => void;
  setIsMediaPickerOpen: (open: boolean) => void;
  setIsAIStudioOpen: (open: boolean) => void;
  setIsChartStudioOpen: (open: boolean) => void;
  renderFloatingToolbar: (cIdx: number, card?: any) => React.ReactNode;
}

export const SlideArchetypeRenderer: React.FC<SlideArchetypeRendererProps> = ({
  activeSlide,
  activeTheme,
  currentSlideIndex,
  selectedCardIndex,
  setSelectedCardIndex,
  getCardDragProps,
  handleUpdateSlideField,
  handleUpdateCardField,
  handleDuplicateCard,
  handleDeleteCard,
  setActiveToolPanel,
  setIsPromptInspectorOpen,
  setIsMediaPickerOpen,
  setIsAIStudioOpen,
  setIsChartStudioOpen,
  renderFloatingToolbar,
}) => {
  void handleDuplicateCard;
  void handleDeleteCard;
  return (
    <>
              {/* ── DYNAMIC ARCHETYPE 1: HERO TITLE / STAT SLIDE (Full-Bleed Hero) ── */}
              {(activeSlide?.archetype === 'hero_title' || activeSlide?.archetype === 'hero_stat' || (currentSlideIndex === 0 && !activeSlide?.archetype)) && (
                <div className="relative flex flex-col items-center justify-center pt-2 pb-4 overflow-hidden min-h-[260px]">
                  {/* Full-bleed radial gradient glow */}
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background: `radial-gradient(ellipse 80% 70% at 50% 60%, ${activeTheme.accentColor}22 0%, transparent 70%)`,
                    }}
                  />

                  {/* Metadata chips row */}
                  <div className="relative z-10 flex flex-wrap gap-2 justify-center mb-5">
                    {[
                      activeSlide?.cards?.[0]?.badge || activeSlide?.subject || 'Subject',
                      activeSlide?.cards?.[1]?.badge || activeSlide?.grade || 'Grade',
                      activeSlide?.cards?.[2]?.badge || (activeSlide?.date ? String(activeSlide.date) : new Date().toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })),
                    ].map((chip: string, ci: number) => (
                      <span
                        key={ci}
                        className="text-xs font-bold uppercase tracking-wider px-3 py-1 rounded-full font-mono border"
                        style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.accentColor, borderColor: activeTheme.cardBorder }}
                      >
                        {chip}
                      </span>
                    ))}
                  </div>

                  {/* Giant centered title */}
                  <div className="relative z-10 w-full px-4 text-center">
                    <textarea
                      rows={2}
                      value={activeSlide?.title || ''}
                      onChange={(e) => handleUpdateSlideField('title', e.target.value)}
                      className="w-full text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight bg-transparent border-none focus:outline-none resize-none text-center leading-tight"
                      style={{ color: activeTheme.titleColor, fontFamily: activeTheme.headingFont }}
                    />
                  </div>

                  {/* Subtitle */}
                  <div className="relative z-10 w-full px-4 text-center mt-3">
                    <textarea
                      rows={1}
                      value={activeSlide?.cards?.[0]?.body || activeSlide?.subtitle || 'Synthesized from primary textbook passages'}
                      onChange={(e) => handleUpdateCardField(0, 'body', e.target.value)}
                      className="w-full text-lg bg-transparent border-none focus:outline-none resize-none text-center opacity-80"
                      style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                    />
                  </div>

                  {/* Decorative accent bar at bottom */}
                  <div
                    className="absolute bottom-0 left-0 right-0 h-2 rounded-b-lg"
                    style={{ backgroundColor: activeTheme.accentColor }}
                  />

                  {/* Hidden cards for data wiring */}
                  <div className="hidden">
                    <textarea value={activeSlide?.cards?.[1]?.body || ''} onChange={(e) => handleUpdateCardField(1, 'body', e.target.value)} />
                    <textarea value={activeSlide?.cards?.[2]?.body || ''} onChange={(e) => handleUpdateCardField(2, 'body', e.target.value)} />
                  </div>

                  {/* Dummy for original card 2 wiring — keep */}
                  {false && (<div>
                    <span className="text-xs font-bold uppercase tracking-wider font-mono block" style={{ color: activeTheme.accentColor }}>
                        Learning Competency
                      </span>
                    </div>)}
                  {false && (<div>
                      <span className="text-xs font-bold uppercase tracking-wider font-mono block" style={{ color: activeTheme.accentColor }}>
                        Key Application
                      </span>
                    </div>)}
                </div>
              )}

              {/* ── DYNAMIC ARCHETYPE 2: 2-COLUMN SPLIT COMPARISON ── */}
              {activeSlide?.archetype === 'split_comparison' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  {(activeSlide.cards?.slice(0, 2) || []).map((card: any, cIdx: number) => (
                    <div
                      key={cIdx}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCardIndex(cIdx);
                      }}
                      className={`relative p-5 rounded-xl border flex flex-col justify-between transition-colors shadow-xs cursor-pointer ${
                        selectedCardIndex === cIdx ? 'ring-2 ring-[#FF5C00] shadow-lg shadow-orange-500/10' : ''
                      }`}
                      style={{
                        backgroundColor: activeTheme.cardBg,
                        borderColor: activeTheme.cardBorder,
                      }}
                    >
                      {renderFloatingToolbar(cIdx, card)}
                      <div>
                        <span
                          className="inline-block text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded mb-2 font-mono"
                          style={{
                            backgroundColor: activeTheme.badgeBg,
                            color: activeTheme.badgeText,
                          }}
                        >
                          {card.badge || `Column 0${cIdx + 1}`}
                        </span>
                        <textarea
                          rows={1}
                          value={card.title || ''}
                          onChange={(e) => handleUpdateCardField(cIdx, 'title', e.target.value)}
                          className="w-full text-base font-bold bg-transparent border-none focus:outline-none mb-1.5 resize-none leading-snug break-words"
                          style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                        />
                        <textarea
                          rows={4}
                          value={card.body || ''}
                          onChange={(e) => handleUpdateCardField(cIdx, 'body', e.target.value)}
                          className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                          style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                        />
                      </div>
                      {card.citation && (
                        <span className="text-xs font-mono mt-2 opacity-70" style={{ color: activeTheme.accentColor }}>
                          [{card.citation}]
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* ── DYNAMIC ARCHETYPE 3: STRUCTURED CONCEPT LIST ── */}
              {activeSlide?.archetype === 'bullet_list' && (
                <div className="space-y-2 pt-1">
                  {(activeSlide.cards || []).slice(0, 4).map((card: any, cIdx: number) => (
                    <div
                      key={cIdx}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCardIndex(cIdx);
                      }}
                      className={`relative p-3.5 rounded-xl border flex items-start gap-3 transition-colors shadow-xs cursor-pointer ${
                        selectedCardIndex === cIdx ? 'ring-2 ring-[#FF5C00] shadow-lg shadow-orange-500/10' : ''
                      }`}
                      style={{
                        backgroundColor: activeTheme.cardBg,
                        borderColor: activeTheme.cardBorder,
                      }}
                    >
                      {renderFloatingToolbar(cIdx, card)}
                      <div
                        className="w-6 h-6 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 font-mono"
                        style={{
                          backgroundColor: activeTheme.badgeBg,
                          color: activeTheme.badgeText,
                        }}
                      >
                        {cIdx + 1}
                      </div>
                      <div className="flex-1 min-w-0">
                        <textarea
                          rows={1}
                          value={card.title || ''}
                          onChange={(e) => handleUpdateCardField(cIdx, 'title', e.target.value)}
                          className="w-full text-xs font-bold bg-transparent border-none focus:outline-none mb-0.5 resize-none leading-snug break-words"
                          style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                        />
                        <textarea
                          rows={2}
                          value={card.body || ''}
                          onChange={(e) => handleUpdateCardField(cIdx, 'body', e.target.value)}
                          className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                          style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* ── PRESENTON SIGNATURE SMART LAYOUT: SPLIT VISUAL HERO (60% Content + 40% Photographic Card) ── */}
              {activeSlide?.archetype === 'hero_visual_split' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1 items-stretch">
                  {/* Left Column: 7 cols (approx 60%) */}
                  <div className="lg:col-span-7 flex flex-col justify-between gap-2.5">
                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCardIndex(0);
                      }}
                      className={`relative p-4 sm:p-5 border flex flex-col justify-between flex-1 transition-colors cursor-pointer ${
                        selectedCardIndex === 0 ? 'ring-2 ring-[#FF5C00] shadow-lg shadow-orange-500/10' : ''
                      }`}
                      style={{
                        backgroundColor: activeTheme.cardBg,
                        borderColor: activeTheme.cardBorder,
                        borderRadius: activeTheme.cardRadius,
                        boxShadow: activeTheme.cardShadow,
                      }}
                    >
                      {renderFloatingToolbar(0, activeSlide.cards?.[0])}
                      <div>
                        <span
                          className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded font-mono inline-block mb-1.5"
                          style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.badgeText }}
                        >
                          {activeSlide.cards?.[0]?.badge || 'Core Principle'}
                        </span>
                        <textarea
                          rows={1}
                          value={activeSlide.cards?.[0]?.title || 'Primary Mechanism'}
                          onChange={(e) => handleUpdateCardField(0, 'title', e.target.value)}
                          className="w-full text-base font-bold bg-transparent border-none focus:outline-none mb-1 resize-none"
                          style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                        />
                        <textarea
                          rows={3}
                          value={activeSlide.cards?.[0]?.body || activeSlide.bullets?.[0] || 'Foundational conceptual process explained with scientific clarity.'}
                          onChange={(e) => handleUpdateCardField(0, 'body', e.target.value)}
                          className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                          style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                        />
                      </div>
                    </div>

                    <div
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCardIndex(1);
                      }}
                      className={`relative p-3.5 border flex flex-col justify-between transition-colors cursor-pointer ${
                        selectedCardIndex === 1 ? 'ring-2 ring-[#FF5C00] shadow-lg shadow-orange-500/10' : ''
                      }`}
                      style={{
                        backgroundColor: activeTheme.cardBg,
                        borderColor: activeTheme.cardBorder,
                        borderRadius: activeTheme.cardRadius,
                        boxShadow: activeTheme.cardShadow,
                      }}
                    >
                      {renderFloatingToolbar(1, activeSlide.cards?.[1])}
                      <span
                        className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded font-mono inline-block mb-1 w-max"
                        style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.badgeText }}
                      >
                        {activeSlide.cards?.[1]?.badge || 'Observable Proof'}
                      </span>
                      <textarea
                        rows={2}
                        value={activeSlide.cards?.[1]?.body || activeSlide.bullets?.[1] || 'Experimental observation confirming the theoretical framework.'}
                        onChange={(e) => handleUpdateCardField(1, 'body', e.target.value)}
                        className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                        style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                      />
                    </div>
                  </div>

                  {/* Right Column: 5 cols (approx 40%) - Topic Visual Photographic Card */}
                  <div
                    className="lg:col-span-5 relative rounded-xl overflow-hidden border flex flex-col justify-between group shadow-lg min-h-[220px] cursor-pointer"
                    style={{
                      borderColor: activeTheme.cardBorder,
                      borderRadius: activeTheme.cardRadius,
                    }}
                    onClick={() => setIsPromptInspectorOpen(true)}
                    title="Click to view & edit AI diffusion prompt"
                  >
                    <img
                      src={resolveSlideVisual(activeSlide.image_query, activeSlide.image_url)}
                      alt={activeSlide.title}
                      className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                      loading="lazy"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/40" />

                    {/* Top Floating Prompt & Role Pill */}
                    <div className="relative z-10 p-2.5 flex items-center justify-between gap-1.5">
                      <span className="px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md text-xs font-mono font-bold text-orange-400 border border-orange-500/30 uppercase tracking-wider shadow-sm flex items-center gap-1">
                        <Sparkles className="w-2.5 h-2.5" />
                        {activeSlide.image_role || 'hero'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-black/75 backdrop-blur-md text-xs font-mono text-slate-300 border border-white/10 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
                        Click to inspect prompt
                      </span>
                    </div>

                    {/* Bottom Caption & Live Image Query Editor */}
                    <div
                      className="relative z-10 p-3 flex items-center justify-between gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div
                        onClick={() => setIsPromptInspectorOpen(true)}
                        className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-black/60 backdrop-blur-md border border-white/10 text-xs text-white font-mono flex-1 min-w-0 cursor-pointer hover:border-orange-500/40 transition"
                        title="Click to view and edit full AI diffusion prompt"
                      >
                        <ImageIcon className="w-3 h-3 text-brand shrink-0" />
                        <span className="truncate text-xs text-slate-200">
                          {activeSlide.image_prompt || activeSlide.image_query || `${activeSlide.title} diagram`}
                        </span>
                      </div>
                      <button
                        onClick={() => setIsPromptInspectorOpen(true)}
                        className="px-2 py-1 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 text-orange-300 border border-orange-500/30 transition-colors shadow-sm shrink-0 flex items-center gap-1 text-xs font-semibold"
                        title="View and edit image diffusion prompt"
                      >
                        <Sparkles className="w-3 h-3 text-brand" />
                        <span>Prompt</span>
                      </button>
                      <button
                        onClick={() => setIsAIStudioOpen(true)}
                        className="px-2 py-1 rounded-lg bg-gradient-to-r from-[#FF5C00] to-orange-600 hover:from-orange-500 hover:to-orange-600 text-white border border-orange-500/30 transition-colors shadow-sm shrink-0 flex items-center gap-1 text-xs font-semibold"
                        title="Open AI Image Studio (Diffusion, Wikimedia, Styles)"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>AI Studio</span>
                      </button>
                      <button
                        onClick={() => setIsMediaPickerOpen(true)}
                        className="px-2 py-1 rounded-lg bg-black/60 hover:bg-black/80 text-white border border-white/10 transition-colors shadow-sm shrink-0 flex items-center gap-1 text-xs font-semibold"
                        title="Open Media Asset Picker (Stock Photography & Icons)"
                      >
                        <ImageIcon className="w-3 h-3 text-slate-300" />
                        <span>Stock</span>
                      </button>
                      <button
                        onClick={() => setIsPromptInspectorOpen(true)}
                        className="p-1 rounded-lg bg-black/60 hover:bg-brand text-white border border-white/10 transition-colors shadow-sm shrink-0"
                        title="Regenerate / Synthesize with AI"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: DATA CHART HERO ── */}
              {activeSlide?.archetype === 'chart_data' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1 items-stretch">
                  {/* Left Column: 6 cols - Analytical Context */}
                  <div
                    className="lg:col-span-6 p-5 border flex flex-col justify-between transition-colors"
                    style={{
                      backgroundColor: activeTheme.cardBg,
                      borderColor: activeTheme.cardBorder,
                      borderRadius: activeTheme.cardRadius,
                      boxShadow: activeTheme.cardShadow,
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span
                          className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded font-mono"
                          style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.badgeText }}
                        >
                          Empirical Data Analysis
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setIsChartStudioOpen(true)}
                            className="flex items-center gap-1 text-xs font-mono font-bold px-2 py-0.5 rounded border border-brand/40 text-brand bg-brand/10 hover:bg-brand hover:text-white transition-colors shadow-sm"
                            title="Open Interactive Chart & Data Studio"
                          >
                            <BarChart3 className="w-3 h-3" />
                            <span>Edit in Chart Studio</span>
                          </button>
                          <div className="flex items-center gap-1 text-xs font-mono font-bold" style={{ color: activeTheme.accentColor }}>
                            <BarChart3 className="w-3.5 h-3.5" />
                            <span>Curriculum Benchmark</span>
                          </div>
                        </div>
                      </div>

                      <textarea
                        rows={1}
                        value={activeSlide.cards?.[0]?.title || 'Rate of Reaction Comparison'}
                        onChange={(e) => handleUpdateCardField(0, 'title', e.target.value)}
                        className="w-full text-base font-bold bg-transparent border-none focus:outline-none mb-1.5 resize-none leading-snug"
                        style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                      />

                      <textarea
                        rows={4}
                        value={activeSlide.cards?.[0]?.body || activeSlide.bullets?.[0] || 'Quantitative evidence demonstrating variance across tested conditions.'}
                        onChange={(e) => handleUpdateCardField(0, 'body', e.target.value)}
                        className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                        style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                      />
                    </div>
                  </div>

                  {/* Right Column: 6 cols - Interactive Recharts Bar Chart */}
                  <div
                    className="lg:col-span-6 p-5 border flex flex-col justify-between transition-colors"
                    style={{
                      backgroundColor: activeTheme.cardBg,
                      borderColor: activeTheme.cardBorder,
                      borderRadius: activeTheme.cardRadius,
                      boxShadow: activeTheme.cardShadow,
                    }}
                  >
                    {(() => {
                      const chartDataPoints: any[] = activeSlide.chart_data || activeSlide.cards?.[0]?.chartData || [
                        { label: 'A', value: 92 },
                        { label: 'B', value: 45 },
                        { label: 'C', value: 78 },
                        { label: 'D', value: 60 },
                      ];
                      return (
                        <div className="flex flex-col h-full">
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-mono uppercase font-bold tracking-wider" style={{ color: activeTheme.subtitleColor }}>
                              Relative Performance
                            </span>
                            <span className="text-xs font-mono font-bold" style={{ color: activeTheme.accentColor }}>
                              Chart View
                            </span>
                          </div>
                          <div className="flex-1 min-h-0">
                            <ResponsiveContainer width="100%" height={180}>
                              <BarChart data={chartDataPoints} margin={{ top: 5, right: 10, bottom: 20, left: 0 }}>
                                <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                                  {chartDataPoints.map((_: any, index: number) => (
                                    <Cell key={index} fill={activeTheme.accentColor} fillOpacity={index === 0 ? 1.0 : 0.7} />
                                  ))}
                                </Bar>
                                <Tooltip
                                  contentStyle={{
                                    background: activeTheme.cardBg,
                                    border: `1px solid ${activeTheme.cardBorder}`,
                                    borderRadius: '8px',
                                    fontSize: '11px',
                                    fontFamily: activeTheme.bodyFont,
                                    color: activeTheme.cardBodyColor,
                                  }}
                                />
                              </BarChart>
                            </ResponsiveContainer>
                            {/* Manual X-axis labels */}
                            <div className="flex justify-around mt-1 px-2">
                              {chartDataPoints.map((pt: any, i: number) => (
                                <span key={i} className="text-xs font-mono text-center truncate max-w-[60px]" style={{ color: activeTheme.subtitleColor }}>
                                  {pt.label}
                                </span>
                              ))}
                            </div>
                          </div>
                          <div className="pt-3 border-t border-black/5 dark:border-white/5 flex items-center justify-between text-xs font-mono" style={{ color: activeTheme.subtitleColor }}>
                            <span>Source: Textbook Empirical Data</span>
                            <span>Variance: ±1.2%</span>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: TIMELINE TRACK ── */}
              {activeSlide?.archetype === 'timeline' && (
                <div className="pt-2">
                  <div className="relative mb-6 mx-4">
                    <div className="absolute top-1/2 left-0 right-0 h-1 -translate-y-1/2 rounded-full" style={{ backgroundColor: activeTheme.badgeBg }} />
                    <div
                      className="absolute top-1/2 left-0 w-2/3 h-1 -translate-y-1/2 rounded-full"
                      style={{ backgroundColor: activeTheme.accentColor }}
                    />
                    <div className="relative flex justify-between">
                      {(activeSlide.cards || []).slice(0, 3).map((card: any, cIdx: number) => (
                        <div key={cIdx} className="flex flex-col items-center">
                          <div
                            className="w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shadow-md border-2"
                            style={{
                              backgroundColor: cIdx <= 1 ? activeTheme.accentColor : activeTheme.cardBg,
                              borderColor: activeTheme.accentColor,
                              color: cIdx <= 1 ? '#FFFFFF' : activeTheme.accentColor,
                              fontFamily: activeTheme.headingFont,
                            }}
                          >
                            {cIdx + 1}
                          </div>
                          <span
                            className="mt-1 text-xs font-mono font-bold uppercase tracking-wider"
                            style={{ color: activeTheme.accentColor }}
                          >
                            {card.stat || `Phase ${cIdx + 1}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {(activeSlide.cards || []).slice(0, 3).map((card: any, cIdx: number) => (
                      <div
                        key={cIdx}
                        className="p-4 border flex flex-col justify-between transition-colors"
                        style={{
                          backgroundColor: activeTheme.cardBg,
                          borderColor: activeTheme.cardBorder,
                          borderRadius: activeTheme.cardRadius,
                          boxShadow: activeTheme.cardShadow,
                        }}
                      >
                        <div>
                          <span
                            className="inline-block text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded mb-1.5 font-mono"
                            style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.badgeText }}
                          >
                            {card.badge || `Milestone 0${cIdx + 1}`}
                          </span>
                          <textarea
                            rows={1}
                            value={card.title || ''}
                            onChange={(e) => handleUpdateCardField(cIdx, 'title', e.target.value)}
                            className="w-full text-sm font-bold bg-transparent border-none focus:outline-none mb-1 leading-snug resize-none"
                            style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                          />
                          <textarea
                            rows={3}
                            value={card.body || ''}
                            onChange={(e) => handleUpdateCardField(cIdx, 'body', e.target.value)}
                            className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                            style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: SEQUENCE CHEVRONS / STEPS ── */}
              {activeSlide?.archetype === 'sequence_steps' && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 items-stretch">
                  {(activeSlide.cards || []).slice(0, 3).map((card: any, cIdx: number) => (
                    <div
                      key={cIdx}
                      className="relative p-4 border flex flex-col justify-between transition-colors"
                      style={{
                        backgroundColor: activeTheme.cardBg,
                        borderColor: activeTheme.cardBorder,
                        borderRadius: activeTheme.cardRadius,
                        boxShadow: activeTheme.cardShadow,
                      }}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span
                            className="w-6 h-6 rounded-lg flex items-center justify-center font-bold text-xs font-mono"
                            style={{
                              backgroundColor: activeTheme.accentColor,
                              color: '#FFFFFF',
                            }}
                          >
                            {cIdx + 1}
                          </span>
                          <span
                            className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded font-mono"
                            style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.badgeText }}
                          >
                            {card.badge || `Step 0${cIdx + 1}`}
                          </span>
                        </div>

                        <textarea
                          rows={1}
                          value={card.title || ''}
                          onChange={(e) => handleUpdateCardField(cIdx, 'title', e.target.value)}
                          className="w-full text-sm font-bold bg-transparent border-none focus:outline-none mb-1.5 leading-snug resize-none"
                          style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                        />
                        <textarea
                          rows={4}
                          value={card.body || ''}
                          onChange={(e) => handleUpdateCardField(cIdx, 'body', e.target.value)}
                          className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                          style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                        />
                      </div>
                      {cIdx < 2 && (
                        <div className="hidden md:flex absolute -right-3 top-1/2 -translate-y-1/2 z-20 w-6 h-6 rounded-full items-center justify-center shadow-sm"
                             style={{ backgroundColor: activeTheme.accentColor, color: '#FFFFFF' }}>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: STAT CALLOUT / METRICS HERO ── */}
              {activeSlide?.archetype === 'stat_callout' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  {(activeSlide.cards || []).slice(0, 2).map((card: any, cIdx: number) => (
                    <div
                      key={cIdx}
                      className="p-6 border flex flex-col justify-between transition-colors"
                      style={{
                        backgroundColor: activeTheme.cardBg,
                        borderColor: activeTheme.cardBorder,
                        borderRadius: activeTheme.cardRadius,
                        boxShadow: activeTheme.cardShadow,
                      }}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <span
                            className="text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded font-mono"
                            style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.badgeText }}
                          >
                            {card.badge || 'Benchmark Metric'}
                          </span>
                          <div className="flex items-center gap-1 text-xs font-mono font-bold" style={{ color: activeTheme.accentColor }}>
                            <TrendingUp className="w-3.5 h-3.5" />
                            <span>Verified Focus</span>
                          </div>
                        </div>

                        <div className="my-2">
                          <textarea
                            rows={1}
                            value={card.stat || (cIdx === 0 ? '94.8%' : '3.2x')}
                            onChange={(e) => handleUpdateCardField(cIdx, 'stat', e.target.value)}
                            className="w-full text-4xl sm:text-5xl lg:text-6xl font-black bg-transparent border-none focus:outline-none resize-none tracking-tight leading-none"
                            style={{ color: activeTheme.accentColor, fontFamily: activeTheme.headingFont }}
                          />
                        </div>

                        <textarea
                          rows={1}
                          value={card.title || ''}
                          onChange={(e) => handleUpdateCardField(cIdx, 'title', e.target.value)}
                          className="w-full text-base font-bold bg-transparent border-none focus:outline-none mb-1.5 resize-none leading-snug"
                          style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                        />

                        <textarea
                          rows={3}
                          value={card.body || ''}
                          onChange={(e) => handleUpdateCardField(cIdx, 'body', e.target.value)}
                          className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                          style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: PROCESS CYCLE ── */}
              {activeSlide?.archetype === 'process_cycle' && (
                <div className="pt-1 relative">
                  {/* Animated outer ring */}
                  <div
                    className="absolute inset-0 rounded-xl pointer-events-none animate-pulse"
                    style={{ boxShadow: `0 0 0 2px ${activeTheme.accentColor}30, 0 0 40px ${activeTheme.accentColor}10` }}
                  />

                  <div className="relative grid grid-cols-2 gap-6 p-2">
                    {(activeSlide.cards || []).slice(0, 4).map((card: any, cIdx: number) => {
                      /* Arrow directions: → (0→1), ↓ (1→3), ← (3→2), ↑ (2→0) */
                      const arrowRight = cIdx === 0;
                      const arrowDown = cIdx === 1;
                      const arrowLeft = cIdx === 3;
                      const arrowUp = cIdx === 2;
                      return (
                        <div key={cIdx} className="relative">
                          <div
                            onClick={(e) => { e.stopPropagation(); setSelectedCardIndex(cIdx); }}
                            className={`relative p-4 border flex flex-col cursor-pointer transition-colors ${selectedCardIndex === cIdx ? 'ring-2' : ''}`}
                            style={{
                              backgroundColor: activeTheme.cardBg,
                              borderColor: selectedCardIndex === cIdx ? activeTheme.accentColor : activeTheme.cardBorder,
                              borderRadius: activeTheme.cardRadius,
                              boxShadow: selectedCardIndex === cIdx ? `0 0 20px ${activeTheme.accentColor}30` : activeTheme.cardShadow,
                            }}
                          >
                            {renderFloatingToolbar(cIdx, card)}
                            {/* Step number circle */}
                            <div
                              className="w-10 h-10 rounded-full flex items-center justify-center font-black text-sm font-mono text-white mb-3 shrink-0"
                              style={{ backgroundColor: activeTheme.accentColor }}
                            >
                              {String(cIdx + 1).padStart(2, '0')}
                            </div>
                            <span
                              className="text-xs font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded mb-2 inline-block"
                              style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.accentColor }}
                            >
                              {card.badge || `Stage ${cIdx + 1}`}
                            </span>
                            <textarea
                              rows={1}
                              value={card.title || ''}
                              onChange={(e) => handleUpdateCardField(cIdx, 'title', e.target.value)}
                              className="w-full text-xs font-bold bg-transparent border-none focus:outline-none mb-1 leading-snug resize-none"
                              style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                            />
                            <textarea
                              rows={2}
                              value={card.body || ''}
                              onChange={(e) => handleUpdateCardField(cIdx, 'body', e.target.value)}
                              className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                              style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                            />
                          </div>

                          {/* SVG Arrows between cards */}
                          {arrowRight && (
                            <svg className="absolute top-1/2 -right-5 -translate-y-1/2 w-6 h-6 z-10" viewBox="0 0 24 24" fill="none">
                              <path d="M5 12h14M14 7l5 5-5 5" stroke={activeTheme.accentColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          )}
                          {arrowDown && (
                            <svg className="absolute -bottom-5 left-1/2 -translate-x-1/2 w-6 h-6 z-10" viewBox="0 0 24 24" fill="none">
                              <path d="M12 5v14M7 14l5 5 5-5" stroke={activeTheme.accentColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          )}
                          {arrowLeft && (
                            <svg className="absolute top-1/2 -left-5 -translate-y-1/2 w-6 h-6 z-10" viewBox="0 0 24 24" fill="none">
                              <path d="M19 12H5M10 17l-5-5 5-5" stroke={activeTheme.accentColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          )}
                          {arrowUp && (
                            <svg className="absolute -top-5 left-1/2 -translate-x-1/2 w-6 h-6 z-10" viewBox="0 0 24 24" fill="none">
                              <path d="M12 19V5M7 10l5-5 5 5" stroke={activeTheme.accentColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: BEFORE & AFTER CONTRAST ── */}
              {activeSlide?.archetype === 'before_after' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 items-stretch">
                  {/* Before Side (Problem State) */}
                  <div
                    className="p-5 rounded-xl border flex flex-col justify-between shadow-xs relative overflow-hidden transition-colors"
                    style={{
                      backgroundColor: activeTheme.cardBg,
                      borderColor: 'rgba(244, 63, 94, 0.4)',
                    }}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono font-bold uppercase tracking-wider px-2.5 py-0.5 rounded bg-rose-500/20 text-rose-400 border border-rose-500/30">
                          {activeSlide?.cards?.[0]?.badge || 'BEFORE / TRADITIONAL'}
                        </span>
                        <span className="text-xs font-mono text-rose-400/80 font-semibold">Challenge State</span>
                      </div>
                      <textarea
                        rows={1}
                        value={activeSlide?.cards?.[0]?.title || 'Fragmented Classroom Assembly'}
                        onChange={(e) => handleUpdateCardField(0, 'title', e.target.value)}
                        className="w-full text-base font-bold bg-transparent border-none focus:outline-none resize-none leading-snug"
                        style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                      />
                      <textarea
                        rows={2}
                        value={activeSlide?.cards?.[0]?.body || 'Manual slide creation with fragmented textbook chapters and disconnected assessments.'}
                        onChange={(e) => handleUpdateCardField(0, 'body', e.target.value)}
                        className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                        style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                      />
                      <div className="space-y-1.5 pt-2 border-t border-rose-500/20">
                        {(activeSlide?.cards?.[0]?.points || ['Manual lesson preparation fatigue', 'Frequent conceptual omissions', 'Disconnected question pools']).map((pt: string, pIdx: number) => (
                          <div key={pIdx} className="flex items-center gap-2 text-xs text-rose-300/80">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                            <span>{pt}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* After Side (Transformed State) */}
                  <div
                    className="p-5 rounded-xl border flex flex-col justify-between shadow-xs relative overflow-hidden transition-colors"
                    style={{
                      backgroundColor: activeTheme.cardBg,
                      borderColor: 'rgba(16, 185, 129, 0.5)',
                    }}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono font-bold uppercase tracking-wider px-2.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                          {activeSlide?.cards?.[1]?.badge || 'AFTER / TRANSFORMED'}
                        </span>
                        <span className="text-xs font-mono text-emerald-400 font-bold">Solution State</span>
                      </div>
                      <textarea
                        rows={1}
                        value={activeSlide?.cards?.[1]?.title || 'Grounded Intelligence & Sync'}
                        onChange={(e) => handleUpdateCardField(1, 'title', e.target.value)}
                        className="w-full text-base font-bold bg-transparent border-none focus:outline-none resize-none leading-snug"
                        style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                      />
                      <textarea
                        rows={2}
                        value={activeSlide?.cards?.[1]?.body || 'Deterministic textbook grounding compiles 16:9 editorial slides with verified citations in seconds.'}
                        onChange={(e) => handleUpdateCardField(1, 'body', e.target.value)}
                        className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                        style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                      />
                      <div className="space-y-1.5 pt-2 border-t border-emerald-500/20">
                        {(activeSlide?.cards?.[1]?.points || ['Zero-hallucination textbook citations', 'Instant 105+ Presenton smart layouts', 'Live teacher delivery co-pilot']).map((pt: string, pIdx: number) => (
                          <div key={pIdx} className="flex items-center gap-2 text-xs text-emerald-300">
                            <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                            <span>{pt}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: PROS & CONS EVALUATION ── */}
              {activeSlide?.archetype === 'pros_cons' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 items-stretch">
                  {/* Pros */}
                  <div
                    className="p-5 rounded-xl border flex flex-col justify-between shadow-xs"
                    style={{ backgroundColor: activeTheme.cardBg, borderColor: 'rgba(16, 185, 129, 0.4)' }}
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        <div className="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
                          <Check className="w-3 h-3" />
                        </div>
                        <span className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-400">
                          {activeSlide?.cards?.[0]?.badge || 'PROS & ADVANTAGES'}
                        </span>
                      </div>
                      <textarea
                        rows={1}
                        value={activeSlide?.cards?.[0]?.title || 'Pedagogical Strengths'}
                        onChange={(e) => handleUpdateCardField(0, 'title', e.target.value)}
                        className="w-full text-base font-bold bg-transparent border-none focus:outline-none resize-none leading-snug mb-1"
                        style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                      />
                      <textarea
                        rows={2}
                        value={activeSlide?.cards?.[0]?.body || 'High learner engagement through structured visual decomposition.'}
                        onChange={(e) => handleUpdateCardField(0, 'body', e.target.value)}
                        className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                        style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                      />
                      <div className="space-y-1.5 pt-3">
                        {(activeSlide?.cards?.[0]?.points || ['Accelerated concept comprehension', 'Empirical scientific proof', 'Consistent state exam alignment']).map((p: string, idx: number) => (
                          <div key={idx} className="flex items-center gap-2 text-xs text-emerald-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                            <span>{p}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Cons */}
                  <div
                    className="p-5 rounded-xl border flex flex-col justify-between shadow-xs"
                    style={{ backgroundColor: activeTheme.cardBg, borderColor: 'rgba(245, 158, 11, 0.4)' }}
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        <div className="w-5 h-5 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                          <ShieldAlert className="w-3 h-3" />
                        </div>
                        <span className="text-xs font-mono font-bold uppercase tracking-wider text-amber-400">
                          {activeSlide?.cards?.[1]?.badge || 'CONS & BOUNDARY CONSTRAINTS'}
                        </span>
                      </div>
                      <textarea
                        rows={1}
                        value={activeSlide?.cards?.[1]?.title || 'Boundary Considerations'}
                        onChange={(e) => handleUpdateCardField(1, 'title', e.target.value)}
                        className="w-full text-base font-bold bg-transparent border-none focus:outline-none resize-none leading-snug mb-1"
                        style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                      />
                      <textarea
                        rows={2}
                        value={activeSlide?.cards?.[1]?.body || 'Requires foundational grasp of preliminary mathematical and chemical axioms.'}
                        onChange={(e) => handleUpdateCardField(1, 'body', e.target.value)}
                        className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                        style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                      />
                      <div className="space-y-1.5 pt-3">
                        {(activeSlide?.cards?.[1]?.points || ['Prerequisite knowledge dependency', 'Higher initial cognitive load', 'Demands guided teacher walkthrough']).map((p: string, idx: number) => (
                          <div key={idx} className="flex items-center gap-2 text-xs text-amber-300/80">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                            <span>{p}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: PYRAMID HIERARCHY / FUNNEL ── */}
              {activeSlide?.archetype === 'pyramid_hierarchy' && (
                <div className="flex flex-col items-center justify-center gap-0 pt-2 relative select-none">
                  {/* Full-width SVG triangle background */}
                  <svg
                    viewBox="0 0 400 220"
                    className="absolute inset-0 w-full h-full opacity-5 pointer-events-none"
                    preserveAspectRatio="none"
                  >
                    <polygon points="200,10 10,210 390,210" fill={activeTheme.accentColor} />
                  </svg>

                  {/* Tier 01 — PEAK (narrowest, top) */}
                  <div className="relative flex items-center justify-center w-full mb-1">
                    <div
                      className="relative flex items-center gap-3 px-5 py-3 transition-colors shadow-lg"
                      style={{
                        width: '42%',
                        clipPath: 'polygon(6% 0%, 94% 0%, 100% 100%, 0% 100%)',
                        backgroundColor: activeTheme.accentColor,
                        borderRadius: '4px',
                      }}
                    >
                      <span className="text-white/60 font-black text-xs font-mono shrink-0">01</span>
                      <div className="flex-1 min-w-0">
                        <textarea
                          rows={1}
                          value={activeSlide?.cards?.[0]?.title || 'Peak Mastery'}
                          onChange={(e) => handleUpdateCardField(0, 'title', e.target.value)}
                          className="w-full text-xs font-bold bg-transparent border-none focus:outline-none resize-none leading-snug text-white placeholder:text-white/40"
                          style={{ fontFamily: activeTheme.headingFont }}
                        />
                        <div className="text-xs font-mono uppercase tracking-wider text-white/70">
                          {activeSlide?.cards?.[0]?.badge || 'TIER 03 • PEAK'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Tier 02 — MIDDLE */}
                  <div className="relative flex items-center justify-center w-full mb-1">
                    <div
                      className="relative flex items-center gap-3 px-5 py-3 transition-colors"
                      style={{
                        width: '68%',
                        clipPath: 'polygon(4% 0%, 96% 0%, 100% 100%, 0% 100%)',
                        backgroundColor: activeTheme.cardBg,
                        border: `1.5px solid ${activeTheme.accentColor}60`,
                        borderRadius: '4px',
                      }}
                    >
                      <span className="font-black text-xs font-mono shrink-0" style={{ color: `${activeTheme.accentColor}80` }}>02</span>
                      <div className="flex-1 min-w-0">
                        <textarea
                          rows={1}
                          value={activeSlide?.cards?.[1]?.title || 'Core Mechanics'}
                          onChange={(e) => handleUpdateCardField(1, 'title', e.target.value)}
                          className="w-full text-xs font-bold bg-transparent border-none focus:outline-none resize-none leading-snug"
                          style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                        />
                        <div className="text-xs font-mono uppercase tracking-wider" style={{ color: activeTheme.accentColor }}>
                          {activeSlide?.cards?.[1]?.badge || 'TIER 02 • CORE'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Tier 03 — FOUNDATION (widest, bottom) */}
                  <div className="relative flex items-center justify-center w-full">
                    <div
                      className="relative flex items-center gap-3 px-5 py-3 transition-colors"
                      style={{
                        width: '94%',
                        clipPath: 'polygon(2% 0%, 98% 0%, 100% 100%, 0% 100%)',
                        backgroundColor: activeTheme.cardBg,
                        border: `1.5px solid ${activeTheme.cardBorder}`,
                        borderRadius: '4px',
                      }}
                    >
                      <span className="font-black text-xs font-mono shrink-0" style={{ color: `${activeTheme.accentColor}50` }}>03</span>
                      <div className="flex-1 min-w-0">
                        <textarea
                          rows={1}
                          value={activeSlide?.cards?.[2]?.title || 'Foundational Definitions'}
                          onChange={(e) => handleUpdateCardField(2, 'title', e.target.value)}
                          className="w-full text-xs font-bold bg-transparent border-none focus:outline-none resize-none leading-snug"
                          style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                        />
                        <div className="text-xs font-mono uppercase tracking-wider" style={{ color: activeTheme.cardBodyColor }}>
                          {activeSlide?.cards?.[2]?.badge || 'TIER 01 • FOUNDATION'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: STAIRCASE ELEVATION STEPS ── */}
              {activeSlide?.archetype === 'staircase_progression' && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 items-end">
                  {/* Step 1 */}
                  <div
                    className="p-4 rounded-xl border flex flex-col justify-between shadow-xs transition-colors h-36"
                    style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }}
                  >
                    <div>
                      <span className="text-xs font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded" style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.accentColor }}>
                        {activeSlide?.cards?.[0]?.badge || '01 Foundation'}
                      </span>
                      <textarea
                        rows={1}
                        value={activeSlide?.cards?.[0]?.title || 'Conceptual Priming'}
                        onChange={(e) => handleUpdateCardField(0, 'title', e.target.value)}
                        className="w-full text-xs font-bold bg-transparent border-none focus:outline-none mt-1 resize-none"
                        style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                      />
                      <textarea
                        rows={2}
                        value={activeSlide?.cards?.[0]?.body || 'Establish vocabulary and fundamental physical units.'}
                        onChange={(e) => handleUpdateCardField(0, 'body', e.target.value)}
                        className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none mt-1"
                        style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                      />
                    </div>
                  </div>

                  {/* Step 2 */}
                  <div
                    className="p-4 rounded-xl border flex flex-col justify-between shadow-xs transition-colors h-48"
                    style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }}
                  >
                    <div>
                      <span className="text-xs font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded" style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.accentColor }}>
                        {activeSlide?.cards?.[1]?.badge || '02 Application'}
                      </span>
                      <textarea
                        rows={1}
                        value={activeSlide?.cards?.[1]?.title || 'Mechanistic Derivation'}
                        onChange={(e) => handleUpdateCardField(1, 'title', e.target.value)}
                        className="w-full text-xs font-bold bg-transparent border-none focus:outline-none mt-1 resize-none"
                        style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                      />
                      <textarea
                        rows={3}
                        value={activeSlide?.cards?.[1]?.body || 'Apply formulas and quantitative analysis to laboratory findings.'}
                        onChange={(e) => handleUpdateCardField(1, 'body', e.target.value)}
                        className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none mt-1"
                        style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                      />
                    </div>
                  </div>

                  {/* Step 3 */}
                  <div
                    className="p-4 rounded-xl border flex flex-col justify-between shadow-md transition-colors h-60 relative"
                    style={{
                      backgroundColor: activeTheme.cardBg,
                      borderColor: activeTheme.accentColor,
                      boxShadow: `0 0 25px ${activeTheme.accentColor}20`,
                    }}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-brand text-white">
                          {activeSlide?.cards?.[2]?.badge || '03 Peak Mastery'}
                        </span>
                        <ArrowUpRight className="w-4 h-4 text-brand" />
                      </div>
                      <textarea
                        rows={1}
                        value={activeSlide?.cards?.[2]?.title || 'Autonomous Synthesis'}
                        onChange={(e) => handleUpdateCardField(2, 'title', e.target.value)}
                        className="w-full text-sm font-bold bg-transparent border-none focus:outline-none mt-2 resize-none"
                        style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                      />
                      <textarea
                        rows={4}
                        value={activeSlide?.cards?.[2]?.body || 'Transfer conceptual principles to solve novel unseen examination scenarios.'}
                        onChange={(e) => handleUpdateCardField(2, 'body', e.target.value)}
                        className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none mt-1"
                        style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: S-CURVE SNAKE ROADMAP ── */}
              {activeSlide?.archetype === 'snake_roadmap' && (
                <div className="pt-2 relative">
                  {/* Subtle S-curve connector trail */}
                  <div className="hidden md:block absolute top-1/2 left-8 right-8 h-0.5 border-t-2 border-dashed pointer-events-none -translate-y-1/2" style={{ borderColor: `${activeTheme.accentColor}40` }} />
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 relative z-10">
                    {([0, 1, 2, 3]).map((idx) => {
                      const card = activeSlide?.cards?.[idx] || {};
                      const defaultBadges = ['Phase 01', 'Phase 02', 'Phase 03', 'Phase 04'];
                      const defaultTitles = ['Discovery & Axioms', 'Mechanistic Flow', 'Empirical Testing', 'Systemic Rollout'];
                      const defaultBodies = ['Survey canonical textbooks.', 'Synthesize key formulas.', 'Verify across problem sets.', 'Final curriculum deployment.'];
                      const badgeVal = card.badge || defaultBadges[idx];
                      const titleVal = card.title || defaultTitles[idx];
                      const bodyVal = card.body || defaultBodies[idx];
                      return (
                        <div
                          key={idx}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCardIndex(idx);
                          }}
                          className={`p-3.5 rounded-xl border flex flex-col justify-between shadow-xs transition-colors cursor-pointer ${
                            idx % 2 === 1 ? 'md:translate-y-4' : ''
                          } ${selectedCardIndex === idx ? 'ring-2 ring-[#FF5C00] shadow-lg shadow-orange-500/10' : ''}`}
                          style={{
                            backgroundColor: activeTheme.cardBg,
                            borderColor: selectedCardIndex === idx ? activeTheme.accentColor : activeTheme.cardBorder,
                            borderRadius: activeTheme.cardRadius,
                          }}
                        >
                          {renderFloatingToolbar(idx, card)}
                          <div>
                            <div className="flex items-center justify-between mb-1.5">
                              <span
                                className="text-xs font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded"
                                style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.accentColor }}
                              >
                                {badgeVal}
                              </span>
                              <span className="text-xs font-mono font-black" style={{ color: activeTheme.accentColor }}>
                                0{idx + 1}
                              </span>
                            </div>
                            <textarea
                              rows={1}
                              value={titleVal}
                              onChange={(e) => handleUpdateCardField(idx, 'title', e.target.value)}
                              className="w-full font-bold text-xs bg-transparent border-none focus:outline-none resize-none leading-snug"
                              style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                            />
                            <textarea
                              rows={3}
                              value={bodyVal}
                              onChange={(e) => handleUpdateCardField(idx, 'body', e.target.value)}
                              className="w-full text-xs bg-transparent border-none focus:outline-none resize-none leading-relaxed mt-1"
                              style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: CIRCULAR HUB & SPOKE ── */}
              {activeSlide?.archetype === 'circular_hub' && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 items-center relative">
                  {/* Left satellites (2 cards) */}
                  <div className="md:col-span-4 space-y-3">
                    {([0, 1]).map((idx) => {
                      const card = activeSlide?.cards?.[idx] || {};
                      const defaultBadges = ['Pillar 01', 'Pillar 02'];
                      const defaultTitles = ['Primary Mechanism', 'Thermodynamic Limit'];
                      const defaultBodies = ['Governed by kinetic rate constants.', 'Constrained by entropy conservation.'];
                      return (
                        <div
                          key={idx}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCardIndex(idx);
                          }}
                          className={`relative p-3.5 rounded-xl border shadow-xs cursor-pointer transition-colors ${
                            selectedCardIndex === idx ? 'ring-2 ring-[#FF5C00] shadow-lg shadow-orange-500/10' : ''
                          }`}
                          style={{
                            backgroundColor: activeTheme.cardBg,
                            borderColor: selectedCardIndex === idx ? activeTheme.accentColor : activeTheme.cardBorder,
                            borderRadius: activeTheme.cardRadius,
                          }}
                        >
                          {renderFloatingToolbar(idx, card)}
                          <span className="text-xs font-mono font-bold uppercase tracking-wider block mb-1" style={{ color: activeTheme.accentColor }}>
                            {card.badge || defaultBadges[idx]}
                          </span>
                          <textarea
                            rows={1}
                            value={card.title || defaultTitles[idx]}
                            onChange={(e) => handleUpdateCardField(idx, 'title', e.target.value)}
                            className="w-full font-bold text-xs bg-transparent border-none focus:outline-none resize-none leading-snug"
                            style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                          />
                          <textarea
                            rows={2}
                            value={card.body || defaultBodies[idx]}
                            onChange={(e) => handleUpdateCardField(idx, 'body', e.target.value)}
                            className="w-full text-xs bg-transparent border-none focus:outline-none resize-none leading-relaxed mt-1"
                            style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                          />
                        </div>
                      );
                    })}
                  </div>

                  {/* Center Hub */}
                  <div className="md:col-span-4 flex flex-col items-center justify-center p-4 text-center">
                    <div
                      className="w-32 h-32 rounded-full border-2 flex flex-col items-center justify-center p-3 shadow-xl transition-transform hover:scale-105 relative"
                      style={{
                        backgroundColor: activeTheme.cardBg,
                        borderColor: activeTheme.accentColor,
                        boxShadow: `0 0 30px ${activeTheme.accentColor}30`,
                      }}
                    >
                      <Sparkles className="w-5 h-5 mb-1" style={{ color: activeTheme.accentColor }} />
                      <span className="text-xs font-bold text-center leading-tight font-mono uppercase tracking-tight" style={{ color: activeTheme.cardTitleColor }}>
                        {activeSlide?.title?.slice(0, 24) || 'Core Thesis'}
                      </span>
                      <span className="text-xs font-mono mt-1 opacity-70" style={{ color: activeTheme.accentColor }}>
                        System Hub
                      </span>
                    </div>
                  </div>

                  {/* Right satellites (2 cards) */}
                  <div className="md:col-span-4 space-y-3">
                    {([2, 3]).map((idx) => {
                      const card = activeSlide?.cards?.[idx] || {};
                      const defaultBadges = ['Pillar 03', 'Pillar 04'];
                      const defaultTitles = ['Catalytic Influence', 'Equilibrium State'];
                      const defaultBodies = ['Lowers activation threshold.', 'Dynamic balance at endpoint.'];
                      return (
                        <div
                          key={idx}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedCardIndex(idx);
                          }}
                          className={`relative p-3.5 rounded-xl border shadow-xs cursor-pointer transition-colors ${
                            selectedCardIndex === idx ? 'ring-2 ring-[#FF5C00] shadow-lg shadow-orange-500/10' : ''
                          }`}
                          style={{
                            backgroundColor: activeTheme.cardBg,
                            borderColor: selectedCardIndex === idx ? activeTheme.accentColor : activeTheme.cardBorder,
                            borderRadius: activeTheme.cardRadius,
                          }}
                        >
                          {renderFloatingToolbar(idx, card)}
                          <span className="text-xs font-mono font-bold uppercase tracking-wider block mb-1" style={{ color: activeTheme.accentColor }}>
                            {card.badge || defaultBadges[idx - 2]}
                          </span>
                          <textarea
                            rows={1}
                            value={card.title || defaultTitles[idx - 2]}
                            onChange={(e) => handleUpdateCardField(idx, 'title', e.target.value)}
                            className="w-full font-bold text-xs bg-transparent border-none focus:outline-none resize-none leading-snug"
                            style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                          />
                          <textarea
                            rows={2}
                            value={card.body || defaultBodies[idx - 2]}
                            onChange={(e) => handleUpdateCardField(idx, 'body', e.target.value)}
                            className="w-full text-xs bg-transparent border-none focus:outline-none resize-none leading-relaxed mt-1"
                            style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: EDITORIAL PULLQUOTE ── */}
              {activeSlide?.archetype === 'editorial_quote' && (
                <div
                  className="p-8 sm:p-10 rounded-xl border flex flex-col justify-between shadow-xl my-auto min-h-[280px]"
                  style={{ backgroundColor: activeTheme.cardBg, borderColor: activeTheme.cardBorder }}
                >
                  <div className="text-5xl sm:text-6xl font-serif leading-none italic opacity-40 select-none" style={{ color: activeTheme.accentColor }}>
                    “
                  </div>
                  <div className="my-auto px-4 sm:px-8 text-center">
                    <textarea
                      rows={3}
                      value={activeSlide?.cards?.[0]?.title || activeSlide?.bullets?.[0] || 'Scientific inquiry begins with direct observation, but only achieves permanence when unified under universal physical law.'}
                      onChange={(e) => handleUpdateCardField(0, 'title', e.target.value)}
                      className="w-full text-xl sm:text-2xl font-serif italic font-bold bg-transparent border-none focus:outline-none text-center resize-none leading-relaxed"
                      style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                    />
                  </div>
                  <div className="flex items-center justify-between border-t pt-4 px-2" style={{ borderColor: activeTheme.cardBorder }}>
                    <span className="text-xs font-mono font-bold" style={{ color: activeTheme.accentColor }}>
                      {activeSlide?.cards?.[0]?.badge || 'Pedagogical Axiom'}
                    </span>
                    <span className="text-xs text-slate-400 font-medium">
                      Grounded in Primary State Curriculum
                    </span>
                  </div>
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: 4-CARD QUAD BENTO ── */}
              {activeSlide?.archetype === 'bento_4' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                  {(activeSlide?.cards || []).slice(0, 4).map((card: any, cIdx: number) => (
                    <div
                      key={cIdx}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedCardIndex(cIdx);
                      }}
                      className={`relative p-4 rounded-xl border flex flex-col justify-between shadow-xs transition-colors hover:shadow-md cursor-pointer ${
                        selectedCardIndex === cIdx ? 'ring-2 ring-[#FF5C00] shadow-lg shadow-orange-500/10' : ''
                      }`}
                      style={{
                        backgroundColor: activeTheme.cardBg,
                        borderColor: activeTheme.cardBorder,
                        ...getCardDragProps(cIdx).style,
                      }}
                    >
                      {renderFloatingToolbar(cIdx, card)}
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded inline-block" style={{ backgroundColor: activeTheme.badgeBg, color: activeTheme.accentColor }}>
                          {card.badge || `Concept 0${cIdx + 1}`}
                        </span>
                        {getCardDragProps(cIdx).dragHandle}
                      </div>
                      <textarea
                        rows={1}
                        value={card.title || ''}
                        onChange={(e) => handleUpdateCardField(cIdx, 'title', e.target.value)}
                        className="w-full text-xs font-bold bg-transparent border-none focus:outline-none mb-1 leading-snug resize-none"
                        style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                      />
                      <textarea
                        rows={2}
                        value={card.body || ''}
                        onChange={(e) => handleUpdateCardField(cIdx, 'body', e.target.value)}
                        className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                        style={{ color: activeTheme.cardBodyColor, fontFamily: activeTheme.bodyFont }}
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: KPI STATS GRID ── */}
              {activeSlide?.archetype === 'stats_grid' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 items-stretch">
                  {([0, 1, 2]).map((idx) => {
                    const card = activeSlide?.cards?.[idx] || {};
                    const defaultStats = ['94.8%', '3.2x', '100%'];
                    const defaultBadges = ['Retention', 'Speed', 'Accuracy'];
                    const defaultTitles = ['Comprehension Gain', 'Faster Synthesis', 'Curriculum Grounding'];
                    const statVal = card.stat || defaultStats[idx];
                    const badgeVal = card.badge || defaultBadges[idx];
                    const titleVal = card.title || defaultTitles[idx];
                    return (
                      <div
                        key={idx}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedCardIndex(idx);
                        }}
                        className={`group relative p-5 rounded-xl border flex flex-col justify-between text-center shadow-xs transition-colors hover:shadow-md cursor-pointer ${
                          selectedCardIndex === idx ? 'ring-2 ring-[#FF5C00] shadow-lg shadow-orange-500/10' : ''
                        }`}
                        style={{
                          backgroundColor: activeTheme.cardBg,
                          borderColor: selectedCardIndex === idx ? activeTheme.accentColor : activeTheme.cardBorder,
                          borderRadius: activeTheme.cardRadius,
                          boxShadow: activeTheme.cardShadow,
                        }}
                      >
                        {renderFloatingToolbar(idx, card)}
                        <div>
                          <input
                            type="text"
                            value={badgeVal}
                            onChange={(e) => handleUpdateCardField(idx, 'badge', e.target.value)}
                            className="text-xs font-mono font-bold uppercase tracking-wider block w-full text-center bg-transparent border-none focus:outline-none"
                            style={{ color: activeTheme.accentColor }}
                          />
                          <input
                            type="text"
                            value={statVal}
                            onChange={(e) => handleUpdateCardField(idx, 'stat', e.target.value)}
                            className="w-full text-center text-3xl sm:text-4xl font-black my-2 tracking-tight bg-transparent border-none focus:outline-none"
                            style={{ color: activeTheme.titleColor, fontFamily: activeTheme.headingFont }}
                          />
                          <textarea
                            rows={1}
                            value={titleVal}
                            onChange={(e) => handleUpdateCardField(idx, 'title', e.target.value)}
                            className="w-full text-center text-xs font-semibold bg-transparent border-none focus:outline-none resize-none"
                            style={{ color: activeTheme.cardTitleColor }}
                          />
                        </div>
                        <div className="w-full h-1.5 bg-black/10 dark:bg-white/10 rounded-full mt-3 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-colors duration-500"
                            style={{
                              width: idx === 0 ? '94%' : idx === 1 ? '75%' : '100%',
                              backgroundColor: activeTheme.accentColor,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* ── PRESENTON SMART LAYOUT: FULL-BLEED IMAGE HERO ── */}
              {activeSlide?.archetype === 'image_hero_full' && (
                <div
                  className="relative w-full h-[300px] rounded-xl overflow-hidden border shadow-xl flex items-end p-6 cursor-pointer group"
                  style={{ borderColor: activeTheme.cardBorder }}
                  onClick={() => setIsPromptInspectorOpen(true)}
                  title="Click to view & edit AI diffusion prompt"
                >
                  <img
                    src={resolveSlideVisual(activeSlide?.image_query || activeSlide?.title, activeSlide?.image_url)}
                    alt={activeSlide?.title}
                    className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />
                  
                  {/* Top Floating Prompt & Role Pill */}
                  <div className="absolute top-4 inset-x-6 z-10 flex items-center justify-between">
                    <span className="px-2.5 py-1 rounded-lg bg-black/75 backdrop-blur-md text-xs font-mono font-bold text-orange-400 border border-orange-500/30 uppercase tracking-wider flex items-center gap-1.5 shadow-sm">
                      <Sparkles className="w-3 h-3" />
                      Role: {activeSlide.image_role || 'hero'}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-black/75 backdrop-blur-md text-xs font-mono text-slate-300 border border-white/10 opacity-0 group-hover:opacity-100 transition-opacity">
                      Click image to inspect prompt
                    </span>
                  </div>

                  <div className="relative z-10 w-full bg-black/60 backdrop-blur-xl p-4 rounded-xl border border-white/20 text-white space-y-1.5" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-brand text-white inline-block">
                        Visual Feature Insight
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => setIsPromptInspectorOpen(true)}
                          className="px-2 py-0.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 text-orange-300 border border-orange-500/30 text-xs font-semibold flex items-center gap-1 transition-colors"
                          title="View and edit image diffusion prompt"
                        >
                          <Sparkles className="w-3 h-3 text-brand" />
                          <span>Prompt</span>
                        </button>
                        <button
                          onClick={() => setIsAIStudioOpen(true)}
                          className="px-2 py-0.5 rounded-lg bg-black/60 hover:bg-brand text-white border border-white/20 text-xs font-semibold flex items-center gap-1 transition-colors"
                          title="Open AI Image Studio"
                        >
                          <Sparkles className="w-3 h-3 text-brand" />
                          <span>AI Studio</span>
                        </button>
                      </div>
                    </div>
                    <div className="text-sm font-bold leading-snug">
                      {activeSlide?.cards?.[0]?.title || activeSlide?.title}
                    </div>
                    <div className="text-xs text-slate-200 line-clamp-2">
                      {activeSlide?.cards?.[0]?.body || 'Authentic macroscopic photography demonstrating the theoretical mechanism in action.'}
                    </div>
                  </div>
                </div>
              )}

              {/* ── DYNAMIC ARCHETYPE: PRESENTON CARDS / BENTO GRID ── */}
              {activeSlide?.archetype !== 'hero_visual_split' &&
               activeSlide?.archetype !== 'chart_data' &&
               activeSlide?.archetype !== 'before_after' &&
               activeSlide?.archetype !== 'pros_cons' &&
               activeSlide?.archetype !== 'pyramid_hierarchy' &&
               activeSlide?.archetype !== 'staircase_progression' &&
               activeSlide?.archetype !== 'snake_roadmap' &&
               activeSlide?.archetype !== 'circular_hub' &&
               activeSlide?.archetype !== 'editorial_quote' &&
               activeSlide?.archetype !== 'bento_4' &&
               activeSlide?.archetype !== 'stats_grid' &&
               activeSlide?.archetype !== 'image_hero_full' &&
               activeSlide?.archetype !== 'hero_title' &&
               activeSlide?.archetype !== 'hero_stat' &&
               !(currentSlideIndex === 0 && !activeSlide?.archetype) &&
               activeSlide?.archetype !== 'split_comparison' &&
               activeSlide?.archetype !== 'bullet_list' &&
               activeSlide?.archetype !== 'timeline' &&
               activeSlide?.archetype !== 'sequence_steps' &&
               activeSlide?.archetype !== 'stat_callout' &&
               activeSlide?.archetype !== 'process_cycle' && (
                <div>
                  <div className={`grid gap-3.5 pt-1 ${
                    (activeSlide?.cards?.length || 3) === 1
                      ? 'grid-cols-1'
                      : (activeSlide?.cards?.length || 3) === 2
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3'
                  }`}>
                    {(activeSlide?.cards || []).map((card: any, cIdx: number) => (
                      <div
                        key={cIdx}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedCardIndex(cIdx);
                        }}
                        className={`group relative p-4 rounded-xl border flex flex-col justify-between transition-colors shadow-xs hover:shadow-md cursor-pointer ${
                          selectedCardIndex === cIdx ? 'ring-2 ring-[#FF5C00] shadow-lg shadow-orange-500/10' : ''
                        }`}
                        style={{
                          backgroundColor: activeTheme.cardBg,
                          borderColor: activeTheme.cardBorder,
                          ...getCardDragProps(cIdx).style,
                        }}
                      >
                        {renderFloatingToolbar(cIdx, card)}
                        {/* Hover Quick Action Capsule */}
                        <div className="absolute top-2.5 right-2.5 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1 bg-black/60 backdrop-blur-md rounded-lg p-0.5 border border-white/10 z-10">
                          {getCardDragProps(cIdx).dragHandle}
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDuplicateCard(cIdx);
                            }}
                            className="p-1 text-slate-300 hover:text-white rounded hover:bg-white/10 transition-colors"
                            title="Duplicate Card"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteCard(cIdx);
                            }}
                            className="p-1 text-red-400 hover:text-red-300 rounded hover:bg-red-500/10 transition-colors"
                            title="Delete Card"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>

                        <div>
                          {card.badge && (
                            <span
                              className="inline-block text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded mb-1.5 font-mono"
                              style={{
                                backgroundColor: activeTheme.badgeBg,
                                color: activeTheme.badgeText,
                              }}
                            >
                              {card.badge}
                            </span>
                          )}

                          {card.stat && (
                            <div className="mb-2 py-0.5 px-2 rounded-lg bg-orange-500/10 border border-orange-500/20 max-w-max">
                              <span className="text-lg font-black font-mono tracking-tight" style={{ color: activeTheme.accentColor }}>
                                {card.stat}
                              </span>
                            </div>
                          )}

                          <textarea
                            rows={1}
                            value={card.title || ''}
                            onChange={(e) => handleUpdateCardField(cIdx, 'title', e.target.value)}
                            className="w-full text-sm font-bold bg-transparent border-none focus:outline-none mb-1 leading-snug resize-none break-words"
                            style={{ color: activeTheme.cardTitleColor, fontFamily: activeTheme.headingFont }}
                          />

                          {card.isFormula ? (
                            <div className="my-2 p-2.5 rounded-xl bg-black/30 border border-white/10 font-mono text-center text-sm font-bold text-amber-300">
                              {card.body}
                            </div>
                          ) : card.isChart && card.chartData ? (
                            <div className="my-2 space-y-1.5 p-2 rounded-xl bg-black/20 border border-white/5">
                              {card.chartData.map((d: any, i: number) => (
                                <div key={i} className="space-y-0.5">
                                  <div className="flex justify-between text-xs font-mono text-slate-300">
                                    <span>{d.label}</span>
                                    <span>{d.value}</span>
                                  </div>
                                  <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                                    <div
                                      className="h-full rounded-full transition-colors"
                                      style={{
                                        width: `${Math.min(100, Math.max(10, (d.value / 1000) * 100))}%`,
                                        backgroundColor: activeTheme.accentColor,
                                      }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <textarea
                              rows={3}
                              value={card.body || ''}
                              onChange={(e) => handleUpdateCardField(cIdx, 'body', e.target.value)}
                              className="w-full text-xs leading-relaxed bg-transparent border-none focus:outline-none resize-none"
                              style={{ color: activeTheme.cardBodyColor }}
                            />
                          )}
                        </div>

                        {card.citation && (
                          <span className="text-xs font-mono mt-1 opacity-70" style={{ color: activeTheme.accentColor }}>
                            [{card.citation}]
                          </span>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Add Card / Element Action Button */}
                  <button
                    onClick={() => setActiveToolPanel('elements')}
                    className="w-full py-2 rounded-xl border border-dashed border-slate-400/30 hover:border-brand/60 hover:bg-brand/5 text-slate-400 hover:text-brand text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors mt-3"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Card / Element</span>
                  </button>
                </div>
              )}
    </>
  );
};
