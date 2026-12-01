import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface WatchlistItem {
  symbol: string;
  market: 'crypto' | 'fx' | 'gold' | 'iran_stock' | 'iran_fund';
  pinned?: boolean;
}

export interface AlertRule {
  id: string;
  symbol: string;
  metric: 'price' | 'rsi_14' | 'change_24h_pct' | 'signal_flip';
  operator: 'gt' | 'lt' | 'gte' | 'lte' | 'eq';
  threshold: number | string;
  channels: Array<'browser' | 'telegram' | 'fcm'>;
  enabled: boolean;
}

interface AlertsState {
  watchlist: WatchlistItem[];
  alerts: AlertRule[];
  toggleWatchlist: (item: WatchlistItem) => void;
  addAlert: (rule: Omit<AlertRule, 'id'>) => void;
  toggleAlert: (id: string) => void;
  removeAlert: (id: string) => void;
}

export const useAlertsStore = create<AlertsState>()(
  persist(
    (set, get) => ({
      watchlist: [
        { symbol: 'BTC', market: 'crypto', pinned: true },
        { symbol: 'USD_FREE', market: 'fx', pinned: true },
        { symbol: 'GOLD_18K', market: 'gold', pinned: true },
      ],
      alerts: [],
      toggleWatchlist: (item) => {
        const exists = get().watchlist.some((w) => w.symbol === item.symbol);
        set({
          watchlist: exists
            ? get().watchlist.filter((w) => w.symbol !== item.symbol)
            : [...get().watchlist, item],
        });
      },
      addAlert: (rule) =>
        set({ alerts: [...get().alerts, { ...rule, id: `al_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` }] }),
      toggleAlert: (id) =>
        set({ alerts: get().alerts.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)) }),
      removeAlert: (id) => set({ alerts: get().alerts.filter((a) => a.id !== id) }),
    }),
    { name: 'wmi-alerts-store' }
  )
);
