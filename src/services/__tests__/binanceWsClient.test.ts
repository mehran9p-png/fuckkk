import { describe, expect, it, vi } from 'vitest';
import {
  BinanceLiveClient,
  computeBackoffDelayMs,
  parseBinanceMiniTicker,
  type LiveTick,
  type WebSocketLike,
} from '../binanceWsClient';

class FakeWebSocket implements WebSocketLike {
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  closed = false;

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  triggerOpen() {
    this.readyState = 1;
    this.onopen?.({});
  }
  triggerMessage(data: string) {
    this.onmessage?.({ data });
  }
  close() {
    this.closed = true;
    this.readyState = 3;
    this.onclose?.({});
  }
}

describe('BinanceLiveClient (WS + backoff + heartbeat + polling fallback)', () => {
  it('computes capped exponential backoff delays', () => {
    expect(computeBackoffDelayMs(0, 1000, 30_000, 0)).toBe(1000);
    expect(computeBackoffDelayMs(1, 1000, 30_000, 0)).toBe(2000);
    expect(computeBackoffDelayMs(2, 1000, 30_000, 0)).toBe(4000);
    expect(computeBackoffDelayMs(10, 1000, 30_000, 0)).toBe(30_000);
  });

  it('parses combined @miniTicker JSON payload cleanly', () => {
    const raw = JSON.stringify({ data: { s: 'BTCUSDT', c: '95000.5', o: '90000', q: '1234567', E: 1700000000000 } });
    const tick = parseBinanceMiniTicker(raw);
    expect(tick?.symbol).toBe('BTC');
    expect(tick?.price).toBe(95000.5);
    expect(tick?.change24hPct).toBe(5.56);
    expect(tick?.transport).toBe('ws');
  });

  it('falls back to polling after WS failures and recovers when WS reconnects', async () => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    const received: LiveTick[] = [];
    const statuses: string[] = [];
    const pollFn = vi.fn(async () => [
      { symbol: 'BTC', price: 94000, change24hPct: 1.0, volume24h: 100, timestamp: Date.now(), transport: 'poll' as const },
    ]);

    const client = new BinanceLiveClient({
      symbols: ['BTC'],
      onTick: (t) => received.push(t),
      onStatusChange: (s) => statuses.push(s),
      baseReconnectDelayMs: 500,
      maxReconnectDelayMs: 2000,
      pollIntervalMs: 1000,
      maxWsFailuresBeforeFallback: 1,
      WebSocketCtor: FakeWebSocket,
      pollFn,
    });

    client.start();
    expect(FakeWebSocket.instances).toHaveLength(1);
    FakeWebSocket.instances[0].close(); // 1st failure -> triggers polling fallback + reconnect timer
    await vi.advanceTimersByTimeAsync(10);
    expect(client.getStatus()).toBe('polling_fallback');
    expect(pollFn).toHaveBeenCalledTimes(1);
    expect(received.some((t) => t.transport === 'poll')).toBe(true);

    // Advance past reconnect backoff -> 2nd WS opens -> stops polling & returns to ws_live
    await vi.advanceTimersByTimeAsync(600);
    expect(FakeWebSocket.instances.length).toBeGreaterThanOrEqual(2);
    FakeWebSocket.instances[1].triggerOpen();
    FakeWebSocket.instances[1].triggerMessage(JSON.stringify({ data: { s: 'BTCUSDT', c: '95500', o: '95000' } }));
    expect(client.getStatus()).toBe('ws_live');
    expect(received.some((t) => t.transport === 'ws' && t.price === 95500)).toBe(true);

    client.stop();
    vi.useRealTimers();
  });
});
