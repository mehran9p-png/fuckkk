import { useEffect, useState } from 'react';

export function TypingText({ text, speedMs = 14 }: { text: string; speedMs?: number }) {
  const [shown, setShown] = useState(text);

  useEffect(() => {
    if (!text) {
      setShown('');
      return;
    }
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(text);
      return;
    }
    let idx = 0;
    setShown('');
    const id = window.setInterval(() => {
      idx += 3;
      if (idx >= text.length) {
        setShown(text);
        window.clearInterval(id);
      } else {
        setShown(text.slice(0, idx));
      }
    }, speedMs);
    return () => window.clearInterval(id);
  }, [text, speedMs]);

  return (
    <p className="text-sm leading-7 text-slate-700 dark:text-slate-200">
      {shown}
      {shown.length < text.length && <span className="ms-0.5 inline-block h-4 w-1.5 animate-pulse bg-cyan-400 align-middle" />}
    </p>
  );
}
