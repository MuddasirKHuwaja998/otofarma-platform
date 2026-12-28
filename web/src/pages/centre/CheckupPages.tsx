import { TELEMED_PRICES } from '@oto/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  areaName,
  areaQuestion,
  areasOf,
  areaSummary,
  readingOf,
  SCREEN_AREA_PRICE,
  SCREEN_AREAS,
  SCREEN_TESTS,
  screenTest,
  suits,
  testsOfArea,
  whyNot,
  type ScreenArea,
  type ScreenEye,
} from '@oto/shared/screening';
import { AlertTriangle, ArrowLeft, Check, ChevronDown, ChevronRight, CircleCheck, FileText, FlaskConical, LayoutGrid, ListChecks, Pencil, Play, Plus, RotateCcw, Search, SkipForward, Stethoscope, Undo2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { fullName, PatientDialog, PatientInitials } from '@/components/care/patients';
import type { PatientBrief } from '@/components/care/types';
import {
  AlertBox,
  AreaIcon,
  AreaTitle,
  CheckupStatus,
  HUE,
  ResultCard,
  ResultValue,
  sexLabel,
  type Checkup,
  type CheckupCharge,
  type CheckupRow,
} from '@/components/checkup/checkup';
import { DigitsRunner, EyeRunner, FormRunner, QuizRunner, type ResultBody, type RunnerProps } from '@/components/checkup/runners';
import { ChargeStatus, PayButtons, type Charge } from '@/components/telemed/ChargeCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/misc';
import { useConfirm } from '@/components/ui/overlay';
import { ApiError, get, post, put } from '@/lib/api';
import { useBottomBar } from '@/lib/bottomBar';
import { date, dateTime, money } from '@/lib/format';
import { cn } from '@/lib/utils';

const BASE = '/centre/screening112';
const minutesOf = (ids: string[]) => ids.reduce((s, id) => s + (screenTest(id)?.minutes ?? 0), 0);

/** Starts Screening 112 for a patient (or picks up the open one) and opens it. */
export function useStartCheckup() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patientId: string) => post<{ checkup: Checkup }>('/api/centre/checkups', { patientId }),
    onSuccess: (r) => {
      qc.setQueryData(['checkup', r.checkup.id], r.checkup);
      void qc.invalidateQueries({ queryKey: ['checkup-list'] });
      navigate(`${BASE}/${r.checkup.id}`);
    },
  });
}

export function CheckupPage() {
  const { id } = useParams();
  return id ? <CheckupSession id={id} /> : <CheckupList />;
}

function useCheckup(id: string) {
  return useQuery({ queryKey: ['checkup', id], queryFn: () => get<{ checkup: Checkup }>(`/api/centre/checkups/${id}`).then((x) => x.checkup) });
}

function useSetCheckup(id: string) {
  const qc = useQueryClient();
  return (x: { checkup: Checkup }) => {
    qc.setQueryData(['checkup', id], x.checkup);
    void qc.invalidateQueries({ queryKey: ['checkup-list'] });
    void qc.invalidateQueries({ queryKey: ['telemed-charges'] });
    void qc.invalidateQueries({ queryKey: ['patient'] });
  };
}

// ---------------------------------------------------------------------------
// List

function Hero({ action }: { action?: ReactNode }) {
  const { t, i18n } = useTranslation();
  return (
    <section className="card relative overflow-hidden p-6 sm:p-8">
      <div className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[radial-gradient(closest-side,oklch(0.52_0.12_175/0.2),transparent)]" />
      <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="flex items-start gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl text-white shadow-md" style={{ background: HUE }}>
            <LayoutGrid className="size-7" strokeWidth={1.9} />
          </span>
          <div className="grid gap-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[oklch(0.45_0.11_175)] dark:text-[oklch(0.82_0.08_175)]">SCREENING 112</p>
            <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em]">{t('checkup.homeTitle')}</h1>
            <p className="max-w-xl text-sm text-muted">{t('checkup.homeBody', { price: money(SCREEN_AREA_PRICE) })}</p>
            {!i18n.language.startsWith('it') && <p className="max-w-xl text-xs text-subtle">{t('checkup.contentNote')}</p>}
          </div>
        </div>
        {action}
      </div>
      <ul className="relative mt-6 flex flex-wrap gap-1.5" aria-label={t('checkup.areasList')}>
        {SCREEN_AREAS.map((a) => (
          <li key={a} className="flex items-center gap-2 rounded-full border border-line bg-surface-2/60 py-1 pl-1 pr-3">
            <AreaIcon area={a} size={26} className="rounded-full" />
            <span className="text-[12.5px] font-medium">{areaName(a)}</span>
            <span className="text-[11.5px] tabular-nums text-subtle">{testsOfArea(a).length}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function TrialBanner() {
  const { t } = useTranslation();
  return (
    <p className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-[13px] leading-snug text-[oklch(0.42_0.1_70)] dark:text-warning print:hidden">
      <FlaskConical className="mt-0.5 size-4 shrink-0" />
      {t('checkup.trialBanner')}
    </p>
  );
}

function SafetyNote() {
  const { t } = useTranslation();
  return (
    <p className="flex items-start gap-2.5 rounded-xl border-l-4 border-danger bg-surface px-4 py-3 text-[13px] leading-snug shadow-sm print:hidden">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" />
      {t('checkup.safety')}
    </p>
  );
}

type ListFilter = 'all' | 'open' | 'completed';

/** Status chips and a search box over a list of check-ups (patient, number, shop). */
export function useCheckupFilter(items: CheckupRow[] | undefined) {
  const [status, setStatus] = useState<ListFilter>('all');
  const [q, setQ] = useState('');
  const term = fold(q);
  const shown = (items ?? []).filter(
    (r) => (status === 'all' || r.status === status) && (!term || [fullName(r.patient), r.patient.code, r.number, r.location.name].some((x) => fold(x ?? '').includes(term))),
  );
  const counts = { all: items?.length ?? 0, open: items?.filter((r) => r.status === 'open').length ?? 0, completed: items?.filter((r) => r.status === 'completed').length ?? 0 };
  return { status, setStatus, q, setQ, shown, counts };
}

export function CheckupFilterBar({ f, statuses = ['all', 'open', 'completed'] }: { f: ReturnType<typeof useCheckupFilter>; statuses?: ListFilter[] }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {statuses.length > 1 &&
        statuses.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => f.setStatus(k)}
            aria-pressed={f.status === k}
            className={cn('h-9 rounded-full border px-3.5 text-[13px] font-medium transition-colors pointer-coarse:h-10', f.status === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}
          >
            {t(`checkup.list.${k}`)} <span className="tabular-nums text-subtle">{f.counts[k]}</span>
          </button>
        ))}
      <label className="ml-auto flex h-9 min-w-[200px] flex-1 items-center gap-2 rounded-full border border-line bg-surface px-3 sm:max-w-xs pointer-coarse:h-10">
        <Search className="size-4 text-subtle" />
        <input value={f.q} onChange={(e) => f.setQ(e.target.value)} placeholder={t('checkup.list.search')} className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-subtle" />
        {f.q && (
          <button type="button" onClick={() => f.setQ('')} aria-label={t('checkup.clearSearch')}>
            <X className="size-4 text-subtle" />
          </button>
        )}
      </label>
    </div>
  );
}

function CheckupList() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [picking, setPicking] = useState(params.get('new') === '1');
  const start = useStartCheckup();
  const { data, isLoading } = useQuery({ queryKey: ['checkup-list'], queryFn: () => get<{ items: CheckupRow[]; approved: boolean }>('/api/centre/checkups') });
  const f = useCheckupFilter(data?.items);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Hero
        action={
          <Button variant="primary" size="lg" onClick={() => setPicking(true)} loading={start.isPending} className="w-full lg:w-auto">
            <Plus />
            {t('checkup.new')}
          </Button>
        }
      />
      {data && !data.approved && <TrialBanner />}
      <SafetyNote />
      {(data?.items.length ?? 0) > 3 && <CheckupFilterBar f={f} />}
      <section className="card overflow-hidden">
        {isLoading ? (
          <div className="grid gap-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
        ) : !data?.items.length ? (
          <div className="grid place-items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent-text">
              <LayoutGrid className="size-5" />
            </span>
            <p className="font-semibold">{t('checkup.noneYet')}</p>
            <p className="max-w-sm text-[13px] text-muted">{t('checkup.noneYetBody')}</p>
            <Button variant="secondary" onClick={() => setPicking(true)}>
              <Plus />
              {t('checkup.new')}
            </Button>
          </div>
        ) : !f.shown.length ? (
          <p className="px-6 py-10 text-center text-[14px] text-muted">{t('checkup.list.none')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {f.shown.map((r) => (
              <li key={r.id}>
                <CheckupLine r={r} to={`${BASE}/${r.id}`} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <PatientDialog
        open={picking}
        onOpenChange={(o) => {
          setPicking(o);
          if (!o && params.get('new')) setParams({}, { replace: true });
        }}
        title={t('checkup.pickPatient')}
        description={t('checkup.pickPatientBody')}
        onPick={(p: PatientBrief) => {
          setPicking(false);
          start.mutate(p.id);
        }}
      />
    </div>
  );
}

export function CheckupLine({ r, to, showLocation }: { r: CheckupRow; to: string; showLocation?: boolean }) {
  const { t } = useTranslation();
  return (
    <Link to={to} className="group flex items-center gap-3 px-[var(--pad-card)] py-3 transition-colors hover:bg-surface-2">
      <PatientInitials p={r.patient} size={40} />
      <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{fullName(r.patient)}</span>
          <span className="hidden shrink-0 text-xs text-subtle sm:inline">{r.number}</span>
        </span>
        <span className="flex min-w-0 items-center gap-2 text-xs text-muted">
          <span className="flex shrink-0 -space-x-1">
            {r.areas.slice(0, 6).map((a) => (
              <AreaIcon key={a} area={a} size={20} className={cn('rounded-md ring-2 ring-surface', !r.doneAreas.includes(a) && r.status !== 'open' && 'opacity-40')} />
            ))}
          </span>
          <span className="truncate">
            {r.tests ? t('checkup.doneOf', { done: r.done, total: r.tests }) : t('checkup.noTestsYet')} · {dateTime(r.completedAt ?? r.startedAt)}
            {showLocation && ` · ${r.location.name}`}
          </span>
        </span>
      </span>
      {r.alerts > 0 && (
        <Badge tone="danger" className="shrink-0">
          <AlertTriangle className="size-3" />
          {r.alerts}
        </Badge>
      )}
      {r.trial && (
        <Badge tone="outline" className="hidden sm:inline-flex">
          {t('checkup.trial')}
        </Badge>
      )}
      <CheckupStatus status={r.status} className="shrink-0" />
      <ChevronRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

// ---------------------------------------------------------------------------
// One check-up

export function PatientHeader({ c, back = BASE, backLabel }: { c: Checkup; back?: string; backLabel?: string }) {
  const { t } = useTranslation();
  const done = Object.keys(c.results).length;
  return (
    <>
      <Link to={back} className="inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg print:hidden">
        <ArrowLeft className="size-4" />
        {backLabel ?? 'Screening 112'}
      </Link>
      <section className="card grid gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-4">
          {c.patient && <PatientInitials p={c.patient} size={52} />}
          <div className="grid min-w-0 flex-1 gap-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[oklch(0.45_0.11_175)] dark:text-[oklch(0.82_0.08_175)]">SCREENING 112 · {c.number}</p>
            <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em] sm:text-[24px]">{c.patient ? fullName(c.patient) : '—'}</h1>
            <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted">
              <CheckupStatus status={c.status} />
              {c.trial && <Badge tone="outline">{t('checkup.trial')}</Badge>}
              <span>{[t('checkup.ageYears', { count: c.person.age }), sexLabel(t, c.person.sex)].filter(Boolean).join(' · ')}</span>
              {c.patient && <span className="text-subtle">· {c.patient.code}</span>}
              {c.location && <span className="text-subtle">· {c.location.name}</span>}
              <span className="text-subtle">· {date(c.completedAt ?? c.startedAt)}</span>
            </p>
          </div>
        </div>
        {c.tests.length > 0 && (
          <div className="grid gap-1.5">
            <div className="flex justify-between text-[12.5px] text-muted">
              <span>{t('checkup.progress', { done, total: c.tests.length })}</span>
              {c.skipped.length > 0 && <span>{t('checkup.skippedCount', { count: c.skipped.length })}</span>}
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(100 * done) / c.tests.length}%` }} />
            </div>
          </div>
        )}
      </section>
    </>
  );
}

function CheckupSession({ id }: { id: string }) {
  const { t } = useTranslation();
  const { data: c, isLoading, error } = useCheckup(id);
  const [editing, setEditing] = useState(false);
  if (error) return <p className="card p-8 text-center text-muted">{t('checkup.notFound')}</p>;
  if (isLoading || !c) return <Skeleton className="h-[70vh] rounded-[var(--radius)]" />;
  if (c.status === 'open' && (editing || !c.tests.length)) return <Picker c={c} onDone={() => setEditing(false)} canCancel={c.tests.length > 0} />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PatientHeader c={c} />
      {c.trial && <TrialBanner />}
      {c.status === 'open' ? <Plan c={c} onEdit={() => setEditing(true)} /> : <Report c={c} />}
    </div>
  );
}

// ---- Choosing the areas

type Filter = 'all' | 'new' | 'device';
const inFilter = (id: string, f: Filter) => {
  const x = screenTest(id)!;
  return f === 'all' || (f === 'new' ? !!x.code : x.device);
};
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

function Picker({ c, onDone, canCancel }: { c: Checkup; onDone: () => void; canCancel: boolean }) {
  const { t } = useTranslation();
  const set = useSetCheckup(c.id);
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [chosen, setChosen] = useState<string[]>(c.tests);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const bar = useRef<HTMLDivElement>(null);
  useBottomBar(bar);
  const done = Object.keys(c.results);
  const p = c.person;
  const save = useMutation({
    mutationFn: () => put<{ checkup: Checkup }>(`/api/centre/checkups/${c.id}/tests`, { tests: chosen }),
    onSuccess: (x) => {
      set(x);
      onDone();
      document.getElementById('main')?.scrollTo({ top: 0 });
    },
  });
  const cancel = useMutation({
    mutationFn: () => post<{ checkup: Checkup }>(`/api/centre/checkups/${c.id}/cancel`, {}),
    onSuccess: () => {
      toast.success(t('checkup.cancelled'));
      navigate(BASE);
    },
  });

  const q = fold(search);
  const groups = SCREEN_AREAS.map((a) => {
    const all = testsOfArea(a).filter((id) => inFilter(id, filter));
    const ids = all.filter((id) => suits(id, p));
    const match = !q || [areaName(a), ...all.flatMap((id) => [screenTest(id)!.name, screenTest(id)!.desc, id])].some((x) => fold(x).includes(q));
    return { a, all, ids, match };
  });
  const offered = groups.filter((g) => g.ids.length && g.match);
  const notForPatient = groups.filter((g) => g.all.length && !g.ids.length && g.match && (p.age >= 18 || g.all.some((id) => screenTest(id)!.child)));
  const toggleArea = (ids: string[]) => {
    const full = ids.every((id) => chosen.includes(id));
    setChosen((x) => (full ? x.filter((id) => !ids.includes(id) || done.includes(id)) : [...new Set([...x, ...ids])]));
  };
  const toggle = (id: string) => setChosen((x) => (x.includes(id) ? (done.includes(id) ? x : x.filter((y) => y !== id)) : [...x, id]));
  const areas = areasOf(chosen);
  const counts = { new: SCREEN_TESTS.filter((x) => x.code && suits(x.id, p)).length, device: SCREEN_TESTS.filter((x) => x.device && suits(x.id, p)).length };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PatientHeader c={c} />
      {c.trial && <TrialBanner />}
      <section className="grid gap-3">
        <div className="grid gap-1">
          <h2 className="text-[20px] font-semibold tracking-[-0.01em]">{t('checkup.pickTitle')}</h2>
          <p className="text-[13.5px] text-muted">{t('checkup.pickBody', { age: t('checkup.ageYears', { count: p.age }), price: money(SCREEN_AREA_PRICE) })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'new', 'device'] as const).map((f) =>
            f !== 'all' && !counts[f] ? null : (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                aria-pressed={filter === f}
                className={cn('h-9 rounded-full border px-3.5 text-[13px] font-medium transition-colors pointer-coarse:h-10', filter === f ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:bg-surface-2')}
              >
                {f === 'all' ? t('checkup.filter.all') : t(`checkup.filter.${f}`, { n: counts[f] })}
              </button>
            ),
          )}
          <label className="ml-auto flex h-9 min-w-[200px] flex-1 items-center gap-2 rounded-full border border-line bg-surface px-3 sm:max-w-xs pointer-coarse:h-10">
            <Search className="size-4 text-subtle" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('checkup.search')} className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-subtle" />
            {search && (
              <button type="button" onClick={() => setSearch('')} aria-label={t('checkup.clearSearch')}>
                <X className="size-4 text-subtle" />
              </button>
            )}
          </label>
        </div>
      </section>

      <div className="grid gap-3 lg:grid-cols-2">
        {offered.map(({ a, all, ids }) => {
          const picked = ids.filter((id) => chosen.includes(id));
          const full = picked.length === ids.length;
          const expanded = open[a] ?? !!q;
          return (
            <section key={a} className={cn('card overflow-hidden transition-colors', picked.length && 'border-accent/60 ring-1 ring-accent/25')}>
              <button type="button" onClick={() => toggleArea(ids)} aria-pressed={full ? true : picked.length ? 'mixed' : false} className="grid w-full gap-2 p-4 text-left hover:bg-surface-2/60">
                <div className="flex items-center gap-3">
                  <AreaIcon area={a} size={42} />
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="truncate text-[15.5px] font-semibold">{areaName(a)}</span>
                    <span className="text-[12.5px] text-muted">
                      {t('checkup.available', { n: ids.length, of: all.length })} · {t('checkup.minutes', { count: minutesOf(picked.length ? picked : ids) })}
                    </span>
                  </span>
                  <span className="grid justify-items-end gap-1">
                    <span className="text-[14px] font-semibold tabular-nums">{money(SCREEN_AREA_PRICE)}</span>
                    <span className={cn('flex items-center gap-1 text-[12px] font-medium', full ? 'text-accent-text' : picked.length ? 'text-fg' : 'text-subtle')}>
                      <span className={cn('grid size-5 place-items-center rounded-md border', full ? 'border-accent bg-accent text-accent-fg' : picked.length ? 'border-accent text-accent-text' : 'border-line-strong')}>{full ? <Check className="size-3.5" /> : picked.length ? '–' : ''}</span>
                      {full ? t('checkup.areaChosen') : picked.length ? t('checkup.someChosen', { n: picked.length, of: ids.length }) : t('checkup.choose')}
                    </span>
                  </span>
                </div>
                <span className="line-clamp-2 text-[12.5px] leading-snug text-subtle">{(picked.length ? picked : ids).map((id) => screenTest(id)!.name).join(' · ')}</span>
              </button>
              <div className="border-t border-line">
                <button type="button" onClick={() => setOpen((o) => ({ ...o, [a]: !expanded }))} className="flex w-full items-center gap-1.5 px-4 py-2.5 text-[13px] font-medium text-accent-text hover:bg-surface-2/60" aria-expanded={expanded}>
                  <ChevronDown className={cn('size-4 transition-transform', expanded && 'rotate-180')} />
                  {ids.length !== all.length ? t('checkup.customiseAvail') : t('checkup.customise')}
                </button>
                {expanded && (
                  <ul className="grid gap-1 px-2 pb-3">
                    {all.map((id) => {
                      const x = screenTest(id)!;
                      const why = whyNot(id, p);
                      const on = chosen.includes(id);
                      const isDone = done.includes(id);
                      return (
                        <li key={id}>
                          <button
                            type="button"
                            disabled={!!why || isDone}
                            onClick={() => toggle(id)}
                            aria-pressed={on}
                            className={cn('flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left', why ? 'opacity-55' : 'hover:bg-surface-2')}
                          >
                            <span className={cn('grid size-5 shrink-0 place-items-center rounded-md border', on ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong')}>{on && <Check className="size-3.5" />}</span>
                            <span className="grid min-w-0 flex-1">
                              <span className="text-[13.5px] font-medium leading-snug">{x.name}</span>
                              <span className="text-[12px] text-subtle">{why || (isDone ? t('checkup.alreadyDone') : x.kind)}</span>
                            </span>
                            <span className="shrink-0 text-[12px] text-subtle">{t('checkup.minutes', { count: x.minutes })}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          );
        })}
      </div>
      {!offered.length && <p className="card p-8 text-center text-[14px] text-muted">{t('checkup.nothingFound')}</p>}
      {notForPatient.length > 0 && (
        <p className="text-[12.5px] text-subtle">
          {t('checkup.notForPatient')} {notForPatient.map((g) => areaName(g.a)).join(', ')}.
        </p>
      )}

      <div ref={bar} className="sticky bottom-0 z-20 -mx-4 -mb-6 border-t border-line bg-surface/95 backdrop-blur print:hidden sm:-mx-6 lg:-mx-8 lg:-mb-8">
        <div className="flex items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="grid min-w-0 flex-1 gap-0.5">
            <span className="text-[14px] font-semibold tabular-nums">{chosen.length ? `${t('checkup.areasCount', { count: areas.length })} · ${t('checkup.testsCount', { count: chosen.length })}` : t('checkup.nothingChosen')}</span>
            {chosen.length > 0 && (
              <span className="text-[12.5px] text-muted">
                {t('checkup.minutes', { count: minutesOf(chosen) })} · {money(areas.length * SCREEN_AREA_PRICE)} {t('checkup.vatIncluded')}
              </span>
            )}
          </div>
          {canCancel ? (
            <Button variant="ghost" onClick={onDone}>
              {t('checkup.cancelEdit')}
            </Button>
          ) : (
            c.can.cancel && (
              <Button
                variant="ghost"
                className="text-muted max-sm:hidden"
                onClick={async () => {
                  if (await confirm({ title: t('checkup.cancelQ'), body: t('checkup.cancelBody'), confirmLabel: t('checkup.cancel'), danger: true })) cancel.mutate();
                }}
              >
                {t('checkup.cancel')}
              </Button>
            )
          )}
          <Button variant="primary" size="lg" disabled={!chosen.length} loading={save.isPending} onClick={() => save.mutate()}>
            <ListChecks />
            {t('checkup.confirmTests')}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ---- The plan

function nextAfter(c: Checkup, after?: string) {
  if (!c.pending.length) return null;
  if (!after) return c.pending[0]!;
  const i = c.tests.indexOf(after);
  return c.pending.find((id) => c.tests.indexOf(id) > i) ?? c.pending[0]!;
}

function Plan({ c, onEdit }: { c: Checkup; onEdit: () => void }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const set = useSetCheckup(c.id);
  const next = nextAfter(c);
  const complete = useMutation({
    mutationFn: () => post<{ checkup: Checkup }>(`/api/centre/checkups/${c.id}/complete`, {}),
    onSuccess: (x) => {
      set(x);
      toast.success(t('checkup.completed'));
      document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });
  const skip = useMutation({ mutationFn: (v: { testId: string; skipped: boolean }) => post<{ checkup: Checkup }>(`/api/centre/checkups/${c.id}/skip`, v), onSuccess: set });
  const done = Object.keys(c.results).length;
  const areas = areasOf(c.tests);
  const close = async () => {
    const left = c.pending.length;
    if (await confirm({ title: t('checkup.completeQ'), body: left ? t('checkup.completeMissing', { count: left }) : t('checkup.completeBody'), confirmLabel: t('checkup.complete') })) complete.mutate();
  };
  return (
    <>
      <SafetyNote />
      <section className="card flex flex-wrap items-center gap-4 border-accent/30 bg-accent-soft/40 p-5">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-accent-fg">{next ? <Play className="size-5" /> : <CircleCheck className="size-5" />}</span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 className="text-[16px] font-semibold">{next ? (done ? t('checkup.goOn') : t('checkup.begin')) : t('checkup.allDone')}</h2>
          <p className="text-[13px] text-muted">
            {next ? t('checkup.nextIs', { test: screenTest(next)!.name, area: areaName(screenTest(next)!.area), minutes: minutesOf(c.pending) }) : t('checkup.allDoneBody')}
          </p>
        </div>
        {next ? (
          <Button variant="primary" size="lg" asChild>
            <Link to={`${BASE}/${c.id}/${next}`}>
              <Play />
              {done ? t('checkup.continue') : t('checkup.start')}
            </Link>
          </Button>
        ) : (
          <Button variant="primary" size="lg" disabled={!c.can.complete} loading={complete.isPending} onClick={() => void close()}>
            <CircleCheck />
            {t('checkup.complete')}
          </Button>
        )}
      </section>

      <div className="grid gap-4">
        {areas.map((a) => (
          <AreaPlan key={a} c={c} area={a} onSkip={(testId, skipped) => skip.mutate({ testId, skipped })} />
        ))}
      </div>

      <ChargesCard c={c} />

      <section className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={onEdit}>
          <Pencil />
          {t('checkup.editTests')}
        </Button>
        {done > 0 && (
          <Button variant="ghost" asChild>
            <a href={`/api/centre/checkups/${c.id}/report.pdf`} target="_blank" rel="noreferrer">
              <FileText />
              {t('checkup.previewReport')}
            </a>
          </Button>
        )}
        <span className="flex-1" />
        {next && done > 0 && (
          <Button variant="ghost" onClick={() => void close()} loading={complete.isPending}>
            <CircleCheck />
            {t('checkup.completeNow')}
          </Button>
        )}
      </section>
      {/* Room under the last buttons, so Oto's robot never sits on them. */}
      <div className="h-16 print:hidden" aria-hidden />
    </>
  );
}

function AreaPlan({ c, area, onSkip }: { c: Checkup; area: ScreenArea; onSkip: (testId: string, skipped: boolean) => void }) {
  const { t } = useTranslation();
  const ids = c.tests.filter((id) => screenTest(id)!.area === area);
  const done = ids.filter((id) => c.results[id]);
  const results = Object.fromEntries(done.map((id) => [id, c.results[id]!.result]));
  const sum = areaSummary(area, results);
  const charged = c.charges?.areas.find((x) => x.area === area);
  return (
    <section className="card overflow-hidden">
      <header className="border-b border-line px-[var(--pad-card)] py-3.5">
        <AreaTitle
          area={area}
          sub={done.length ? t('checkup.areaDone', { done: done.length, of: ids.length }) : `${t('checkup.testsCount', { count: ids.length })} · ${t('checkup.minutes', { count: minutesOf(ids) })}`}
          right={<span className={cn('text-[13.5px] font-semibold tabular-nums', !charged && 'text-subtle')}>{money(SCREEN_AREA_PRICE)}</span>}
        />
      </header>
      <ul className="divide-y divide-line">
        {ids.map((id) => {
          const x = screenTest(id)!;
          const saved = c.results[id];
          const skipped = c.skipped.includes(id);
          return (
            <li key={id} className="flex items-center gap-3 px-[var(--pad-card)] py-2.5">
              <span className={cn('grid size-6 shrink-0 place-items-center rounded-full', saved ? (saved.alert ? 'bg-danger text-white' : 'bg-accent text-accent-fg') : 'border border-line-strong text-subtle')}>
                {saved ? saved.alert ? <AlertTriangle className="size-3.5" /> : <Check className="size-3.5" /> : skipped ? <SkipForward className="size-3" /> : null}
              </span>
              <span className="grid min-w-0 flex-1">
                <span className={cn('truncate text-[14px] font-medium', skipped && 'text-muted line-through decoration-subtle')}>{x.name}</span>
                <span className="truncate text-[12px] text-subtle">{saved ? readingOf(id, saved.result)?.short || saved.result.label : skipped ? t('checkup.skipped') : `${x.kind} · ${t('checkup.minutes', { count: x.minutes })}`}</span>
              </span>
              {saved ? (
                <Link to={`${BASE}/${c.id}/${id}`} className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-surface-2">
                  <ResultValue r={saved.result} className="text-[15px]" />
                  <ChevronRight className="size-4 text-subtle" />
                </Link>
              ) : skipped ? (
                <Button variant="ghost" size="sm" onClick={() => onSkip(id, false)}>
                  <Undo2 />
                  {t('checkup.recover')}
                </Button>
              ) : (
                <span className="flex shrink-0 items-center gap-1">
                  <Button variant="ghost" size="sm" className="text-muted max-sm:hidden" onClick={() => onSkip(id, true)}>
                    {t('checkup.skip')}
                  </Button>
                  <Button variant="ghost" size="sm" className="text-muted sm:hidden" onClick={() => onSkip(id, true)} aria-label={`${t('checkup.skip')}: ${x.name}`}>
                    <SkipForward />
                  </Button>
                  <Button variant="secondary" size="sm" asChild>
                    <Link to={`${BASE}/${c.id}/${id}`}>{t('checkup.run')}</Link>
                  </Button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {sum && (
        <div className="grid gap-1 border-t border-line bg-surface-2/50 px-[var(--pad-card)] py-3 text-[12.5px] leading-snug">
          <p className="text-muted">{sum.facts}</p>
          <p>
            <span className="font-semibold">{t('checkup.askDoctor')} · </span>
            {sum.question}
          </p>
        </div>
      )}
    </section>
  );
}

// ---- Charges

const asCharge = (c: CheckupCharge, patientId: string): Charge => ({ ...c, patient: { id: patientId } });

function ChargesCard({ c }: { c: Checkup }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['checkup', c.id] });
    void qc.invalidateQueries({ queryKey: ['telemed-charges'] });
  };
  const first = c.charges?.areas.find((x) => x.status !== 'cancelled');
  const consult = useMutation({ mutationFn: () => post(`/api/centre/telemed/charges/${first!.id}/consult`), onSuccess: refresh });
  if (!c.charges || !c.patient) return null;
  const { areas, consult: k } = c.charges;
  const live = [...areas, ...(k ? [k] : [])].filter((x) => x.status !== 'cancelled');
  const due = live.filter((x) => x.status === 'due').reduce((s, x) => s + x.amountCents, 0);
  const total = live.reduce((s, x) => s + x.amountCents, 0);
  return (
    <section className="card overflow-hidden">
      <header className="flex items-start gap-3 border-b border-line px-[var(--pad-card)] py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">€</span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 className="text-[15px] font-semibold">{t('checkup.chargesTitle')}</h2>
          <p className="text-[12.5px] text-muted">{t('checkup.chargesHint', { price: money(SCREEN_AREA_PRICE) })}</p>
        </div>
        {total > 0 && (
          <span className="grid justify-items-end">
            <span className="text-[16px] font-semibold tabular-nums">{money(total)}</span>
            {due > 0 && <span className="text-[12px] text-muted">{t('checkup.toCollect', { amount: money(due) })}</span>}
          </span>
        )}
      </header>
      {!areas.length ? (
        <p className="px-[var(--pad-card)] py-4 text-[13px] text-muted">{t('checkup.noCharges')}</p>
      ) : (
        <ul className="divide-y divide-line">
          {areas.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-3 px-[var(--pad-card)] py-3">
              {x.area && <AreaIcon area={x.area as ScreenArea} size={30} className="rounded-lg" />}
              <span className="grid min-w-0 flex-1">
                <span className="text-[14px] font-medium">{x.area ? areaName(x.area as ScreenArea) : '—'}</span>
                <span className="text-[12px] text-subtle">{money(x.amountCents)}</span>
              </span>
              <ChargeStatus c={asCharge(x, c.patient!.id)} />
              <PayButtons c={asCharge(x, c.patient!.id)} onDone={refresh} />
            </li>
          ))}
          {k ? (
            <li className="flex flex-wrap items-center gap-3 px-[var(--pad-card)] py-3">
              <span className="grid size-[30px] place-items-center rounded-lg bg-accent-soft text-accent-text">
                <Stethoscope className="size-4" />
              </span>
              <span className="grid min-w-0 flex-1">
                <span className="text-[14px] font-medium">{t('telemed.service.consult')}</span>
                <span className="text-[12px] text-subtle">+ {money(k.amountCents)}</span>
              </span>
              <ChargeStatus c={asCharge(k, c.patient.id)} />
              <PayButtons c={asCharge(k, c.patient.id)} onDone={refresh} />
            </li>
          ) : (
            first && (
              <li className="px-[var(--pad-card)] py-3">
                <Button variant="secondary" size="sm" loading={consult.isPending} onClick={() => consult.mutate()}>
                  <Stethoscope />
                  {t('telemed.addConsult', { price: money(TELEMED_PRICES.consultAddon) })}
                </Button>
              </li>
            )
          )}
        </ul>
      )}
    </section>
  );
}

// ---- The report (completed)

export function Report({ c, hq }: { c: Checkup; hq?: boolean }) {
  const { t } = useTranslation();
  const done = c.tests.filter((id) => c.results[id]);
  const areas = areasOf(c.tests);
  const doneAreas = areasOf(done);
  const alerts = done.filter((id) => c.results[id]!.alert);
  const pdf = `${hq ? '/api/hq' : '/api/centre'}/checkups/${c.id}/report.pdf`;
  if (c.status === 'cancelled')
    return (
      <section className="card grid gap-2 p-6 text-center">
        <p className="font-semibold">{t('checkup.cancelledTitle')}</p>
        {c.cancelReason && <p className="text-[13px] text-muted">{c.cancelReason}</p>}
      </section>
    );
  return (
    <>
      <section className="card grid gap-4 p-5 sm:p-6">
        <div className="grid grid-cols-3 gap-3">
          {[
            [t('checkup.areasDone'), `${doneAreas.length} / ${areas.length}`],
            [t('checkup.testsDone'), `${done.length} / ${c.tests.length}`],
            [t('checkup.alerts'), String(alerts.length)],
          ].map(([k, v], i) => (
            <div key={k} className="grid gap-0.5 rounded-xl bg-surface-2 px-3 py-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-subtle">{k}</span>
              <span className={cn('text-[22px] font-semibold tabular-nums', i === 2 && alerts.length > 0 && 'text-danger')}>{v}</span>
            </div>
          ))}
        </div>
        <p className="text-[13px] leading-snug text-muted">{t('checkup.reportNote')}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" asChild>
            <a href={pdf} target="_blank" rel="noreferrer">
              <FileText />
              {t('checkup.reportPdf')}
            </a>
          </Button>
        </div>
      </section>
      {alerts.length > 0 && (
        <section className="grid gap-2">
          {alerts.map((id) => (
            <AlertBox key={id}>
              <b>{screenTest(id)!.name}</b> · {c.results[id]!.result.alert}
            </AlertBox>
          ))}
        </section>
      )}
      {areas.map((a) => {
        const ids = c.tests.filter((id) => screenTest(id)!.area === a);
        const results = Object.fromEntries(ids.filter((id) => c.results[id]).map((id) => [id, c.results[id]!.result]));
        const sum = areaSummary(a, results);
        const question = sum?.question ?? areaQuestion(a);
        return (
          <section key={a} className="grid gap-3">
            <AreaTitle area={a} sub={t('checkup.areaDone', { done: Object.keys(results).length, of: ids.length })} />
            {Object.keys(results).length > 0 && question && (
              <p className="rounded-xl bg-surface-2 px-4 py-3 text-[13px] leading-snug">
                <span className="font-semibold">{t('checkup.askDoctor')} · </span>
                {question}
              </p>
            )}
            {ids.map((id) =>
              c.results[id] ? (
                <ResultCard key={id} id={id} saved={c.results[id]!} />
              ) : (
                <p key={id} className="flex items-center gap-2 px-1 text-[13px] text-subtle">
                  <SkipForward className="size-3.5" />
                  {screenTest(id)!.name} · {t('checkup.notDone')}
                </p>
              ),
            )}
          </section>
        );
      })}
      {!hq && <ChargesCard c={c} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// One test

export function CheckupRunPage() {
  const { t } = useTranslation();
  const { id = '', testId = '' } = useParams();
  const navigate = useNavigate();
  const { data: c, isLoading, error } = useCheckup(id);
  const set = useSetCheckup(id);
  const [mode, setMode] = useState<'run' | 'result' | null>(null);
  const [eye, setEye] = useState<ScreenEye | undefined>();
  const [runKey, setRunKey] = useState(0);
  const test = screenTest(testId);
  useEffect(() => {
    setMode(null);
    setEye(undefined);
  }, [testId]);
  const save = useMutation({
    mutationFn: (body: ResultBody) => post<{ checkup: Checkup }>(`/api/centre/checkups/${id}/results/${testId}`, body as unknown as Record<string, unknown>),
    meta: { silent: true },
    onSuccess: (x) => {
      set(x);
      setMode('result');
      document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
    },
    onError: (e) => toast.error(e instanceof ApiError && e.code === 'invalid' ? e.message : t('checkup.saveFailed')),
  });
  const redo = () => {
    setEye(undefined);
    setRunKey((k) => k + 1);
    setMode('run');
  };

  if (error || (c && (!test || !c.tests.includes(testId)))) return <p className="card p-8 text-center text-muted">{t('checkup.notFound')}</p>;
  if (isLoading || !c || !test) return <Skeleton className="h-[70vh] rounded-[var(--radius)]" />;
  const saved = c.results[testId];
  const shown = mode ?? (saved || c.status !== 'open' ? 'result' : 'run');
  const n = c.tests.indexOf(testId) + 1;
  const next = c.status === 'open' ? nextAfter(c, testId) : null;
  const otherEye: ScreenEye | null = test.runner === 'eye' && saved ? (!saved.result.eyes?.Sinistro ? 'Sinistro' : !saved.result.eyes?.Destro ? 'Destro' : null) : null;

  const header = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Link to={`${BASE}/${c.id}`} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" />
        {c.patient ? fullName(c.patient) : c.number}
      </Link>
      <span className="text-[12.5px] text-subtle">
        · {areaName(test.area)} · {t('checkup.testOf', { n, of: c.tests.length })}
      </span>
    </div>
  );

  if (shown === 'run' && c.status === 'open') {
    const props: RunnerProps = { id: testId, checkup: c, saving: save.isPending, onSave: (b) => save.mutate(b), onExit: () => navigate(`${BASE}/${c.id}`), eye };
    const Runner = { form: FormRunner, quiz: QuizRunner, digits: DigitsRunner, eye: EyeRunner }[test.runner];
    return (
      // At least as tall as the screen, so the bar with the buttons always sits at the bottom (and Oto above it).
      <div className="flex min-h-[calc(100dvh-7rem)] flex-col gap-4 lg:min-h-[calc(100dvh-8rem)]">
        {header}
        {c.trial && (
          <div className="max-sm:hidden">
            <TrialBanner />
          </div>
        )}
        <Runner key={`${testId}-${runKey}`} {...props} />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {header}
      {saved ? (
        <ResultCard
          id={testId}
          saved={saved}
          open
          actions={
            c.status === 'open' && (
              <Button variant="ghost" onClick={redo}>
                <RotateCcw />
                {t('checkup.redo')}
              </Button>
            )
          }
        />
      ) : (
        <p className="card p-6 text-center text-muted">{t('checkup.notDone')}</p>
      )}
      {c.status === 'open' && (
        <section className="card flex flex-wrap items-center gap-3 p-4">
          {otherEye ? (
            <Button
              variant="primary"
              size="lg"
              onClick={() => {
                setEye(otherEye);
                setRunKey((k) => k + 1);
                setMode('run');
              }}
            >
              <Play />
              {t('checkup.eye.other', { eye: t(`checkup.eye.${otherEye}`).toLowerCase() })}
            </Button>
          ) : next ? (
            <Button variant="primary" size="lg" asChild>
              <Link to={`${BASE}/${c.id}/${next}`}>
                {t('checkup.nextTest', { test: screenTest(next)!.name })}
                <ChevronRight />
              </Link>
            </Button>
          ) : (
            <Button variant="primary" size="lg" asChild>
              <Link to={`${BASE}/${c.id}`}>
                <CircleCheck />
                {t('checkup.allDoneGo')}
              </Link>
            </Button>
          )}
          <Button variant="ghost" asChild>
            <Link to={`${BASE}/${c.id}`}>{t('checkup.backToPlan')}</Link>
          </Button>
        </section>
      )}
    </div>
  );
}

