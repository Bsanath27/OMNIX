import React, { useEffect, useId, useRef, useState } from 'react';

export type OmnixLoaderSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<OmnixLoaderSize, string> = {
  xs: 'w-3 h-3',
  sm: 'w-3.5 h-3.5',
  md: 'w-4 h-4',
  lg: 'w-8 h-8',
  xl: 'w-[50px] h-[50px]',
};

export interface OmnixLoaderProps {
  size?: OmnixLoaderSize;
  tone?: 'brand' | 'current';
  label?: string;
  sublabel?: string;
  className?: string;
}

/**
 * Presenton 4-dot rotating loader (`overlay-loader-dots`) used across all OMNIX
 * inline buttons, modals, and stage views.
 */
export const OmnixLoader: React.FC<OmnixLoaderProps> = ({
  size = 'lg',
  tone = 'brand',
  label,
  sublabel,
  className = '',
}) => {
  const dotMark = (
    <span
      role="status"
      aria-label={label || 'Loading'}
      className={`omnix-dots-loader ${tone === 'current' ? 'omnix-dots-loader--current' : ''} ${SIZE_CLASSES[size]} ${label || sublabel ? '' : className}`}
    />
  );

  if (!label && !sublabel) {
    return dotMark;
  }

  return (
    <div className={`flex flex-col items-center justify-center gap-3 text-center ${className}`}>
      {dotMark}
      {label && (
        <p className="text-sm font-medium text-content dark:text-[#F5F2EB]">{label}</p>
      )}
      {sublabel && (
        <p className="text-xs text-content-muted dark:text-slate-400">{sublabel}</p>
      )}
    </div>
  );
};

/**
 * Presenton `configuration-loader` (3 horizontal alternating dots) for page-level
 * and catalog bootstrap loading states.
 */
export const OmnixConfigLoader: React.FC<{ label?: string; sublabel?: string; className?: string }> = ({
  label,
  sublabel,
  className = '',
}) => (
  <div className={`flex flex-col items-center justify-center gap-5 text-center ${className}`} role="status" aria-live="polite" aria-label={label || 'Loading'}>
    <span className="omnix-config-loader" aria-hidden="true" />
    {(label || sublabel) && (
      <div className="space-y-1">
        {label && (
          <p className="text-sm sm:text-base font-medium text-content dark:text-[#F5F2EB]">{label}</p>
        )}
        {sublabel && (
          <p className="text-xs text-content-muted dark:text-slate-400">{sublabel}</p>
        )}
      </div>
    )}
  </div>
);

/**
 * Presenton `activity-flow-dots` (3 staggered vertical wave dots) for live AI
 * activity, Co-Pilot thinking, and active status pills.
 */
export const OmnixActivityDots: React.FC<{ className?: string; tone?: 'brand' | 'emerald' | 'current' }> = ({
  className = '',
  tone = 'brand',
}) => {
  const dotColor =
    tone === 'emerald'
      ? 'bg-emerald-500'
      : tone === 'current'
        ? 'bg-current'
        : 'bg-brand-glow';
  return (
    <span
      aria-hidden="true"
      className={`omnix-activity-dots inline-flex items-center gap-[3px] h-2.5 shrink-0 ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
    </span>
  );
};

export interface OmnixProgressBarProps {
  /** Controlled progress (0-100). If omitted, eases asymptotically from `floor` toward `ceiling`. */
  value?: number;
  /** Minimum progress floor (0-99) for stage-marker driven flows. */
  floor?: number;
  /** Maximum asymptotic cap (default 99) so long tasks never stall at 95%. */
  ceiling?: number;
  /** Estimated duration in seconds used to calibrate the asymptotic curve. */
  duration?: number;
  /** Show live elapsed time next to percentage. */
  showElapsed?: boolean;
  onComplete?: () => void;
  className?: string;
}

const formatElapsed = (sec: number): string => {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s.toString().padStart(2, '0')}s`;
};

/**
 * Presenton animated gradient ProgressBar (`#FF5C00 -> #FF8533 -> #FFA866`).
 * Supports deterministic controlled `value`, stage-marker `floor`/`ceiling`,
 * and smooth asymptotic easing up to `ceiling` (default 99%) without stalling at 95%.
 */
export const OmnixProgressBar: React.FC<OmnixProgressBarProps> = ({
  value,
  floor = 0,
  ceiling = 99,
  duration = 12,
  showElapsed = false,
  onComplete,
  className = '',
}) => {
  const safeFloor = Math.max(0, Math.min(99, floor));
  const safeCeiling = Math.max(safeFloor, Math.min(100, ceiling));
  const [autoProgress, setAutoProgress] = useState(safeFloor);
  const [elapsedSec, setElapsedSec] = useState(0);
  const stageStartRef = useRef<number>(Date.now());
  const mountStartRef = useRef<number>(Date.now());
  const baseFloorRef = useRef<number>(safeFloor);

  useEffect(() => {
    mountStartRef.current = Date.now();
    setElapsedSec(0);
  }, []);

  useEffect(() => {
    if (typeof value === 'number') return;
    baseFloorRef.current = Math.max(baseFloorRef.current, safeFloor);
    stageStartRef.current = Date.now();
    setAutoProgress((prev) => Math.max(prev, baseFloorRef.current));

    const tauMs = Math.max(2500, (duration * 1000) / 2.2);
    const id = setInterval(() => {
      const now = Date.now();
      setElapsedSec(Math.floor((now - mountStartRef.current) / 1000));
      const stageElapsed = now - stageStartRef.current;
      const startPct = baseFloorRef.current;
      const span = safeCeiling - startPct;
      const eased = startPct + span * (1 - Math.exp(-stageElapsed / tauMs));
      const next = Math.min(safeCeiling, eased);
      setAutoProgress((prev) => Math.max(prev, next));
      if (safeCeiling >= 100 && next >= 99.9) {
        clearInterval(id);
        onComplete?.();
      }
    }, 120);
    return () => clearInterval(id);
  }, [value, safeFloor, safeCeiling, duration, onComplete]);

  useEffect(() => {
    if (typeof value !== 'number' || !showElapsed) return;
    const id = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - mountStartRef.current) / 1000));
    }, 500);
    return () => clearInterval(id);
  }, [value, showElapsed]);

  const pct = Math.max(0, Math.min(100, typeof value === 'number' ? value : autoProgress));

  return (
    <div className={`w-full space-y-1.5 ${className}`}>
      <div className="flex justify-between items-center">
        {showElapsed ? (
          <span className="text-xs font-mono text-content-muted dark:text-slate-400 tabular-nums">
            {formatElapsed(elapsedSec)}
          </span>
        ) : (
          <span />
        )}
        <span className="text-xs font-bold text-brand-glow tabular-nums">
          {Math.round(pct)}%
        </span>
      </div>
      <div className="w-full bg-border/60 dark:bg-white/15 rounded-full h-2 overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-[#FF5C00] via-[#FF8533] to-[#FFA866] rounded-full omnix-progress-gradient transition-[width] duration-300 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};

/**
 * Presenton flowing warm radial wave SVG background used inside OverlayLoader cards.
 */
const PresentonWaveBackdrop: React.FC = () => {
  const uid = useId().replace(/:/g, '');
  const gradId = `omnix_wave_${uid}`;
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute left-0 bottom-0 w-full h-[220px] opacity-85 dark:opacity-20"
      viewBox="0 0 447 277"
      fill="none"
      preserveAspectRatio="none"
    >
      <path
        d="M674.5 748.5C668.101 804.091 669 808.5 657.5 832L639 887.5C627 972.5 668.5 1143.5 785 1158.5C984.755 1184.22 877.602 926.811 837.653 808.716C843.652 768.181 841.852 633.973 786.657 421.42C717.663 155.729 278.698 139.89 18.7199 302.37C-241.259 464.851 -399.894 486.766 -478.239 422.953C-544.734 368.793 -537.234 154.707 -464.24 75L-757.716 82.1532C-760.716 183.831 -739.218 390.764 -726.719 430.617C-715.665 465.864 -652.725 581.857 -516.736 619.156C-390.988 653.646 -209.56 584.814 -169.765 572.66C-136.5 562.5 97.7134 443.561 210.704 380.545C699.164 216.532 682.499 679.012 674.5 748.5Z"
        fill={`url(#${gradId})`}
      />
      <defs>
        <radialGradient
          id={gradId}
          cx="0"
          cy="0"
          r="1"
          gradientTransform="matrix(-987.419 -112.408 219.823 -2016.77 351.693 300.327)"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#FFE5D4" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
      </defs>
    </svg>
  );
};

export interface OmnixOverlayLoaderProps {
  show?: boolean;
  text?: string;
  extraInfo?: string;
  showProgress?: boolean;
  progressValue?: number;
  floor?: number;
  ceiling?: number;
  duration?: number;
  showElapsed?: boolean;
  /** 'fixed' covers the full viewport; 'inline' fills its parent stage container (iframes, panels, modals). */
  mode?: 'fixed' | 'inline';
  className?: string;
}

/**
 * Full Presenton OverlayLoader parity: flowing #FFE5D4 radial wave card + 4-dot rotating
 * brand loader + optional animated orange ProgressBar.
 */
export const OmnixOverlayLoader: React.FC<OmnixOverlayLoaderProps> = ({
  show = true,
  text = 'Working…',
  extraInfo,
  showProgress = false,
  progressValue,
  floor,
  ceiling,
  duration = 12,
  showElapsed = false,
  mode = 'fixed',
  className = '',
}) => {
  if (!show) return null;

  const wrapperClass =
    mode === 'fixed'
      ? 'fixed inset-0 z-[1000] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4'
      : 'absolute inset-0 z-20 bg-surface-canvas/90 dark:bg-surface-canvas/90 backdrop-blur-sm flex items-center justify-center p-4';

  return (
    <div
      className={`${wrapperClass} ${className}`}
      role="status"
      aria-live="polite"
      aria-label={text}
    >
      <div className="relative flex flex-col items-center justify-center gap-4 px-6 pt-8 pb-10 rounded-xl bg-white dark:bg-surface border border-border dark:border-border shadow-2xl min-h-[260px] sm:min-h-[300px] w-full max-w-[440px] overflow-hidden">
        <PresentonWaveBackdrop />
        <span className="omnix-dots-loader w-[50px] h-[50px] relative z-10 shrink-0" aria-hidden="true" />
        {showProgress && (
          <div className="w-full relative z-10 pt-2">
            <OmnixProgressBar
              value={progressValue}
              floor={floor}
              ceiling={ceiling}
              duration={duration}
              showElapsed={showElapsed}
            />
          </div>
        )}
        <div className="relative z-10 text-center space-y-1">
          <p className="text-sm sm:text-base font-medium text-[#191919] dark:text-[#F5F2EB]">{text}</p>
          {extraInfo && (
            <p className="text-xs text-[#191919]/75 dark:text-slate-400">{extraInfo}</p>
          )}
        </div>
      </div>
    </div>
  );
};

export default OmnixLoader;
