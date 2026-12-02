import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

/** The Otofarma cross, drawn from the logo's geometry (51 × 51 units, arms 19, centre gaps 3). */
export function BrandMark({ size = 32, className, tone = 'brand' }: { size?: number; className?: string; tone?: 'brand' | 'white' }) {
  return (
    <svg width={size} height={size} viewBox="-2 -2 55 55" className={cn('shrink-0', className)} role="img" aria-label="Otofarma">
      <path
        style={{ fill: tone === 'white' ? '#fff' : 'var(--brand-green)' }}
        d="M16 0h8v24H0v-8h16zM27 0h8v16h16v8H27zM0 27h24v24h-8V35H0zM27 27h24v8H35v16h-8z"
      />
    </svg>
  );
}

const LOGO = { light: '/brand/otofarma-logo.png', dark: '/brand/otofarma-logo-dark.png', white: '/brand/otofarma-logo-white.png' };

/**
 * The Otofarma S.p.A. logo. It follows the theme (a brighter version reads better on dark
 * surfaces); `tone="white"` is for coloured panels such as the sign-in artwork.
 */
export function BrandLogo({ className, compact, tone = 'auto' }: { className?: string; compact?: boolean; tone?: 'auto' | 'white' }) {
  const { resolvedMode } = useTheme();
  if (compact) return <BrandMark size={28} tone={tone === 'white' ? 'white' : 'brand'} className={className} />;
  const src = tone === 'white' ? LOGO.white : resolvedMode === 'dark' ? LOGO.dark : LOGO.light;
  return <img src={src} alt="Otofarma S.p.A. — soluzioni per l'udito" width={362} height={67} className={cn('h-8 w-auto max-w-full shrink-0 select-none self-start object-contain object-left', className)} draggable={false} />;
}
