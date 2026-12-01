import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Bot, Eye, EyeOff, Send, ShieldCheck } from 'lucide-react';
import { runIncomeFromCapitalSimulations } from '@/engines/incomeFromCapital';
import { computeWealthSummary } from '@/engines/wealthMath';
import { loadAIBrief, WORKER_BASE_URL } from '@/services/dataClient';
import { useUIStore } from '@/stores/uiStore';
import { useWealthStore } from '@/stores/wealthStore';
import type { DailyAIAnalysis, MarketSnapshot } from '@/types/schemas';
import { buildAdvisorPayload } from './advisorPayload';

export default function AIAdvisorPage() {
  const { snapshot } = useOutletContext<{ snapshot: MarketSnapshot | null }>();
  const locale = useUIStore((s) => s.locale);
  const store = useWealthStore();

  const [question, setQuestion] = useState(
    'با توجه به ترکیب دارایی و نسبت برداشت من، چطور بدون آسیب به اصل سرمایه ریسک را مدیریت کنم؟'
  );
  // Privacy-first defaults: aggregated ratios ONLY, explicit session consent required before sending
  const [includeDetailedAmounts, setIncludeDetailedAmounts] = useState(false);
  const [consentGranted, setConsentGranted] = useState(false);
  const [showPayloadPreview, setShowPayloadPreview] = useState(true);

  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [briefs, setBriefs] = useState<{ crypto: DailyAIAnalysis | null; iran: DailyAIAnalysis | null }>({
    crypto: null,
    iran: null,
  });

  useEffect(() => {
    if (!store.loaded) void store.hydrate();
    Promise.all([loadAIBrief('crypto').catch(() => null), loadAIBrief('iran').catch(() => null)]).then(
      ([crypto, iran]) => setBriefs({ crypto, iran })
    );
  }, [store]);

  const wealthSummary = useMemo(
    () => computeWealthSummary(store.assets, store.income, store.expenses, store.debts, snapshot),
    [store.assets, store.income, store.expenses, store.debts, snapshot]
  );

  const sims = useMemo(
    () =>
      runIncomeFromCapitalSimulations({
        investableCapitalIRT: store.simCapitalIRT,
        monthlySpendingTargetIRT: store.simMonthlySpendingIRT,
        inflationPct: store.simInflationPct,
        horizonYears: store.simHorizonYears,
        withdrawalRule: store.simRule,
        runs: 500,
        assumptions: store.simAssumptions,
      }),
    [
      store.simCapitalIRT,
      store.simMonthlySpendingIRT,
      store.simInflationPct,
      store.simHorizonYears,
      store.simRule,
      store.simAssumptions,
    ]
  );

  const outboundPayload = useMemo(
    () =>
      buildAdvisorPayload({
        summary: wealthSummary,
        emergencyTargetMonths: store.emergencyFundTargetMonths,
        simCapitalIRT: store.simCapitalIRT,
        simMonthlySpendingIRT: store.simMonthlySpendingIRT,
        simulations: sims,
        briefs,
        includeDetailedAmounts,
      }),
    [
      wealthSummary,
      store.emergencyFundTargetMonths,
      store.simCapitalIRT,
      store.simMonthlySpendingIRT,
      sims,
      briefs,
      includeDetailedAmounts,
    ]
  );

  const payloadPreviewJson = useMemo(() => JSON.stringify(outboundPayload, null, 2), [outboundPayload]);

  const handleAsk = async () => {
    if (!consentGranted) return;
    if (!WORKER_BASE_URL) {
      setError(
        locale === 'fa-IR'
          ? 'آدرس Cloudflare Worker (VITE_WORKER_URL) تنظیم نشده است.'
          : 'Cloudflare Worker URL (VITE_WORKER_URL) is not configured.'
      );
      return;
    }
    setLoading(true);
    setError('');
    try {
      const prompt = [
        'پاسخ را به زبان فارسی دقیق، شفاف و با استدلال عددی صرفاً بر اساس خلاصه زیر بنویس. هیچ عددی اختراع نکن و در پایان هشدار غیرمشاوره‌مالی بودن را ذکر کن:',
        `ADVISOR_CONTEXT_JSON:
${payloadPreviewJson}`,
        `USER_QUESTION:
${question.trim()}`,
      ].join('\n\n');

      const resp = await fetch(`${WORKER_BASE_URL}/api/ai/advisor`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      });
      const data = (await resp.json()) as { answer_fa?: string; error?: string };
      if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      setAnswer(data.answer_fa || '');
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const isFa = locale === 'fa-IR';

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Bot className="h-6 w-6 text-cyan-400" />
        <h1 className="neon-title text-xl font-bold">
          {isFa ? 'مشاور هوشمند فارسی (با کنترل کامل حریم خصوصی)' : 'Persian AI Advisor (Privacy-Controlled)'}
        </h1>
      </div>

      {/* Privacy & Consent Control Panel */}
      <section className="card space-y-3 text-xs" aria-label="Data sharing consent">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-cyan-700 dark:text-cyan-300">
            <ShieldCheck className="h-4 w-4" />
            <span>
              {isFa
                ? 'کنترل داده‌های ارسالی به Cloudflare Worker / Gemini'
                : 'Outbound Data & Consent Controls'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowPayloadPreview((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/30 px-2.5 py-1 hover:bg-cyan-500/10"
          >
            {showPayloadPreview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>
              {showPayloadPreview
                ? isFa
                  ? 'مخفی کردن پیش‌نمایش دقیق داده'
                  : 'Hide exact payload'
                : isFa
                  ? 'نمایش دقیق داده ارسالی'
                  : 'Inspect exact payload'}
            </span>
          </button>
        </div>

        <label className="flex items-start gap-2 cursor-pointer rounded-xl bg-slate-100/70 p-2.5 dark:bg-slate-950/60">
          <input
            type="checkbox"
            checked={includeDetailedAmounts}
            onChange={(e) => {
              setIncludeDetailedAmounts(e.target.checked);
              setConsentGranted(false); // Require re-consent whenever payload scope expands/changes
            }}
            className="mt-0.5"
          />
          <span>
            {isFa
              ? 'ارسال مبالغ دقیق ریالی/تومانی (اختیاری — به صورت پیش‌فرض غیرفعال است و فقط درصدهای تجمیعی و نسبت‌ها ارسال می‌شود)'
              : 'Include exact IRT totals (optional — off by default; only aggregated percentages & ratios are sent)'}
          </span>
        </label>

        {showPayloadPreview && (
          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-slate-500">
              {isFa
                ? 'پیش‌نمایش دقیق JSON که در صورت تأیید شما ارسال خواهد شد:'
                : 'Exact JSON payload that will be sent upon your consent:'}
            </div>
            <pre
              dir="ltr"
              className="max-h-56 overflow-auto rounded-xl border border-cyan-500/20 bg-slate-950 p-3 font-mono text-[11px] text-cyan-200"
            >
              {payloadPreviewJson}
            </pre>
          </div>
        )}

        <label className="flex items-start gap-2 cursor-pointer rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 font-medium text-amber-900 dark:text-amber-200">
          <input
            type="checkbox"
            checked={consentGranted}
            onChange={(e) => setConsentGranted(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            {isFa
              ? 'پیش‌نمایش بالا را بررسی کردم و موافقم فقط همین خلاصه به همراه پرسش من برای تولید پاسخ به Worker ارسال شود (بدون ذخیره در سرور).'
              : 'I reviewed the exact payload above and consent to sending it with my question to the Worker (stateless, not stored).'}
          </span>
        </label>
      </section>

      {/* Question Input */}
      <div className="card space-y-3">
        <textarea
          rows={3}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          aria-label={isFa ? 'پرسش شما' : 'Your question'}
          className="w-full rounded-xl border border-cyan-500/25 bg-transparent p-3 text-sm"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">
            {consentGranted
              ? isFa
                ? 'تأیید ارسال فعال است.'
                : 'Consent active — ready to send.'
              : isFa
                ? 'برای فعال شدن دکمه ارسال، ابتدا تیک رضایت بالا را بزنید.'
                : 'Check the consent box above to enable sending.'}
          </span>
          <button
            type="button"
            disabled={loading || !consentGranted || !question.trim()}
            onClick={handleAsk}
            className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2 font-semibold text-white hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
            <span>{loading ? (isFa ? 'در حال تحلیل...' : 'Analyzing...') : isFa ? 'ارسال با رضایت من' : 'Send with Consent'}</span>
          </button>
        </div>
        {error && (
          <div role="alert" className="rounded-xl bg-rose-500/10 p-3 text-xs text-rose-500">
            {error}
          </div>
        )}
      </div>

      {answer && <article className="card whitespace-pre-wrap text-sm leading-8">{answer}</article>}
    </div>
  );
}
