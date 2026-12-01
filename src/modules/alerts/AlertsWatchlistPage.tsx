import { useState } from 'react';
import { Bell, Trash2 } from 'lucide-react';
import { useAlertsStore } from '@/stores/alertsStore';

export default function AlertsWatchlistPage() {
  const { watchlist, alerts, addAlert, toggleAlert, removeAlert } = useAlertsStore();
  const [symbol, setSymbol] = useState('BTC');
  const [metric, setMetric] = useState<'price' | 'rsi_14' | 'change_24h_pct' | 'signal_flip'>('price');
  const [operator, setOperator] = useState<'gt' | 'lt' | 'gte' | 'lte' | 'eq'>('gt');
  const [threshold, setThreshold] = useState('100000');
  const [notifStatus, setNotifStatus] = useState<string>(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');

  const requestBrowserNotif = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setNotifStatus(perm);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">هشدارها و واچ‌لیست</h1>
        <button
          type="button"
          onClick={requestBrowserNotif}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
        >
          <Bell className="h-4 w-4" />
          <span>اعلان مرورگر ({notifStatus})</span>
        </button>
      </div>

      <div className="card space-y-3">
        <h2 className="text-sm font-bold">افزودن هشدار جدید</h2>
        <div className="grid gap-2 sm:grid-cols-5 text-xs">
          <input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} placeholder="نماد (BTC / USD_FREE)" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-2 dark:border-slate-700" />
          <select value={metric} onChange={(e) => setMetric(e.target.value as typeof metric)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-2 dark:border-slate-700">
            <option value="price">قیمت</option>
            <option value="rsi_14">RSI(14)</option>
            <option value="change_24h_pct">تغییر ۲۴ ساعته (%)</option>
            <option value="signal_flip">تغییر جهت سیگنال</option>
          </select>
          <select value={operator} onChange={(e) => setOperator(e.target.value as typeof operator)} className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-2 dark:border-slate-700">
            <option value="gt">&gt;</option>
            <option value="lt">&lt;</option>
            <option value="gte">&gt;=</option>
            <option value="lte">&lt;=</option>
            <option value="eq">=</option>
          </select>
          <input value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder="آستانه" className="rounded-lg border border-slate-300 bg-transparent px-2.5 py-2 dark:border-slate-700" />
          <button
            type="button"
            onClick={() => addAlert({ symbol, metric, operator, threshold: metric === 'signal_flip' ? threshold : Number(threshold), channels: ['browser'], enabled: true })}
            className="rounded-lg bg-slate-900 px-3 py-2 font-semibold text-white dark:bg-emerald-600"
          >
            ثبت هشدار
          </button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card space-y-2">
          <h2 className="text-sm font-bold">واچ‌لیست ({watchlist.length})</h2>
          <div className="flex flex-wrap gap-2">
            {watchlist.map((w) => (
              <span key={w.symbol} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-mono dark:bg-slate-800">
                {w.symbol} ({w.market})
              </span>
            ))}
          </div>
        </section>

        <section className="card space-y-2">
          <h2 className="text-sm font-bold">قوانین هشدار فعال ({alerts.length})</h2>
          {alerts.length === 0 && <p className="text-xs text-slate-500">هنوز هشداری ثبت نشده است.</p>}
          {alerts.map((a) => (
            <div key={a.id} className="flex items-center justify-between rounded-xl bg-slate-50 p-2.5 text-xs dark:bg-slate-800/60">
              <div className="font-mono">
                <strong>{a.symbol}</strong> {a.metric} {a.operator} {String(a.threshold)}
              </div>
              <div className="flex items-center gap-2">
                <input type="checkbox" checked={a.enabled} onChange={() => toggleAlert(a.id)} />
                <button type="button" onClick={() => removeAlert(a.id)} aria-label="Delete alert" className="text-rose-500">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
