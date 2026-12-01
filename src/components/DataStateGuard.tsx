import { AlertTriangle, RefreshCw } from 'lucide-react';
import { t } from '@/i18n/dictionary';
import { useUIStore } from '@/stores/uiStore';
import { formatDateTime } from '@/utils/formatters';

interface Props {
  loading: boolean;
  error: string | null;
  isEmpty: boolean;
  isStale?: boolean;
  updatedAt?: string | null;
  onRetry?: () => void;
  children: React.ReactNode;
}

export function DataStateGuard({ loading, error, isEmpty, isStale, updatedAt, onRetry, children }: Props) {
  const { locale, persianDigits } = useUIStore();
  const labels = t(locale).states;

  if (loading) {
    return (
      <div className="card animate-pulse space-y-3" aria-busy="true" aria-live="polite">
        <div className="h-4 w-48 rounded bg-cyan-500/20" />
        <div className="h-24 w-full rounded-xl bg-slate-200/70 dark:bg-slate-800/70" />
        <span className="sr-only">{labels.loading}</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="card border-rose-500/40 bg-rose-500/10 space-y-2 text-xs" role="alert">
        <div className="font-bold text-rose-600 dark:text-rose-300">{labels.errorTitle}</div>
        <p className="font-mono text-rose-700 dark:text-rose-200">{error}</p>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 font-semibold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" /> {labels.retry}
          </button>
        )}
      </div>
    );
  }

  if (isEmpty) {
    return (
      <div className="card text-center py-10 space-y-2">
        <div className="text-base font-bold">{labels.emptyTitle}</div>
        <p className="text-xs text-slate-500 dark:text-slate-400">{labels.emptyDesc}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {isStale && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200" role="status">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>
            {labels.staleBanner} {formatDateTime(updatedAt, locale, persianDigits)}
          </span>
        </div>
      )}
      {children}
    </div>
  );
}
