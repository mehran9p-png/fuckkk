import { Link, useOutletContext } from 'react-router-dom';
import { t } from '@/i18n/dictionary';
import { useUIStore } from '@/stores/uiStore';
import { formatDateTime, formatNum } from '@/utils/formatters';
import type { MarketSnapshot } from '@/types/schemas';

export function HomePage() {
  const { snapshot } = useOutletContext<{ snapshot: MarketSnapshot | null }>();
  const { locale, persianDigits } = useUIStore();
  const h = t(locale).home;
  const btc = snapshot?.assets.find((a) => a.symbol === 'BTC');
  const usd = snapshot?.fx_rates.usd_to_irt;
  const gold = snapshot?.assets.find((a) => a.symbol === 'GOLD_18K');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <h1 className="neon-title text-xl font-bold">{t(locale).appTitle}</h1>
        <span className="font-mono">{formatDateTime(snapshot?.generated_at, locale, persianDigits)}</span>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card">
          <div className="text-xs text-slate-500">{h.btcUsd}</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums">
            {btc ? `$${formatNum(btc.price, locale, persianDigits, 0)}` : '—'}
          </div>
        </div>
        <div className="card">
          <div className="text-xs text-slate-500">{h.usdIrt}</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums">
            {usd ? formatNum(usd, locale, persianDigits, 0) : '—'}
          </div>
        </div>
        <div className="card">
          <div className="text-xs text-slate-500">{h.gold18k}</div>
          <div className="mt-1 font-display text-2xl font-bold tabular-nums">
            {gold ? formatNum(gold.price, locale, persianDigits, 0) : '—'}
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { to: '/crypto', title: h.quickCrypto, desc: h.quickCryptoDesc },
          { to: '/iran', title: h.quickIran, desc: h.quickIranDesc },
          { to: '/wealth', title: h.quickWealth, desc: h.quickWealthDesc },
          { to: '/track-record', title: h.quickTrack, desc: h.quickTrackDesc },
        ].map((c) => (
          <Link key={c.to} to={c.to} className="card">
            <h2 className="font-semibold">{c.title}</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{c.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
