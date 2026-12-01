import type { SourceHealth } from '@/types/schemas';
import { t } from '@/i18n/dictionary';
import { useUIStore } from '@/stores/uiStore';

interface Props {
  health: SourceHealth[];
  lastKnownGood: boolean;
  origin: 'live_worker' | 'static_snapshot';
}

export function SourceHealthBadge({ health, lastKnownGood, origin }: Props) {
  const locale = useUIStore((s) => s.locale);
  const hasRed = health.some((h) => h.status === 'red');
  const hasYellow = health.some((h) => h.status === 'yellow') || lastKnownGood;

  const dotColor = hasRed ? 'bg-pink-500' : hasYellow ? 'bg-amber-400' : 'bg-cyan-400';
  const label = origin === 'live_worker' ? t(locale).liveFeed : t(locale).staticFeed;

  return (
    <div
      className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-white/70 px-3 py-1 text-xs font-medium backdrop-blur dark:bg-slate-900/80"
      title={lastKnownGood ? t(locale).lkgWarning : health.map((h) => `${h.source}: ${h.status}`).join(' | ')}
    >
      <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
        {!hasRed && <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${dotColor}`} />}
        <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${dotColor}`} />
      </span>
      <span>{label}</span>
      {lastKnownGood && <span className="font-mono text-amber-500">(LKG)</span>}
    </div>
  );
}
