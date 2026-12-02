import { Globe, Moon, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BrandLogo } from '@/components/layout/brand';
import { Button } from '@/components/ui/button';
import { useTheme } from '@/lib/theme';

export function AuthLayout({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  const { t } = useTranslation();
  const { appearance, resolvedMode, update } = useTheme();
  return (
    <div className="grid min-h-full lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-[oklch(0.17_0.03_var(--accent-h))] text-white lg:block">
        <div className="pointer-events-none absolute -left-1/4 -top-1/4 size-[120%] animate-aurora rounded-full opacity-70 blur-3xl" style={{ background: 'radial-gradient(closest-side, oklch(0.55 0.2 var(--accent-h) / 0.75), transparent 70%)' }} />
        <div className="pointer-events-none absolute -bottom-1/3 right-[-20%] size-[90%] animate-aurora rounded-full opacity-60 blur-3xl [animation-delay:-6s]" style={{ background: 'radial-gradient(closest-side, oklch(0.6 0.13 calc(var(--accent-h) + 80) / 0.55), transparent 70%)' }} />
        <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.07]" aria-hidden>
          <defs>
            <pattern id="grid" width="36" height="36" patternUnits="userSpaceOnUse">
              <path d="M36 0H0V36" fill="none" stroke="white" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid)" />
        </svg>
        <div className="relative flex h-full flex-col justify-between p-12">
          <div>
            <BrandLogo tone="white" className="h-10" />
          </div>
          {aside ?? (
            <div className="max-w-md">
              <p className="mb-4 text-xs font-semibold uppercase tracking-[0.22em] text-white/60">{t('auth.asideEyebrow')}</p>
              <h2 className="text-[34px] font-semibold leading-[1.12] tracking-[-0.025em]">{t('auth.asideTitle')}</h2>
              <ul className="mt-8 grid gap-3 text-[15px] text-white/80">
                {(['one', 'two', 'three'] as const).map((k) => (
                  <li key={k} className="flex items-start gap-3">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-white/70" />
                    {t(`auth.asidePoint.${k}`)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-white/50">© {new Date().getFullYear()} Otofarma S.p.A.</p>
        </div>
      </div>
      <div className="relative flex flex-col">
        <div className="flex items-center justify-between p-5">
          <div className="lg:invisible">
            <BrandLogo className="h-7" />
          </div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => update({ locale: appearance.locale === 'it' ? 'en' : 'it' }, { persistRemote: false })} aria-label={t('appearance.language')}>
              <Globe />
              {appearance.locale === 'it' ? 'Italiano' : 'English'}
            </Button>
            <Button variant="ghost" size="icon" onClick={() => update({ theme: resolvedMode === 'dark' ? 'light' : 'dark' }, { persistRemote: false })} aria-label={t('appearance.switchTheme')}>
              {resolvedMode === 'dark' ? <Sun /> : <Moon />}
            </Button>
          </div>
        </div>
        <div className="flex flex-1 items-center justify-center px-6 pb-16">
          <div className="w-full max-w-[420px] animate-fade-in">{children}</div>
        </div>
      </div>
    </div>
  );
}
