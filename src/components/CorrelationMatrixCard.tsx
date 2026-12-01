import { useMemo } from 'react';
import { EChartBox } from '@/components/charts/EChartBox';
import { t } from '@/i18n/dictionary';
import { useUIStore } from '@/stores/uiStore';

export function CorrelationMatrixCard({ matrix }: { matrix?: Record<string, Record<string, number>> }) {
  const { locale, theme } = useUIStore();
  const symbols = Object.keys(matrix || {});

  const option = useMemo(() => {
    const data: Array<[number, number, number]> = [];
    symbols.forEach((r, ri) => {
      symbols.forEach((c, ci) => {
        data.push([ci, ri, Number((matrix?.[r]?.[c] ?? 0).toFixed(2))]);
      });
    });
    return {
      tooltip: { position: 'top' },
      grid: { top: 20, bottom: 40, left: 65, right: 20 },
      xAxis: { type: 'category', data: symbols, axisLabel: { color: theme === 'dark' ? '#cbd5e1' : '#334155', fontSize: 10 } },
      yAxis: { type: 'category', data: symbols, axisLabel: { color: theme === 'dark' ? '#cbd5e1' : '#334155', fontSize: 10 } },
      visualMap: {
        min: -1,
        max: 1,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        inRange: { color: ['#ec4899', '#334155', '#22d3ee'] },
        textStyle: { color: theme === 'dark' ? '#94a3b8' : '#475569', fontSize: 10 },
      },
      series: [{ type: 'heatmap', data, label: { show: true, fontSize: 10 } }],
    };
  }, [matrix, symbols, theme]);

  if (symbols.length < 2) return null;

  return (
    <section className="card space-y-2">
      <h3 className="text-sm font-bold">{t(locale).charts.correlationTitle}</h3>
      <EChartBox option={option} height={280} ariaLabel={t(locale).charts.correlationTitle} />
    </section>
  );
}
