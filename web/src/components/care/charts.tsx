import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { intlLocale, money } from '@/lib/format';
import { cn } from '@/lib/utils';

/**
 * Month-by-month bars, this year against the year before: the sales register (module 04) and the commissions
 * (module 06) draw the same chart. This year in Otofarma green, last year in blue: fixed hues, checked for
 * colour-blind separation on both themes, independent of the accent the user picked.
 */
export const THIS_YEAR = 'fill-[#00833c] dark:fill-[#36ac62]';
export const LAST_YEAR = 'fill-[#257de0] dark:fill-[#338ced]';
export const THIS_YEAR_BG = 'bg-[#00833c] dark:bg-[#36ac62]';
export const LAST_YEAR_BG = 'bg-[#257de0] dark:bg-[#338ced]';

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** A round step for the value axis: 1, 2 or 5 × 10^n. */
export function niceStep(max: number, ticks = 4) {
  if (max <= 0) return 1;
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

/** A bar with 4px rounded top corners standing on the baseline. */
export function barPath(x: number, y: number, w: number, h: number) {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export const monthName = (m: number, style: 'short' | 'long') => new Intl.DateTimeFormat(intlLocale(), { month: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, m - 1, 15)));

/** "+12%" / "−4%" from one total to another. */
export function pct(now: number, before: number) {
  const v = ((now - before) / before) * 100;
  return `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString(intlLocale(), { maximumFractionDigits: 0 })}%`;
}

/**
 * The plot: 12 months of amounts in cents, optionally with last year's beside them. Hovering (or tapping) a month
 * shows `tooltip(i)`; the whole month is the hit target, larger than the bars.
 */
export function YearBars({ year, current, previous, ariaLabel, tooltip, emptyText, height = 230 }: { year: number; current: number[]; previous: number[] | null; ariaLabel: string; tooltip: (i: number) => ReactNode; emptyText?: string; height?: number }) {
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const hasPrev = !!previous && previous.some((v) => v !== 0);
  const values = [...current, ...(hasPrev ? previous! : [])];
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const step = niceStep(max - min);
  const top = Math.ceil(max / step) * step;
  const bottom = Math.floor(min / step) * step;
  const H = height;
  const pad = { l: 56, r: 8, t: 12, b: 26 };
  const plotW = Math.max(0, width - pad.l - pad.r);
  const plotH = H - pad.t - pad.b;
  const group = plotW / 12;
  const barW = Math.max(4, Math.min(20, (group - 10) / (hasPrev ? 2 : 1)));
  const y = (v: number) => pad.t + ((top - v) / (top - bottom || 1)) * plotH;
  const ticks = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, i) => bottom + i * step);
  // Negative months (deductions larger than earnings) hang below the zero line.
  const bar = (x: number, v: number) => (v >= 0 ? barPath(x, y(v), barW, y(0) - y(v)) : `M${x},${y(0)}H${x + barW}V${y(v)}H${x}Z`);
  const empty = current.every((v) => v === 0) && !hasPrev;

  return (
    <div ref={wrap} className="relative" onMouseLeave={() => setHover(null)}>
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label={ariaLabel} className="block select-none">
          {ticks.map((v) => (
            <g key={v}>
              <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'stroke-[var(--line-strong,var(--line))]' : 'stroke-[var(--line)]'} strokeDasharray={v === 0 ? undefined : '2 4'} />
              <text x={pad.l - 8} y={y(v)} dy="0.32em" textAnchor="end" className="fill-[var(--subtle)] text-[11px] tabular-nums">
                {money(v, { compact: true })}
              </text>
            </g>
          ))}
          {current.map((v, i) => {
            const gx = pad.l + i * group;
            const bars = hasPrev ? 2 : 1;
            const inner = bars * barW + (bars - 1) * 2;
            const x0 = gx + (group - inner) / 2;
            return (
              <g key={i}>
                {hover === i && <rect x={gx + 1} y={pad.t} width={group - 2} height={plotH} rx={6} className="fill-[var(--surface-2)]" />}
                {hasPrev && <path d={bar(x0, previous![i]!)} className={LAST_YEAR} opacity={hover === null || hover === i ? 1 : 0.45} />}
                <path d={bar(x0 + (hasPrev ? barW + 2 : 0), v)} className={THIS_YEAR} opacity={hover === null || hover === i ? 1 : 0.45} />
                {(group >= 30 || i % 2 === 0 || hover === i) && (
                  <text x={gx + group / 2} y={H - 8} textAnchor="middle" className={cn('text-[11px] capitalize', hover === i ? 'fill-[var(--fg)] font-semibold' : 'fill-[var(--subtle)]')}>
                    {monthName(i + 1, 'short').replace('.', '')}
                  </text>
                )}
                <rect x={gx} y={0} width={group} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && (
        <div
          className="pointer-events-none absolute top-1 z-10 w-[196px] rounded-xl border border-line bg-surface px-3 py-2.5 text-[12.5px] shadow-lg"
          style={{ left: Math.min(Math.max(pad.l + hover * group + group / 2 - 98, 0), Math.max(0, width - 196)) }}
          role="status"
        >
          <p className="mb-1.5 font-semibold capitalize">
            {monthName(hover + 1, 'long')} {year}
          </p>
          {tooltip(hover)}
        </div>
      )}
      {empty && emptyText && <p className="pointer-events-none absolute inset-x-0 top-[38%] text-center text-sm text-muted">{emptyText}</p>}
    </div>
  );
}

/** One row of a chart tooltip: a swatch, a label and the value. */
export function TipRow({ swatch, label, value, muted }: { swatch?: 'this' | 'last'; label: ReactNode; value: ReactNode; muted?: boolean }) {
  return (
    <p className={cn('flex items-center justify-between gap-2', muted && 'text-muted')}>
      <span className="flex items-center gap-1.5 text-muted">
        {swatch && <span className={cn('size-2 rounded-[2px]', swatch === 'this' ? THIS_YEAR_BG : LAST_YEAR_BG)} />}
        {label}
      </span>
      <span className={cn('tabular-nums', !muted && 'font-semibold')}>{value}</span>
    </p>
  );
}
