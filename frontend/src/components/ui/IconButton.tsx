import React from 'react';

export interface IconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** Mandatory accessible name for screen readers (ADR-002 / ADR-005). */
  'aria-label': string;
  variant?: 'ghost' | 'secondary' | 'primary';
  size?: 'sm' | 'md';
}

export const IconButton: React.FC<IconButtonProps> = ({
  children,
  variant = 'ghost',
  size = 'md',
  className = '',
  type = 'button',
  title,
  'aria-label': ariaLabel,
  ...props
}) => {
  const base =
    'inline-flex items-center justify-center rounded-lg transition-colors select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-1 disabled:opacity-50 disabled:pointer-events-none';

  const sizes = {
    sm: 'p-1.5 min-w-[32px] min-h-[32px]',
    md: 'p-2 min-w-[36px] min-h-[36px]',
  };

  const variants = {
    ghost: 'bg-transparent text-content-muted hover:text-content hover:bg-surface-subtle',
    secondary:
      'bg-surface border border-border text-content hover:bg-surface-subtle hover:border-border-strong shadow-subtle',
    primary: 'bg-brand hover:bg-brand-hover active:bg-brand-active text-white shadow-subtle',
  };

  return (
    <button
      type={type}
      aria-label={ariaLabel}
      title={title ?? ariaLabel}
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
};
