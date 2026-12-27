import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';

export function LoadingSkeleton({ rows = 4, label = 'Loading match data' }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-3" role="status" aria-live="polite" aria-label={label}>
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="h-16 rounded-xl bg-[#0D1524] border border-[#1E2C45]/70 animate-pulse px-5 flex items-center justify-between"
        >
          <div className="flex items-center gap-3 w-1/2">
            <div className="w-8 h-8 rounded-lg bg-[#1A263D]" />
            <div className="space-y-2 flex-1">
              <div className="h-3.5 w-2/3 rounded bg-[#1A263D]" />
              <div className="h-2.5 w-1/3 rounded bg-[#142033]" />
            </div>
          </div>
          <div className="h-5 w-16 rounded bg-[#1A263D]" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-2xl bg-[#0D1524] border border-[#1E2C45] px-6 py-12 text-center">
      <div className="mx-auto mb-4 w-11 h-11 rounded-xl bg-[#121D31] border border-[#1E2C45] flex items-center justify-center text-slate-400">
        <Inbox className="w-5 h-5" aria-hidden="true" />
      </div>
      <h3 className="text-lg font-semibold text-white">{title}</h3>
      <p className="mt-2 text-sm text-slate-400 max-w-md mx-auto">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-6 inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-[#22C55E] text-[#052E16] text-sm font-semibold hover:bg-[#16A34A] hover:text-white transition-colors cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorState({
  title = 'Unable to load preview data',
  description = 'Something interrupted this view. Please try loading the preview again.',
  onRetry,
}: {
  title?: string;
  description?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-2xl bg-[#0D1524] border border-red-500/30 px-6 py-10 text-center" role="alert">
      <div className="mx-auto mb-4 w-11 h-11 rounded-xl bg-red-500/10 border border-red-500/25 flex items-center justify-center text-red-400">
        <AlertTriangle className="w-5 h-5" aria-hidden="true" />
      </div>
      <h3 className="text-lg font-semibold text-white">{title}</h3>
      <p className="mt-2 text-sm text-slate-400 max-w-md mx-auto">{description}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#121D31] border border-[#1E2C45] text-slate-100 text-sm font-medium hover:border-[#38BDF8]/50 hover:text-white transition-colors cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  );
}
