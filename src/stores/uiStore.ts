import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { DisplayCurrency, Locale } from '@/types/schemas';

interface UIState {
  locale: Locale;
  theme: 'dark' | 'light';
  displayCurrency: DisplayCurrency;
  persianDigits: boolean;
  cmdOpen: boolean;
  setLocale: (locale: Locale) => void;
  toggleTheme: () => void;
  togglePersianDigits: () => void;
  setDisplayCurrency: (c: DisplayCurrency) => void;
  setCmdOpen: (open: boolean) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set, get) => ({
      locale: 'fa-IR',
      theme: 'dark',
      displayCurrency: 'IRT',
      persianDigits: true,
      cmdOpen: false,
      setLocale: (locale) => {
        document.documentElement.lang = locale === 'fa-IR' ? 'fa' : 'en';
        document.documentElement.dir = locale === 'fa-IR' ? 'rtl' : 'ltr';
        set({ locale });
      },
      toggleTheme: () => {
        const next = get().theme === 'dark' ? 'light' : 'dark';
        document.documentElement.classList.toggle('dark', next === 'dark');
        set({ theme: next });
      },
      togglePersianDigits: () => set({ persianDigits: !get().persianDigits }),
      setDisplayCurrency: (displayCurrency) => set({ displayCurrency }),
      setCmdOpen: (cmdOpen) => set({ cmdOpen }),
    }),
    {
      name: 'wmi-ui-store',
      partialize: (s) => ({
        locale: s.locale,
        theme: s.theme,
        displayCurrency: s.displayCurrency,
        persianDigits: s.persianDigits,
      }),
    }
  )
);
