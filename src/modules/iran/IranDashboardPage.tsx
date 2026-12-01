import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { AIBriefCard } from '@/components/AIBriefCard';
import { CorrelationMatrixCard } from '@/components/CorrelationMatrixCard';
import { SignalDetailModal } from '@/components/SignalDetailModal';
import { loadAIBrief, loadAnalysis } from '@/services/dataClient';
import type { AnalysisItem, AnalysisSignalBatch, DailyAIAnalysis, MarketSnapshot } from '@/types/schemas';

export default function IranDashboardPage() {
  const { snapshot } = useOutletContext<{ snapshot: MarketSnapshot | null }>();
  const [analysis, setAnalysis] = useState<AnalysisSignalBatch | null>(null);
  const [brief, setBrief] = useState<DailyAIAnalysis | null>(null);
  const [tf, setTf] = useState<'1d' | '1w'>('1d');
  const [smartMoneyOnly, setSmartMoneyOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<AnalysisItem | null>(null);

  useEffect(() => {
    loadAnalysis('iran').then(setAnalysis).catch(() => {});
    loadAIBrief('iran').then(setBrief).catch(() => {});
  }, []);

  const rows = useMemo(() => {
    return (analysis?.items || [])
      .filter((i) => i.timeframe === tf)
      .filter((i) => !smartMoneyOnly || (i.iran?.real_buyer_to_seller_ratio ?? 0) >= 1.3)
      .filter((i) => i.symbol.toLowerCase().includes(search.trim().toLowerCase()))
      .sort((a, b) => b.signal.composite_score - a.signal.composite_score);
  }, [analysis, tf, smartMoneyOnly, search]);

  const findAsset = (sym: string) => snapshot?.assets.find((a) => a.symbol === sym);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">داشبورد بازار ایران (ارز، طلا و بورس)</h1>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(['1d', '1w'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTf(t)}
              className={`rounded-lg px-3 py-1.5 font-mono ${tf === t ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-800'}`}
            >
              {t}
            </button>
          ))}
          <label className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 dark:border-slate-700 cursor-pointer">
            <input type="checkbox" checked={smartMoneyOnly} onChange={(e) => setSmartMoneyOnly(e.target.checked)} />
            <span>فقط قدرت خریدار ≥ ۱.۳</span>
          </label>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجوی نماد..."
            className="rounded-lg border border-slate-300 bg-transparent px-3 py-1.5 dark:border-slate-700"
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
        {[
          { label: 'دلار آزاد (تومان)', val: snapshot?.fx_rates.usd_to_irt },
          { label: 'تتر (تومان)', val: snapshot?.fx_rates.usdt_to_irt },
          { label: 'طلای ۱۸ عیار', val: findAsset('GOLD_18K')?.price },
          { label: 'سکه امامی', val: findAsset('COIN_EMAMI')?.price },
        ].map((k) => (
          <div key={k.label} className="card">
            <div className="text-slate-500">{k.label}</div>
            <div className="mt-1 text-xl font-bold tabular-nums">{k.val ? k.val.toLocaleString('fa-IR') : '—'}</div>
          </div>
        ))}
      </div>

      <AIBriefCard brief={brief} />

      <div className="card overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
            <tr>
              <th className="p-2 text-start">نماد</th>
              <th className="p-2 text-center">امتیاز</th>
              <th className="p-2 text-center">جهت</th>
              <th className="p-2 text-end">قدرت خریدار/فروشنده</th>
              <th className="p-2 text-end">حجم/میانگین ۳۰روز</th>
              <th className="p-2 text-end">P/E</th>
              <th className="p-2 text-end">قدرت تابلو</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {rows.map((item) => (
              <tr
                key={`${item.symbol}-${item.timeframe}`}
                onClick={() => setSelected(item)}
                className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <td className="p-2 font-bold">{item.symbol}</td>
                <td className="p-2 text-center font-mono font-semibold">{item.signal.composite_score}</td>
                <td className="p-2 text-center">{item.signal.bias}</td>
                <td className="p-2 text-end font-mono tabular-nums">{item.iran?.real_buyer_to_seller_ratio ?? '—'}</td>
                <td className="p-2 text-end font-mono tabular-nums">{item.iran?.volume_vs_30d_avg ? `${item.iran.volume_vs_30d_avg}x` : '—'}</td>
                <td className="p-2 text-end font-mono tabular-nums">{item.iran?.pe_ratio ?? '—'}</td>
                <td className="p-2 text-end font-mono tabular-nums">{item.iran?.order_book_strength ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <CorrelationMatrixCard matrix={analysis?.correlation_matrix} />
      <SignalDetailModal item={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
