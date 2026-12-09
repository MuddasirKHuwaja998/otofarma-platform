import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Banknote,
  CalendarRange,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Factory,
  FileSpreadsheet,
  FileText,
  Headphones,
  PackageCheck,
  Receipt,
  Search,
  Store,
  Table2,
  Truck,
  X,
  type LucideIcon,
} from 'lucide-react';
import { m as motion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { DeliveryStage, ReservationStatus, SaleStage } from '@oto/shared';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { CountUp, Skeleton, Tooltip } from '@/components/ui/misc';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/overlay';
import { get, qs } from '@/lib/api';
import i18n from '@/lib/i18n';
import { date, intlLocale, money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { EAR_COLOR } from './Audiogram';
import { fullName, PatientInitials } from './patients';
import { EmptyReservations, PaymentBadge, SideTag, type Side } from './reservations';
import type { PatientBrief } from './types';

// ---------------------------------------------------------------------------
// Types (as the API returns them)

type Ear = 'right' | 'left' | 'both' | null;
interface LocationBrief {
  id: string;
  name: string;
  code: string;
  town: string | null;
}

export interface SaleRow {
  id: string;
  number: string;
  contractDate: string | null;
  status: ReservationStatus;
  stage: SaleStage;
  delivery: DeliveryStage | null;
  delayed: boolean;
  expectedDeliveryOn: string | null;
  deliveredOn: string | null;
  patient: PatientBrief;
  location: LocationBrief;
  models: string[];
  devices: number;
  ear: Ear;
  accessories: number;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  paymentMethod: string | null;
  paymentStatus: string;
  depositReceivedCents: number;
  commissionCents: number | null;
}

export interface SalesSummary {
  devices: number;
  confirmed: number;
  revenueCents: number;
  averageCents: number;
  reserved: number;
  reservedCents: number;
  cancelled: number;
  delivered: number;
  total: number;
}

interface MonthPoint {
  month: number;
  contracts: number;
  devices: number;
  revenueCents: number;
}

export interface SalesPerformance {
  year: number;
  monthly: MonthPoint[];
  previous: MonthPoint[];
  years: { year: number; contracts: number; devices: number; revenueCents: number }[];
}

export interface FacilitySales extends SalesSummary {
  location: LocationBrief;
  delayed: number;
}

export interface SalesResponse {
  items: SaleRow[];
  more: number;
  summary: SalesSummary;
  performance: SalesPerformance;
  models: string[];
  canExport: boolean;
  facilities?: FacilitySales[];
}

export interface DeliveryRow {
  id: string;
  number: string;
  status: ReservationStatus;
  stage: DeliveryStage;
  delayed: boolean;
  patient: PatientBrief;
  location: LocationBrief;
  devices: { lineId: string; name: string; model: string | null; side: Side | null; serialRight: string | null; serialLeft: string | null }[];
  ear: Ear;
  orderedOn: string | null;
  productionStartedAt: string | null;
  shippedAt: string | null;
  expectedDeliveryOn: string | null;
  deliveredOn: string | null;
  carrier: string | null;
  tracking: string | null;
  receiptPages: number;
  balanceCents: number;
}

type Counts = Record<DeliveryStage | 'delayed', { devices: number; contracts: number }>;
export interface DeliveriesResponse {
  items: DeliveryRow[];
  counts: Counts;
  today: string;
  facilities?: LocationBrief[];
}

// ---------------------------------------------------------------------------
// Badges

const SALE_TONE: Record<SaleStage, Tone> = { reserved: 'accent', confirmed: 'success', cancelled: 'neutral' };

export function SaleStageBadge({ stage }: { stage: SaleStage }) {
  const { t } = useTranslation();
  return (
    <Badge tone={SALE_TONE[stage]} dot={stage === 'reserved'}>
      {t(`sales.stage.${stage}`)}
    </Badge>
  );
}

const DELIVERY_TONE: Record<DeliveryStage, Tone> = { awaiting_production: 'neutral', in_production: 'accent', shipped: 'accent', ready: 'success', delivered: 'success' };

/** Where the hearing aids are; "late" is said in words and with an icon, never by colour alone. */
export function DeliveryBadge({ stage, delayed, stageOfSale }: { stage: DeliveryStage | null; delayed?: boolean; stageOfSale?: SaleStage }) {
  const { t } = useTranslation();
  if (!stage) return <span className="text-[12.5px] text-subtle">{stageOfSale === 'reserved' ? t('sales.awaitingApproval') : '—'}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge tone={DELIVERY_TONE[stage]} dot={stage !== 'delivered'}>
        {t(`delivery.stage.${stage}`)}
      </Badge>
      {delayed && (
        <Badge tone="danger" className="gap-1">
          <AlertTriangle className="size-3" />
          {t('delivery.late')}
        </Badge>
      )}
    </span>
  );
}

/** The ears in a few letters, for tables (the dots carry the ear colours used across the app). */
function EarTag({ ear }: { ear: Ear }) {
  const { t } = useTranslation();
  if (!ear) return <span className="text-subtle">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-surface-3 px-1.5 py-px text-[11px] font-semibold text-muted" title={t(`res.side.${ear}`)}>
      <span className="flex -space-x-0.5">
        {(ear === 'both' ? (['right', 'left'] as const) : [ear]).map((e) => (
          <span key={e} className="size-2 rounded-full ring-1 ring-surface" style={{ background: EAR_COLOR[e] }} />
        ))}
      </span>
      {t(`sales.ear.${ear}`)}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Figures

function Kpi({ label, value, sub, icon: Icon, hue, format, onClick, active, delay = 0 }: { label: string; value: number | undefined; sub?: ReactNode; icon: LucideIcon; hue: string; format?: (n: number) => string; onClick?: () => void; active?: boolean; delay?: number }) {
  const body = (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.3 }} className={cn('card group relative h-full overflow-hidden p-4 text-left sm:p-5', onClick && 'hover-lift', active && 'ring-2 ring-accent/50')}>
      <div className="pointer-events-none absolute -right-6 -top-6 size-24 rounded-full opacity-[0.12] blur-xl" style={{ background: hue }} />
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-medium leading-snug text-muted">{label}</span>
        <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in oklch, ${hue} 16%, transparent)`, color: hue }}>
          <Icon className="size-4" />
        </span>
      </div>
      <div className={cn('mt-3 truncate font-semibold leading-none tracking-[-0.03em] tabular-nums sm:text-[30px]', format ? 'text-[20px]' : 'text-[26px]')}>{value === undefined ? '—' : <CountUp value={value} format={format} />}</div>
      {sub && <div className="mt-1.5 truncate text-xs text-subtle">{sub}</div>}
    </motion.div>
  );
  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={active} className="text-left">
      {body}
    </button>
  ) : (
    body
  );
}

// ---------------------------------------------------------------------------
// Monthly performance chart

/** This year in Otofarma green, last year in blue (fixed hues, checked for colour-blind separation in both themes). */
const THIS_YEAR = 'fill-[#00833c] dark:fill-[#36ac62]';
const LAST_YEAR = 'fill-[#257de0] dark:fill-[#338ced]';
const THIS_YEAR_BG = 'bg-[#00833c] dark:bg-[#36ac62]';
const LAST_YEAR_BG = 'bg-[#257de0] dark:bg-[#338ced]';

function useWidth<T extends HTMLElement>() {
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
function niceStep(max: number, ticks = 4) {
  if (max <= 0) return 1;
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

/** A bar with 4px rounded top corners standing on the baseline. */
function barPath(x: number, y: number, w: number, h: number) {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

const monthName = (m: number, style: 'short' | 'long') => new Intl.DateTimeFormat(intlLocale(), { month: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, m - 1, 15)));

export function MonthlyChart({ perf, onYear }: { perf: SalesPerformance; onYear: (y: number) => void }) {
  const { t } = useTranslation();
  const [wrap, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const thisYear = new Date().getFullYear();
  const years = [...new Set([thisYear, perf.year, ...perf.years.map((y) => y.year)])].sort((a, b) => b - a);
  const hasPrev = perf.previous.some((m) => m.revenueCents > 0);
  const total = perf.monthly.reduce((s, m) => s + m.revenueCents, 0);
  const prevTotal = perf.previous.reduce((s, m) => s + m.revenueCents, 0);
  const max = Math.max(...perf.monthly.map((m) => m.revenueCents), ...(hasPrev ? perf.previous.map((m) => m.revenueCents) : [0]), 1);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;

  const H = 230;
  const pad = { l: 56, r: 8, t: 12, b: 26 };
  const plotW = Math.max(0, width - pad.l - pad.r);
  const plotH = H - pad.t - pad.b;
  const group = plotW / 12;
  const barW = Math.max(4, Math.min(20, (group - 10) / (hasPrev ? 2 : 1)));
  const y = (v: number) => pad.t + plotH - (v / top) * plotH;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const hm = hover !== null ? perf.monthly[hover]! : null;
  const hp = hover !== null ? perf.previous[hover]! : null;

  return (
    <section className="card p-[var(--pad-card)]">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-0.5">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold">
            <BarChart3 className="size-4 text-accent-text" />
            {t('sales.chart.title')}
          </h2>
          <p className="text-[13px] text-muted">
            {t('sales.chart.total', { year: perf.year, amount: money(total) })}
            {hasPrev && prevTotal > 0 && <span className="text-subtle"> · {t('sales.chart.vsPrev', { change: pct(total, prevTotal), year: perf.year - 1 })}</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Legend: identity never by colour alone */}
          <ul className="hidden items-center gap-3 text-xs text-muted sm:flex" aria-label={t('sales.chart.legend')}>
            <li className="flex items-center gap-1.5">
              <span className={cn('size-2.5 rounded-[3px]', THIS_YEAR_BG)} />
              {perf.year}
            </li>
            {hasPrev && (
              <li className="flex items-center gap-1.5">
                <span className={cn('size-2.5 rounded-[3px]', LAST_YEAR_BG)} />
                {perf.year - 1}
              </li>
            )}
          </ul>
          <Select value={String(perf.year)} onChange={(e) => onYear(Number(e.target.value))} aria-label={t('sales.chart.year')} className="h-8 w-[92px] text-[13px]">
            {years.map((yy) => (
              <option key={yy} value={yy}>
                {yy}
              </option>
            ))}
          </Select>
          <Button variant={table ? 'subtle' : 'ghost'} size="icon-sm" onClick={() => setTable((v) => !v)} aria-pressed={table} aria-label={t('sales.chart.asTable')}>
            <Table2 />
          </Button>
        </div>
      </div>

      {table ? (
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[420px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2 font-medium">{t('sales.chart.month')}</th>
                <th className="py-2 text-right font-medium">{t('sales.kpi.revenue')}</th>
                <th className="py-2 text-right font-medium">{t('sales.kpi.confirmed')}</th>
                <th className="py-2 text-right font-medium">{t('sales.kpi.devices')}</th>
                {hasPrev && <th className="py-2 text-right font-medium">{perf.year - 1}</th>}
              </tr>
            </thead>
            <tbody>
              {perf.monthly.map((m, i) => (
                <tr key={m.month} className="border-b border-line/60">
                  <td className="py-1.5 capitalize">{monthName(m.month, 'long')}</td>
                  <td className="py-1.5 text-right tabular-nums">{money(m.revenueCents)}</td>
                  <td className="py-1.5 text-right tabular-nums">{m.contracts}</td>
                  <td className="py-1.5 text-right tabular-nums">{m.devices}</td>
                  {hasPrev && <td className="py-1.5 text-right tabular-nums text-muted">{money(perf.previous[i]!.revenueCents)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={wrap} className="relative" onMouseLeave={() => setHover(null)}>
          {width > 0 && (
            <svg width={width} height={H} role="img" aria-label={t('sales.chart.aria', { year: perf.year, amount: money(total) })} className="block select-none">
              {/* Recessive grid and value axis */}
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} className={v === 0 ? 'stroke-[var(--line-strong,var(--line))]' : 'stroke-[var(--line)]'} strokeDasharray={v === 0 ? undefined : '2 4'} />
                  <text x={pad.l - 8} y={y(v)} dy="0.32em" textAnchor="end" className="fill-[var(--subtle)] text-[11px] tabular-nums">
                    {money(v, { compact: true })}
                  </text>
                </g>
              ))}
              {perf.monthly.map((m, i) => {
                const gx = pad.l + i * group;
                const bars = hasPrev ? 2 : 1;
                const inner = bars * barW + (bars - 1) * 2;
                const x0 = gx + (group - inner) / 2;
                const p = perf.previous[i]!;
                return (
                  <g key={m.month}>
                    {hover === i && <rect x={gx + 1} y={pad.t} width={group - 2} height={plotH} rx={6} className="fill-[var(--surface-2)]" />}
                    {hasPrev && <path d={barPath(x0, y(p.revenueCents), barW, pad.t + plotH - y(p.revenueCents))} className={LAST_YEAR} opacity={hover === null || hover === i ? 1 : 0.45} />}
                    <path d={barPath(x0 + (hasPrev ? barW + 2 : 0), y(m.revenueCents), barW, pad.t + plotH - y(m.revenueCents))} className={THIS_YEAR} opacity={hover === null || hover === i ? 1 : 0.45} />
                    {(group >= 30 || i % 2 === 0 || hover === i) && (
                      <text x={gx + group / 2} y={H - 8} textAnchor="middle" className={cn('text-[11px] capitalize', hover === i ? 'fill-[var(--fg)] font-semibold' : 'fill-[var(--subtle)]')}>
                        {monthName(m.month, 'short').replace('.', '')}
                      </text>
                    )}
                    {/* Hit target: the whole month, larger than the bars */}
                    <rect x={gx} y={0} width={group} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
                  </g>
                );
              })}
            </svg>
          )}
          {hm && hover !== null && (
            <div
              className="pointer-events-none absolute top-1 z-10 w-[188px] rounded-xl border border-line bg-surface px-3 py-2.5 text-[12.5px] shadow-lg"
              style={{ left: Math.min(Math.max(pad.l + hover * group + group / 2 - 94, 0), Math.max(0, width - 188)) }}
              role="status"
            >
              <p className="mb-1.5 font-semibold capitalize">
                {monthName(hm.month, 'long')} {perf.year}
              </p>
              <p className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-muted">
                  <span className={cn('size-2 rounded-[2px]', THIS_YEAR_BG)} />
                  {t('sales.kpi.revenue')}
                </span>
                <span className="font-semibold tabular-nums">{money(hm.revenueCents)}</span>
              </p>
              <p className="flex justify-between gap-2 text-muted">
                <span>{t('sales.chart.contracts', { count: hm.contracts })}</span>
                <span>{t('sales.chart.devices', { count: hm.devices })}</span>
              </p>
              {hasPrev && hp && (
                <p className="mt-1.5 flex items-center justify-between gap-2 border-t border-line pt-1.5 text-muted">
                  <span className="flex items-center gap-1.5">
                    <span className={cn('size-2 rounded-[2px]', LAST_YEAR_BG)} />
                    {perf.year - 1}
                  </span>
                  <span className="tabular-nums">{money(hp.revenueCents)}</span>
                </p>
              )}
            </div>
          )}
          {total === 0 && !hasPrev && <p className="pointer-events-none absolute inset-x-0 top-[38%] text-center text-sm text-muted">{t('sales.chart.empty', { year: perf.year })}</p>}
        </div>
      )}

      {perf.years.length > 0 && (
        <div className="mt-4 grid gap-2 border-t border-line pt-3">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-subtle">{t('sales.chart.annual')}</p>
          <div className="flex flex-wrap gap-2">
            {perf.years.map((yy, i) => {
              const prev = perf.years[i + 1];
              return (
                <button
                  key={yy.year}
                  type="button"
                  onClick={() => onYear(yy.year)}
                  aria-pressed={yy.year === perf.year}
                  className={cn('grid rounded-xl border px-3 py-2 text-left transition-colors', yy.year === perf.year ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2')}
                >
                  <span className="text-[12px] font-semibold text-muted">{yy.year}</span>
                  <span className="text-[15px] font-semibold tabular-nums">{money(yy.revenueCents)}</span>
                  <span className="text-[11.5px] text-subtle">
                    {t('sales.chart.contracts', { count: yy.contracts })} · {t('sales.chart.devices', { count: yy.devices })}
                    {prev && prev.revenueCents > 0 && ` · ${pct(yy.revenueCents, prev.revenueCents)}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function pct(now: number, before: number) {
  const v = ((now - before) / before) * 100;
  return `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString(intlLocale(), { maximumFractionDigits: 0 })}%`;
}

// ---------------------------------------------------------------------------
// Filters (kept in the address so a filtered view can be shared or reopened)

const FILTER_KEYS = ['from', 'to', 'q', 'model', 'stage', 'payment', 'delivery', 'year', 'locationId'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

function iso(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function presetRange(p: string): { from?: string; to?: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (p) {
    case 'month':
      return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
    case 'lastMonth':
      return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    case 'year':
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case 'lastYear':
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    default:
      return {};
  }
}
const PRESETS = ['all', 'month', 'lastMonth', 'year', 'lastYear'] as const;

function useSalesFilters() {
  const [params, setParams] = useSearchParams();
  const f = Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ''])) as Record<FilterKey, string>;
  const set = (patch: Partial<Record<FilterKey, string>>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const active = (['from', 'to', 'q', 'model', 'stage', 'payment', 'delivery'] as const).filter((k) => f[k]).length;
  const clear = () => set({ from: '', to: '', q: '', model: '', stage: '', payment: '', delivery: '' });
  return { f, set, active, clear };
}

// ---------------------------------------------------------------------------
// The register

export function SalesBoard({ hq }: { hq: boolean }) {
  const { t } = useTranslation();
  const { f, set, active, clear } = useSalesFilters();
  const [q, setQ] = useState(f.q);
  useEffect(() => {
    const id = setTimeout(() => q !== f.q && set({ q: q.trim() }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const query = Object.fromEntries(FILTER_KEYS.filter((k) => f[k] && (hq || k !== 'locationId')).map((k) => [k, f[k]]));
  const endpoint = hq ? '/api/hq/sales' : '/api/centre/sales';
  const { data, isLoading, isFetching } = useQuery({ queryKey: ['sales', hq ? 'hq' : 'centre', query], queryFn: () => get<SalesResponse>(`${endpoint}${qs(query)}`), placeholderData: (p) => p });
  const s = data?.summary;
  const lang = i18n.language.startsWith('en') ? 'en' : 'it';
  const exportHref = (format: 'xlsx' | 'pdf') => `${endpoint}/export${qs({ ...query, year: undefined, format, lang })}`;
  const preset = PRESETS.find((p) => p !== 'all' && presetRange(p).from === f.from && presetRange(p).to === f.to) ?? (f.from || f.to ? 'custom' : 'all');
  const facility = hq && f.locationId ? data?.facilities?.find((x) => x.location.id === f.locationId)?.location : undefined;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {facility && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-accent/40 bg-accent-soft px-4 py-2.5 text-[13.5px]">
          <Store className="size-4 text-accent-text" />
          <span className="min-w-0 flex-1 font-medium">{t('sales.onlyFacility', { name: `${facility.name} · ${facility.code}` })}</span>
          <Button variant="ghost" size="sm" onClick={() => set({ locationId: '' })}>
            <X />
            {t('sales.allFacilities')}
          </Button>
        </div>
      )}

      {/* Headline figures */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi label={t('sales.kpi.devices')} value={s?.devices} sub={s ? t('sales.kpi.devicesSub', { count: s.delivered }) : undefined} icon={Headphones} hue="oklch(0.55 0.1 205)" />
        <Kpi label={t('sales.kpi.confirmed')} value={s?.confirmed} sub={s ? t('sales.kpi.confirmedSub', { count: s.reserved, amount: money(s.reservedCents) }) : undefined} icon={ClipboardCheck} hue="oklch(0.5 0.13 255)" delay={0.04} />
        <Kpi label={t('sales.kpi.revenue')} value={s ? s.revenueCents : undefined} format={(n) => money(Math.round(n))} sub={t('sales.kpi.revenueSub')} icon={Banknote} hue="oklch(0.52 0.11 155)" delay={0.08} />
        <Kpi label={t('sales.kpi.average')} value={s ? s.averageCents : undefined} format={(n) => money(Math.round(n))} sub={s?.cancelled ? t('sales.kpi.cancelledSub', { count: s.cancelled }) : t('sales.kpi.averageSub')} icon={BarChart3} hue="oklch(0.6 0.1 65)" delay={0.12} />
      </div>

      {data ? <MonthlyChart perf={data.performance} onYear={(year) => set({ year: String(year) })} /> : <Skeleton className="h-[330px] rounded-[var(--radius)]" />}

      {hq && data?.facilities && data.facilities.length > 0 && <FacilityTable rows={data.facilities} selected={f.locationId} onSelect={(id) => set({ locationId: id === f.locationId ? '' : id })} />}

      {/* Filters in one row above the table */}
      <section className="card grid grid-cols-[minmax(0,1fr)] gap-3 p-[var(--pad-card)]">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:flex sm:flex-wrap sm:items-end">
          <div className="relative w-full min-w-0 sm:w-auto sm:min-w-[200px] sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={hq ? t('sales.searchHq') : t('sales.search')} className="pl-9" aria-label={hq ? t('sales.searchHq') : t('sales.search')} />
          </div>
          <Select value={preset} onChange={(e) => (e.target.value === 'custom' ? undefined : set({ ...presetRange(e.target.value), ...(e.target.value === 'all' ? { from: '', to: '' } : {}) }))} aria-label={t('sales.period')} className="w-full sm:w-auto sm:min-w-[150px]">
            {PRESETS.map((p) => (
              <option key={p} value={p}>
                {t(`sales.preset.${p}`)}
              </option>
            ))}
            {preset === 'custom' && <option value="custom">{t('sales.preset.custom')}</option>}
          </Select>
          <div className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto">
            <CalendarRange className="size-4 shrink-0 text-subtle" />
            <Input type="date" value={f.from} max={f.to || undefined} onChange={(e) => set({ from: e.target.value })} aria-label={t('sales.from')} className="min-w-0 flex-1 sm:w-[148px] sm:flex-none" />
            <span className="text-subtle">–</span>
            <Input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set({ to: e.target.value })} aria-label={t('sales.to')} className="min-w-0 flex-1 sm:w-[148px] sm:flex-none" />
          </div>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Select value={f.stage} onChange={(e) => set({ stage: e.target.value })} aria-label={t('sales.filter.stage')} className="w-full sm:w-auto sm:min-w-[170px]">
            <option value="">{t('sales.filter.anyStage')}</option>
            {(['confirmed', 'reserved', 'cancelled'] as const).map((x) => (
              <option key={x} value={x}>
                {t(`sales.stage.${x}`)}
              </option>
            ))}
          </Select>
          <Select value={f.model} onChange={(e) => set({ model: e.target.value })} aria-label={t('sales.filter.model')} className="w-full sm:w-auto sm:min-w-[160px] sm:max-w-[240px]">
            <option value="">{t('sales.filter.anyModel')}</option>
            {data?.models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
          <Select value={f.payment} onChange={(e) => set({ payment: e.target.value })} aria-label={t('sales.filter.payment')} className="w-full sm:w-auto sm:min-w-[160px]">
            <option value="">{t('sales.filter.anyPayment')}</option>
            {(['unpaid', 'deposit', 'paid'] as const).map((x) => (
              <option key={x} value={x}>
                {t(`res.payStatus.${x}`)}
              </option>
            ))}
          </Select>
          <Select value={f.delivery} onChange={(e) => set({ delivery: e.target.value })} aria-label={t('sales.filter.delivery')} className="w-full sm:w-auto sm:min-w-[170px]">
            <option value="">{t('sales.filter.anyDelivery')}</option>
            {(['awaiting_production', 'in_production', 'shipped', 'ready', 'delivered'] as const).map((x) => (
              <option key={x} value={x}>
                {t(`delivery.stage.${x}`)}
              </option>
            ))}
            <option value="delayed">{t('delivery.late')}</option>
          </Select>
          {active > 0 && (
            <Button variant="ghost" size="sm" onClick={() => (clear(), setQ(''))} className="justify-self-start">
              <X />
              {t('sales.clear', { count: active })}
            </Button>
          )}
          <div className="flex items-center justify-end gap-2 sm:ml-auto">
            {isFetching && !isLoading && <span className="text-xs text-subtle">{t('sales.updating')}</span>}
            {data?.canExport && (
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="secondary" size="sm" disabled={!data.summary.total}>
                    <Download />
                    {t('sales.export')}
                  </Button>
                </MenuTrigger>
                <MenuContent>
                  <MenuLabel>{t('sales.exportHint', { count: data.summary.total })}</MenuLabel>
                  <MenuItem onSelect={() => window.location.assign(exportHref('xlsx'))}>
                    <FileSpreadsheet />
                    {t('sales.exportXlsx')}
                  </MenuItem>
                  <MenuItem onSelect={() => window.location.assign(exportHref('pdf'))}>
                    <FileText />
                    {t('sales.exportPdf')}
                  </MenuItem>
                </MenuContent>
              </Menu>
            )}
          </div>
        </div>
      </section>

      <section className="card overflow-hidden">
        <header className="flex flex-wrap items-center gap-2 border-b border-line px-[var(--pad-card)] py-3">
          <h2 className="text-[15px] font-semibold">{t('sales.tableTitle')}</h2>
          {s && <span className="text-[13px] text-muted">{t('sales.tableCount', { count: s.total })}</span>}
        </header>
        {isLoading ? (
          <div className="grid gap-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
        ) : !data?.items.length ? (
          <EmptyReservations title={active ? t('sales.noMatch') : t('sales.empty')} body={active ? undefined : t('sales.emptyBody')} action={active ? <Button variant="secondary" size="sm" onClick={() => (clear(), setQ(''))}>{t('sales.clearAll')}</Button> : undefined} />
        ) : (
          <SalesTable items={data.items} hq={hq} />
        )}
        {!!data?.more && <p className="border-t border-line px-[var(--pad-card)] py-2.5 text-center text-xs text-muted">{t('sales.more', { count: data.more })}</p>}
      </section>
    </div>
  );
}

export function SalesTable({ items, hq }: { items: SaleRow[]; hq: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const to = (r: SaleRow) => (hq ? `/hq/reservations/${r.id}` : `/centre/reservations/${r.id}`);
  return (
    <>
      {/* Wide screens: the full table (brief 7) */}
      <div className="scroll-thin hidden overflow-x-auto lg:block">
        <table className="w-full min-w-[1000px] text-sm">
          <thead>
            <tr className="border-b border-line bg-surface-2/60 text-left text-[12px] text-muted">
              <th className="px-4 py-2.5 font-medium">{hq ? t('sales.col.contractHq') : t('sales.col.contract')}</th>
              <th className="px-2.5 py-2.5 font-medium">{t('sales.col.patient')}</th>
              <th className="px-2.5 py-2.5 font-medium">{t('sales.col.model')}</th>
              <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">{t('sales.col.totalPayment')}</th>
              <th className="px-2.5 py-2.5 font-medium">{t('sales.col.status')}</th>
              <th className="px-2.5 py-2.5 font-medium">{t('sales.col.delivery')}</th>
              <th className="px-4 py-2.5 text-right font-medium">
                <Tooltip content={t('sales.commissionLater')}>
                  <span className="cursor-help underline decoration-dotted underline-offset-2">{t('sales.col.commission')}</span>
                </Tooltip>
              </th>

            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <tr key={r.id} onClick={() => navigate(to(r))} className={cn('group cursor-pointer border-b border-line/70 align-top transition-colors last:border-0 hover:bg-surface-2', r.stage === 'cancelled' && 'text-muted')}>
                <td className="whitespace-nowrap px-4 py-3">
                  <Link to={to(r)} onClick={(e) => e.stopPropagation()} className="font-medium tabular-nums hover:underline">
                    {r.number}
                  </Link>
                  <p className="mt-0.5 text-xs text-subtle">{date(r.contractDate)}</p>
                  {hq && (
                    <p className="mt-1 flex max-w-[170px] items-center gap-1 text-xs text-muted" title={`${r.location.name} · ${r.location.code}`}>
                      <Store className="size-3 shrink-0" />
                      <span className="truncate">{r.location.name}</span>
                    </p>
                  )}
                </td>
                <td className="min-w-[180px] px-2.5 py-3">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <PatientInitials p={r.patient} size={30} className="text-[11px]" />
                    <span className="grid min-w-0">
                      <span className={cn('truncate font-medium', r.stage === 'cancelled' && 'line-through decoration-1')}>{fullName(r.patient)}</span>
                      <span className="truncate text-xs text-subtle">{r.patient.code}</span>
                    </span>
                  </span>
                </td>
                <td className="min-w-[160px] max-w-[220px] px-2.5 py-3">
                  <span className="block truncate">{r.models.join(', ') || '—'}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                    <EarTag ear={r.ear} />
                    <span>{t('sales.devicesN', { count: r.devices })}</span>
                    {r.accessories > 0 && <span className="text-subtle">· {t('sales.accessoriesN', { count: r.accessories })}</span>}
                  </span>
                </td>
                <td className="whitespace-nowrap px-2.5 py-3 text-right">
                  <span className={cn('font-semibold tabular-nums', r.stage === 'cancelled' && 'font-normal line-through decoration-1')}>{money(r.totalCents)}</span>
                  <span className="mt-1 flex justify-end">
                    <PaymentBadge status={r.paymentStatus} />
                  </span>
                  <span className="mt-0.5 block text-xs text-subtle">
                    {r.paymentMethod ? t(`res.method.${r.paymentMethod}`) : '—'}
                    {r.discountCents > 0 && <span className="text-success"> · −{money(r.discountCents)}</span>}
                  </span>
                </td>
                <td className="min-w-[140px] px-2.5 py-3">
                  <div className="grid justify-items-start gap-1">
                    <SaleStageBadge stage={r.stage} />
                    <span className="text-xs text-subtle">{t(`res.status.${r.status}`)}</span>
                  </div>
                </td>
                <td className="min-w-[160px] px-2.5 py-3">
                  <DeliveryBadge stage={r.delivery} delayed={r.delayed} stageOfSale={r.stage} />
                  {r.delivery === 'delivered' && r.deliveredOn ? <p className="mt-1 text-xs text-subtle">{date(r.deliveredOn)}</p> : r.expectedDeliveryOn && r.delivery ? <p className="mt-1 text-xs text-subtle">{t('sales.expected', { date: date(r.expectedDeliveryOn) })}</p> : null}
                </td>
                <td className="px-4 py-3 text-right text-subtle">{r.commissionCents === null ? '—' : money(r.commissionCents)}</td>

              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phones and tablets: one card per contract */}
      <ul className="divide-y divide-line lg:hidden">
        {items.map((r) => (
          <li key={r.id}>
            <Link to={to(r)} className="grid gap-2 px-[var(--pad-card)] py-3 transition-colors hover:bg-surface-2">
              <span className="flex items-center gap-3">
                <PatientInitials p={r.patient} size={36} />
                <span className="grid min-w-0 flex-1">
                  <span className={cn('truncate font-medium', r.stage === 'cancelled' && 'text-muted line-through decoration-1')}>{fullName(r.patient)}</span>
                  <span className="truncate text-xs text-muted">
                    {r.number} · {date(r.contractDate)}
                    {hq && ` · ${r.location.name}`}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block font-semibold tabular-nums">{money(r.totalCents)}</span>
                  <span className="text-xs text-subtle">{t('sales.devicesN', { count: r.devices })}</span>
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5 pl-12 text-xs text-muted">
                <span className="max-w-full truncate">{r.models.join(', ')}</span>
                <EarTag ear={r.ear} />
              </span>
              <span className="flex flex-wrap items-center gap-1.5 pl-12">
                <SaleStageBadge stage={r.stage} />
                <DeliveryBadge stage={r.delivery} delayed={r.delayed} stageOfSale={r.stage} />
                <PaymentBadge status={r.paymentStatus} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Head office: the network facility by facility; choosing one filters the page. */
function FacilityTable({ rows, selected, onSelect }: { rows: FacilitySales[]; selected: string; onSelect: (id: string) => void }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 8);
  const max = Math.max(...rows.map((r) => r.revenueCents), 1);
  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-[var(--pad-card)] py-3">
        <Store className="size-4 text-accent-text" />
        <h2 className="text-[15px] font-semibold">{t('sales.byFacility')}</h2>
        <span className="text-[13px] text-muted">{t('sales.byFacilityHint')}</span>
      </header>
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-muted">
              <th className="px-4 py-2 font-medium">{t('sales.col.facility')}</th>
              <th className="px-3 py-2 font-medium">{t('sales.kpi.revenue')}</th>
              <th className="px-3 py-2 text-right font-medium">{t('sales.kpi.confirmed')}</th>
              <th className="px-3 py-2 text-right font-medium">{t('sales.kpi.devices')}</th>
              <th className="px-3 py-2 text-right font-medium">{t('sales.kpi.average')}</th>
              <th className="px-3 py-2 text-right font-medium">{t('sales.stage.reserved')}</th>
              <th className="px-3 py-2 text-right font-medium">{t('delivery.late')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.location.id} onClick={() => onSelect(r.location.id)} aria-selected={selected === r.location.id} className={cn('cursor-pointer border-b border-line/70 transition-colors last:border-0 hover:bg-surface-2', selected === r.location.id && 'bg-accent-soft hover:bg-accent-soft')}>
                <td className="px-4 py-2.5">
                  <span className="font-medium">{r.location.name}</span>
                  <span className="ml-1.5 text-xs text-subtle">
                    {r.location.code}
                    {r.location.town && ` · ${r.location.town}`}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-24 overflow-hidden rounded-full bg-surface-3">
                      <span className={cn('block h-full rounded-full', THIS_YEAR_BG)} style={{ width: `${(r.revenueCents / max) * 100}%` }} />
                    </span>
                    <span className="font-semibold tabular-nums">{money(r.revenueCents)}</span>
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.confirmed}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.devices}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.confirmed ? money(r.averageCents) : '—'}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-muted">{r.reserved || '—'}</td>
                <td className={cn('px-3 py-2.5 text-right tabular-nums', r.delayed ? 'font-semibold text-danger' : 'text-muted')}>{r.delayed ? <span className="inline-flex items-center gap-1"><AlertTriangle className="size-3.5" />{r.delayed}</span> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 8 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="w-full border-t border-line py-2.5 text-center text-[13px] font-medium text-accent-text hover:bg-surface-2">
          {all ? t('sales.showLess') : t('sales.showAll', { count: rows.length })}
        </button>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Deliveries (module 05)

export const DELIVERY_VIEWS = ['todo', 'transit', 'delayed', 'delivered', 'all'] as const;
type DeliveryView = (typeof DELIVERY_VIEWS)[number];

export function DeliveriesBoard({ hq }: { hq: boolean }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const view = (DELIVERY_VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as DeliveryView) : 'todo';
  const locationId = hq ? (params.get('locationId') ?? '') : '';
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setSearch(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);
  const endpoint = hq ? '/api/hq/deliveries' : '/api/centre/deliveries';
  const { data, isLoading } = useQuery({
    queryKey: ['deliveries', hq ? 'hq' : 'centre', view, search, locationId],
    queryFn: () => get<DeliveriesResponse>(`${endpoint}${qs({ view, q: search || undefined, locationId: locationId || undefined })}`),
    placeholderData: (p) => p,
    refetchInterval: 60_000,
  });
  const c = data?.counts;
  const setView = (v: DeliveryView) => {
    const next = new URLSearchParams(params);
    if (v === 'todo') next.delete('view');
    else next.set('view', v);
    setParams(next, { replace: true });
  };
  const contracts = (v: DeliveryView): number | undefined => {
    if (!c) return undefined;
    if (v === 'todo') return c.ready.contracts;
    if (v === 'transit') return c.awaiting_production.contracts + c.in_production.contracts + c.shipped.contracts;
    if (v === 'delayed') return c.delayed.contracts;
    if (v === 'delivered') return c.delivered.contracts;
    return c.awaiting_production.contracts + c.in_production.contracts + c.shipped.contracts + c.ready.contracts + c.delivered.contracts;
  };
  const sub = (k: keyof Counts) => (c ? t('delivery.contractsN', { count: c[k].contracts }) : undefined);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Kpi label={t('delivery.kpi.awaiting_production')} value={c?.awaiting_production.devices} sub={sub('awaiting_production')} icon={Clock} hue="oklch(0.56 0.04 260)" onClick={() => setView('transit')} active={view === 'transit'} />
        <Kpi label={t('delivery.kpi.in_production')} value={c?.in_production.devices} sub={sub('in_production')} icon={Factory} hue="oklch(0.55 0.1 205)" onClick={() => setView('transit')} active={view === 'transit'} delay={0.03} />
        <Kpi label={t('delivery.kpi.shipped')} value={c?.shipped.devices} sub={sub('shipped')} icon={Truck} hue="oklch(0.5 0.13 255)" onClick={() => setView('transit')} active={view === 'transit'} delay={0.06} />
        <Kpi label={t('delivery.kpi.ready')} value={c?.ready.devices} sub={sub('ready')} icon={Store} hue="oklch(0.6 0.1 65)" onClick={() => setView('todo')} active={view === 'todo'} delay={0.09} />
        <Kpi label={t('delivery.kpi.delivered')} value={c?.delivered.devices} sub={sub('delivered')} icon={PackageCheck} hue="oklch(0.52 0.11 155)" onClick={() => setView('delivered')} active={view === 'delivered'} delay={0.12} />
        <Kpi label={t('delivery.kpi.delayed')} value={c?.delayed.devices} sub={sub('delayed')} icon={AlertTriangle} hue="oklch(0.58 0.19 25)" onClick={() => setView('delayed')} active={view === 'delayed'} delay={0.15} />
      </div>
      <p className="-mt-2 text-xs text-subtle">{t('delivery.kpiNote')}</p>

      <div className="flex flex-wrap items-center gap-2">
        {DELIVERY_VIEWS.map((v) => (
          <button
            key={v}
            onClick={() => setView(v)}
            aria-pressed={view === v}
            className={cn('flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors', view === v ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg', v === 'delayed' && !!contracts(v) && view !== v && 'border-danger/40 text-danger')}
          >
            {t(`delivery.view.${v}`)}
            {contracts(v) !== undefined && <span className="tabular-nums opacity-70">{contracts(v)}</span>}
          </button>
        ))}
        <div className="ml-auto flex w-full flex-wrap gap-2 sm:w-auto">
          {hq && data?.facilities && (
            <Select
              value={locationId}
              onChange={(e) => {
                const next = new URLSearchParams(params);
                if (e.target.value) next.set('locationId', e.target.value);
                else next.delete('locationId');
                setParams(next, { replace: true });
              }}
              aria-label={t('sales.col.facility')}
              className="w-full sm:w-56"
            >
              <option value="">{t('sales.allFacilities')}</option>
              {data.facilities.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} · {l.code}
                </option>
              ))}
            </Select>
          )}
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('delivery.search')} className="pl-9" aria-label={t('delivery.search')} />
          </div>
        </div>
      </div>

      <section className="card overflow-hidden">
        {isLoading ? (
          <div className="grid gap-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
        ) : !data?.items.length ? (
          <EmptyReservations title={search ? t('delivery.noMatch', { q: search }) : t(`delivery.empty.${view}`)} body={!search && view === 'todo' ? t('delivery.emptyTodoBody') : undefined} />
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((r) => (
              <li key={r.id}>
                <DeliveryItem r={r} hq={hq} today={data.today} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function DeliveryItem({ r, hq, today }: { r: DeliveryRow; hq: boolean; today: string }) {
  const { t } = useTranslation();
  const to = hq ? `/hq/reservations/${r.id}` : `/centre/reservations/${r.id}`;
  const steps: { key: string; label: string; when: string | null; warn?: boolean }[] = [
    { key: 'ordered', label: t('delivery.step.ordered'), when: r.orderedOn },
    { key: 'production', label: t('delivery.step.production'), when: r.productionStartedAt },
    { key: 'shipped', label: t('delivery.step.shipped'), when: r.shippedAt },
    r.deliveredOn ? { key: 'delivered', label: t('delivery.step.delivered'), when: r.deliveredOn } : { key: 'expected', label: t('delivery.step.expected'), when: r.expectedDeliveryOn, warn: r.delayed },
  ];
  const waitingDays = r.delayed && r.expectedDeliveryOn ? Math.round((Date.parse(today) - Date.parse(r.expectedDeliveryOn)) / 86_400_000) : 0;
  return (
    <div className={cn('grid gap-3 px-[var(--pad-card)] py-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.5fr)_250px] lg:items-center', r.stage === 'ready' && !hq && 'bg-success-soft/40')}>
      <div className="flex min-w-0 items-center gap-3">
        <PatientInitials p={r.patient} size={40} />
        <div className="grid min-w-0">
          <Link to={to} className="truncate font-medium hover:underline">
            {fullName(r.patient)}
          </Link>
          <span className="truncate text-xs text-muted">
            {r.number}
            {hq && ` · ${r.location.name}`}
          </span>
          <span className="mt-1">
            <DeliveryBadge stage={r.stage} delayed={r.delayed} />
          </span>
        </div>
      </div>

      <div className="grid min-w-0 gap-2">
        <ul className="grid gap-1">
          {r.devices.flatMap((d) =>
            (d.side === 'both' ? (['right', 'left'] as const) : [d.side]).map((ear) => {
              const serial = ear === 'right' ? d.serialRight : ear === 'left' ? d.serialLeft : null;
              return (
                <li key={`${d.lineId}-${ear}`} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
                  {ear && <SideTag side={ear} />}
                  <span className="min-w-0 truncate">{d.model ?? d.name}</span>
                  <span className={cn('font-mono text-[12px]', serial ? 'text-muted' : 'text-subtle')}>{serial ? `S/N ${serial}` : t('delivery.serialLater')}</span>
                </li>
              );
            }),
          )}
        </ul>
        <ol className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
          {steps.map((s) => (
            <li key={s.key} className={cn('flex items-center gap-1', s.warn ? 'font-semibold text-danger' : s.when ? 'text-muted' : 'text-subtle')}>
              {s.warn ? <AlertTriangle className="size-3" /> : s.when ? <CheckCircle2 className="size-3 text-success" /> : <span className="size-1.5 rounded-full bg-line" />}
              {s.label}
              <span className="tabular-nums">{s.when ? date(s.when) : '—'}</span>
            </li>
          ))}
        </ol>
        {r.delayed && <p className="text-[12px] text-danger">{t('delivery.lateBy', { count: waitingDays })}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
        {(r.stage === 'ready' || r.stage === 'delivered') && (
          <span className={cn('inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] font-medium', r.receiptPages ? 'bg-success-soft text-success' : 'bg-surface-3 text-muted')}>
            <Receipt className="size-3.5" />
            {r.receiptPages ? t('delivery.receiptIn', { count: r.receiptPages }) : t('delivery.receiptMissing')}
          </span>
        )}
        {r.carrier && r.stage === 'shipped' && (
          <span className="inline-flex items-center gap-1 text-[12px] text-muted">
            <Truck className="size-3.5" />
            {r.carrier}
            {r.tracking && <span className="font-mono">· {r.tracking}</span>}
          </span>
        )}
        <Button variant={r.stage === 'ready' && !hq ? 'primary' : 'secondary'} size="sm" asChild>
          <Link to={to}>
            {r.stage === 'ready' && !hq ? t('delivery.handOver') : t('delivery.open')}
            <ArrowRight />
          </Link>
        </Button>
      </div>
    </div>
  );
}
