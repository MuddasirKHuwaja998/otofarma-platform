import {
  areaName,
  chartFraction,
  chartOf,
  readingOf,
  referenceOf,
  screenTest,
  testSources,
  type ScreenArea,
  type ScreenPerson,
  type ScreenResult,
} from '@oto/shared/screening';
import {
  AlertTriangle,
  Bean,
  Bone,
  Brain,
  ChevronDown,
  Droplet,
  Droplets,
  Ear,
  ExternalLink,
  Eye,
  Footprints,
  Hand,
  HeartHandshake,
  HeartPulse,
  Smile,
  Stethoscope,
  Venus,
  Wind,
  Wine,
  type LucideIcon,
} from 'lucide-react';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import type { PatientBrief } from '@/components/care/types';
import type { CheckupFile } from '@/lib/s112Report';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------------------
// What the server sends

export interface CheckupCharge {
  id: string;
  service: string;
  area: string | null;
  amountCents: number;
  status: 'due' | 'paid' | 'cancelled';
  paidAt: string | null;
  paidMethod: string | null;
  note: string | null;
  parentId: string | null;
  createdAt: string;
}

export interface SavedResult {
  result: ScreenResult;
  alert: boolean;
  doneAt: string;
  doneByName: string | null;
}

export interface Checkup {
  id: string;
  number: string;
  status: 'open' | 'completed' | 'cancelled';
  trial: boolean;
  engine: string;
  person: ScreenPerson;
  tests: string[];
  skipped: string[];
  pending: string[];
  results: Record<string, SavedResult>;
  charges: { areas: CheckupCharge[]; consult: CheckupCharge | null } | null;
  /** Exams and documents attached (Miko's "Esami e documenti"), in the order they were attached. */
  files: CheckupFile[];
  patient: (PatientBrief & { birthDate: string | null; sex: string | null; birthPlace?: string | null }) | null;
  location: { id: string; name: string; code: string; town: string | null } | null;
  operatorName: string | null;
  startedAt: string;
  completedAt: string | null;
  cancelReason: string | null;
  can: { edit: boolean; complete: boolean; cancel: boolean };
}

export interface CheckupRow {
  id: string;
  number: string;
  status: Checkup['status'];
  trial: boolean;
  tests: number;
  done: number;
  alerts: number;
  areas: ScreenArea[];
  doneAreas: string[];
  startedAt: string;
  completedAt: string | null;
  patient: PatientBrief;
  location: { id: string; name: string; code: string; town: string | null };
}

// ---------------------------------------------------------------------------
// Areas

export const AREA_ICON: Record<ScreenArea, LucideIcon> = {
  ear: Ear,
  eye: Eye,
  met: Droplet,
  heart: HeartPulse,
  kidney: Bean,
  walk: Footprints,
  skin: Hand,
  lungs: Wind,
  mouth: Smile,
  bone: Bone,
  general: Stethoscope,
  bladder: Droplets,
  brain: Brain,
  mind: HeartHandshake,
  habits: Wine,
  women: Venus,
};

/** One hue per area, spread around the colour wheel, for the area's icon. */
const AREA_HUE: Record<ScreenArea, number> = {
  ear: 160,
  eye: 290,
  met: 75,
  heart: 20,
  kidney: 45,
  walk: 230,
  skin: 55,
  lungs: 205,
  mouth: 330,
  bone: 100,
  general: 150,
  bladder: 250,
  brain: 310,
  mind: 350,
  habits: 0,
  women: 340,
};

export const hueStyle = (a: ScreenArea) => ({ '--h': AREA_HUE[a] }) as CSSProperties;

export function AreaIcon({ area, size = 40, className }: { area: ScreenArea; size?: number; className?: string }) {
  const Icon = AREA_ICON[area];
  return (
    <span
      style={{ ...hueStyle(area), width: size, height: size }}
      className={cn('grid shrink-0 place-items-center rounded-xl bg-[oklch(0.95_0.045_var(--h))] text-[oklch(0.45_0.13_var(--h))] dark:bg-[oklch(0.32_0.06_var(--h))] dark:text-[oklch(0.86_0.08_var(--h))]', className)}
      aria-hidden
    >
      <Icon style={{ width: size * 0.5, height: size * 0.5 }} strokeWidth={1.9} />
    </span>
  );
}

export const HUE = 'oklch(0.52 0.12 175)';
export const sexLabel = (t: (k: string) => string, s: string) => (s === 'F' ? t('checkup.female') : s === 'M' ? t('checkup.male') : '');

export function CheckupStatus({ status, className }: { status: Checkup['status']; className?: string }) {
  const { t } = useTranslation();
  const tone = status === 'completed' ? 'success' : status === 'cancelled' ? 'neutral' : 'accent';
  return (
    <Badge tone={tone} className={className}>
      {t(`checkup.status.${status}`)}
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// A result

export function ResultValue({ r, className }: { r: ScreenResult; className?: string }) {
  return (
    <span className={cn('inline-flex items-baseline gap-1 font-semibold tabular-nums tracking-[-0.01em]', className)}>
      <span>{r.value}</span>
      {r.unit && <span className="text-[0.6em] font-medium text-muted">{r.unit}</span>}
    </span>
  );
}

/** Miko's chart of the result, drawn with the platform's look. */
export function ResultChart({ id, r }: { id: string; r: ScreenResult }) {
  const c = chartOf(id, r);
  if (!c || !c.rows.length) return null;
  return (
    <figure className="grid gap-3 rounded-xl border border-line bg-surface-2/50 p-4">
      <figcaption className="grid gap-0.5">
        <span className="text-[13.5px] font-semibold">{c.title}</span>
        <span className="text-[12.5px] leading-snug text-muted">{c.caption}</span>
      </figcaption>
      {c.seq && c.seq.length > 0 && (
        <div className="flex flex-wrap gap-1" aria-hidden>
          {c.seq.map((ok, i) => (
            <span key={i} className={cn('grid size-6 place-items-center rounded-md text-[11px] font-bold', ok ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-muted')}>
              {ok ? '✓' : '–'}
            </span>
          ))}
        </div>
      )}
      {c.kind === 'tags' ? (
        <dl className="grid gap-1.5 sm:grid-cols-2">
          {c.rows.map((row, i) => (
            <div key={i} className="flex items-center justify-between gap-3 rounded-lg bg-surface px-3 py-2 text-[13px]">
              <dt className="flex min-w-0 items-center gap-2">
                <span className="size-2 shrink-0 rounded-full" style={{ background: row.color }} />
                <span className="truncate">{row.label}</span>
              </dt>
              <dd className="shrink-0 font-semibold">{row.pretty}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="grid gap-2.5">
          {c.rows.map((row, i) => (
            <div key={i} className="grid gap-1">
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="min-w-0 truncate text-muted">{row.label}</span>
                <span className="shrink-0 font-semibold tabular-nums">{row.pretty}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-3">
                <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(row.value > 0 ? 2 : 0, chartFraction(row) * 100)}%`, background: row.color }} />
              </div>
            </div>
          ))}
          {c.axis && (
            <div className="flex justify-between text-[11.5px] text-subtle">
              <span>{c.axis[0]}</span>
              <span>{c.axis[1]}</span>
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

export function ResultRows({ rows }: { rows: [string, string][] }) {
  if (!rows?.length) return null;
  return (
    <dl className="grid gap-x-6 sm:grid-cols-2">
      {rows.map(([k, v], i) => (
        <div key={i} className="flex items-baseline justify-between gap-3 border-b border-line/70 py-1.5 text-[13px]">
          <dt className="min-w-0 text-muted">{k}</dt>
          <dd className="shrink-0 text-right font-medium tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Sources({ id }: { id: string }) {
  const { t } = useTranslation();
  const list = testSources(id);
  if (!list.length) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-subtle">
      <span>{t('checkup.sources')}</span>
      {list.map(([name, url]) => (
        <a key={url} href={url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent-text hover:underline">
          {name}
          <ExternalLink className="size-3" />
        </a>
      ))}
    </p>
  );
}

export function AlertBox({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="alert" className={cn('flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-[13.5px] font-medium leading-snug text-danger', className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/**
 * One result as Miko's app reads it: the value, any warning, what it means and what to do next; then the chart,
 * the details, the reference and the sources.
 */
export function ResultCard({ id, saved, open: startOpen = false, actions, className }: { id: string; saved: SavedResult; open?: boolean; actions?: ReactNode; className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(startOpen);
  const test = screenTest(id)!;
  const r = saved.result;
  const reading = readingOf(id, r);
  const ref = referenceOf(id, r);
  const note = ref?.note && !(r.text ?? '').includes(ref.note) ? ref.note : '';
  return (
    <article className={cn('card overflow-hidden', className)}>
      <header className="flex items-start gap-3 px-[var(--pad-card)] pt-4">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h3 className="text-[15px] font-semibold leading-snug">{test.name}</h3>
          <p className="text-[12.5px] text-muted">
            {[r.label, test.kind, test.code].filter(Boolean).join(' · ')}
          </p>
        </div>
        <ResultValue r={r} className="text-[22px]" />
      </header>
      <div className="grid gap-3 px-[var(--pad-card)] pb-4 pt-3">
        {saved.alert && r.alert && <AlertBox>{r.alert}</AlertBox>}
        {reading && (
          <div className="grid gap-1.5">
            <p className="text-[14px] leading-relaxed">{reading.summary}</p>
            <p className="rounded-lg bg-accent-soft/60 px-3 py-2 text-[13px] leading-snug text-fg">
              <span className="font-semibold">{t('checkup.next')} · </span>
              {reading.action}
            </p>
          </div>
        )}
        <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-fit items-center gap-1.5 text-[13px] font-medium text-accent-text" aria-expanded={open}>
          <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
          {open ? t('checkup.lessDetail') : t('checkup.moreDetail')}
        </button>
        {open && (
          <div className="grid gap-3">
            <ResultChart id={id} r={r} />
            <ResultRows rows={r.rows ?? []} />
            {(ref?.brief || note) && (
              <p className="text-[12.5px] leading-snug text-muted">
                {ref?.brief && <span className="font-semibold text-fg">{ref.brief}</span>}
                {ref?.brief && note && ' · '}
                {note}
              </p>
            )}
            {r.text && <p className="text-[12.5px] leading-snug text-muted">{r.text}</p>}
            <Sources id={id} />
            {saved.doneByName && <p className="text-[12px] text-subtle">{t('checkup.doneBy', { name: saved.doneByName })}</p>}
          </div>
        )}
        {actions && <div className="flex flex-wrap gap-2 pt-1">{actions}</div>}
      </div>
    </article>
  );
}

/** Area name with its icon, for headings. */
export function AreaTitle({ area, right, sub }: { area: ScreenArea; right?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <AreaIcon area={area} size={38} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <h2 className="truncate text-[16px] font-semibold tracking-[-0.01em]">{areaName(area)}</h2>
        {sub && <p className="text-[12.5px] text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
