import { X } from 'lucide-react';
import type { AnalysisItem } from '@/types/schemas';

export function SignalDetailModal({ item, onClose }: { item: AnalysisItem | null; onClose: () => void }) {
  if (!item) return null;
  const s = item.signal;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">
              {item.symbol} <span className="text-xs font-mono text-slate-500">({item.timeframe})</span>
            </h2>
            <p className="text-xs text-slate-500">
              Regime: {item.regime} | Signal: {s.signal_type} | Data points: {item.data_points_used}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
          <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
            <div className="text-slate-500">امتیاز ترکیبی</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{s.composite_score} / 100</div>
          </div>
          <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
            <div className="text-slate-500">جهت / اعتماد</div>
            <div className="mt-1 text-sm font-bold">{s.bias} ({(s.confidence * 100).toFixed(0)}%)</div>
          </div>
          <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
            <div className="text-slate-500">نسبت R:R</div>
            <div className="mt-1 text-lg font-bold tabular-nums">{s.risk_reward ?? '—'}</div>
          </div>
          <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
            <div className="text-slate-500">نرخ برد تاریخی</div>
            <div className="mt-1 text-sm font-bold tabular-nums">
              {s.historical_win_rate != null ? `${(s.historical_win_rate * 100).toFixed(1)}%` : '—'} (n={s.sample_size})
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800 space-y-1.5">
          <div className="font-semibold">سطوح کلیدی و ابطال (Trade Plan)</div>
          <div>محدوده ورود: {s.entry_zone ? `${s.entry_zone.low} – ${s.entry_zone.high}` : '— (بدون برتری جهت‌دار)'}</div>
          <div>حد ضرر (Stop Loss): {s.stop_loss ?? '—'}</div>
          <div>اهداف: {s.targets.length ? s.targets.map((t) => `${t.label}: ${t.price}`).join(' | ') : '—'}</div>
          <div className="text-amber-600 dark:text-amber-300">ابطال تحلیل: {s.invalidation_text ?? '—'}</div>
        </div>

        {item.iran && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div>قدرت خریدار به فروشنده: <strong className="font-mono">{item.iran.real_buyer_to_seller_ratio ?? '—'}</strong></div>
            <div>ورود پول حقیقی (تومان): <strong className="font-mono">{item.iran.real_money_flow_irt?.toLocaleString() ?? '—'}</strong></div>
            <div>قدرت تابلو: <strong className="font-mono">{item.iran.order_book_strength ?? '—'}</strong></div>
            <div>P/E: <strong className="font-mono">{item.iran.pe_ratio ?? '—'}</strong></div>
            <div>EPS: <strong className="font-mono">{item.iran.eps ?? '—'}</strong></div>
            <div>P/B: <strong className="font-mono">{item.iran.pb_ratio ?? '—'}</strong></div>
            <div>حجم به میانگین ۳۰ روز: <strong className="font-mono">{item.iran.volume_vs_30d_avg ?? '—'}x</strong></div>
          </div>
        )}

        <div className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
          <div className="mb-2 font-semibold">شاخص‌های تکنیکال محاسبه‌شده</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono">
            {Object.entries(item.indicators).map(([k, v]) => (
              <div key={k} className="flex justify-between rounded bg-slate-100 px-2 py-1 dark:bg-slate-800">
                <span className="text-slate-500">{k}</span>
                <span>{v == null ? '—' : String(v)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
