import { useMemo } from 'react';
import { EChartBox } from './EChartBox';
import { useUIStore } from '@/stores/uiStore';

export function CompositeGauge({ score, label }: { score: number; label: string }) {
  const theme = useUIStore((s) => s.theme);
  const option = useMemo(
    () => ({
      series: [
        {
          type: 'gauge',
          startAngle: 200,
          endAngle: -20,
          min: 0,
          max: 100,
          progress: { show: true, width: 12, roundCap: true, itemStyle: { color: '#22d3ee' } },
          axisLine: { lineStyle: { width: 12, color: [[1, theme === 'dark' ? '#1e293b' : '#e2e8f0']] } },
          pointer: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          title: { offsetCenter: [0, '30%'], fontSize: 11, color: theme === 'dark' ? '#94a3b8' : '#475569' },
          detail: {
            valueAnimation: true,
            offsetCenter: [0, '-5%'],
            fontSize: 22,
            fontFamily: 'Orbitron, monospace',
            color: theme === 'dark' ? '#e2e8f0' : '#0f172a',
            formatter: '{value}',
          },
          data: [{ value: Math.round(score), name: label }],
        },
      ],
    }),
    [score, label, theme]
  );

  return <EChartBox option={option} height={170} ariaLabel={`${label}: ${score}`} />;
}
