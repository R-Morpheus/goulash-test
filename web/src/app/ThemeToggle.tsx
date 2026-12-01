import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import './theme-toggle.css';

type Theme = 'dark' | 'light';
const storageKey = 'goulash.theme';
const darkMedia = '(prefers-color-scheme: dark)';

function savedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(storageKey);
    return value === 'dark' || value === 'light' ? value : null;
  } catch { return null; }
}

function listenToSystemTheme(notify: () => void) {
  const media = window.matchMedia(darkMedia);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}

function systemTheme(): Theme {
  return window.matchMedia(darkMedia).matches ? 'dark' : 'light';
}

export function ThemeToggle() {
  const system = useSyncExternalStore(listenToSystemTheme, systemTheme);
  const [preference, setPreference] = useState(savedTheme);
  const theme = preference ?? system;
  const dark = theme === 'dark';

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (bar) bar.content = getComputedStyle(document.documentElement).getPropertyValue('--page').trim();
  }, [theme]);

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === storageKey || event.key === null) setPreference(savedTheme());
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  function toggle() {
    const next = dark ? 'light' : 'dark';
    setPreference(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Keep the choice in this tab. */ }
  }

  return <button type="button" className="theme-toggle" aria-label="Тёмная тема" aria-pressed={dark}
    title={dark ? 'Включить светлую тему' : 'Включить тёмную тему'} onClick={toggle}>
    {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
  </button>;
}
