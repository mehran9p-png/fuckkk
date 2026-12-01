import { AlertTriangle } from 'lucide-react';
import { t } from '@/i18n/dictionary';
import { useUIStore } from '@/stores/uiStore';

export function DisclaimerBanner() {
  const locale = useUIStore((s) => s.locale);
  return (
    <div
      role="note"
      aria-label="Financial disclaimer"
      className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-800 dark:text-amber-200"
    >
      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
      <p className="leading-relaxed">{t(locale).disclaimer}</p>
    </div>
  );
}
