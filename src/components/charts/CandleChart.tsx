import { useEffect, useRef } from 'react';
import { createChart, ColorType, type UTCTimestamp } from 'lightweight-charts';
import { useUIStore } from '@/stores/uiStore';

export interface CandlePoint {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

function calcEMA(data: CandlePoint[], period: number) {
  const k = 2 / (period + 1);
  let prev = data[0]?.close ?? 0;
  return data.map((d, i) => {
    const val = i === 0 ? d.close : d.close * k + prev * (1 - k);
    prev = val;
    return { time: d.time as UTCTimestamp, value: Number(val.toFixed(4)) };
  });
}

function calcBollinger(data: CandlePoint[], period = 20, mult = 2) {
  const upper: Array<{ time: UTCTimestamp; value: number }> = [];
  const lower: Array<{ time: UTCTimestamp; value: number }> = [];
  for (let i = period - 1; i < data.length; i++) {
    const slice = data.slice(i - period + 1, i + 1).map((d) => d.close);
    const mean = slice.reduce((a, b) => a + b, 0) / period;
    const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / period;
    const std = Math.sqrt(variance);
    upper.push({ time: data[i].time as UTCTimestamp, value: Number((mean + mult * std).toFixed(4)) });
    lower.push({ time: data[i].time as UTCTimestamp, value: Number((mean - mult * std).toFixed(4)) });
  }
  return { upper, lower };
}

export function CandleChart({ candles, title }: { candles: CandlePoint[]; title: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const theme = useUIStore((s) => s.theme);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;

    const isDark = theme === 'dark';
    const chart = createChart(el, {
      height: 300,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: isDark ? '#cbd5e1' : '#334155',
      },
      grid: {
        vertLines: { color: isDark ? 'rgba(34,211,238,0.08)' : 'rgba(15,23,42,0.06)' },
        horzLines: { color: isDark ? 'rgba(168,85,247,0.08)' : 'rgba(15,23,42,0.06)' },
      },
      rightPriceScale: { borderColor: isDark ? 'rgba(148,163,184,0.2)' : 'rgba(15,23,42,0.15)' },
      timeScale: { borderColor: isDark ? 'rgba(148,163,184,0.2)' : 'rgba(15,23,42,0.15)' },
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: '#22d3ee',
      downColor: '#ec4899',
      borderVisible: false,
      wickUpColor: '#22d3ee',
      wickDownColor: '#ec4899',
    });
    candleSeries.setData(candles.map((c) => ({ ...c, time: c.time as UTCTimestamp })));

    const volSeries = chart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volSeries.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    volSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume ?? 0,
        color: c.close >= c.open ? 'rgba(34,211,238,0.25)' : 'rgba(236,72,153,0.25)',
      }))
    );

    const ema20 = chart.addLineSeries({ color: '#a855f7', lineWidth: 1.5 });
    ema20.setData(calcEMA(candles, 20));

    const bb = calcBollinger(candles, 20, 2);
    if (bb.upper.length > 0) {
      const bbUp = chart.addLineSeries({ color: 'rgba(34,211,238,0.45)', lineWidth: 1, lineStyle: 2 });
      const bbLo = chart.addLineSeries({ color: 'rgba(34,211,238,0.45)', lineWidth: 1, lineStyle: 2 });
      bbUp.setData(bb.upper);
      bbLo.setData(bb.lower);
    }

    chart.timeScale().fitContent();
    const ro = new ResizeObserver(() => chart.applyOptions({ width: el.clientWidth }));
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
    };
  }, [candles, theme]);

  return (
    <section className="card space-y-2">
      <div className="text-xs font-bold">{title}</div>
      <div ref={containerRef} className="w-full" />
    </section>
  );
}
