import { loadMarketSnapshot } from './dataClient';

export type LiveConnectionStatus = 'connecting' | 'ws_live' | 'reconnecting' | 'polling_fallback' | 'closed';

export interface LiveTick {
  symbol: string;
  price: number;
  change24hPct: number | null;
  volume24h: number | null;
  timestamp: number;
  transport: 'ws' | 'poll';
}

export interface WebSocketLike {
  readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  close(code?: number, reason?: string): void;
}

export interface BinanceWsOptions {
  symbols: string[];
  onTick: (tick: LiveTick) => void;
  onStatusChange?: (status: LiveConnectionStatus) => void;
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  heartbeatCheckMs?: number;
  staleStreamTimeoutMs?: number;
  pollIntervalMs?: number;
  maxWsFailuresBeforeFallback?: number;
  WebSocketCtor?: new (url: string) => WebSocketLike;
  pollFn?: (symbols: string[]) => Promise<LiveTick[]>;
}

export function computeBackoffDelayMs(attempt: number, baseMs = 1000, maxMs = 30_000, jitterRatio = 0): number {
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt)));
  return Math.round(exp + Math.min(300, exp * 0.1) * jitterRatio);
}

export function parseBinanceMiniTicker(raw: string): LiveTick | null {
  try {
    const parsed = JSON.parse(raw) as {
      data?: { s?: string; c?: string; o?: string; q?: string; E?: number };
      s?: string;
      c?: string;
      o?: string;
      q?: string;
      E?: number;
    };
    const d = parsed.data || parsed;
    if (!d.s || !d.c) return null;
    const price = Number(d.c);
    const open = Number(d.o || 0);
    if (!Number.isFinite(price) || price <= 0) return null;
    const change24hPct = open > 0 ? Number((((price - open) / open) * 100).toFixed(2)) : null;
    return {
      symbol: d.s.toUpperCase().replace(/USDT$/, ''),
      price,
      change24hPct,
      volume24h: d.q ? Number(d.q) : null,
      timestamp: d.E || Date.now(),
      transport: 'ws',
    };
  } catch {
    return null;
  }
}

async function defaultPollFn(symbols: string[]): Promise<LiveTick[]> {
  const wanted = new Set(symbols.map((s) => s.toUpperCase()));
  const { data } = await loadMarketSnapshot();
  const now = Date.now();
  return data.assets
    .filter((a) => a.market === 'crypto' && wanted.has(a.symbol.toUpperCase()))
    .map((a) => ({
      symbol: a.symbol.toUpperCase(),
      price: a.price,
      change24hPct: a.change_24h_pct,
      volume24h: a.volume_24h ?? null,
      timestamp: now,
      transport: 'poll' as const,
    }));
}

export class BinanceLiveClient {
  private readonly symbols: string[];
  private readonly onTick: (tick: LiveTick) => void;
  private readonly onStatusChange?: (status: LiveConnectionStatus) => void;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly heartbeatCheckMs: number;
  private readonly staleTimeoutMs: number;
  private readonly pollIntervalMs: number;
  private readonly maxFailuresBeforeFallback: number;
  private readonly WsCtor: (new (url: string) => WebSocketLike) | undefined;
  private readonly pollFn: (symbols: string[]) => Promise<LiveTick[]>;

  private ws: WebSocketLike | null = null;
  private status: LiveConnectionStatus = 'closed';
  private closedManually = false;
  private reconnectAttempt = 0;
  private consecutiveFailures = 0;
  private lastMessageAt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  constructor(opts: BinanceWsOptions) {
    this.symbols = Array.from(new Set(opts.symbols.map((s) => s.toUpperCase().replace(/USDT$/, '')))).slice(0, 50);
    this.onTick = opts.onTick;
    this.onStatusChange = opts.onStatusChange;
    this.baseDelayMs = opts.baseReconnectDelayMs ?? 1000;
    this.maxDelayMs = opts.maxReconnectDelayMs ?? 30_000;
    this.heartbeatCheckMs = opts.heartbeatCheckMs ?? 15_000;
    this.staleTimeoutMs = opts.staleStreamTimeoutMs ?? 30_000;
    this.pollIntervalMs = opts.pollIntervalMs ?? 15_000;
    this.maxFailuresBeforeFallback = opts.maxWsFailuresBeforeFallback ?? 2;
    this.WsCtor = opts.WebSocketCtor ?? (typeof WebSocket !== 'undefined' ? (WebSocket as unknown as new (url: string) => WebSocketLike) : undefined);
    this.pollFn = opts.pollFn ?? defaultPollFn;
  }

  private setStatus(next: LiveConnectionStatus) {
    if (this.status !== next) {
      this.status = next;
      this.onStatusChange?.(next);
    }
  }

  public getStatus(): LiveConnectionStatus {
    return this.status;
  }

  public start(): void {
    this.closedManually = false;
    if (this.symbols.length === 0) return;
    if (!this.WsCtor) {
      this.startPollingFallback();
      return;
    }
    this.connectWs();
    this.startHeartbeatWatchdog();
  }

  public stop(): void {
    this.closedManually = true;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client stopped');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.setStatus('closed');
  }

  private clearTimers() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.stopPollingFallback();
  }

  private buildStreamUrl(): string {
    const streams = this.symbols.map((s) => `${s.toLowerCase()}usdt@miniTicker`).join('/');
    return `wss://stream.binance.com:9443/stream?streams=${streams}`;
  }

  private connectWs(): void {
    if (this.closedManually || !this.WsCtor) return;
    this.setStatus(this.reconnectAttempt === 0 ? 'connecting' : 'reconnecting');

    try {
      const ws = new this.WsCtor(this.buildStreamUrl());
      this.ws = ws;

      ws.onopen = () => {
        this.lastMessageAt = Date.now();
        this.reconnectAttempt = 0;
        this.consecutiveFailures = 0;
        this.stopPollingFallback();
        this.setStatus('ws_live');
      };

      ws.onmessage = (ev) => {
        this.lastMessageAt = Date.now();
        const tick = parseBinanceMiniTicker(ev.data);
        if (tick) {
          this.stopPollingFallback();
          this.setStatus('ws_live');
          this.onTick(tick);
        }
      };

      ws.onerror = () => {
        // onclose will handle reconnect & fallback
      };

      ws.onclose = () => {
        this.ws = null;
        if (this.closedManually) return;
        this.consecutiveFailures += 1;
        if (this.consecutiveFailures >= this.maxFailuresBeforeFallback) {
          this.startPollingFallback();
        }
        this.scheduleReconnect();
      };
    } catch {
      this.consecutiveFailures += 1;
      this.startPollingFallback();
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.closedManually || this.reconnectTimer) return;
    const delay = computeBackoffDelayMs(this.reconnectAttempt, this.baseDelayMs, this.maxDelayMs, Math.random());
    this.reconnectAttempt += 1;
    if (this.status !== 'polling_fallback') this.setStatus('reconnecting');
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectWs();
    }, delay);
  }

  private startHeartbeatWatchdog(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      if (this.closedManually) return;
      if (this.ws && this.lastMessageAt > 0 && Date.now() - this.lastMessageAt > this.staleTimeoutMs) {
        // Zombie socket detected: force close -> triggers reconnect + polling fallback
        const staleWs = this.ws;
        this.ws = null;
        this.startPollingFallback();
        try {
          staleWs.close(4000, 'Heartbeat stale timeout');
        } catch {
          this.scheduleReconnect();
        }
      }
    }, this.heartbeatCheckMs);
  }

  private startPollingFallback(): void {
    if (this.pollTimer || this.closedManually) return;
    this.setStatus('polling_fallback');
    const runPoll = async () => {
      if (this.closedManually) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const ticks = await this.pollFn(this.symbols);
        for (const t of ticks) this.onTick(t);
      } catch {
        // Keep retrying on next interval
      }
    };
    void runPoll();
    this.pollTimer = setInterval(() => void runPoll(), this.pollIntervalMs);
  }

  private stopPollingFallback(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
