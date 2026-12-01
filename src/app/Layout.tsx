import { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Activity, Bell, Bot, Command, Coins, Home, Landmark, Moon, ShieldCheck, Sun, Wallet } from 'lucide-react';
import { CommandPalette } from '@/components/CommandPalette';
import { DisclaimerBanner } from '@/components/DisclaimerBanner';
import { NeuralCanvas } from '@/components/NeuralCanvas';
import { PWAInstallPrompt } from '@/components/PWAInstallPrompt';
import { SourceHealthBadge } from '@/components/SourceHealthBadge';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { t } from '@/i18n/dictionary';
import { loadMarketSnapshot } from '@/services/dataClient';
import { useUIStore } from '@/stores/uiStore';
import type { MarketSnapshot } from '@/types/schemas';

export function Layout() {
  useKeyboardShortcuts();
  const { locale, setLocale, theme, toggleTheme, persianDigits, togglePersianDigits, displayCurrency, setDisplayCurrency, setCmdOpen } = useUIStore();
  const [snapshot, setSnapshot] = useState<MarketSnapshot | null>(null);
  const [origin, setOrigin] = useState<'live_worker' | 'static_snapshot'>('static_snapshot');

  useEffect(() => {
    loadMarketSnapshot()
      .then((res) => {
        setSnapshot(res.data);
        setOrigin(res.origin);
      })
      .catch(() => {});
  }, []);

  const labels = t(locale);
  const navItems = [
    { to: '/', label: labels.nav.home, icon: Home },
    { to: '/crypto', label: labels.nav.crypto, icon: Coins },
    { to: '/iran', label: labels.nav.iran, icon: Landmark },
    { to: '/wealth', label: labels.nav.wealth, icon: Wallet },
    { to: '/advisor', label: labels.nav.advisor, icon: Bot },
    { to: '/track-record', label: labels.nav.trackRecord, icon: ShieldCheck },
    { to: '/alerts', label: labels.nav.alerts, icon: Bell },
  ];

  return (
    <div className="cyber-bg-gradient min-h-screen flex flex-col">
      <NeuralCanvas />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:z-50 focus:rounded-lg focus:bg-cyan-600 focus:px-3 focus:py-2 focus:text-white"
      >
        {labels.skipToContent}
      </a>
      <DisclaimerBanner />

      <div className="flex flex-1">
        <aside className="hidden w-64 shrink-0 border-e border-cyan-500/20 bg-white/60 p-4 backdrop-blur-xl dark:bg-slate-950/70 lg:flex lg:flex-col">
          <div className="mb-6 flex items-center gap-2 font-bold">
            <Activity className="h-5 w-5 text-cyan-400" />
            <span className="neon-title text-sm">{labels.appTitle}</span>
          </div>
          <nav className="flex flex-1 flex-col gap-1" aria-label="Main navigation">
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-gradient-to-r from-cyan-500/20 to-violet-500/20 text-cyan-700 border border-cyan-400/30 dark:text-cyan-300'
                      : 'text-slate-600 hover:bg-cyan-500/10 dark:text-slate-300'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </aside>

        <div className="flex flex-1 flex-col min-w-0">
          <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-cyan-500/20 bg-white/75 px-4 py-3 backdrop-blur-xl dark:bg-slate-950/80">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex items-center gap-2 rounded-xl border border-cyan-500/25 bg-white/60 px-3 py-1.5 text-xs text-slate-600 hover:border-cyan-400 dark:bg-slate-900/70 dark:text-slate-300"
            >
              <Command className="h-3.5 w-3.5 text-cyan-400" />
              <span className="hidden sm:inline">{labels.searchPlaceholder}</span>
              <kbd className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-800">Ctrl+K</kbd>
            </button>

            <div className="flex items-center gap-2">
              {snapshot && (
                <SourceHealthBadge
                  health={snapshot.source_health}
                  lastKnownGood={snapshot.last_known_good}
                  origin={origin}
                />
              )}
              {locale === 'fa-IR' && (
                <button
                  type="button"
                  onClick={togglePersianDigits}
                  title={labels.digitsToggle}
                  className="rounded-lg border border-cyan-500/25 px-2 py-1 text-xs font-mono"
                >
                  {persianDigits ? '۱۲۳' : '123'}
                </button>
              )}
              <select
                aria-label="Display currency"
                value={displayCurrency}
                onChange={(e) => setDisplayCurrency(e.target.value as 'IRT' | 'IRR' | 'USD')}
                className="rounded-lg border border-cyan-500/25 bg-transparent px-2 py-1 text-xs font-mono"
              >
                <option value="IRT">IRT</option>
                <option value="IRR">IRR</option>
                <option value="USD">USD</option>
              </select>
              <button
                type="button"
                onClick={() => setLocale(locale === 'fa-IR' ? 'en-US' : 'fa-IR')}
                className="rounded-lg border border-cyan-500/25 px-2.5 py-1 text-xs font-semibold"
              >
                {labels.langToggle}
              </button>
              <button
                type="button"
                aria-label={labels.themeToggle}
                onClick={toggleTheme}
                className="rounded-lg border border-cyan-500/25 p-1.5"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4 text-cyan-300" /> : <Moon className="h-4 w-4 text-violet-600" />}
              </button>
            </div>
          </header>

          <main id="main-content" className="flex-1 p-4 pb-24 lg:p-6 lg:pb-8">
            <Outlet context={{ snapshot, origin }} />
          </main>
        </div>
      </div>

      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t border-cyan-500/20 bg-white/90 py-2 backdrop-blur-xl dark:bg-slate-950/90 lg:hidden"
      >
        {navItems.slice(0, 5).map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 text-[10px] ${
                isActive ? 'text-cyan-600 dark:text-cyan-300 font-semibold' : 'text-slate-500'
              }`
            }
          >
            <Icon className="h-5 w-5" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <PWAInstallPrompt />
      <CommandPalette />
    </div>
  );
}
