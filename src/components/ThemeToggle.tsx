'use client';
import { useEffect, useState } from 'react';
import { ChoiceChips } from './pickers';

type Theme = 'system' | 'light' | 'dark';

/** Display preference only (kept in this browser). */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('system');
  useEffect(() => {
    try {
      setTheme((localStorage.getItem('theme') as Theme) || 'system');
    } catch {
      /* storage unavailable */
    }
  }, []);
  function apply(t: Theme) {
    setTheme(t);
    try {
      localStorage.setItem('theme', t);
    } catch {
      /* storage unavailable */
    }
    const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
  }
  return (
    <ChoiceChips
      name="Appearance"
      options={[['system', 'Device setting'], ['light', 'Light'], ['dark', 'Dark']] as const}
      value={theme}
      onChange={apply}
      columns="grid-cols-3"
    />
  );
}
