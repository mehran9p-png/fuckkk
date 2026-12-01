import type {
  AnalysisSignalBatch,
  BacktestTrackRecord,
  DailyAIAnalysis,
  MarketSnapshot,
  NewsAndCalendar,
} from '@/types/schemas';

export const WORKER_BASE_URL: string = (import.meta.env.VITE_WORKER_URL || '').replace(/\/+$/, '');
const STATIC_BASE = './data';

async function fetchJson<T>(url: string, timeoutMs = 8000): Promise<T> {
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: ctrl.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
    return (await resp.json()) as T;
  } finally {
    clearTimeout(id);
  }
}

export async function loadMarketSnapshot(): Promise<{ data: MarketSnapshot; origin: 'live_worker' | 'static_snapshot' }> {
  if (WORKER_BASE_URL) {
    try {
      const live = await fetchJson<MarketSnapshot>(`${WORKER_BASE_URL}/api/prices/live`, 6000);
      if (live.assets && live.assets.length > 0) {
        return { data: live, origin: 'live_worker' };
      }
    } catch {
      // Graceful fallback to static GitHub Pages snapshot
    }
  }
  const snap = await fetchJson<MarketSnapshot>(`${STATIC_BASE}/prices/latest.json`);
  return { data: snap, origin: 'static_snapshot' };
}

export const loadAnalysis = (scope: 'crypto' | 'iran') =>
  fetchJson<AnalysisSignalBatch>(`${STATIC_BASE}/analysis/${scope}.json`);

export const loadBacktests = () => fetchJson<BacktestTrackRecord>(`${STATIC_BASE}/backtests/latest.json`);

export const loadAIBrief = (scope: 'crypto' | 'iran') =>
  fetchJson<DailyAIAnalysis>(`${STATIC_BASE}/ai/${scope}.json`);

export const loadNewsCalendar = () => fetchJson<NewsAndCalendar>(`${STATIC_BASE}/news/latest.json`);
