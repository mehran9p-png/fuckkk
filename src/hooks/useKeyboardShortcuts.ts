import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useUIStore } from '@/stores/uiStore';

export function useKeyboardShortcuts() {
  const navigate = useNavigate();
  const { toggleTheme, locale, setLocale } = useUIStore();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey) return;
      const routes: Record<string, string> = {
        '1': '/',
        '2': '/crypto',
        '3': '/iran',
        '4': '/wealth',
        '5': '/advisor',
        '6': '/track-record',
      };
      if (routes[e.key]) {
        e.preventDefault();
        navigate(routes[e.key]);
      } else if (e.key.toLowerCase() === 't') {
        e.preventDefault();
        toggleTheme();
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setLocale(locale === 'fa-IR' ? 'en-US' : 'fa-IR');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, toggleTheme, locale, setLocale]);
}
