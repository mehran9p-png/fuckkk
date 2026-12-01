import { useEffect, useState } from 'react';
import { loadBacktests } from '@/services/dataClient';
import type { BacktestTrackRecord } from '@/types/schemas';

export default function TrackRecordPage() {
  const [data, setData] = useState<BacktestTrackRecord | null>(null);

  useEffect(() => {
    loadBacktests().then(setData).catch(() => {});
  }, []);

  if (!data) return <div className="card text-sm">در حال بارگذاری کارنامه بک‌تست...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold">کارنامه شفاف سیگنال‌ها و بک‌تست</h1>
        <p className="mt-1 text-xs text-slate-500">{data.methodology_notes}</p>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
            <tr>
              <th className="p-2 text-start">نوع سیگنال</th>
              <th className="p-2 text-center">بازار</th>
              <th className="p-2 text-end">تعداد نمونه</th>
              <th className="p-2 text-end">نرخ برد</th>
              <th className="p-2 text-end">Profit Factor</th>
              <th className="p-2 text-end">حداکثر افت (Max DD)</th>
              <th className="p-2 text-end">امید ریاضی</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 font-mono">
            {data.by_signal_type.map((r) => (
              <tr key={`${r.market_scope}-${r.signal_type}`}>
                <td className="p-2 font-sans font-semibold">{r.signal_type}</td>
                <td className="p-2 text-center">{r.market_scope}</td>
                <td className="p-2 text-end">
                  {r.sample_size}
                  {r.sample_size < 20 && <span className="ms-1 text-amber-500" title="Low sample size">⚠</span>}
                </td>
                <td className="p-2 text-end">{(r.win_rate * 100).toFixed(1)}%</td>
                <td className="p-2 text-end">{r.profit_factor ?? '—'}</td>
                <td className="p-2 text-end text-rose-500">{r.max_drawdown_pct}%</td>
                <td className="p-2 text-end">{r.expectancy_pct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card space-y-2 text-xs">
        <h2 className="font-bold">توضیحات صداقت آماری (Honesty Caveats)</h2>
        {data.by_signal_type.map((r) => (
          <div key={`cav-${r.market_scope}-${r.signal_type}`} className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/60">
            <div className="font-semibold">{r.signal_type} ({r.market_scope})</div>
            <ul className="mt-1 list-disc ps-5 text-slate-600 dark:text-slate-400">
              {r.honesty_caveats.map((c, idx) => (
                <li key={idx}>{c}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="card overflow-x-auto">
        <h2 className="mb-3 text-sm font-bold">ثبت زنده سیگنال‌های اخیر (Signal Log)</h2>
        <table className="w-full text-xs font-mono">
          <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
            <tr>
              <th className="p-2 text-start">تاریخ</th>
              <th className="p-2 text-start">نماد</th>
              <th className="p-2 text-start">استراتژی</th>
              <th className="p-2 text-end">قیمت ورود</th>
              <th className="p-2 text-center">وضعیت</th>
            </tr>
          </thead>
          <tbody>
            {data.signal_log.map((s) => (
              <tr key={s.id} className="border-b border-slate-100 dark:border-slate-800/60">
                <td className="p-2">{s.issued_at.slice(0, 10)}</td>
                <td className="p-2 font-bold">{s.symbol}</td>
                <td className="p-2">{s.signal_type}</td>
                <td className="p-2 text-end">{s.entry_price}</td>
                <td className="p-2 text-center">{s.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
