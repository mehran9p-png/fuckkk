import { Bot, AlertCircle } from 'lucide-react';
import { TypingText } from '@/components/TypingText';
import { t } from '@/i18n/dictionary';
import { useUIStore } from '@/stores/uiStore';
import { formatDateTime, formatNum } from '@/utils/formatters';
import type { DailyAIAnalysis } from '@/types/schemas';

export function AIBriefCard({ brief }: { brief: DailyAIAnalysis | null }) {
  const { locale, persianDigits } = useUIStore();
  const labels = t(locale).ai;

  if (!brief) {
    return <div className="card text-xs text-slate-500">{labels.notGenerated}</div>;
  }
  const conf = brief.code_injected?.model_confidence;
  const past = brief.code_injected?.past_accuracy_ref;

  return (
    <section className="card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bot className="h-5 w-5 text-cyan-400" />
          <h2 className="font-bold">{brief.headline_fa}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-mono text-[11px] text-slate-400">
            {formatDateTime(brief.generated_at, locale, persianDigits)}
          </span>
          {conf != null && (
            <span className="rounded-full bg-cyan-500/15 px-2.5 py-1 font-mono text-cyan-700 dark:text-cyan-300">
              {labels.modelConfidence}: {formatNum(conf * 100, locale, persianDigits, 0)}%
            </span>
          )}
          {past && (
            <span className="rounded-full bg-violet-500/15 px-2.5 py-1 font-mono text-violet-700 dark:text-violet-300">
              {labels.pastAccuracy}: {past.win_rate != null ? `${formatNum(past.win_rate * 100, locale, persianDigits, 1)}%` : '—'} (n={formatNum(past.sample_size, locale, persianDigits, 0)})
            </span>
          )}
        </div>
      </div>

      <TypingText text={brief.summary_fa} />

      <div className="grid gap-3 md:grid-cols-3">
        {brief.key_drivers.map((d, idx) => (
          <div key={idx} className="rounded-xl border border-cyan-500/20 bg-slate-50/70 p-3 dark:bg-slate-950/50">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold">{d.title_fa}</span>
              <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[11px] text-cyan-700 dark:text-cyan-300">
                {String(d.observed_value)}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">{d.explanation_fa}</p>
            <div className="mt-2 truncate font-mono text-[10px] text-slate-400" title={d.metric_ref}>
              ref: {d.metric_ref}
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-3 text-xs">
        <div className="rounded-xl bg-cyan-500/10 p-3">
          <div className="font-semibold text-cyan-700 dark:text-cyan-300">{labels.bullCase}</div>
          <p className="mt-1 leading-6">{brief.scenarios.bull_case_fa}</p>
        </div>
        <div className="rounded-xl bg-violet-500/10 p-3">
          <div className="font-semibold text-violet-700 dark:text-violet-300">{labels.baseCase}</div>
          <p className="mt-1 leading-6">{brief.scenarios.base_case_fa}</p>
        </div>
        <div className="rounded-xl bg-pink-500/10 p-3">
          <div className="font-semibold text-pink-700 dark:text-pink-300">{labels.bearCase}</div>
          <p className="mt-1 leading-6">{brief.scenarios.bear_case_fa}</p>
        </div>
      </div>

      <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs space-y-1">
        <div className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-300">
          <AlertCircle className="h-3.5 w-3.5" />
          <span>{labels.uncertainties}</span>
        </div>
        <ul className="list-disc ps-5 space-y-0.5 text-slate-600 dark:text-slate-400">
          {brief.uncertainty_notes.map((u, i) => (
            <li key={i}>{u}</li>
          ))}
        </ul>
        <p className="pt-1 text-[11px] text-amber-700 dark:text-amber-200">{brief.not_financial_advice_fa}</p>
      </div>
    </section>
  );
}
