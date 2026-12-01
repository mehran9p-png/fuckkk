import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PWAInstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (!deferred || dismissed) return null;

  const install = async () => {
    await deferred.prompt();
    const res = await deferred.userChoice;
    if (res.outcome === 'accepted') setDeferred(null);
  };

  return (
    <div className="fixed bottom-16 inset-x-4 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-slate-900 px-4 py-3 text-xs text-white shadow-xl lg:bottom-6">
      <span>نصب اپلیکیشن روی گوشی یا دسکتاپ (PWA)</span>
      <div className="flex items-center gap-2">
        <button type="button" onClick={install} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-semibold">
          <Download className="h-3.5 w-3.5" /> نصب
        </button>
        <button type="button" onClick={() => setDismissed(true)} className="text-slate-400 hover:text-white">
          بستن
        </button>
      </div>
    </div>
  );
}
