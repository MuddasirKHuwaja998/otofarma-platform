import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import i18n from './i18n';
import { api } from './api';

export type ThemeMode = 'light' | 'dark' | 'system';
export type Accent = 'otofarma' | 'blue' | 'teal' | 'violet' | 'rose' | 'amber' | 'graphite';
export type Font = 'inter' | 'manrope' | 'jakarta' | 'geist';
export type Density = 'comfortable' | 'compact';
export type Motion = 'full' | 'reduced';
/** The opening chime ("Carillon"), on unless turned off. */
export type Sound = 'on' | 'off';

export interface Appearance {
  theme: ThemeMode;
  accent: Accent;
  font: Font;
  density: Density;
  motion: Motion;
  sound: Sound;
  locale: 'en' | 'it';
}

export const ACCENTS: { id: Accent; swatch: string }[] = [
  { id: 'otofarma', swatch: 'oklch(0.56 0.158 150)' },
  { id: 'blue', swatch: 'oklch(0.53 0.16 252)' },
  { id: 'teal', swatch: 'oklch(0.55 0.11 192)' },
  { id: 'violet', swatch: 'oklch(0.53 0.17 286)' },
  { id: 'rose', swatch: 'oklch(0.56 0.17 12)' },
  { id: 'amber', swatch: 'oklch(0.66 0.14 62)' },
  { id: 'graphite', swatch: 'oklch(0.4 0.025 262)' },
];

export const FONTS: { id: Font; label: string; family: string }[] = [
  { id: 'inter', label: 'Inter', family: "'Inter Variable'" },
  { id: 'manrope', label: 'Manrope', family: "'Manrope Variable'" },
  { id: 'jakarta', label: 'Plus Jakarta Sans', family: "'Plus Jakarta Sans Variable'" },
  { id: 'geist', label: 'Geist', family: "'Geist Variable'" },
];

const isAccent = (v: unknown): v is Accent => ACCENTS.some((a) => a.id === v);

const KEY = 'oto-appearance';
/** Choices made before signing in (language, theme on the sign-in page): saved to the account at sign-in. */
const PENDING_KEY = 'oto-appearance-pending';

function readPending(): Partial<Appearance> {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) || '{}') as Partial<Appearance>;
  } catch {
    return {};
  }
}

function readStored(): Appearance {
  let p: Partial<Appearance> = {};
  try {
    p = JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    /* ignore */
  }
  return {
    theme: p.theme ?? 'system',
    accent: isAccent(p.accent) ? p.accent : 'otofarma',
    font: p.font ?? 'inter',
    density: p.density ?? 'comfortable',
    motion: p.motion ?? (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full'),
    sound: p.sound === 'off' ? 'off' : 'on',
    locale: (p.locale as 'en' | 'it') ?? (i18n.language === 'it' ? 'it' : 'en'),
  };
}

function apply(a: Appearance) {
  const root = document.documentElement;
  const dark = a.theme === 'dark' || (a.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.setAttribute('data-mode', dark ? 'dark' : 'light');
  root.setAttribute('data-accent', a.accent);
  root.setAttribute('data-font', a.font);
  root.setAttribute('data-density', a.density);
  root.setAttribute('data-motion', a.motion);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0b111c' : '#f6f8fb');
}

interface ThemeCtx {
  appearance: Appearance;
  resolvedMode: 'light' | 'dark';
  update: (patch: Partial<Appearance>, opts?: { persistRemote?: boolean }) => void;
  hydrateFromServer: (prefs: Record<string, unknown>, locale?: string) => void;
}

const Ctx = createContext<ThemeCtx | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [appearance, setAppearance] = useState<Appearance>(readStored);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const fn = () => setSystemDark(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  useEffect(() => {
    apply(appearance);
    try {
      localStorage.setItem(KEY, JSON.stringify(appearance));
    } catch {
      /* ignore */
    }
    if (i18n.language !== appearance.locale) void i18n.changeLanguage(appearance.locale);
  }, [appearance, systemDark]);

  const update = useCallback((patch: Partial<Appearance>, opts: { persistRemote?: boolean } = { persistRemote: true }) => {
    setAppearance((prev) => ({ ...prev, ...patch }));
    if (opts.persistRemote === false) {
      try {
        localStorage.setItem(PENDING_KEY, JSON.stringify({ ...readPending(), ...patch }));
      } catch {
        /* ignore */
      }
    } else {
      // Saved to the account so appearance follows the person across devices; failures are harmless.
      void api('/api/me/preferences', { method: 'PATCH', body: patch as Record<string, unknown> }).catch(() => undefined);
    }
  }, []);

  const hydrateFromServer = useCallback((prefs: Record<string, unknown>, locale?: string) => {
    const pending = readPending();
    const next: Partial<Appearance> = {};
    if (prefs.theme) next.theme = prefs.theme as ThemeMode;
    if (isAccent(prefs.accent)) next.accent = prefs.accent;
    if (prefs.font) next.font = prefs.font as Font;
    if (prefs.density) next.density = prefs.density as Density;
    if (prefs.motion) next.motion = prefs.motion as Motion;
    if (prefs.sound === 'on' || prefs.sound === 'off') next.sound = prefs.sound;
    if (locale === 'it' || locale === 'en') next.locale = locale;
    // What the person chose on the sign-in page wins, and becomes their account setting.
    Object.assign(next, pending);
    if (Object.keys(pending).length) {
      void api('/api/me/preferences', { method: 'PATCH', body: pending as Record<string, unknown> })
        .then(() => localStorage.removeItem(PENDING_KEY))
        .catch(() => undefined);
    }
    if (Object.keys(next).length) setAppearance((prev) => ({ ...prev, ...next }));
  }, []);

  const value = useMemo<ThemeCtx>(
    () => ({
      appearance,
      resolvedMode: appearance.theme === 'system' ? (systemDark ? 'dark' : 'light') : appearance.theme,
      update,
      hydrateFromServer,
    }),
    [appearance, systemDark, update, hydrateFromServer],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme outside ThemeProvider');
  return v;
}
