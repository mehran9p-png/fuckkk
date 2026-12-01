import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Moon, Languages } from 'lucide-react';
import { t } from '@/i18n/dictionary';
import { useUIStore } from '@/stores/uiStore';

export function CommandPalette() {
  const { cmdOpen, setCmdOpen, locale, setLocale, toggleTheme, setDisplayCurrency } = useUIStore();
  const [query, setQuery] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen(!cmdOpen);
      } else if (e.key === 'Escape' && cmdOpen) {
        setCmdOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cmdOpen, setCmdOpen]);

  if (!cmdOpen) return null;

  const labels = t(locale);
  const actions = [
    { id: 'home', label: labels.nav.home, run: () => navigate('/') },
    { id: 'crypto', label: labels.nav.crypto, run: () => navigate('/crypto') },
    { id: 'iran', label: labels.nav.iran, run: () => navigate('/iran') },
    { id: 'wealth', label: labels.nav.wealth, run: () => navigate('/wealth') },
    { id: 'advisor', label: labels.nav.advisor, run: () => navigate('/advisor') },
    { id: 'track', label: labels.nav.trackRecord, run: () => navigate('/track-record') },
    { id: 'alerts', label: labels.nav.alerts, run: () => navigate('/alerts') },
    { id: 'theme', label: labels.themeToggle, icon: Moon, run: toggleTheme },
    {
      id: 'lang',
      label: locale === 'fa-IR' ? 'Switch to English (LTR)' : 'تغییر زبان به فارسی (RTL)',
      icon: Languages,
      run: () => setLocale(locale === 'fa-IR' ? 'en-US' : 'fa-IR'),
    },
    { id: 'irt', label: 'Currency: IRT (تومان)', run: () => setDisplayCurrency('IRT') },
    { id: 'usd', label: 'Currency: USD ($)', run: () => setDisplayCurrency('USD') },
  ];

  const filtered = actions.filter((a) => a.label.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 p-4 pt-20 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={() => setCmdOpen(false)}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={labels.searchPlaceholder}
            className="w-full bg-transparent text-sm outline-none"
          />
          <kbd className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500 dark:bg-slate-800">ESC</kbd>
        </div>
        <ul className="max-h-72 overflow-y-auto p-2">
          {filtered.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => {
                  item.run();
                  setCmdOpen(false);
                  setQuery('');
                }}
                className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-start text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <span>{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
