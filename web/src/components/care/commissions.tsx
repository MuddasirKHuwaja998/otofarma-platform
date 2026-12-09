import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Hourglass,
  Landmark,
  Lock,
  MoreHorizontal,
  Percent,
  Receipt,
  Search,
  Sparkles,
  Store,
  Table2,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { m as motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Checkbox, CountUp, EmptyState, Skeleton, Tooltip } from '@/components/ui/misc';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/overlay';
import { ApiError, get, qs } from '@/lib/api';
import i18n from '@/lib/i18n';
import { date, intlLocale, money } from '@/lib/format';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { LAST_YEAR_BG, monthName, pct, THIS_YEAR_BG, TipRow, YearBars } from './charts';
import { fullName, PatientInitials } from './patients';
import { EmptyReservations } from './reservations';

// ---------------------------------------------------------------------------
// Types (as the API returns them)

export const COMMISSION_STATUSES = ['estimated', 'pending', 'accrued', 'approved', 'awaiting_payment', 'paid', 'cancelled'] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];

interface LocationBrief {
  id: string;
  name: string;
  code: string;
  town: string | null;
}

export interface RuleTermsShape {
  kind: string;
  value: number;
  base: string;
  products: string;
  itemName?: string | null;
}

export interface RuleSnapshot extends RuleTermsShape {
  name: string;
  itemId: string | null;
  locationId: string | null;
  eligibility: string;
  promo: boolean;
}

export interface CommissionItem {
  id: string;
  number: string | null;
  kind: 'commission' | 'adjustment';
  status: CommissionStatus;
  location: LocationBrief;
  contract: { id: string; number: string | null; date: string | null; status: string; totalCents: number } | null;
  patient: { code: string; firstName: string; lastName: string } | null;
  products: string[];
  rule: RuleSnapshot | null;
  units: number;
  baseCents: number;
  amountCents: number;
  contractValueCents: number | null;
  periodOn: string;
  accruedOn: string | null;
  approvedAt: string | null;
  payment: { id: string; number: string; status: string; paidOn: string | null; reference: string | null } | null;
  reason: string | null;
  cancelReason: string | null;
  relatedId: string | null;
  createdBy: string | null;
  lockVersion: number;
}

export interface CommissionSummary {
  expectedCents: number;
  estimatedCents: number;
  pendingCents: number;
  earnedCents: number;
  accruedCents: number;
  approvedCents: number;
  awaitingCents: number;
  paidCents: number;
  adjustmentsCents: number;
  cancelledCents: number;
  counts: Record<CommissionStatus, number>;
  adjustments: number;
  total: number;
}

export interface CommissionPerformance {
  year: number;
  monthly: { month: number; cents: number; count: number; paidCents: number }[];
  previous: { month: number; cents: number; count: number; paidCents: number }[];
  years: { year: number; cents: number; count: number }[];
}

export interface PaymentItem {
  id: string;
  number: string;
  status: 'awaiting' | 'paid' | 'cancelled';
  location: LocationBrief;
  totalCents: number;
  count: number;
  paidOn: string | null;
  reference: string | null;
  note: string | null;
  createdAt: string;
  createdBy: string | null;
  paidBy: string | null;
  cancelReason: string | null;
  from: string | null;
  to: string | null;
  lockVersion: number;
}

export interface AgreementItem {
  id: string;
  name: string;
  description: string | null;
  kind: string;
  value: number;
  base: string;
  products: string;
  itemName: string | null;
  eligibility: string;
  validFrom: string | null;
  validTo: string | null;
  promo: boolean;
  own: boolean;
  upcoming: boolean;
}

export interface FacilityCommissions extends CommissionSummary {
  location: LocationBrief;
}

export interface CommissionsResponse {
  year: number;
  items: CommissionItem[];
  more: number;
  summary: CommissionSummary;
  performance: CommissionPerformance;
  payments?: PaymentItem[];
  agreement?: AgreementItem[];
  facilities?: FacilityCommissions[];
  counts?: { toApprove: number; toApproveCents: number; readyToPay: number; readyCents: number; awaitingCents: number };
}

// ---------------------------------------------------------------------------
// Words and badges

const STATUS_TONE: Record<CommissionStatus, Tone> = {
  estimated: 'outline',
  pending: 'neutral',
  accrued: 'accent',
  approved: 'accent',
  awaiting_payment: 'warning',
  paid: 'success',
  cancelled: 'neutral',
};

export function CommissionStatusBadge({ status }: { status: CommissionStatus }) {
  const { t } = useTranslation();
  return (
    <Badge tone={STATUS_TONE[status]} dot={status === 'pending' || status === 'accrued' || status === 'awaiting_payment'} className={status === 'cancelled' ? 'line-through decoration-1' : undefined}>
      {t(`commission.status.${status}`)}
    </Badge>
  );
}

const PAYMENT_TONE: Record<PaymentItem['status'], Tone> = { awaiting: 'warning', paid: 'success', cancelled: 'neutral' };
export function PaymentStatusBadge({ status }: { status: PaymentItem['status'] }) {
  const { t } = useTranslation();
  return (
    <Badge tone={PAYMENT_TONE[status]} dot={status === 'awaiting'}>
      {t(`commission.payStatus.${status}`)}
    </Badge>
  );
}

const pctText = (bp: number) => `${(bp / 100).toLocaleString(intlLocale(), { maximumFractionDigits: 2 })}%`;

/** "10% of the net price" / "€150.00 per hearing aid": a rule's terms as the facility reads them. */
export function ruleTerms(r: RuleTermsShape) {
  const t = i18n.t.bind(i18n);
  if (r.kind === 'percent') return t(r.base === 'gross' ? 'commission.terms.percentGross' : 'commission.terms.percentNet', { pct: pctText(r.value) });
  return t(r.products === 'hearing_aids' ? 'commission.terms.fixedAid' : 'commission.terms.fixedUnit', { amount: money(r.value) });
}

/** What a rule covers: every product, a family, or one product of the price list. */
export function ruleProducts(r: RuleTermsShape) {
  const t = i18n.t.bind(i18n);
  return r.products === 'item' ? (r.itemName ?? t('commission.products.item')) : t(`commission.products.${r.products}`);
}

/** Server errors carry a code; say it in the reader's language when we know it. */
export function commissionError(e: unknown) {
  if (e instanceof ApiError) {
    const code = Array.isArray(e.details) ? (e.details as { code?: string }[])[0]?.code : undefined;
    if (e.status === 409) return i18n.t('errors.conflict');
    if (code && i18n.exists(`commission.error.${code}`)) return i18n.t(`commission.error.${code}`);
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

// ---------------------------------------------------------------------------
// Headline figures

function Kpi({ label, value, sub, icon: Icon, hue, onClick, active, delay = 0 }: { label: string; value: number | undefined; sub?: ReactNode; icon: LucideIcon; hue: string; onClick?: () => void; active?: boolean; delay?: number }) {
  const body = (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.3 }} className={cn('card group relative h-full overflow-hidden p-4 text-left sm:p-5', onClick && 'hover-lift', active && 'ring-2 ring-accent/50')}>
      <div className="pointer-events-none absolute -right-6 -top-6 size-24 rounded-full opacity-[0.12] blur-xl" style={{ background: hue }} />
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-medium leading-snug text-muted">{label}</span>
        <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in oklch, ${hue} 16%, transparent)`, color: hue }}>
          <Icon className="size-4" />
        </span>
      </div>
      <div className="mt-3 truncate text-[20px] font-semibold leading-none tracking-[-0.03em] tabular-nums sm:text-[26px]">{value === undefined ? '—' : <CountUp value={value} format={(n) => money(Math.round(n))} />}</div>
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

/** Four cards (expected, earned, still to be paid, paid) and a strip with every status, which filters the list. */
export function CommissionFigures({ s, status, onStatus, periodLabel }: { s: CommissionSummary | undefined; status: string; onStatus: (v: string) => void; periodLabel: string }) {
  const { t } = useTranslation();
  const toPay = s ? s.accruedCents + s.approvedCents + s.awaitingCents : undefined;
  const pick = (v: string) => onStatus(status === v ? '' : v);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi label={t('commission.kpi.expected')} value={s?.expectedCents} sub={s ? t('commission.kpi.expectedSub', { estimated: money(s.estimatedCents), pending: money(s.pendingCents) }) : undefined} icon={Hourglass} hue="oklch(0.6 0.1 65)" onClick={() => pick('expected')} active={status === 'expected'} />
        <Kpi
          label={t('commission.kpi.earned')}
          value={s?.earnedCents}
          sub={s ? (s.adjustments ? t('commission.kpi.earnedAdj', { period: periodLabel, amount: money(s.adjustmentsCents) }) : t('commission.kpi.earnedSub', { period: periodLabel })) : undefined}
          icon={CircleDollarSign}
          hue="oklch(0.52 0.11 155)"
          onClick={() => pick('earned')}
          active={status === 'earned'}
          delay={0.04}
        />
        <Kpi label={t('commission.kpi.toPay')} value={toPay} sub={s ? t('commission.kpi.toPaySub', { amount: money(s.awaitingCents) }) : undefined} icon={Wallet} hue="oklch(0.5 0.13 255)" onClick={() => pick('approved')} active={status === 'approved'} delay={0.08} />
        <Kpi label={t('commission.kpi.paid')} value={s?.paidCents} sub={s ? t('commission.kpi.paidSub', { count: s.counts.paid }) : undefined} icon={Landmark} hue="oklch(0.55 0.1 205)" onClick={() => pick('paid')} active={status === 'paid'} delay={0.12} />
      </div>
      {s && s.total > 0 && (
        <div className="scroll-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label={t('commission.byStatus')}>
          {COMMISSION_STATUSES.map((st) => {
            const n = s.counts[st];
            if (!n && st !== 'accrued') return null;
            const cents = st === 'estimated' ? s.estimatedCents : st === 'pending' ? s.pendingCents : st === 'accrued' ? s.accruedCents : st === 'approved' ? s.approvedCents : st === 'awaiting_payment' ? s.awaitingCents : st === 'paid' ? s.paidCents : s.cancelledCents;
            return (
              <button
                key={st}
                type="button"
                onClick={() => pick(st)}
                aria-pressed={status === st}
                className={cn('flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] transition-colors', status === st ? 'border-accent bg-accent-soft text-fg' : 'border-line bg-surface hover:bg-surface-2')}
              >
                <span className="font-medium">{t(`commission.status.${st}`)}</span>
                <span className="rounded-full bg-surface-3 px-1.5 text-[11px] font-semibold tabular-nums text-muted">{n}</span>
                <span className={cn('tabular-nums', st === 'cancelled' ? 'text-subtle line-through' : 'text-muted')}>{money(cents)}</span>
              </button>
            );
          })}
          {s.adjustments > 0 && (
            <button type="button" onClick={() => pick('adjustments')} aria-pressed={status === 'adjustments'} className={cn('flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] transition-colors', status === 'adjustments' ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:bg-surface-2')}>
              <span className="font-medium">{t('commission.adjustments')}</span>
              <span className="rounded-full bg-surface-3 px-1.5 text-[11px] font-semibold tabular-nums text-muted">{s.adjustments}</span>
              <span className="tabular-nums text-muted">{money(s.adjustmentsCents)}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Earned month by month

export function EarningsChart({ perf, onYear }: { perf: CommissionPerformance; onYear: (y: number) => void }) {
  const { t } = useTranslation();
  const [table, setTable] = useState(false);
  const thisYear = new Date().getFullYear();
  const years = [...new Set([thisYear, perf.year, ...perf.years.map((y) => y.year)])].sort((a, b) => b - a);
  const hasPrev = perf.previous.some((m) => m.cents !== 0);
  const total = perf.monthly.reduce((s, m) => s + m.cents, 0);
  const prevTotal = perf.previous.reduce((s, m) => s + m.cents, 0);
  const paid = perf.monthly.reduce((s, m) => s + m.paidCents, 0);
  return (
    <section className="card p-[var(--pad-card)]">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-0.5">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold">
            <BarChart3 className="size-4 text-accent-text" />
            {t('commission.chart.title')}
          </h2>
          <p className="text-[13px] text-muted">
            {t('commission.chart.total', { year: perf.year, amount: money(total) })}
            {hasPrev && prevTotal > 0 && <span className="text-subtle"> · {t('sales.chart.vsPrev', { change: pct(total, prevTotal), year: perf.year - 1 })}</span>}
            {paid > 0 && <span className="text-subtle"> · {t('commission.chart.paid', { amount: money(paid), year: perf.year })}</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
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
                <th className="py-2 text-right font-medium">{t('commission.kpi.earned')}</th>
                <th className="py-2 text-right font-medium">{t('commission.chart.entries')}</th>
                <th className="py-2 text-right font-medium">{t('commission.chart.paidCol')}</th>
                {hasPrev && <th className="py-2 text-right font-medium">{perf.year - 1}</th>}
              </tr>
            </thead>
            <tbody>
              {perf.monthly.map((m, i) => (
                <tr key={m.month} className="border-b border-line/60">
                  <td className="py-1.5 capitalize">{monthName(m.month, 'long')}</td>
                  <td className="py-1.5 text-right tabular-nums">{money(m.cents)}</td>
                  <td className="py-1.5 text-right tabular-nums">{m.count}</td>
                  <td className="py-1.5 text-right tabular-nums text-muted">{m.paidCents ? money(m.paidCents) : '—'}</td>
                  {hasPrev && <td className="py-1.5 text-right tabular-nums text-muted">{money(perf.previous[i]!.cents)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <YearBars
          year={perf.year}
          current={perf.monthly.map((m) => m.cents)}
          previous={hasPrev ? perf.previous.map((m) => m.cents) : null}
          ariaLabel={t('commission.chart.aria', { year: perf.year, amount: money(total) })}
          emptyText={t('commission.chart.empty', { year: perf.year })}
          tooltip={(i) => {
            const m = perf.monthly[i]!;
            return (
              <>
                <TipRow swatch="this" label={t('commission.kpi.earned')} value={money(m.cents)} />
                <p className="text-muted">{t('commission.chart.entriesN', { count: m.count })}</p>
                {m.paidCents > 0 && <TipRow label={t('commission.chart.paidIn')} value={money(m.paidCents)} muted />}
                {hasPrev && (
                  <div className="mt-1.5 border-t border-line pt-1.5">
                    <TipRow swatch="last" label={perf.year - 1} value={money(perf.previous[i]!.cents)} muted />
                  </div>
                )}
              </>
            );
          }}
        />
      )}
      {perf.years.length > 0 && (
        <div className="mt-4 grid gap-2 border-t border-line pt-3">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-subtle">{t('commission.chart.annual')}</p>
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
                  <span className="text-[15px] font-semibold tabular-nums">{money(yy.cents)}</span>
                  <span className="text-[11.5px] text-subtle">
                    {t('commission.chart.entriesN', { count: yy.count })}
                    {prev && prev.cents > 0 && ` · ${pct(yy.cents, prev.cents)}`}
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

// ---------------------------------------------------------------------------
// Filters (kept in the address, so a filtered view can be shared or reopened)

const FILTER_KEYS = ['year', 'month', 'status', 'q', 'locationId'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

export function useCommissionFilters(hq: boolean) {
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
  const query = Object.fromEntries(FILTER_KEYS.filter((k) => f[k] && (hq || k !== 'locationId')).map((k) => [k, f[k]]));
  const active = (['month', 'status', 'q'] as const).filter((k) => f[k]).length;
  const clear = () => set({ month: '', status: '', q: '' });
  return { f, set, query, active, clear };
}

const capitalise = (s: string) => s.charAt(0).toLocaleUpperCase(intlLocale()) + s.slice(1);

export function periodText(year: number, month: string) {
  return month ? `${monthName(Number(month), 'long')} ${year}` : String(year);
}

/** Search, year, month and status in one row, with the statement download at the end. */
export function CommissionFilters({ f, set, active, clear, year, years, statement, busy, extra }: { f: Record<FilterKey, string>; set: (p: Partial<Record<FilterKey, string>>) => void; active: number; clear: () => void; year: number; years: number[]; statement?: ReactNode; busy?: boolean; extra?: ReactNode }) {
  const { t } = useTranslation();
  const [q, setQ] = useState(f.q);
  useEffect(() => {
    const id = setTimeout(() => q.trim() !== f.q && set({ q: q.trim() }), 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const allYears = [...new Set([new Date().getFullYear(), year, ...years])].sort((a, b) => b - a);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2 border-b border-line px-[var(--pad-card)] py-3 sm:flex sm:flex-wrap sm:items-center">
      <div className="relative w-full min-w-0 sm:w-auto sm:min-w-[220px] sm:flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('commission.search')} className="pl-9" aria-label={t('commission.search')} />
      </div>
      <Select value={String(year)} onChange={(e) => set({ year: e.target.value })} aria-label={t('sales.chart.year')} className="w-full sm:w-[100px]">
        {allYears.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </Select>
      <Select value={f.month} onChange={(e) => set({ month: e.target.value })} aria-label={t('commission.month')} className="w-full sm:w-[150px]">
        <option value="">{t('commission.allMonths')}</option>
        {Array.from({ length: 12 }, (_, i) => (
          <option key={i} value={i + 1}>
            {capitalise(monthName(i + 1, 'long'))}
          </option>
        ))}
      </Select>
      <Select value={f.status} onChange={(e) => set({ status: e.target.value })} aria-label={t('commission.statusFilter')} className="w-full sm:w-[190px]">
        <option value="">{t('commission.anyStatus')}</option>
        <option value="expected">{t('commission.kpi.expected')}</option>
        <option value="earned">{t('commission.kpi.earned')}</option>
        {COMMISSION_STATUSES.map((s) => (
          <option key={s} value={s}>
            {t(`commission.status.${s}`)}
          </option>
        ))}
        <option value="adjustments">{t('commission.adjustments')}</option>
      </Select>
      {active > 0 && (
        <Button variant="ghost" size="sm" onClick={() => (clear(), setQ(''))} className="justify-self-start">
          <X />
          {t('sales.clear', { count: active })}
        </Button>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 sm:ml-auto">
        {busy && <span className="text-xs text-subtle">{t('sales.updating')}</span>}
        {extra}
        {statement}
      </div>
    </div>
  );
}

/** The statement for what is on screen, as PDF or Excel. */
export function StatementMenu({ href, label, hint, disabled, size = 'sm' }: { href: (format: 'pdf' | 'xlsx') => string; label?: string; hint?: string; disabled?: boolean; size?: 'sm' | 'md' }) {
  const { t } = useTranslation();
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="secondary" size={size} disabled={disabled}>
          <Download />
          {label ?? t('commission.statement')}
        </Button>
      </MenuTrigger>
      <MenuContent>
        {hint && <MenuLabel>{hint}</MenuLabel>}
        <MenuItem onSelect={() => window.location.assign(href('pdf'))}>
          <FileText />
          {t('commission.statementPdf')}
        </MenuItem>
        <MenuItem onSelect={() => window.location.assign(href('xlsx'))}>
          <FileSpreadsheet />
          {t('commission.statementXlsx')}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

export const statementLang = () => (i18n.language.startsWith('en') ? 'en' : 'it');
export const withLang = (base: string, params: Record<string, string>, format: 'pdf' | 'xlsx') => `${base}${qs({ ...params, format, lang: statementLang() })}`;

// ---------------------------------------------------------------------------
// The transactions (brief 9.2)

function RuleCell({ c }: { c: CommissionItem }) {
  const { t } = useTranslation();
  if (c.kind === 'adjustment') {
    return (
      <span className="grid min-w-0 gap-0.5">
        <span className="flex items-center gap-1.5 font-medium">
          <Receipt className="size-3.5 shrink-0 text-muted" />
          {c.relatedId ? t('commission.reversal') : t('commission.adjustment')}
        </span>
        {c.reason && <span className="line-clamp-2 text-xs text-muted">{c.reason}</span>}
      </span>
    );
  }
  return (
    <span className="grid min-w-0 gap-0.5">
      <span className="truncate">{c.products.join(', ') || '—'}</span>
      {c.rule && (
        <span className="flex min-w-0 flex-wrap items-center gap-1 text-xs text-muted">
          {c.rule.promo && <Sparkles className="size-3 shrink-0 text-warning" aria-label={t('commission.promo')} />}
          <span className="truncate" title={c.rule.name}>
            {c.rule.name}
          </span>
          <span className="text-subtle">· {ruleTerms(c.rule)}</span>
        </span>
      )}
    </span>
  );
}

function AmountCell({ c }: { c: CommissionItem }) {
  const { t } = useTranslation();
  const negative = c.amountCents < 0;
  return (
    <span className="grid justify-items-end gap-0.5">
      <span className={cn('font-semibold tabular-nums', negative && 'text-danger', c.status === 'cancelled' && 'font-normal text-subtle line-through decoration-1', (c.status === 'estimated' || c.status === 'pending') && 'font-medium text-muted')}>{money(c.amountCents)}</span>
      {c.kind === 'commission' && c.units > 0 && <span className="text-[11.5px] text-subtle">{c.rule?.kind === 'percent' ? t('commission.onBase', { amount: money(c.baseCents) }) : t('commission.unitsN', { count: c.units })}</span>}
    </span>
  );
}

function StatusCell({ c }: { c: CommissionItem }) {
  const { t } = useTranslation();
  return (
    <span className="grid justify-items-start gap-1">
      <CommissionStatusBadge status={c.status} />
      {c.status === 'pending' && c.rule && <span className="text-[11.5px] text-subtle">{t(`commission.waitingFor.${c.rule.eligibility}`)}</span>}
      {c.status === 'cancelled' && c.cancelReason && (
        <Tooltip content={c.cancelReason}>
          <span className="max-w-[170px] cursor-help truncate text-[11.5px] text-subtle underline decoration-dotted underline-offset-2">{c.cancelReason}</span>
        </Tooltip>
      )}
      {c.payment && c.status !== 'cancelled' && (
        <span className="text-[11.5px] text-muted">
          {c.payment.number}
          {c.payment.paidOn && ` · ${date(c.payment.paidOn)}`}
        </span>
      )}
    </span>
  );
}

export function CommissionTable({
  items,
  hq,
  selected,
  onToggle,
  onToggleAll,
  actions,
}: {
  items: CommissionItem[];
  hq: boolean;
  selected?: Set<string>;
  onToggle?: (id: string) => void;
  onToggleAll?: (ids: string[], on: boolean) => void;
  actions?: (c: CommissionItem) => ReactNode;
}) {
  const { t } = useTranslation();
  const contractLink = (c: CommissionItem) => (c.contract ? (hq ? `/hq/reservations/${c.contract.id}` : `/centre/reservations/${c.contract.id}`) : null);
  const selectable = items.filter((c) => c.status === 'accrued').map((c) => c.id);
  const allOn = !!selectable.length && selectable.every((id) => selected?.has(id));
  return (
    <>
      <div className="scroll-thin hidden overflow-x-auto lg:block">
        <table className="w-full min-w-[1040px] text-sm">
          <thead>
            <tr className="border-b border-line bg-surface-2/60 text-left text-[12px] text-muted">
              {selected && (
                <th className="w-10 py-2.5 pl-4">
                  <Checkbox checked={allOn} onCheckedChange={(v) => onToggleAll?.(selectable, v)} label={t('commission.selectAll')} className={cn(!selectable.length && 'invisible')} />
                </th>
              )}
              <th className={cn('py-2.5 font-medium', selected ? 'px-2.5' : 'px-4')}>{t('commission.col.entry')}</th>
              <th className="px-2.5 py-2.5 font-medium">{hq ? t('commission.col.contractHq') : t('commission.col.contract')}</th>
              <th className="px-2.5 py-2.5 font-medium">{t('commission.col.patient')}</th>
              <th className="px-2.5 py-2.5 font-medium">{t('commission.col.products')}</th>
              <th className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium">{t('commission.col.value')}</th>
              <th className="px-2.5 py-2.5 text-right font-medium">{t('commission.col.amount')}</th>
              <th className="px-2.5 py-2.5 font-medium">{t('commission.col.status')}</th>
              {actions && <th className="w-12 px-2 py-2.5" />}
            </tr>
          </thead>
          <tbody>
            {items.map((c) => {
              const link = contractLink(c);
              return (
                <tr key={c.id} className={cn('border-b border-line/70 align-top transition-colors last:border-0 hover:bg-surface-2/60', selected?.has(c.id) && 'bg-accent-soft/60 hover:bg-accent-soft/70', c.status === 'cancelled' && 'text-muted')}>
                  {selected && (
                    <td className="py-3 pl-4">
                      {c.status === 'accrued' ? <Checkbox checked={selected.has(c.id)} onCheckedChange={() => onToggle?.(c.id)} label={t('commission.select', { number: c.number ?? '' })} /> : null}
                    </td>
                  )}
                  <td className={cn('whitespace-nowrap py-3', selected ? 'px-2.5' : 'px-4')}>
                    <span className={cn('font-medium tabular-nums', !c.number && 'text-muted')}>{c.number ?? t('commission.estimate')}</span>
                    <p className="mt-0.5 text-xs text-subtle">{date(c.periodOn)}</p>
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-3">
                    {c.contract && link ? (
                      <Link to={link} className="font-medium tabular-nums hover:underline">
                        {c.contract.number}
                      </Link>
                    ) : (
                      <span className="text-subtle">—</span>
                    )}
                    {c.contract?.date && <p className="mt-0.5 text-xs text-subtle">{date(c.contract.date)}</p>}
                    {hq && (
                      <p className="mt-1 flex max-w-[170px] items-center gap-1 text-xs text-muted" title={`${c.location.name} · ${c.location.code}`}>
                        <Store className="size-3 shrink-0" />
                        <span className="truncate">{c.location.name}</span>
                      </p>
                    )}
                  </td>
                  <td className="min-w-[150px] px-2.5 py-3">
                    {c.patient ? (
                      hq ? (
                        <span className="tabular-nums text-muted">{c.patient.code}</span>
                      ) : (
                        <span className="flex min-w-0 items-center gap-2">
                          <PatientInitials p={c.patient} size={28} className="text-[10.5px]" />
                          <span className="grid min-w-0">
                            <span className="truncate font-medium">{fullName(c.patient)}</span>
                            <span className="truncate text-xs text-subtle">{c.patient.code}</span>
                          </span>
                        </span>
                      )
                    ) : (
                      <span className="text-subtle">—</span>
                    )}
                  </td>
                  <td className="min-w-[200px] max-w-[300px] px-2.5 py-3">
                    <RuleCell c={c} />
                  </td>
                  <td className="whitespace-nowrap px-2.5 py-3 text-right tabular-nums text-muted">{c.contractValueCents !== null ? money(c.contractValueCents) : '—'}</td>
                  <td className="whitespace-nowrap px-2.5 py-3 text-right">
                    <AmountCell c={c} />
                  </td>
                  <td className="min-w-[150px] px-2.5 py-3">
                    <StatusCell c={c} />
                  </td>
                  {actions && <td className="px-2 py-2.5 text-right">{actions(c)}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Phones and tablets */}
      <ul className="divide-y divide-line lg:hidden">
        {items.map((c) => (
          <li key={c.id} className={cn('grid gap-2 px-[var(--pad-card)] py-3', selected?.has(c.id) && 'bg-accent-soft/60')}>
            <div className="flex items-start gap-3">
              {selected && c.status === 'accrued' && <Checkbox checked={selected.has(c.id)} onCheckedChange={() => onToggle?.(c.id)} label={t('commission.select', { number: c.number ?? '' })} className="mt-1" />}
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex flex-wrap items-center gap-x-2 text-[13px]">
                  <span className={cn('font-medium tabular-nums', !c.number && 'text-muted')}>{c.number ?? t('commission.estimate')}</span>
                  <span className="text-xs text-subtle">{date(c.periodOn)}</span>
                </span>
                <span className="truncate text-xs text-muted">
                  {c.contract?.number ?? (c.kind === 'adjustment' ? t('commission.adjustment') : '—')}
                  {c.patient && ` · ${hq ? c.patient.code : fullName(c.patient)}`}
                  {hq && ` · ${c.location.name}`}
                </span>
              </div>
              <AmountCell c={c} />
              {actions && actions(c)}
            </div>
            <div className="text-[13px]">
              <RuleCell c={c} />
            </div>
            <StatusCell c={c} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** A row's menu at head office: open the contract, cancel or reverse. */
export function RowMenu({ c, onCancel }: { c: CommissionItem; onCancel?: (c: CommissionItem) => void }) {
  const { t } = useTranslation();
  const canCancel = c.status !== 'cancelled' && !(c.kind === 'adjustment' && c.status === 'paid');
  if (!c.contract && !canCancel) return null;
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={t('commission.actionsFor', { number: c.number ?? t('commission.estimate') })}>
          <MoreHorizontal />
        </Button>
      </MenuTrigger>
      <MenuContent>
        {c.contract && (
          <MenuItem onSelect={() => window.location.assign(`/hq/reservations/${c.contract!.id}`)}>
            <FileText />
            {t('commission.openContract', { number: c.contract.number })}
          </MenuItem>
        )}
        {c.contract && canCancel && <MenuSeparator />}
        {canCancel && onCancel && (
          <MenuItem danger onSelect={() => onCancel(c)}>
            <Ban />
            {c.status === 'paid' ? t('commission.reverse') : t('commission.cancel')}
          </MenuItem>
        )}
      </MenuContent>
    </Menu>
  );
}

// ---------------------------------------------------------------------------
// Payments

export function PaymentsTable({ payments, hq, actions, onOpen }: { payments: PaymentItem[]; hq: boolean; actions?: (p: PaymentItem) => ReactNode; onOpen?: (p: PaymentItem) => void }) {
  const { t } = useTranslation();
  const statementHref = (p: PaymentItem) => (format: 'pdf' | 'xlsx') => withLang(`/api/commission-payments/${p.id}/statement`, {}, format);
  if (!payments.length) return <EmptyReservations title={t('commission.noPayments')} body={hq ? t('commission.noPaymentsHq') : t('commission.noPaymentsBody')} />;
  return (
    <ul className="divide-y divide-line">
      {payments.map((p) => (
        <li key={p.id} className={cn('grid gap-3 px-[var(--pad-card)] py-3.5 lg:items-center', hq ? 'lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_400px]' : 'lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_150px]')}>
          <div className="flex min-w-0 items-start gap-3">
            <span className={cn('mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl', p.status === 'paid' ? 'bg-success-soft text-success' : p.status === 'awaiting' ? 'bg-warning-soft text-warning' : 'bg-surface-3 text-subtle')}>
              {p.status === 'paid' ? <CheckCircle2 className="size-4" /> : p.status === 'awaiting' ? <Clock className="size-4" /> : <Ban className="size-4" />}
            </span>
            <div className="grid min-w-0 gap-0.5">
              <span className="flex flex-wrap items-center gap-2">
                {onOpen ? (
                  <button type="button" onClick={() => onOpen(p)} className="font-semibold tabular-nums hover:underline">
                    {p.number}
                  </button>
                ) : (
                  <span className="font-semibold tabular-nums">{p.number}</span>
                )}
                <PaymentStatusBadge status={p.status} />
              </span>
              {hq && (
                <span className="flex items-center gap-1 truncate text-xs text-muted">
                  <Store className="size-3 shrink-0" />
                  {p.location.name} · {p.location.code}
                </span>
              )}
              <span className="text-xs text-subtle">
                {p.from && p.to ? t('commission.payPeriod', { from: date(p.from), to: date(p.to) }) : t('commission.payCreated', { date: date(p.createdAt) })} · {t('commission.entriesN', { count: p.count })}
              </span>
            </div>
          </div>
          <div className="grid gap-0.5 pl-12 text-[13px] lg:pl-0">
            <span className="text-[17px] font-semibold tabular-nums">{money(p.totalCents)}</span>
            {p.status === 'paid' ? (
              <span className="text-xs text-muted">
                {t('commission.paidOnRef', { date: date(p.paidOn), reference: p.reference })}
              </span>
            ) : p.status === 'cancelled' ? (
              <span className="line-clamp-1 text-xs text-subtle">{p.cancelReason}</span>
            ) : (
              <span className="text-xs text-muted">{t('commission.awaitingTransfer')}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-12 lg:justify-end lg:pl-0">
            {actions?.(p)}
            {p.status !== 'cancelled' && <StatementMenu href={statementHref(p)} label={t('commission.statementShort')} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// The facility's agreement (read only)

export function AgreementList({ items }: { items: AgreementItem[] }) {
  const { t } = useTranslation();
  return (
    <section className="card grid content-start gap-3 p-[var(--pad-card)]">
      <div className="grid gap-0.5">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold">
          <Percent className="size-4 text-accent-text" />
          {t('commission.agreement.title')}
        </h2>
        <p className="text-[13px] text-muted">{t('commission.agreement.subtitle')}</p>
      </div>
      {!items.length ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-muted">{t('commission.agreement.none')}</p>
      ) : (
        <ul className="grid gap-2">
          {items.map((a) => (
            <li key={a.id} className={cn('grid gap-1 rounded-xl border px-3.5 py-3', a.own ? 'border-accent/40 bg-accent-soft/50' : 'border-line')}>
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 text-[13.5px] font-semibold leading-snug">{a.name}</span>
                <span className="shrink-0 text-[13.5px] font-semibold tabular-nums">{ruleTerms(a)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                <span>{ruleProducts(a)}</span>
                <span className="text-subtle">·</span>
                <span>{t(`commission.eligibility.${a.eligibility}`)}</span>
                {a.own && <Badge tone="accent">{t('commission.agreement.own')}</Badge>}
                {a.promo && (
                  <Badge tone="warning" className="gap-1">
                    <Sparkles className="size-3" />
                    {t('commission.promo')}
                  </Badge>
                )}
                {a.upcoming && <Badge tone="outline">{t('commission.agreement.from', { date: date(a.validFrom) })}</Badge>}
              </div>
              {(a.validTo || (a.validFrom && !a.upcoming)) && (
                <span className="flex items-center gap-1 text-[11.5px] text-subtle">
                  <CalendarClock className="size-3" />
                  {a.validFrom && a.validTo ? t('commission.validRange', { from: date(a.validFrom), to: date(a.validTo) }) : a.validTo ? t('commission.validUntil', { date: date(a.validTo) }) : t('commission.validFrom', { date: date(a.validFrom) })}
                </span>
              )}
              {a.description && <p className="text-xs leading-relaxed text-muted">{a.description}</p>}
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11.5px] leading-relaxed text-subtle">{t('commission.agreement.note')}</p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Loading and empty states

export function ListSkeleton() {
  return <div className="grid gap-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>;
}

export function useCommissions(endpoint: string, query: Record<string, string>, key: string) {
  return useQuery({ queryKey: ['commissions', key, query], queryFn: () => get<CommissionsResponse>(`${endpoint}${qs(query)}`), placeholderData: (p) => p });
}

// ---------------------------------------------------------------------------
// On a catalogue product: the rules that apply to it (brief 9.1)

export function ItemCommissionRules({ itemId, canManage }: { itemId: string; canManage: boolean }) {
  const { t } = useTranslation();
  const { data, isLoading } = useQuery({
    queryKey: ['commission-rules', 'item', itemId],
    queryFn: () => get<{ items: (AgreementItem & { active: boolean; location: { name: string } | null })[] }>(`/api/hq/commission-rules?itemId=${itemId}`),
  });
  return (
    <fieldset className="grid gap-2 rounded-2xl border border-line bg-surface-2/40 p-4">
      <legend className="px-1 text-[13px] font-semibold">{t('commission.item.title')}</legend>
      <p className="-mt-1 text-xs text-muted">{t('commission.item.hint')}</p>
      {isLoading ? (
        <Skeleton className="h-12 rounded-xl" />
      ) : !data?.items.length ? (
        <p className="text-[13px] text-muted">{t('commission.item.none')}</p>
      ) : (
        <ul className="grid gap-1.5">
          {data.items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-[13px]">
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="font-medium">{r.name}</span>
                {r.promo && <Sparkles className="size-3.5 text-warning" aria-label={t('commission.promo')} />}
                <span className="text-xs text-muted">· {r.location ? r.location.name : t('commission.rules.network')}</span>
              </span>
              <span className="font-semibold tabular-nums">{ruleTerms(r)}</span>
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <Link to="/hq/commissions/rules" className="justify-self-start text-[13px] font-medium text-accent-text hover:underline">
          {t('commission.item.manage')}
        </Link>
      )}
    </fieldset>
  );
}

/** Shown instead of the page to someone without access who opens its address directly. */
export function useCommissionAccess(permission: 'commission.view' | 'commission.manage') {
  const { data } = useSession();
  return !data || !!data.permissions?.includes(permission);
}

export function NoCommissionAccess({ hq }: { hq: boolean }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon={<Lock className="size-5" />}
      title={t('commission.noAccess')}
      body={hq ? t('commission.noAccessHq') : t('commission.noAccessShop')}
      action={
        <Button variant="secondary" asChild>
          <Link to={hq ? '/hq' : '/centre'}>{t('commission.backHome')}</Link>
        </Button>
      }
      className="mt-10"
    />
  );
}
