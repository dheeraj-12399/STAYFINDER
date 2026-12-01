import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondaryAction?: () => void;
  compact?: boolean;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondaryAction,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      className={`sf-glass rounded-3xl text-center space-y-3 ${
        compact ? 'p-6 sm:p-8' : 'p-8 sm:p-12'
      }`}
    >
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-cyan-400/35 bg-cyan-500/10 text-[#00D9FF]">
        {icon}
      </div>
      <div className="space-y-1">
        <h3 className="font-display text-base sm:text-lg font-bold text-white">{title}</h3>
        <p className="mx-auto max-w-md text-xs text-[#B9C9E5] leading-relaxed">{description}</p>
      </div>
      {(actionLabel || secondaryLabel) && (
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="sf-cta-gradient rounded-full px-5 py-2.5 text-xs font-semibold text-white"
            >
              {actionLabel}
            </button>
          )}
          {secondaryLabel && onSecondaryAction && (
            <button
              type="button"
              onClick={onSecondaryAction}
              className="rounded-full border border-white/15 bg-white/5 px-5 py-2.5 text-xs font-semibold text-[#D5E6FF] hover:border-cyan-400/40 hover:text-white"
            >
              {secondaryLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
