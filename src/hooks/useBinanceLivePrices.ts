import { useEffect, useState } from 'react';
import { BinanceLiveClient, type LiveConnectionStatus, type LiveTick } from '@/services/binanceWsClient';

export function useBinanceLivePrices(symbols: string[]) {
  const [ticks, setTicks] = useState<Record<string, LiveTick>>({});
  const [status, setStatus] = useState<LiveConnectionStatus>('connecting');
  const key = symbols.join(',');

  useEffect(() => {
    if (!key) return;
    const client = new BinanceLiveClient({
      symbols: key.split(','),
      onTick: (tick) => setTicks((prev) => ({ ...prev, [tick.symbol]: tick })),
      onStatusChange: setStatus,
    });
    client.start();
    return () => client.stop();
  }, [key]);

  return { ticks, status };
}
