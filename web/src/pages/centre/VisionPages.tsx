import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Ban, Check, ChevronRight, CircleCheck, Eye, FlaskConical, Play, Plus, Printer, Ruler, SkipForward, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ChargeCard } from '@/components/telemed/ChargeCard';
import {
  ASTIG_ANSWERS,
  availableLevels,
  COLOR_HUES,
  COLOR_STEPS,
  colorSeries,
  CONTRAST_LEVELS,
  contrastGrey,
  contrastSeries,
  DUO_ANSWERS,
  etdrsFirstStart,
  etdrsSecondStart,
  etdrsSeries,
  LOGMAR_LEVELS,
  MIN_DEVICE_PX,
  NEAR_DISTANCE,
  OPTO_DIRS,
  optotypeMm,
  PER_EYE_TESTS,
  VISION_CHECKS,
  VISION_CORRECTIONS,
  VISION_DISTANCES,
  VISION_TESTS,
  type AmslerZone,
  type AstigAnswer,
  type ColorTrial,
  type DuoAnswer,
  type LetterTrial,
  type OptoDir,
  type VisionTest,
} from '@oto/shared';
import { fullName, PatientDialog, PatientInitials } from '@/components/care/patients';
import type { PatientBrief } from '@/components/care/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/input';
import { Checkbox, Skeleton } from '@/components/ui/misc';
import { useConfirm } from '@/components/ui/overlay';
import {
  distLabel,
  findingTitle,
  findingValue,
  FindingsTable,
  LevelChip,
  loadCalibration,
  OptoE,
  saveCalibration,
  VisionOutcomeBadge,
  VisionReceipt,
  type VisionRow,
  type VisionScreening,
  type VisionSetup,
} from '@/components/vision/vision';
import { get, post, put } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

const HUE = 'oklch(0.5 0.13 290)';
const nf = (x: number, d = 1) => x.toFixed(d).replace('.', ',');
const randomDir = (not?: OptoDir): OptoDir => {
  let d: OptoDir;
  do d = OPTO_DIRS[Math.floor(Math.random() * 4)]!;
  while (d === not);
  return d;
};

/** Starts a vision screening for a patient (or picks up the open one) and opens it. */
export function useStartVision() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patientId: string) => post<{ screening: VisionScreening }>('/api/centre/vision', { patientId }),
    onSuccess: (r) => {
      qc.setQueryData(['vision', r.screening.id], r.screening);
      void qc.invalidateQueries({ queryKey: ['vision-list'] });
      navigate(`/centre/vista/${r.screening.id}`);
    },
  });
}

export function VisionPage() {
  const { id } = useParams();
  return id ? <VisionSession id={id} /> : <VisionList />;
}

// ---------------------------------------------------------------------------
// List

function VisionList() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [picking, setPicking] = useState(params.get('new') === '1');
  const start = useStartVision();
  const { data, isLoading } = useQuery({ queryKey: ['vision-list'], queryFn: () => get<{ items: VisionRow[]; approved: boolean }>('/api/centre/vision') });
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <section className="card relative overflow-hidden p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[radial-gradient(closest-side,oklch(0.5_0.13_290/0.2),transparent)]" />
        <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="flex items-start gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl text-white shadow-md" style={{ background: HUE }}>
              <Eye className="size-7" strokeWidth={1.9} />
            </span>
            <div className="grid gap-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[oklch(0.48_0.13_290)] dark:text-[oklch(0.8_0.08_290)]">VISTATEST</p>
              <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em]">{t('vision.homeTitle')}</h1>
              <p className="max-w-xl text-sm text-muted">{t('vision.homeBody')}</p>
            </div>
          </div>
          <Button variant="primary" size="lg" onClick={() => setPicking(true)} loading={start.isPending} className="w-full lg:w-auto">
            <Plus />
            {t('vision.new')}
          </Button>
        </div>
        <div className="relative mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {VISION_TESTS.map((x, i) => (
            <div key={x} className="rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
              <p className="text-[11px] font-semibold tabular-nums text-subtle">{String(i + 1).padStart(2, '0')}</p>
              <p className="text-[13px] font-medium leading-tight">{t(`vision.test.${x}.short`)}</p>
            </div>
          ))}
        </div>
      </section>
      {data && !data.approved && <TrialBanner />}
      <SafetyNote />
      <section className="card overflow-hidden">
        {isLoading ? (
          <div className="grid gap-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
        ) : !data?.items.length ? (
          <div className="grid place-items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent-text">
              <Eye className="size-5" />
            </span>
            <p className="font-semibold">{t('vision.noneYet')}</p>
            <Button variant="secondary" onClick={() => setPicking(true)}>
              <Plus />
              {t('vision.new')}
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((r) => (
              <li key={r.id}>
                <VisionLine r={r} to={`/centre/vista/${r.id}`} />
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
        title={t('vision.pickPatient')}
        description={t('vision.pickPatientBody')}
        onPick={(p: PatientBrief) => {
          setPicking(false);
          start.mutate(p.id);
        }}
      />
    </div>
  );
}

export function VisionLine({ r, to, showLocation }: { r: VisionRow; to: string; showLocation?: boolean }) {
  const { t } = useTranslation();
  return (
    <Link to={to} className="group flex items-center gap-3 px-[var(--pad-card)] py-3 transition-colors hover:bg-surface-2">
      <PatientInitials p={r.patient} size={40} />
      <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{fullName(r.patient)}</span>
          <span className="hidden shrink-0 text-xs text-subtle sm:inline">{r.number}</span>
        </span>
        <span className="truncate text-xs text-muted">
          {t('vision.testsDone', { count: r.testsDone, total: VISION_TESTS.length })} · {dateTime(r.completedAt ?? r.startedAt)}
          {showLocation && ` · ${r.location.name}`}
        </span>
      </span>
      {r.trial && (
        <Badge tone="outline" className="hidden sm:inline-flex">
          {t('vision.trial')}
        </Badge>
      )}
      <VisionOutcomeBadge outcome={r.outcome} status={r.status} className="shrink-0" />
      <ChevronRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

function TrialBanner() {
  const { t } = useTranslation();
  return (
    <p className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3 text-[13px] leading-snug text-[oklch(0.42_0.1_70)] dark:text-warning print:hidden">
      <FlaskConical className="mt-0.5 size-4 shrink-0" />
      {t('vision.trialBanner')}
    </p>
  );
}

function SafetyNote() {
  const { t } = useTranslation();
  return (
    <p className="flex items-start gap-2.5 rounded-xl border-l-4 border-danger bg-surface px-4 py-3 text-[13px] leading-snug shadow-sm print:hidden">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" />
      {t('vision.safety')}
    </p>
  );
}

// ---------------------------------------------------------------------------
// One screening

function VisionSession({ id }: { id: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: s, isLoading, error } = useQuery({ queryKey: ['vision', id], queryFn: () => get<{ screening: VisionScreening }>(`/api/centre/vision/${id}`).then((x) => x.screening) });
  const [run, setRun] = useState<{ test: VisionTest; eye?: 'R' | 'L'; guided?: boolean } | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const set = (x: { screening: VisionScreening }) => {
    qc.setQueryData(['vision', id], x.screening);
    void qc.invalidateQueries({ queryKey: ['vision-list'] });
    void qc.invalidateQueries({ queryKey: ['patient'] });
  };
  const complete = useMutation({
    mutationFn: () => post<{ screening: VisionScreening }>(`/api/centre/vision/${id}/complete`, {}),
    onSuccess: (x) => {
      set(x);
      toast.success(t('vision.completed'));
      document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });
  const abandon = useMutation({ mutationFn: () => post<{ screening: VisionScreening }>(`/api/centre/vision/${id}/abandon`, {}), onSuccess: set });

  if (error) return <p className="card p-8 text-center text-muted">{t('vision.notFound')}</p>;
  if (isLoading || !s) return <Skeleton className="h-[70vh] rounded-[var(--radius)]" />;

  // Every test still to do, in order (one eye, then the other), for the guided sequence.
  const todo = pendingRuns(s);
  const nextOf = (after?: { test: VisionTest; eye?: 'R' | 'L' }) => {
    const key = (x: { test: VisionTest; eye?: 'R' | 'L' }) => `${x.test}:${x.eye ?? ''}`;
    const skip = new Set(skipped);
    if (after) skip.add(key(after));
    return todo.find((x) => !skip.has(key(x))) ?? null;
  };
  const startGuided = async (x: { test: VisionTest; eye?: 'R' | 'L' } | null) => {
    if (!x) return;
    try {
      await SetupCtx.current?.();
      setRun({ ...x, guided: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  const firstGuided = todo[0] ?? null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Link to="/centre/vista" className="inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg print:hidden">
        <ArrowLeft className="size-4" />
        VISTATEST
      </Link>
      <section className="card flex flex-wrap items-center gap-4 p-5 sm:p-6 print:hidden">
        {s.patient && <PatientInitials p={s.patient} size={52} />}
        <div className="grid min-w-0 flex-1 gap-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[oklch(0.48_0.13_290)] dark:text-[oklch(0.8_0.08_290)]">VISTATEST · {s.number}</p>
          <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em] sm:text-[24px]">{s.patient ? fullName(s.patient) : '—'}</h1>
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted">
            <VisionOutcomeBadge outcome={s.status === 'completed' ? s.outcome : null} status={s.status} />
            {s.trial && <Badge tone="outline">{t('vision.trial')}</Badge>}
            {s.patient && <span>{s.patient.code}</span>}
            {s.age !== null && <span>· {t('vision.ageYears', { count: s.age })}</span>}
            <span className="text-subtle">·</span>
            <span>{dateTime(s.completedAt ?? s.startedAt)}</span>
          </p>
        </div>
        {s.patient && (
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/centre/patients/${s.patient.id}`}>{t('audiotest.patientFile')}</Link>
          </Button>
        )}
      </section>

      {s.trial && <TrialBanner />}

      {s.status === 'in_progress' ? (
        <>
          <SafetyNote />
          <SetupCard s={s} />
          <section className="card flex flex-wrap items-center gap-4 border-accent/30 bg-accent-soft/40 p-5">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-accent-fg">
              <Play className="size-5" />
            </span>
            <div className="grid min-w-0 flex-1 gap-0.5">
              <h2 className="text-[16px] font-semibold">{firstGuided ? t('vision.guided.title') : t('vision.guided.allDone')}</h2>
              <p className="text-[13px] text-muted">
                {firstGuided ? t('vision.guided.body', { count: todo.length, minutes: Math.max(1, Math.round(todo.reduce((a, x) => a + RUN_MINUTES[x.test], 0))) }) : t('vision.guided.allDoneBody')}
              </p>
            </div>
            {firstGuided ? (
              <Button variant="primary" size="lg" onClick={() => void startGuided(nextOf())}>
                <Play />
                {todo.length < pendingRuns({ ...s, results: {}, done: {} as VisionScreening['done'] }).length ? t('vision.guided.continue') : t('vision.guided.start')}
              </Button>
            ) : (
              <Button
                variant="primary"
                size="lg"
                disabled={!s.can.complete}
                loading={complete.isPending}
                onClick={async () => {
                  if (await confirm({ title: t('vision.completeQ'), body: t('vision.completeBody'), confirmLabel: t('vision.complete') })) complete.mutate();
                }}
              >
                <CircleCheck />
                {t('vision.complete')}
              </Button>
            )}
          </section>
          <section className="grid gap-3">
            <h2 className="text-[13px] font-semibold uppercase tracking-[0.08em] text-subtle">{t('vision.testsTitle')}</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {VISION_TESTS.map((x, i) => (
                <TestCard key={x} s={s} test={x} n={i + 2} onRun={(eye) => setRun({ test: x, eye })} />
              ))}
            </div>
          </section>
          <section className="card">
            <header className="flex flex-wrap items-center gap-3 border-b border-line px-[var(--pad-card)] py-3.5">
              <h2 className="flex-1 text-[15px] font-semibold">{t('vision.resultsTitle')}</h2>
              {s.outcome && <span className="text-[13px] text-muted">{t('vision.overallSoFar')} <VisionOutcomeBadge outcome={s.outcome} /></span>}
            </header>
            <div className="grid gap-4 p-[var(--pad-card)]">
              <FindingsTable s={s} />
              <p className="text-[12.5px] text-subtle">{t('vision.resultsNote')}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  disabled={!s.can.complete}
                  loading={complete.isPending}
                  onClick={async () => {
                    const missing = VISION_TESTS.filter((x) => s.done[x] !== 'done').length;
                    if (await confirm({ title: t('vision.completeQ'), body: missing ? t('vision.completeMissing', { count: missing }) : t('vision.completeBody'), confirmLabel: t('vision.complete') })) complete.mutate();
                  }}
                >
                  <CircleCheck />
                  {t('vision.complete')}
                </Button>
                <Button
                  variant="ghost"
                  onClick={async () => {
                    if (await confirm({ title: t('vision.abandonQ'), body: t('vision.abandonBody'), confirmLabel: t('vision.abandon'), danger: true })) abandon.mutate();
                  }}
                >
                  <Ban />
                  {t('vision.abandon')}
                </Button>
              </div>
            </div>
          </section>
        </>
      ) : (
        <>
          {s.status === 'completed' && <ChargeCard visionId={s.id} />}
          <VisionResultView s={s} />
        </>
      )}

      {run && s.setup && (
        <VisionRunner
          key={`${run.test}:${run.eye ?? ''}`}
          s={s}
          setup={s.setup}
          test={run.test}
          eye={run.eye}
          onClose={() => {
            setRun(null);
            setSkipped([]);
          }}
          guided={
            run.guided
              ? {
                  next: nextOf(run),
                  goNext: (skip) => {
                    const cur = run;
                    if (skip) setSkipped((x) => [...x, `${cur.test}:${cur.eye ?? ''}`]);
                    const n = nextOf(cur);
                    if (n) void startGuided(n);
                    else setRun(null);
                  },
                  finish: async () => {
                    setRun(null);
                    setSkipped([]);
                    complete.mutate();
                  },
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

/** A completed (or abandoned) screening: the table and the printable report. */
export function VisionResultView({ s }: { s: VisionScreening }) {
  const { t } = useTranslation();
  if (s.status === 'abandoned')
    return (
      <p className="card flex items-center gap-2 p-5 text-sm text-muted">
        <Ban className="size-4" />
        {t('vision.abandonedNote')}
      </p>
    );
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
      <section className="card min-w-0 print:hidden">
        <header className="flex flex-wrap items-center gap-3 border-b border-line px-[var(--pad-card)] py-3.5">
          <h2 className="flex-1 text-[15px] font-semibold">{t('vision.resultsTitle')}</h2>
          {s.outcome && <VisionOutcomeBadge outcome={s.outcome} />}
        </header>
        <div className="grid gap-3 p-[var(--pad-card)]">
          <p className="text-[15px]">
            <b>{t('vision.overall', { outcome: t(`vision.outcome.${s.outcome ?? 'normal'}`).toLowerCase() })}</b> {s.outcome === 'normal' ? t('vision.overallNormal') : t('vision.overallSee')}
          </p>
          <FindingsTable s={s} />
          <p className="text-[12.5px] text-subtle">{t('vision.resultsNote')}</p>
        </div>
      </section>
      <section className="grid min-w-0 content-start gap-3">
        <div className="flex items-center justify-between gap-2 print:hidden">
          <h2 className="text-[15px] font-semibold">{t('vision.reportTitle')}</h2>
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer />
            {t('vision.print')}
          </Button>
        </div>
        <p className="text-[12.5px] text-muted print:hidden">{t('vision.reportHint')}</p>
        <VisionReceipt s={s} />
      </section>
    </div>
  );
}

// ---- Set-up: card calibration, distance, correction, conditions

function useSetup(s: VisionScreening) {
  const cal = loadCalibration();
  const [v, setV] = useState<Omit<VisionSetup, 'screen'>>(() => ({
    pxPerMm: s.setup?.pxPerMm ?? cal.pxPerMm,
    calibrated: s.setup?.calibrated ?? cal.calibrated,
    distanceM: s.setup?.distanceM ?? cal.distanceM,
    correction: s.setup?.correction ?? 'unknown',
    checks: s.setup?.checks ?? { brightness: false, light: false, nightMode: false, measured: false },
  }));
  return [v, setV] as const;
}

const SetupCtx: { current: (() => Promise<VisionSetup>) | null } = { current: null };

function SetupCard({ s }: { s: VisionScreening }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [v, setV] = useSetup(s);
  const dpr = window.devicePixelRatio || 1;
  const cardW = v.pxPerMm * 85.6;
  const save = useMutation({
    meta: { silent: true },
    mutationFn: (body: VisionSetup) => put<{ screening: VisionScreening }>(`/api/centre/vision/${s.id}/setup`, { ...body }),
    onSuccess: (x) => qc.setQueryData(['vision', s.id], x.screening),
  });
  // The runner saves the current set-up before each test, so a test always uses what the operator sees here.
  SetupCtx.current = async () => {
    const body: VisionSetup = { ...v, screen: { w: Math.max(100, Math.round(window.screen.width)), h: Math.max(100, Math.round(window.screen.height)), dpr } };
    await save.mutateAsync(body);
    return body;
  };
  useEffect(() => saveCalibration({ pxPerMm: v.pxPerMm, calibrated: v.calibrated, distanceM: v.distanceM }), [v.pxPerMm, v.calibrated, v.distanceM]);
  const tenPx = optotypeMm(0, v.distanceM) * v.pxPerMm;
  const avail = availableLevels(v.pxPerMm, v.distanceM, dpr);
  const max = Math.max(700, Math.min(window.innerWidth - 80, 1200));
  return (
    <section className="card">
      <header className="flex items-start gap-3 border-b border-line px-[var(--pad-card)] py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
          <Ruler className="size-[18px]" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 className="text-[16px] font-semibold">{t('vision.setupTitle')}</h2>
          <p className="text-[13px] text-muted">{t('vision.setupBody')}</p>
        </div>
        {v.calibrated ? <Badge tone="success">{t('vision.calibrated')}</Badge> : <Badge tone="warning">{t('vision.notCalibrated')}</Badge>}
      </header>
      <div className="grid gap-6 p-[var(--pad-card)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 content-start gap-3">
          <div className="overflow-hidden">
            <div className="relative rounded-xl border-2 border-accent bg-accent-soft" style={{ width: cardW, height: (cardW * 53.98) / 85.6 }}>
              <span className="absolute left-3 top-2.5 text-[12px] text-muted">85,6 mm</span>
            </div>
          </div>
          <input
            type="range"
            min={150}
            max={max}
            step={1}
            value={Math.round(cardW)}
            onChange={(e) => setV((x) => ({ ...x, pxPerMm: Number(e.target.value) / 85.6, calibrated: true }))}
            className="h-11 w-full accent-[var(--accent)]"
            aria-label={t('vision.cardWidth')}
          />
          <p className="text-[12.5px] text-muted">{t('vision.cardHint')}</p>
        </div>
        <div className="grid min-w-0 content-start gap-4">
          <div className="grid gap-2">
            <p className="text-[13px] font-medium">{t('vision.distance')}</p>
            <div className="flex flex-wrap gap-2">
              {VISION_DISTANCES.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={v.distanceM === d}
                  onClick={() => setV((x) => ({ ...x, distanceM: d }))}
                  className={cn('h-11 min-w-[72px] rounded-xl border px-3 text-[14px] font-medium transition-colors', v.distanceM === d ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:bg-surface-2')}
                >
                  {distLabel(d)}
                </button>
              ))}
            </div>
            <p className="text-[12.5px] text-muted">
              {tenPx < MIN_DEVICE_PX / dpr
                ? t('vision.distanceTooFar', { px: nf(tenPx) })
                : avail < LOGMAR_LEVELS.length
                  ? t('vision.distanceCapped', { mm: nf(tenPx / v.pxPerMm, 2), finest: nf(LOGMAR_LEVELS[avail - 1] ?? 1) })
                  : t('vision.distanceHint', { mm: nf(tenPx / v.pxPerMm, 2) })}
            </p>
          </div>
          <Field label={t('vision.correctionLabel')}>
            {(fid) => (
              <Select id={fid} value={v.correction} onChange={(e) => setV((x) => ({ ...x, correction: e.target.value as VisionSetup['correction'] }))}>
                {VISION_CORRECTIONS.map((c) => (
                  <option key={c} value={c}>
                    {t(`vision.correction.${c}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="grid gap-1">
            <p className="text-[13px] font-medium">
              {t('vision.conditions')} <span className="font-normal text-subtle">{t('vision.conditionsHint')}</span>
            </p>
            {VISION_CHECKS.map((k) => (
              <label key={k} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                <Checkbox checked={v.checks[k]} onCheckedChange={(c) => setV((x) => ({ ...x, checks: { ...x.checks, [k]: c } }))} />
                <span>{t(`vision.check.${k}`)}</span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function TestCard({ s, test, n, onRun }: { s: VisionScreening; test: VisionTest; n: number; onRun: (eye?: 'R' | 'L') => void }) {
  const { t } = useTranslation();
  const perEye = PER_EYE_TESTS.includes(test);
  const state = s.done[test];
  const res = s.results as Record<string, Record<string, unknown> | undefined>;
  const eyeDone = (e: 'R' | 'L') => !!res[test]?.[e];
  const findings = s.findings.filter((f) => f.kind === (test === 'acuity' ? 'acuity' : test));
  const [busy, setBusy] = useState(false);
  const go = async (eye?: 'R' | 'L') => {
    setBusy(true);
    try {
      await SetupCtx.current?.();
      onRun(eye);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={cn('card flex flex-col gap-2.5 p-4', state === 'done' && 'ring-1 ring-success/30')}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-[16px] font-semibold leading-snug">
          <span className="mr-1.5 text-subtle tabular-nums">{n}</span>
          {t(`vision.test.${test}.title`)}
        </h3>
        {state === 'done' ? (
          <Badge tone="success" className="gap-1">
            <Check className="size-3" />
            {t('vision.state.done')}
          </Badge>
        ) : state === 'partial' ? (
          <Badge tone="warning">{t('vision.state.partial')}</Badge>
        ) : (
          <Badge tone="neutral">{t('vision.state.none')}</Badge>
        )}
      </div>
      <p className="text-[13px] leading-snug text-muted">{t(`vision.test.${test}.body`)}</p>
      {findings.length > 0 && (
        <ul className="grid gap-1">
          {findings.map((f, i) => (
            <li key={i} className="flex items-center justify-between gap-2 text-[12.5px]">
              <span className="truncate">{f.eye === 'B' ? t('vision.eye.B') : t(`vision.eye.${f.eye}`)}</span>
              <LevelChip level={f.level} />
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        {perEye ? (
          (['R', 'L'] as const).map((e) => (
            <Button key={e} variant={eyeDone(e) ? 'secondary' : 'primary'} size="sm" className="flex-1" onClick={() => go(e)} loading={busy}>
              {eyeDone(e) && <Check />}
              {t(`vision.eyeLong.${e}`)}
            </Button>
          ))
        ) : (
          <Button variant={state === 'done' ? 'secondary' : 'primary'} size="sm" className="flex-1" onClick={() => go()} loading={busy}>
            {state === 'done' ? t('vision.repeat') : t('vision.startTest')}
          </Button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The test screen: white, full screen, large; the patient answers, the operator taps when the patient is far away

type Body = Record<string, unknown>;

/** The tests still to do, in the order the guided sequence runs them. */
function pendingRuns(s: Pick<VisionScreening, 'results' | 'done'>): { test: VisionTest; eye?: 'R' | 'L' }[] {
  const res = s.results as Record<string, Record<string, unknown> | undefined>;
  const out: { test: VisionTest; eye?: 'R' | 'L' }[] = [];
  for (const x of VISION_TESTS) {
    if (PER_EYE_TESTS.includes(x)) {
      for (const e of ['R', 'L'] as const) if (!res[x]?.[e]) out.push({ test: x, eye: e });
    } else if (s.done[x] !== 'done') out.push({ test: x });
  }
  return out;
}

/** Rough minutes per run, to tell the operator how long the rest will take. */
const RUN_MINUTES: Record<VisionTest, number> = { acuity: 1.5, near: 1.5, astig: 0.5, duo: 0.5, amsler: 0.7, contrast: 1, color: 1 };

interface Guided {
  next: { test: VisionTest; eye?: 'R' | 'L' } | null;
  goNext: (skip: boolean) => void;
  finish: () => void;
}

function VisionRunner({ s, setup, test, eye, onClose, guided }: { s: VisionScreening; setup: VisionSetup; test: VisionTest; eye?: 'R' | 'L'; onClose: () => void; guided?: Guided }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const t0 = useRef(Date.now());
  const [progress, setProgress] = useState('');
  const [saved, setSaved] = useState<VisionScreening | null>(null);
  const save = useMutation({
    mutationFn: (body: Body) => post<{ screening: VisionScreening }>(`/api/centre/vision/${s.id}/tests`, { ...body, ms: Date.now() - t0.current }),
    onSuccess: (x) => {
      qc.setQueryData(['vision', s.id], x.screening);
      setSaved(x.screening);
    },
  });
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const done = (body: Body) => save.mutate(body);
  const title = t(`vision.test.${test}.title`) + (eye ? ` · ${t(`vision.eyeLong.${eye}`)}` : '');
  const other = eye === 'R' ? 'L' : 'R';
  const cover = eye ? t('vision.run.cover', { eye: t(`vision.eyeOther.${other}`) }) : '';
  const summary = saved?.findings.filter((f) => f.kind === test && (!eye || f.eye === eye || f.eye === 'B')) ?? [];

  return (
    <div className="fixed inset-0 z-[45] flex flex-col bg-white text-black" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e3e6ee] px-4 py-3">
        <b className="text-[17px]">{title}</b>
        <span className="text-[14px] text-[#556]">{progress}</span>
        <div className="flex flex-wrap gap-2">
          {guided && !saved && !save.isPending && (
            <button type="button" onClick={() => guided.goNext(true)} className="inline-flex h-11 items-center gap-1.5 rounded-[10px] border-[1.5px] border-[#cfd5e2] bg-white px-4 text-[15px]">
              <SkipForward className="size-4" />
              {t('vision.guided.skip')}
            </button>
          )}
          <button type="button" onClick={onClose} className="inline-flex h-11 items-center gap-1.5 rounded-[10px] border-[1.5px] border-[#cfd5e2] bg-white px-4 text-[15px]">
            <X className="size-4" />
            {t('vision.run.exit')}
          </button>
        </div>
      </div>
      {saved || save.isPending || save.isError ? (
        <Centered>
          {save.isPending ? (
            <p className="text-[18px]">{t('common.saving')}</p>
          ) : save.isError ? (
            <>
              <h2 className="text-[26px] font-bold">{t('vision.run.saveError')}</h2>
              <p className="text-[16px] text-[#445]">{save.error instanceof Error ? save.error.message : ''}</p>
              <RunBtn primary onClick={onClose}>
                {t('vision.run.back')}
              </RunBtn>
            </>
          ) : (
            <>
              <h2 className="text-[32px] font-bold">{t('vision.run.done')}</h2>
              <ul className="grid gap-1.5 text-[17px]">
                {summary.map((f, i) => (
                  <li key={i}>
                    <b>{findingTitle(t, f)}:</b> {findingValue(t, f, saved!.results)}
                  </li>
                ))}
              </ul>
              {guided ? (
                <div className="flex flex-wrap justify-center gap-3">
                  {guided.next ? (
                    <RunBtn primary onClick={() => guided.goNext(false)}>
                      {t('vision.guided.next', { name: t(`vision.test.${guided.next.test}.title`) + (guided.next.eye ? ` · ${t(`vision.eyeLong.${guided.next.eye}`)}` : '') })}
                    </RunBtn>
                  ) : (
                    <RunBtn primary onClick={guided.finish}>
                      {t('vision.guided.finish')}
                    </RunBtn>
                  )}
                  <RunBtn onClick={onClose}>{t('vision.guided.overview')}</RunBtn>
                </div>
              ) : (
                <RunBtn primary onClick={onClose}>
                  {t('vision.run.back')}
                </RunBtn>
              )}
            </>
          )}
        </Centered>
      ) : test === 'acuity' ? (
        <LetterTest distanceM={setup.distanceM} setup={setup} intro={t('vision.run.acuityIntro', { dist: distLabel(setup.distanceM), cover })} setProgress={setProgress} onDone={(series, available) => done({ test, eye, distanceM: setup.distanceM, available, series })} />
      ) : test === 'near' ? (
        <LetterTest distanceM={NEAR_DISTANCE} setup={setup} intro={t('vision.run.nearIntro')} setProgress={setProgress} onDone={(series, available) => done({ test, available, series })} />
      ) : test === 'astig' ? (
        <AstigTest setup={setup} cover={cover} setProgress={setProgress} onDone={(answers) => done({ test, eye, answers })} />
      ) : test === 'duo' ? (
        <DuoTest setup={setup} cover={cover} setProgress={setProgress} onDone={(v) => done({ test, eye, ...v })} />
      ) : test === 'amsler' ? (
        <AmslerTest setup={setup} cover={cover} setProgress={setProgress} onDone={(v) => done({ test, eye, ...v })} />
      ) : test === 'contrast' ? (
        <ContrastTest setup={setup} setProgress={setProgress} onDone={(series) => done({ test, series })} />
      ) : (
        <ColorTest setProgress={setProgress} onDone={(series) => done({ test, series })} />
      )}
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="grid flex-1 place-items-center overflow-auto p-6 text-center"><div className="grid max-w-[46ch] justify-items-center gap-4">{children}</div></div>;
}

function RunBtn({ children, onClick, primary, pressed, className, label }: { children: ReactNode; onClick: () => void; primary?: boolean; pressed?: boolean; className?: string; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      aria-label={label}
      className={cn(
        'min-h-12 rounded-[10px] border-[1.5px] px-5 text-[16px] font-medium transition-colors',
        primary || pressed ? 'border-[#2346d8] bg-[#2346d8] font-bold text-white' : 'border-[#cfd5e2] bg-white text-black hover:bg-[#f2f4f8]',
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Stage (the picture) and controls (question and answers), as in Miko's page. */
function Screen({ stage, msg, answers }: { stage: ReactNode; msg: ReactNode; answers: ReactNode }) {
  return (
    <>
      <div className="grid flex-1 place-items-center overflow-auto p-4">{stage}</div>
      <div className="grid justify-items-center gap-2.5 border-t border-[#e3e6ee] p-3.5">
        <div className="max-w-[56ch] text-center text-[16px] text-[#334]">{msg}</div>
        <div>{answers}</div>
      </div>
    </>
  );
}

function Pause({ text, onGo }: { text: string; onGo: () => void }) {
  const { t } = useTranslation();
  return (
    <Centered>
      <h2 className="text-[28px] font-bold">{text}</h2>
      <RunBtn primary onClick={onGo}>
        {t('vision.run.continue')}
      </RunBtn>
    </Centered>
  );
}

function ArrowPad({ onAnswer }: { onAnswer: (d: OptoDir) => void }) {
  const { t } = useTranslation();
  const b = (d: OptoDir, sym: string) => (
    <button type="button" onClick={() => onAnswer(d)} aria-label={t(`vision.run.dir.${d}`)} className="grid size-16 place-items-center rounded-xl border-[1.5px] border-[#cfd5e2] bg-white text-[28px] active:bg-[#e8edff]">
      {sym}
    </button>
  );
  return (
    <div className="grid grid-cols-[repeat(3,64px)] grid-rows-[repeat(3,64px)] gap-1.5">
      <span />
      {b('up', '↑')}
      <span />
      {b('left', '←')}
      <span />
      {b('right', '→')}
      <span />
      {b('down', '↓')}
      <span />
    </div>
  );
}

function useArrowKeys(onAnswer: (d: OptoDir) => void, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const k = (e: KeyboardEvent) => {
      const d = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as Record<string, OptoDir>)[e.key];
      if (d) {
        e.preventDefault();
        onAnswer(d);
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onAnswer, active]);
}

// ---- Acuity (distance and near)

function LetterTest({ distanceM, setup, intro, setProgress, onDone }: { distanceM: number; setup: VisionSetup; intro: string; setProgress: (s: string) => void; onDone: (series: [LetterTrial[], LetterTrial[]], available: number) => void }) {
  const { t } = useTranslation();
  const available = availableLevels(setup.pxPerMm, distanceM, setup.screen.dpr);
  const [series, setSeries] = useState<LetterTrial[][]>([[]]);
  const [paused, setPaused] = useState(false);
  const [dir, setDir] = useState<OptoDir>(() => randomDir());
  const si = series.length - 1;
  const firstLm = useMemo(() => {
    if (series.length < 2) return null;
    const r = etdrsSeries(available, etdrsFirstStart(available), series[0]!);
    return r.state === 'done' ? r.result.lm : null;
  }, [series, available]);
  const start = si === 0 ? etdrsFirstStart(available) : etdrsSecondStart(available, firstLm ?? 0.5);
  const step = etdrsSeries(available, start, series[si]!);
  const level = step.state === 'next' ? step.level : 0;
  const cur = series[si]!;
  let k = 0;
  for (let i = cur.length - 1; i >= 0 && cur[i]!.level === level; i--) k++;
  k %= 5;
  useEffect(() => setProgress(t('vision.run.letterProgress', { s: si + 1, level: nf(LOGMAR_LEVELS[level]!), k: k + 1 })), [si, level, k, setProgress, t]);
  const answer = useCallback(
    (a: OptoDir) => {
      if (paused || step.state !== 'next') return;
      const trials = [...cur, { level, dir, answer: a }];
      const all = series.map((x, i) => (i === si ? trials : x));
      const next = etdrsSeries(available, start, trials);
      if (next.state === 'done') {
        if (si === 0) {
          setSeries([...all, []]);
          setPaused(true);
        } else onDone([all[0]!, all[1]!], available);
      } else setSeries(all);
      setDir((d) => randomDir(d));
    },
    [paused, step.state, cur, level, dir, series, si, available, start, onDone],
  );
  useArrowKeys(answer, !paused);
  if (paused) return <Pause text={t('vision.run.firstSeriesDone')} onGo={() => setPaused(false)} />;
  const px = optotypeMm(LOGMAR_LEVELS[level]!, distanceM) * setup.pxPerMm;
  return <Screen stage={<OptoE size={Number(px.toFixed(2))} dir={dir} />} msg={<span dangerouslySetInnerHTML={{ __html: `${intro} ${t('vision.run.series', { n: si + 1 })}` }} />} answers={<ArrowPad onAnswer={answer} />} />;
}

// ---- Astigmatism fan

function AstigTest({ setup, cover, setProgress, onDone }: { setup: VisionSetup; cover: string; setProgress: (s: string) => void; onDone: (a: [AstigAnswer, AstigAnswer]) => void }) {
  const { t } = useTranslation();
  const [answers, setAnswers] = useState<AstigAnswer[]>([]);
  const [mode, setMode] = useState<'ask' | 'pick' | 'pause'>('ask');
  useEffect(() => setProgress(t('vision.run.presentation', { n: answers.length + 1 })), [answers.length, setProgress, t]);
  const fan = useMemo(() => {
    const r = Math.max(80, Math.min(45 * setup.pxPerMm, window.innerWidth / 2 - 30, window.innerHeight / 2 - 150));
    const c = r + 28;
    const lines: ReactNode[] = [];
    for (let h = 1; h <= 12; h++) {
      const an = ((h * 30 - 90) * Math.PI) / 180;
      const ux = Math.cos(an);
      const uy = Math.sin(an);
      for (const o of [-3, 0, 3]) lines.push(<line key={`${h}${o}`} x1={c + ux * r * 0.12 - uy * o} y1={c + uy * r * 0.12 + ux * o} x2={c + ux * r - uy * o} y2={c + uy * r + ux * o} />);
      lines.push(
        <text key={`t${h}`} x={c + ux * (r + 16)} y={c + uy * (r + 16) + 5} textAnchor="middle" fontSize="15" fill="#000" stroke="none" fontFamily="sans-serif">
          {h}
        </text>,
      );
    }
    return (
      <svg width={2 * c} height={2 * c} viewBox={`0 0 ${2 * c} ${2 * c}`} className="max-w-full" aria-hidden>
        <g stroke="#000" strokeWidth={1.6}>
          {lines}
        </g>
      </svg>
    );
  }, [setup.pxPerMm]);
  const push = (a: AstigAnswer) => {
    const next = [...answers, a];
    if (next.length === 2) return onDone([next[0]!, next[1]!]);
    setAnswers(next);
    setMode('pause');
  };
  if (mode === 'pause') return <Pause text={t('vision.run.astigRest')} onGo={() => setMode('ask')} />;
  return (
    <Screen
      stage={fan}
      msg={
        mode === 'ask' ? (
          <>
            {cover} {t('vision.run.astigLook')}
            <br />
            <b>{t('vision.run.astigQ')}</b>
          </>
        ) : (
          <b>{t('vision.run.astigPick')}</b>
        )
      }
      answers={
        mode === 'ask' ? (
          <div className="flex flex-wrap justify-center gap-2.5">
            <RunBtn primary onClick={() => push('')}>
              {t('vision.run.astigSame')}
            </RunBtn>
            <RunBtn onClick={() => setMode('pick')}>{t('vision.run.astigDarker')}</RunBtn>
          </div>
        ) : (
          <div className="flex flex-wrap justify-center gap-2">
            {ASTIG_ANSWERS.filter(Boolean).map((a) => (
              <RunBtn key={a} onClick={() => push(a)}>
                {a.replace('-', ' – ')}
              </RunBtn>
            ))}
          </div>
        )
      }
    />
  );
}

// ---- Duochrome

function DuoTest({ setup, cover, setProgress, onDone }: { setup: VisionSetup; cover: string; setProgress: (s: string) => void; onDone: (v: { corrected: DuoAnswer; uncorrected: DuoAnswer | null }) => void }) {
  const { t } = useTranslation();
  const [corrected, setCorrected] = useState<DuoAnswer | null>(null);
  const [phase, setPhase] = useState<'c' | 'q' | 'n'>('c');
  const label = phase === 'n' ? t('vision.run.duoWithout') : t('vision.run.duoWith');
  useEffect(() => setProgress(label), [label, setProgress]);
  if (phase === 'q')
    return (
      <Centered>
        <h2 className="text-[28px] font-bold">{t('vision.run.duoWearQ')}</h2>
        <p className="text-[17px]">{t('vision.run.duoWearBody')}</p>
        <div className="flex flex-wrap justify-center gap-2.5">
          <RunBtn primary onClick={() => setPhase('n')}>
            {t('vision.run.duoRepeat')}
          </RunBtn>
          <RunBtn onClick={() => onDone({ corrected: corrected!, uncorrected: null })}>{t('vision.run.duoEnd')}</RunBtn>
        </div>
      </Centered>
    );
  const px = Math.max(40, optotypeMm(0.6, setup.distanceM) * setup.pxPerMm);
  const row = (
    <span className="inline-flex items-center gap-[0.5em]">
      {(['right', 'down', 'left'] as OptoDir[]).map((d) => (
        <OptoE key={d} size={px} dir={d} />
      ))}
    </span>
  );
  return (
    <Screen
      stage={
        <div className="grid w-[min(92vw,620px)] grid-cols-2">
          <div className="bg-[#d40000] px-2.5 py-[34px] text-center">{row}</div>
          <div className="bg-[#00a000] px-2.5 py-[34px] text-center">{row}</div>
        </div>
      }
      msg={
        <>
          {label}: {cover} {t('vision.run.duoLook')}
          <br />
          <b>{t('vision.run.duoQ')}</b>
        </>
      }
      answers={
        <div className="flex flex-wrap justify-center gap-2.5">
          {DUO_ANSWERS.map((a) => (
            <RunBtn
              key={a}
              onClick={() => {
                if (phase === 'c') {
                  setCorrected(a);
                  setPhase('q');
                } else onDone({ corrected: corrected!, uncorrected: a });
              }}
            >
              {t(`vision.run.duoAnswer.${a}`)}
            </RunBtn>
          ))}
        </div>
      }
    />
  );
}

// ---- Amsler grid

const ZONES: AmslerZone[] = ['ul', 'ur', 'c', 'll', 'lr'];

function AmslerTest({ setup, cover, setProgress, onDone }: { setup: VisionSetup; cover: string; setProgress: (s: string) => void; onDone: (v: { answers: [boolean, boolean, boolean]; zones: AmslerZone[] }) => void }) {
  const { t } = useTranslation();
  const [answers, setAnswers] = useState<boolean[]>([]);
  const [zones, setZones] = useState<AmslerZone[]>([]);
  useEffect(() => setProgress(t('vision.run.amslerProgress')), [setProgress, t]);
  const sq = 5 * setup.pxPerMm;
  const W = Math.round(sq * 20);
  const grid = (
    <svg width={W} height={W} viewBox={`0 0 ${W} ${W}`} className="h-auto max-w-full" aria-hidden>
      <rect width={W} height={W} fill="#fff" />
      <g stroke="#000" strokeWidth={1}>
        {Array.from({ length: 21 }, (_, k) => (
          <g key={k}>
            <line x1={k * sq} y1={0} x2={k * sq} y2={W} />
            <line x1={0} y1={k * sq} x2={W} y2={k * sq} />
          </g>
        ))}
      </g>
      <circle cx={W / 2} cy={W / 2} r={Math.max(4, sq / 2.5)} fill="#000" />
    </svg>
  );
  const q = answers.length;
  const finish = (a: boolean[]) => onDone({ answers: [a[0]!, a[1]!, a[2]!], zones: a.every(Boolean) ? [] : zones });
  if (q === 3 && answers.some((x) => !x)) {
    return (
      <Screen
        stage={grid}
        msg={<b>{t('vision.run.amslerZones')}</b>}
        answers={
          <div className="grid justify-items-center gap-2">
            <div className="flex flex-wrap justify-center gap-2">
              {ZONES.map((z) => (
                <RunBtn key={z} pressed={zones.includes(z)} onClick={() => setZones((x) => (x.includes(z) ? x.filter((y) => y !== z) : [...x, z]))}>
                  {t(`vision.zone.${z}`)}
                </RunBtn>
              ))}
            </div>
            <RunBtn primary onClick={() => finish(answers)}>
              {t('vision.run.confirm')}
            </RunBtn>
          </div>
        }
      />
    );
  }
  return (
    <Screen
      stage={grid}
      msg={
        <>
          {cover} {t('vision.run.amslerLook')}
          <br />
          <b>{t(`vision.run.amslerQ.${q + 1}`)}</b>
        </>
      }
      answers={
        <div className="flex flex-wrap justify-center gap-2.5">
          {[true, false].map((yes) => (
            <RunBtn
              key={String(yes)}
              primary={yes}
              onClick={() => {
                const next = [...answers, yes];
                if (next.length === 3 && next.every(Boolean)) return finish(next);
                setAnswers(next);
              }}
            >
              {yes ? t('vision.run.yes') : t('vision.run.no')}
            </RunBtn>
          ))}
        </div>
      }
    />
  );
}

// ---- Contrast sensitivity

function ContrastTest({ setup, setProgress, onDone }: { setup: VisionSetup; setProgress: (s: string) => void; onDone: (s: [LetterTrial[], LetterTrial[]]) => void }) {
  const { t } = useTranslation();
  const [series, setSeries] = useState<LetterTrial[][]>([[]]);
  const [paused, setPaused] = useState(false);
  const [dir, setDir] = useState<OptoDir>(() => randomDir());
  const si = series.length - 1;
  const cur = series[si]!;
  const step = contrastSeries(cur);
  const level = step.state === 'next' ? step.level : 0;
  useEffect(() => setProgress(t('vision.run.contrastProgress', { s: si + 1, c: nf(CONTRAST_LEVELS[level]!) })), [si, level, setProgress, t]);
  const answer = useCallback(
    (a: OptoDir) => {
      if (paused || step.state !== 'next') return;
      const trials = [...cur, { level, dir, answer: a }];
      const all = series.map((x, i) => (i === si ? trials : x));
      if (contrastSeries(trials).state === 'done') {
        if (si === 0) {
          setSeries([...all, []]);
          setPaused(true);
        } else onDone([all[0]!, all[1]!]);
      } else setSeries(all);
      setDir((d) => randomDir(d));
    },
    [paused, step.state, cur, level, dir, series, si, onDone],
  );
  useArrowKeys(answer, !paused);
  if (paused) return <Pause text={t('vision.run.secondSeries')} onGo={() => setPaused(false)} />;
  const px = Math.max(60, optotypeMm(0.5, setup.distanceM) * setup.pxPerMm);
  const g = contrastGrey(CONTRAST_LEVELS[level]!);
  return <Screen stage={<OptoE size={Number(px.toFixed(1))} dir={dir} fill={`rgb(${g},${g},${g})`} />} msg={<span dangerouslySetInnerHTML={{ __html: `${t('vision.run.contrastIntro')} ${t('vision.run.series', { n: si + 1 })}` }} />} answers={<ArrowPad onAnswer={answer} />} />;
}

// ---- Colour discrimination

function ColorTest({ setProgress, onDone }: { setProgress: (s: string) => void; onDone: (s: [ColorTrial[], ColorTrial[]]) => void }) {
  const { t } = useTranslation();
  const [series, setSeries] = useState<ColorTrial[][]>([[]]);
  const [paused, setPaused] = useState(false);
  const si = series.length - 1;
  const cur = series[si]!;
  const step = colorSeries(cur);
  const [pres, setPres] = useState(() => ({ seed: Math.random(), odd: Math.floor(Math.random() * 16), sign: Math.random() < 0.5 ? -1 : 1 }));
  const axis = step.state === 'next' ? step.axis : 'rg';
  const level = step.state === 'next' ? step.level : 0;
  const hues = COLOR_HUES[axis];
  const hue = hues[Math.floor(pres.seed * hues.length)]!;
  useEffect(() => setProgress(t('vision.run.colorProgress', { s: si + 1, group: t(`vision.colorAxis.${axis}`), n: level + 1, total: COLOR_STEPS.length })), [si, axis, level, setProgress, t]);
  if (paused) return <Pause text={t('vision.run.secondSeries')} onGo={() => setPaused(false)} />;
  const pick = (k: number) => {
    if (step.state !== 'next') return;
    const trials = [...cur, { axis, level, correct: k === pres.odd, hue, odd: pres.odd }];
    const all = series.map((x, i) => (i === si ? trials : x));
    if (colorSeries(trials).state === 'done') {
      if (si === 0) {
        setSeries([...all, []]);
        setPaused(true);
      } else onDone([all[0]!, all[1]!]);
    } else setSeries(all);
    setPres({ seed: Math.random(), odd: Math.floor(Math.random() * 16), sign: Math.random() < 0.5 ? -1 : 1 });
  };
  return (
    <Screen
      stage={
        <div className="grid w-[min(86vw,420px)] grid-cols-4 gap-2">
          {Array.from({ length: 16 }, (_, k) => (
            <button
              key={`${si}-${cur.length}-${k}`}
              type="button"
              onClick={() => pick(k)}
              aria-label={t('vision.run.tile', { n: k + 1 })}
              className="aspect-square rounded-xl"
              style={{ background: `hsl(${k === pres.odd ? hue + COLOR_STEPS[level]! * pres.sign : hue} 55% 55%)` }}
            />
          ))}
        </div>
      }
      msg={<span dangerouslySetInnerHTML={{ __html: `${t('vision.run.colorIntro')} ${t('vision.run.series', { n: si + 1 })}` }} />}
      answers={null}
    />
  );
}

