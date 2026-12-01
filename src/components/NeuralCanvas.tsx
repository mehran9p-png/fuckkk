import { useEffect, useRef } from 'react';
import { useUIStore } from '@/stores/uiStore';

interface NodePt {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export function NeuralCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const theme = useUIStore((s) => s.theme);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let paused = document.visibilityState === 'hidden';

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    const count = Math.min(48, Math.max(20, Math.floor(window.innerWidth / 34)));
    const nodes: NodePt[] = Array.from({ length: count }, (_, i) => ({
      x: ((i * 197) % canvas.width) || 40,
      y: ((i * 313) % canvas.height) || 40,
      vx: ((i % 2 === 0 ? 1 : -1) * (0.18 + (i % 5) * 0.05)),
      vy: ((i % 3 === 0 ? 1 : -1) * (0.15 + (i % 4) * 0.05)),
    }));

    const drawFrame = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const nodeColor = theme === 'dark' ? 'rgba(34, 211, 238, 0.55)' : 'rgba(14, 116, 144, 0.35)';
      const lineBase = theme === 'dark' ? '168, 85, 247' : '99, 102, 241';

      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        if (!reducedMotion) {
          a.x += a.vx;
          a.y += a.vy;
          if (a.x < 0 || a.x > canvas.width) a.vx *= -1;
          if (a.y < 0 || a.y > canvas.height) a.vy *= -1;
        }
        ctx.beginPath();
        ctx.arc(a.x, a.y, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = nodeColor;
        ctx.fill();

        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          if (dist < 135) {
            const alpha = (1 - dist / 135) * (theme === 'dark' ? 0.24 : 0.16);
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.strokeStyle = `rgba(${lineBase}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
        }
      }
    };

    const loop = () => {
      if (!paused) drawFrame();
      if (!reducedMotion) rafId = window.requestAnimationFrame(loop);
    };

    const onVisibility = () => {
      paused = document.visibilityState === 'hidden';
      if (!paused && !reducedMotion) {
        window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(loop);
      }
    };

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    drawFrame();
    if (!reducedMotion) rafId = window.requestAnimationFrame(loop);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [theme]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 opacity-80"
    />
  );
}
