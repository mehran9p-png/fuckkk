import { useEffect, useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { AIBriefCard } from '@/components/AIBriefCard';
import { CorrelationMatrixCard } from '@/components/CorrelationMatrixCard';
import { SignalDetailModal } from '@/components/SignalDetailModal';
import { loadAIBrief, loadAnalysis, loadNewsCalendar } from '@/services/dataClient';
import { useAlertsStore } from '@/stores/alertsStore';
import type { AnalysisItem, AnalysisSignalBatch, DailyAIAnalysis, NewsAndCalendar } from '@/types/schemas';

export default function CryptoDashboardPage() {
  const [analysis, setAnalysis] = useState<AnalysisSignalBatch | null>(null);
  const [brief, setBrief] = useState<DailyAIAnalysis | null>(null);
  const [newsCal, setNewsCal] = useState<NewsAndCalendar | null>(null);
  const [tf, setTf] = useState<'4h' | '1d' | '1w'>('1d');
  const [biasFilter, setBiasFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AnalysisItem | null>(null);
  const { watchlist, toggleWatchlist } = useAlertsStore();

  useEffect(() => {
    loadAnalysis('crypto').then(setAnalysis).catch(() => {});
    loadAIBrief('crypto').then(setBrief).catch(() => {});
    loadNewsCalendar().then(setNewsCal).catch(() => {});
  }, []);

  const rows = useMemo(() => {
    return (analysis?.items || [])
      .filter((i) => i.timeframe === tf)
      .filter((i) => biasFilter === 'all' || i.signal.bias === biasFilter)
      .filter((i) => i.symbol.toLowerCase().includes(search.trim().toLowerCase()))
      .sort((a, b) => b.signal.composite_score - a.signal.composite_score);
  }, [analysis, tf, biasFilter, search]);

  const macro = rows[0]?.macro;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">داشبورد تحلیل بازار رمزارزها</h1>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(['4h', '1d', '1w'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTf(t)}
              className={`rounded-lg px-3 py-1.5 font-mono ${tf === t ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-800'}`}
            >
              {t}
            </button>
          ))}
          <select
            value={biasFilter}
            onChange={(e) => setBiasFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-1.5 dark:border-slate-700"
          >
            <option value="all">همه جهت‌ها</option>
            <option value="bullish">صعودی (Bullish)</option>
            <option value="neutral">خنثی (Neutral)</option>
            <option value="bearish">نزولی (Bearish)</option>
          </select>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجوی نماد..."
            className="rounded-lg border border-slate-300 bg-transparent px-3 py-1.5 dark:border-slate-700"
          />
        </div>
      </div>

      {macro && (
        <div className="grid gap-3 sm:grid-cols-3 text-xs">
          <div className="card">شاخص ترس و طمع: <strong className="font-mono text-base">{macro.fear_greed_index ?? '—'}</strong></div>
          <div className="card">دامیننس بیت‌کوین: <strong className="font-mono text-base">{macro.btc_dominance_pct != null ? `${macro.btc_dominance_pct}%` : '—'}</strong></div>
          <div className="card">شاخص دلار (DXY): <strong className="font-mono text-base">{macro.dxy ?? '—'}</strong></div>
        </div>
      )}

      <AIBriefCard brief={brief} />

      <div className="card overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
            <tr>
              <th className="p-2 text-start">نماد</th>
              <th className="p-2 text-end">قیمت</th>
              <th className="p-2 text-center">امتیاز ترکیبی</th>
              <th className="p-2 text-center">جهت</th>
              <th className="p-2 text-end">RSI(14)</th>
              <th className="p-2 text-end">Funding</th>
              <th className="p-2 text-end">نرخ برد تاریخی</th>
              <th className="p-2 text-center">واچ‌لیست</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {rows.map((item) => {
              const watched = watchlist.some((w) => w.symbol === item.symbol);
              return (
                <tr
                  key={`${item.symbol}-${item.timeframe}`}
                  onClick={() => setSelected(item)}
                  className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
                >
                  <td className="p-2 font-bold font-mono">{item.symbol}</td>
                  <td className="p-2 text-end font-mono tabular-nums">{item.indicators.close ?? '—'}</td>
                  <td className="p-2 text-center font-mono font-semibold">{item.signal.composite_score}</td>
                  <td className="p-2 text-center">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        item.signal.bias === 'bullish'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          : item.signal.bias === 'bearish'
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {item.signal.bias}
                    </span>
                  </td>
                  <td className="p-2 text-end font-mono tabular-nums">{item.indicators.rsi_14 ?? '—'}</td>
                  <td className="p-2 text-end font-mono tabular-nums">
                    {item.derivatives?.funding_rate != null ? `${(item.derivatives.funding_rate * 100).toFixed(3)}%` : '—'}
                  </td>
                  <td className="p-2 text-end font-mono tabular-nums">
                    {item.signal.historical_win_rate != null ? `${(item.signal.historical_win_rate * 100).toFixed(1)}%` : '—'}
                  </td>
                  <td className="p-2 text-center" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      aria-label={`Toggle ${item.symbol} watchlist`}
                      onClick={() => toggleWatchlist({ symbol: item.symbol, market: 'crypto' })}
                      className="p-1"
                    >
                      <Star className={`h-4 w-4 ${watched ? 'fill-amber-400 text-amber-400' : 'text-slate-400'}`} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <CorrelationMatrixCard matrix={analysis?.correlation_matrix} />

      {newsCal && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="card space-y-2">
            <h3 className="text-sm font-bold">اخبار و احساسات بازار (News Sentiment)</h3>
            {newsCal.news.map((n) => (
              <a
                key={n.id}
                href={n.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-start justify-between gap-2 rounded-xl p-2 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <span>{n.title}</span>
                <span className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] bg-slate-200 dark:bg-slate-800">
                  {n.sentiment_label}
                </span>
              </a>
            ))}
          </section>
          <section className="card space-y-2">
            <h3 className="text-sm font-bold">تقویم اقتصادی (Economic Calendar)</h3>
            {newsCal.calendar_events.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between rounded-xl bg-slate-50 p-2 text-xs dark:bg-slate-800/50">
                <div>
                  <div className="font-semibold">{ev.title} ({ev.country})</div>
                  <div className="text-[11px] text-slate-500">{ev.scheduled_at}</div>
                </div>
                <span className="rounded px-2 py-0.5 font-mono text-[10px] bg-amber-500/20 text-amber-700 dark:text-amber-300">
                  {ev.impact}
                </span>
              </div>
            ))}
          </section>
        </div>
      )}

      <SignalDetailModal item={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
