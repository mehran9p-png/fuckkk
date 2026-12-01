import type { LiveAsset, SourceHealth } from './crypto';

export interface IranRawQuote {
  symbol: string;
  name: string;
  name_fa: string;
  market: 'fx' | 'gold';
  price: number;
  change_24h_pct: number | null;
  source: string;
}

export interface IranProxyResult {
  quotes: IranRawQuote[];
  health: SourceHealth[];
  generated_at: string;
}

export interface IranLiveResult {
  fx_rates: { usd_to_irt: number; usdt_to_irt: number; eur_to_irt: number; updated_at: string };
  assets: LiveAsset[];
  health: SourceHealth[];
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 6000): Promise<unknown> {
  const resp = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'User-Agent': 'WealthMarketIntelWorker/2.0', Accept: 'application/json' },
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

function median(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 !== 0 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Fetches raw multi-source quotes across Nobitex, Wallex, TGJU, Bonbast, and Alanchand for GitHub Actions & Worker live feed. */
export async function fetchIranProxyQuotes(): Promise<IranProxyResult> {
  const now = new Date().toISOString();
  const quotes: IranRawQuote[] = [];
  const health: SourceHealth[] = [];

  // 1. Nobitex (USDT_IRT)
  try {
    const data = (await fetchJsonWithTimeout('https://api.nobitex.ir/market/stats?srcCurrency=usdt&dstCurrency=rls')) as {
      stats?: Record<string, Record<string, string>>;
    };
    const st = data.stats?.['usdt-rls'];
    const p = st?.latest ? Number(st.latest) / 10 : 0;
    if (p <= 0) throw new Error('Invalid Nobitex usdt-rls');
    quotes.push({ symbol: 'USDT_IRT', name: 'Tether (IRT)', name_fa: 'تتر (تومان)', market: 'fx', price: p, change_24h_pct: Number(st?.dayChange || 0), source: 'nobitex' });
    health.push({ source: 'nobitex', status: 'green', last_success_at: now, failures_count: 0, fallback_used: false, error_message: null });
  } catch (err) {
    health.push({ source: 'nobitex', status: 'red', last_success_at: null, failures_count: 1, fallback_used: true, error_message: String(err).slice(0, 180) });
  }

  // 2. Wallex (USDT_IRT fallback)
  try {
    const wx = (await fetchJsonWithTimeout('https://api.wallex.ir/v1/markets')) as {
      result?: { symbols?: Record<string, { stats?: { lastPrice?: string; '24h_ch'?: string } }> };
    };
    const st = wx.result?.symbols?.USDTTMN?.stats;
    const p = st?.lastPrice ? Number(st.lastPrice) : 0;
    if (p <= 0) throw new Error('Missing USDTTMN');
    quotes.push({ symbol: 'USDT_IRT', name: 'Tether (IRT)', name_fa: 'تتر (تومان)', market: 'fx', price: p, change_24h_pct: Number(st?.['24h_ch'] || 0), source: 'wallex' });
    health.push({ source: 'wallex', status: 'green', last_success_at: now, failures_count: 0, fallback_used: true, error_message: null });
  } catch (err) {
    health.push({ source: 'wallex', status: 'red', last_success_at: null, failures_count: 1, fallback_used: true, error_message: String(err).slice(0, 180) });
  }

  // 3. TGJU (call1 -> call2 mirror)
  const tgjuMap: Array<[string, string, string, string, 'fx' | 'gold']> = [
    ['USD_FREE', 'price_dollar_rl', 'US Dollar (Free Market)', 'دلار آزاد', 'fx'],
    ['EUR_FREE', 'price_eur', 'Euro (Free Market)', 'یورو آزاد', 'fx'],
    ['GOLD_18K', 'geram18', '18K Gold (1g)', 'طلای ۱۸ عیار', 'gold'],
    ['COIN_EMAMI', 'sekee', 'Emami Coin', 'سکه امامی', 'gold'],
    ['COIN_HALF', 'nim', 'Half Coin', 'نیم‌سکه', 'gold'],
    ['COIN_QUARTER', 'rob', 'Quarter Coin', 'ربع‌سکه', 'gold'],
  ];
  let tgjuOk = false;
  let tgjuErr = '';
  for (const [idx, url] of ['https://call1.tgju.org/ajax.json', 'https://call2.tgju.org/ajax.json'].entries()) {
    try {
      const data = (await fetchJsonWithTimeout(url)) as { current?: Record<string, { p?: string; dp?: string; dt?: string }> };
      const cur = data.current || {};
      let added = 0;
      for (const [sym, key, name, name_fa, market] of tgjuMap) {
        const row = cur[key];
        if (!row?.p) continue;
        const p = Number(row.p.replace(/,/g, '')) / 10;
        if (p <= 0) continue;
        const dp = Number((row.dp || '0').replace(/,/g, ''));
        quotes.push({ symbol: sym, name, name_fa, market, price: p, change_24h_pct: row.dt === 'low' ? -Math.abs(dp) : Math.abs(dp), source: idx === 0 ? 'tgju' : 'tgju_mirror' });
        added += 1;
      }
      if (added > 0) {
        health.push({ source: 'tgju', status: idx === 0 ? 'green' : 'yellow', last_success_at: now, failures_count: 0, fallback_used: idx > 0, error_message: null });
        tgjuOk = true;
        break;
      }
    } catch (err) {
      tgjuErr = String(err).slice(0, 180);
    }
  }
  if (!tgjuOk) {
    health.push({ source: 'tgju', status: 'red', last_success_at: null, failures_count: 1, fallback_used: true, error_message: tgjuErr || 'TGJU unavailable' });
  }

  // 4. Bonbast fallback adapter (FX & Gold)
  try {
    const bb = (await fetchJsonWithTimeout('https://www.bonbast.com/json')) as Record<string, string | number>;
    let added = 0;
    const bbPairs: Array<[string, string, string, string, 'fx' | 'gold']> = [
      ['USD_FREE', 'usd1', 'US Dollar (Free Market)', 'دلار آزاد', 'fx'],
      ['EUR_FREE', 'eur1', 'Euro (Free Market)', 'یورو آزاد', 'fx'],
      ['GOLD_18K', 'gol18', '18K Gold (1g)', 'طلای ۱۸ عیار', 'gold'],
      ['COIN_EMAMI', 'emami1', 'Emami Coin', 'سکه امامی', 'gold'],
    ];
    for (const [sym, key, name, name_fa, market] of bbPairs) {
      const p = Number(bb[key] || 0);
      if (p > 0) {
        quotes.push({ symbol: sym, name, name_fa, market, price: p, change_24h_pct: null, source: 'bonbast' });
        added += 1;
      }
    }
    if (added > 0) {
      health.push({ source: 'bonbast', status: 'green', last_success_at: now, failures_count: 0, fallback_used: true, error_message: null });
    } else {
      throw new Error('Bonbast JSON returned no recognized keys');
    }
  } catch (err) {
    health.push({ source: 'bonbast', status: 'yellow', last_success_at: null, failures_count: 1, fallback_used: true, error_message: String(err).slice(0, 180) });
  }

  // 5. Alanchand fallback adapter (FX & Gold)
  try {
    const ac = (await fetchJsonWithTimeout('https://alanchand.com/api/v1/currencies')) as Record<string, { sell?: number; price?: number }>;
    let added = 0;
    const acPairs: Array<[string, string, string, string, 'fx' | 'gold']> = [
      ['USD_FREE', 'usd', 'US Dollar (Free Market)', 'دلار آزاد', 'fx'],
      ['EUR_FREE', 'eur', 'Euro (Free Market)', 'یورو آزاد', 'fx'],
      ['GOLD_18K', 'gold18', '18K Gold (1g)', 'طلای ۱۸ عیار', 'gold'],
      ['COIN_EMAMI', 'emami', 'Emami Coin', 'سکه امامی', 'gold'],
    ];
    for (const [sym, key, name, name_fa, market] of acPairs) {
      const p = Number(ac?.[key]?.sell || ac?.[key]?.price || 0);
      if (p > 0) {
        quotes.push({ symbol: sym, name, name_fa, market, price: p, change_24h_pct: null, source: 'alanchand' });
        added += 1;
      }
    }
    if (added > 0) {
      health.push({ source: 'alanchand', status: 'green', last_success_at: now, failures_count: 0, fallback_used: true, error_message: null });
    } else {
      throw new Error('Alanchand returned no recognized keys');
    }
  } catch (err) {
    health.push({ source: 'alanchand', status: 'yellow', last_success_at: null, failures_count: 1, fallback_used: true, error_message: String(err).slice(0, 180) });
  }

  return { quotes, health, generated_at: now };
}

export async function fetchLiveIran(): Promise<IranLiveResult> {
  const { quotes, health, generated_at: now } = await fetchIranProxyQuotes();
  const bySym = new Map<string, IranRawQuote[]>();
  for (const q of quotes) {
    const arr = bySym.get(q.symbol) || [];
    arr.push(q);
    bySym.set(q.symbol, arr);
  }

  const assets: LiveAsset[] = [];
  let usdtToIrt: number | null = null;
  let usdToIrt: number | null = null;
  let eurToIrt: number | null = null;

  for (const [sym, list] of bySym.entries()) {
    const med = median(list.map((q) => q.price));
    const accepted = list.filter((q) => Math.abs(q.price - med) / med <= 0.12);
    const finalList = accepted.length ? accepted : list;
    const consensus = median(finalList.map((q) => q.price));
    const first = finalList[0];
    if (sym === 'USDT_IRT') usdtToIrt = consensus;
    if (sym === 'USD_FREE') usdToIrt = consensus;
    if (sym === 'EUR_FREE') eurToIrt = consensus;
    assets.push({
      symbol: sym,
      name: first.name,
      name_fa: first.name_fa,
      market: first.market,
      price: consensus,
      currency: 'IRT',
      change_24h_pct: first.change_24h_pct,
      volume_24h: null,
      high_24h: null,
      low_24h: null,
      stale_after_sec: 300,
      last_known_good: false,
      timestamp: now,
      source: finalList.map((q) => q.source).join('+'),
    });
  }

  const resolvedUsdt = usdtToIrt ?? usdToIrt ?? 1;
  const resolvedUsd = usdToIrt ?? usdtToIrt ?? 1;
  const resolvedEur = eurToIrt ?? resolvedUsd;

  return {
    fx_rates: { usd_to_irt: resolvedUsd, usdt_to_irt: resolvedUsdt, eur_to_irt: resolvedEur, updated_at: now },
    assets,
    health,
  };
}
