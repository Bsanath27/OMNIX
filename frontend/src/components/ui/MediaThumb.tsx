import React, { useEffect, useState } from 'react';
import { ImageOff, RefreshCw, Sparkles } from 'lucide-react';
import { OmnixLoader } from './OmnixLoader';

export interface MediaThumbProps {
  src?: string | null;
  alt: string;
  fit?: 'cover' | 'contain';
  className?: string;
  imgClassName?: string;
  fallbackIcon?: React.ReactNode;
  fallbackLabel?: string;
  loading?: boolean;
  onRetry?: () => void;
}

/**
 * Shared media thumbnail primitive (ADR-002 / T-000122).
 * Renders explicit loading skeleton, warm fallback when missing, and retryable error state
 * instead of blank or harsh black rectangles.
 */
export const MediaThumb: React.FC<MediaThumbProps> = ({
  src,
  alt,
  fit = 'cover',
  className = '',
  imgClassName = '',
  fallbackIcon,
  fallbackLabel,
  loading = false,
  onRetry,
}) => {
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>(
    loading ? 'loading' : src ? 'loading' : 'missing'
  );
  const [retrySeq, setRetrySeq] = useState(0);

  useEffect(() => {
    if (loading) {
      setStatus('loading');
    } else if (!src) {
      setStatus('missing');
    } else {
      setStatus('loading');
    }
  }, [src, loading, retrySeq]);

  const resolvedSrc =
    src && retrySeq > 0
      ? `${src}${src.includes('?') ? '&' : '?'}retry=${retrySeq}`
      : src || undefined;

  const handleRetry = (e: React.MouseEvent) => {
    e.stopPropagation();
    setRetrySeq((n) => n + 1);
    onRetry?.();
  };

  const bgSurface =
    fit === 'contain'
      ? 'bg-gradient-to-br from-surface-subtle to-border/40'
      : 'bg-surface-subtle';

  return (
    <div className={`relative overflow-hidden ${bgSurface} ${className}`}>
      {status === 'loading' && (
        <div
          aria-label="Loading preview"
          className="absolute inset-0 bg-surface-subtle flex items-center justify-center z-10 overflow-hidden"
        >
          <OmnixLoader size="sm" />
        </div>
      )}

      {status === 'missing' && (
        <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 p-3 text-center bg-gradient-to-br from-surface-subtle via-surface to-border/40 text-content-muted">
          <span className="p-2 rounded-lg bg-surface border border-border text-brand">
            {fallbackIcon ?? <Sparkles className="w-4 h-4" />}
          </span>
          {fallbackLabel && (
            <span className="text-xs font-medium text-content-muted line-clamp-2 max-w-[90%]">
              {fallbackLabel}
            </span>
          )}
        </div>
      )}

      {status === 'error' && (
        <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-3 text-center bg-surface-subtle text-content-muted">
          <ImageOff className="w-5 h-5 text-content-subtle" />
          <span className="text-xs font-medium text-content-muted">Preview unavailable</span>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-surface border border-border text-content hover:border-brand hover:text-brand transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <RefreshCw className="w-3 h-3" />
            Retry
          </button>
        </div>
      )}

      {resolvedSrc && status !== 'error' && (
        <img
          key={`${resolvedSrc}-${retrySeq}`}
          src={resolvedSrc}
          alt={alt}
          loading="lazy"
          onLoad={() => setStatus('ready')}
          onError={() => setStatus('error')}
          className={`w-full h-full ${
            fit === 'contain' ? 'object-contain p-2' : 'object-cover'
          } transition-opacity duration-150 ${
            status === 'ready' ? 'opacity-100' : 'opacity-0'
          } ${imgClassName}`}
        />
      )}
    </div>
  );
};
