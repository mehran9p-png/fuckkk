export interface LiveAsset {
  symbol: string;
  name: string;
  name_fa?: string;
  market: 'crypto' | 'fx' | 'gold' | 'iran_stock' | 'iran_fund';
  price: number;
  currency: 'USD' | 'USDT' | 'IRT' | 'IRR';
  change_24h_pct: number | null;
  volume_24h: number | null;
  high_24h: number | null;
  low_24h: number | null;
  stale_after_sec: number;
  last_known_good: boolean;
  timestamp: string;
  source: string;
}

export interface SourceHealth {
  source: string;
  status: 'green' | 'yellow' | 'red';
  last_success_at: string | null;
  failures_count: number;
  fallback_used: boolean;
  error_message: string | null;
}

export async function fetchLiveCrypto(topN = 100): Promise<{ assets: LiveAsset[]; health: SourceHealth[] }> {
  const now = new Date().toISOString();
  const health: SourceHealth[] = [];

  try {
    const cgUrl = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=${topN}&page=1`;
    const resp = await fetch(cgUrl, { headers: { 'User-Agent': 'WealthMarketIntelWorker/1.1' } });
    if (!resp.ok) throw new Error(`CoinGecko HTTP ${resp.status}`);
    const rows = (await resp.json()) as Array<Record<string, unknown>>;
    const assets: LiveAsset[] = rows.map((r) => ({
      symbol: String(r.symbol || '').toUpperCase(),
      name: String(r.name || r.symbol || ''),
      market: 'crypto',
      price: Number(r.current_price || 0),
      currency: 'USD',
      change_24h_pct: r.price_change_percentage_24h != null ? Number(r.price_change_percentage_24h) : null,
      volume_24h: r.total_volume != null ? Number(r.total_volume) : null,
      high_24h: r.high_24h != null ? Number(r.high_24h) : null,
      low_24h: r.low_24h != null ? Number(r.low_24h) : null,
      stale_after_sec: 120,
      last_known_good: false,
      timestamp: now,
      source: 'coingecko',
    }));
    health.push({
      source: 'coingecko',
      status: 'green',
      last_success_at: now,
      failures_count: 0,
      fallback_used: false,
      error_message: null,
    });
    return { assets, health };
  } catch (err) {
    health.push({
      source: 'coingecko',
      status: 'yellow',
      last_success_at: null,
      failures_count: 1,
      fallback_used: true,
      error_message: String(err).slice(0, 200),
    });
  }

  // Fallback: Binance public ticker for major pairs
  const major = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'TON', 'ADA', 'DOGE', 'AVAX', 'LINK', 'PAXG'];
  try {
    const symbolsParam = encodeURIComponent(JSON.stringify(major.map((s) => `${s}USDT`)));
    const resp = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${symbolsParam}`);
    if (!resp.ok) throw new Error(`Binance HTTP ${resp.status}`);
    const rows = (await resp.json()) as Array<Record<string, string>>;
    const assets: LiveAsset[] = rows.map((t) => ({
      symbol: t.symbol.replace(/USDT$/, ''),
      name: t.symbol.replace(/USDT$/, ''),
      market: 'crypto',
      price: Number(t.lastPrice),
      currency: 'USDT',
      change_24h_pct: Number(t.priceChangePercent),
      volume_24h: Number(t.quoteVolume),
      high_24h: Number(t.highPrice),
      low_24h: Number(t.lowPrice),
      stale_after_sec: 120,
      last_known_good: false,
      timestamp: now,
      source: 'binance_fallback',
    }));
    health.push({
      source: 'binance_fallback',
      status: 'green',
      last_success_at: now,
      failures_count: 0,
      fallback_used: true,
      error_message: null,
    });
    return { assets, health };
  } catch (err) {
    health.push({
      source: 'binance_fallback',
      status: 'red',
      last_success_at: null,
      failures_count: 1,
      fallback_used: true,
      error_message: String(err).slice(0, 200),
    });
    return { assets: [], health };
  }
}

export async function fetchCryptoOhlcv(symbol: string, interval: string, limit: number): Promise<unknown> {
  const safeSym = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const pair = safeSym.endsWith('USDT') ? safeSym : `${safeSym}USDT`;
  const allowedIntervals = new Set(['1h', '4h', '1d', '1w']);
  const safeInterval = allowedIntervals.has(interval) ? interval : '1d';
  const safeLimit = Math.min(Math.max(limit, 10), 500);
  const url = `https://api.binance.com/api/v3/klines?symbol=${pair}&interval=${safeInterval}&limit=${safeLimit}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Binance klines HTTP ${resp.status}`);
  const raw = (await resp.json()) as Array<Array<string | number>>;
  return raw.map((c) => ({
    open_time: Number(c[0]),
    open: Number(c[1]),
    high: Number(c[2]),
    low: Number(c[3]),
    close: Number(c[4]),
    volume: Number(c[5]),
  }));
}
