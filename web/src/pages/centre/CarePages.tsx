import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Clock,
  Ear,
  Eye,
  ExternalLink,
  FilePenLine,
  FileText,
  FlaskConical,
  Headphones,
  LayoutGrid,
  PenLine,
  Pencil,
  Phone,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShieldCheck,
  Stethoscope,
  TriangleAlert,
  UserPlus,
  Video,
  XCircle,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { ReservationStatus, VisionOutcome } from '@oto/shared';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { fullName, PatientDialog, PatientInitials, RegisterPatient } from '@/components/care/patients';
import { IdentityFields, PatientFormCard, SignNowDialog, identityComplete, identityFromPatient, identityTaxCode, type IdentityValue } from '@/components/care/identity';
import { ReservationStatusBadge, ReserveCta, useStartReservation } from '@/components/care/reservations';
import { ChargeCard } from '@/components/telemed/ChargeCard';
import { VisionOutcomeBadge } from '@/components/vision/vision';
import { useStartVision } from './VisionPages';
import { OutcomeBadge, ScreeningResult, TeleStatusBadge } from '@/components/care/result';
import { StartScreeningDialog, type AudiotestSetup } from '@/components/care/start';
import { TeleCta, TeleRequestDialog } from '@/components/care/tele';
import type { Consult, ConsultRow, Patient, PatientBrief, PatientRow, Screening, ScreeningRow } from '@/components/care/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/input';
import { EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { ApiError, get, patch, post, qs } from '@/lib/api';
import { date, dateTime, money } from '@/lib/format';
import { useCan } from '@/lib/session';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------------------
// AUDIOTEST home

export function AudiotestPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.get('new') === '1');
  const { data: setup } = useQuery({ queryKey: ['audiotest-setup'], queryFn: () => get<AudiotestSetup>('/api/centre/audiotest/setup') });
  const { data, isLoading } = useQuery({ queryKey: ['screenings', 'centre'], queryFn: () => get<{ items: ScreeningRow[] }>('/api/centre/screenings?limit=50').then((r) => r.items) });
  const openStart = (o: boolean) => {
    setOpen(o);
    if (!o && params.get('new')) setParams({}, { replace: true });
  };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <section className="card relative overflow-hidden p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[radial-gradient(closest-side,oklch(0.55_0.1_205/0.25),transparent)]" />
        <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="flex items-start gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[oklch(0.55_0.1_205)] text-white shadow-md">
              <Ear className="size-7" strokeWidth={1.9} />
            </span>
            <div className="grid gap-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[oklch(0.5_0.09_215)] dark:text-[oklch(0.78_0.08_205)]">{t('facility.module.audiotest.title')}</p>
              <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em]">{t('audiotest.homeTitle')}</h1>
              <p className="max-w-xl text-sm text-muted">{t('audiotest.homeBody')}</p>
            </div>
          </div>
          <Button variant="primary" size="lg" onClick={() => openStart(true)} className="w-full lg:w-auto">
            <Play />
            {t('audiotest.start')}
          </Button>
        </div>
        <ol className="relative mt-7 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { k: 'patient', icon: UserPlus },
            { k: 'checks', icon: Headphones },
            { k: 'test', icon: Ear },
            { k: 'result', icon: FileText },
          ].map(({ k, icon: Icon }, i) => (
            <li key={k} className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-accent-text shadow-sm">
                <Icon className="size-4" />
              </span>
              <span className="grid leading-tight">
                <span className="text-[11px] font-semibold tabular-nums text-subtle">{String(i + 1).padStart(2, '0')}</span>
                <span className="text-[13px] font-medium">{t(`audiotest.flow.${k}`)}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      {setup && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className={cn('flex items-start gap-3 rounded-xl border px-4 py-3', setup.protocol.approved ? 'border-success/30 bg-success-soft' : 'border-warning/40 bg-warning-soft')}>
            {setup.protocol.approved ? <ShieldCheck className="mt-0.5 size-5 shrink-0 text-success" /> : <FlaskConical className="mt-0.5 size-5 shrink-0 text-warning" />}
            <div className="grid gap-0.5 text-[13px]">
              <span className="font-semibold">{setup.protocol.approved ? t('audiotest.protocolApproved', { n: setup.protocol.version }) : t('audiotest.protocolTrial', { n: setup.protocol.version })}</span>
              <span className="text-muted">{setup.protocol.approved ? t('audiotest.approvedBy', { name: setup.protocol.approvedByName }) : t('audiotest.protocolTrialBody')}</span>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3">
            <Headphones className="mt-0.5 size-5 shrink-0 text-accent-text" />
            <div className="grid gap-0.5 text-[13px]">
              <span className="font-semibold">{t('audiotest.headphonesCount', { count: setup.calibrations.length })}</span>
              <span className="text-muted">{setup.calibrations.length ? setup.calibrations.map((c) => c.headphoneModel).join(', ') : t('audiotest.noProfiles')}</span>
            </div>
          </div>
        </div>
      )}

      <section className="card">
        <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
          <FileText className="size-4 text-accent-text" />
          <h2 className="text-[15px] font-semibold">{t('audiotest.recent')}</h2>
        </header>
        <div className="grid gap-0.5 p-2">
          {isLoading ? (
            [0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)
          ) : !data?.length ? (
            <EmptyState className="m-2 border-0 py-10" icon={<Ear className="size-5" />} title={t('audiotest.noneTitle')} body={t('audiotest.noneBody')} action={<Button variant="secondary" onClick={() => openStart(true)}>{t('audiotest.start')}</Button>} />
          ) : (
            data.map((r) => <ScreeningLine key={r.id} r={r} to={`/centre/audiotest/${r.id}`} />)
          )}
        </div>
      </section>
      <StartScreeningDialog open={open} onOpenChange={openStart} />
    </div>
  );
}

export function ScreeningLine({ r, to, showLocation }: { r: ScreeningRow; to: string; showLocation?: boolean }) {
  const { t } = useTranslation();
  return (
    <Link to={to} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
      <PatientInitials p={r.patient} size={36} />
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-sm font-medium">{fullName(r.patient)}</span>
        <span className="truncate text-xs text-muted">
          {r.number} · {r.status === 'in_progress' ? t('audiotest.inProgress') : dateTime(r.completedAt)}
          {showLocation && r.location && ` · ${r.location.name}`}
        </span>
      </span>
      {r.mode === 'uncalibrated' && <Badge tone="outline" className="hidden sm:inline-flex">{t('audiotest.indicative')}</Badge>}
      <OutcomeBadge outcome={r.outcome} trial={r.trial} />
      <ChevronRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

// ---------------------------------------------------------------------------
// One screening: the result, or where an unfinished one stands

export function ScreeningPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [tele, setTele] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const { data: s, isLoading } = useQuery({ queryKey: ['screening', id], queryFn: () => get<{ screening: Screening }>(`/api/centre/screenings/${id}`).then((r) => r.screening) });
  const { data: patientData } = useQuery({
    queryKey: ['patient', s?.patient?.id],
    queryFn: () => get<{ consults: { id: string; number: string; status: string }[] }>(`/api/centre/patients/${s!.patient!.id}`),
    enabled: !!s?.patient,
  });
  const abandon = useMutation({
    mutationFn: () => post(`/api/centre/screenings/${id}/abandon`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['screening', id] });
      void qc.invalidateQueries({ queryKey: ['screenings'] });
    },
  });
  if (isLoading || !s) return <Skeleton className="h-[70vh] rounded-[var(--radius)]" />;
  const back = (
    <Link to="/centre/audiotest" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg print:hidden">
      <ArrowLeft className="size-4" />
      {t('centre.nav.audiotest')}
    </Link>
  );
  if (s.status !== 'completed') {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        {back}
        <EmptyState
          icon={s.status === 'in_progress' ? <Clock className="size-5" /> : <XCircle className="size-5" />}
          title={s.status === 'in_progress' ? t('audiotest.unfinishedTitle', { number: s.number }) : t('audiotest.abandonedTitle', { number: s.number })}
          body={s.status === 'in_progress' ? t('audiotest.unfinishedBody') : t('audiotest.abandonedBody')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {s.status === 'in_progress' && (
                <>
                  <Button variant="primary" onClick={() => navigate(`/centre/audiotest/${s.id}/test`)}>
                    <Play />
                    {t('audiotest.resumeTest')}
                  </Button>
                  <Button variant="ghost" loading={abandon.isPending} onClick={() => abandon.mutate()}>
                    {t('audiotest.discard')}
                  </Button>
                </>
              )}
              {s.status === 'abandoned' && s.patient && (
                <Button variant="primary" onClick={() => setRepeat(true)}>
                  <RotateCcw />
                  {t('audiotest.startAgain')}
                </Button>
              )}
            </div>
          }
        />
        <StartScreeningDialog open={repeat} onOpenChange={setRepeat} patient={s.patient} repeatOf={s.id} />
      </div>
    );
  }
  const openConsult = patientData?.consults.find((c) => ['requested', 'scheduled', 'in_progress'].includes(c.status));
  const needsRepeat = s.outcome === 'incomplete' || s.outcome === 'unreliable';
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {back}
      <ChargeCard screeningId={s.id} />
      <ScreeningResult
        s={s}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer />
              {t('audiotest.print')}
            </Button>
            {s.patient && (
              <Button variant="ghost" size="sm" asChild>
                <Link to={`/centre/patients/${s.patient.id}`}>{t('audiotest.patientFile')}</Link>
              </Button>
            )}
          </>
        }
        cta={
          needsRepeat ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Button variant="primary" size="lg" className="h-14" onClick={() => setRepeat(true)}>
                <RotateCcw />
                {t('audiotest.repeat')}
              </Button>
              <Button variant="secondary" size="lg" className="h-14" onClick={() => setTele(true)}>
                <Video />
                {t('tele.ctaShort')}
              </Button>
            </div>
          ) : openConsult ? (
            <Link to={`/centre/tele/${openConsult.id}`} className="flex items-center justify-between gap-3 rounded-2xl border border-accent/40 bg-accent-soft px-5 py-4 text-accent-text transition-colors hover:bg-accent-soft-strong">
              <span className="flex items-center gap-3 font-semibold">
                <Video className="size-5" />
                {t('tele.openAlready', { number: openConsult.number })}
              </span>
              <ChevronRight className="size-5" />
            </Link>
          ) : (
            <TeleCta onClick={() => setTele(true)} />
          )
        }
      />
      <TeleRequestDialog open={tele} onOpenChange={setTele} patient={s.patient} screeningId={s.id} />
      <StartScreeningDialog open={repeat} onOpenChange={setRepeat} patient={s.patient} repeatOf={s.id} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Patients

export function PatientsPage() {
  const { id } = useParams();
  if (id) return <PatientFile id={id} />;
  return <PatientList />;
}

function PatientList() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ['patients', 'list', q.trim()],
    queryFn: () => get<{ items: PatientRow[] }>(`/api/centre/patients${qs({ q: q.trim(), limit: 100 })}`).then((r) => r.items),
    placeholderData: (p) => p,
  });
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title={t('centre.nav.patients')}
        subtitle={t('patients.subtitle')}
        actions={
          <Button variant="primary" onClick={() => setAdding(true)}>
            <UserPlus />
            {t('patients.registerNew')}
          </Button>
        }
      />
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('patients.searchPh')} className="pl-9" aria-label={t('patients.search')} />
      </div>
      <section className="card">
        {isLoading ? (
          <div className="grid gap-2 p-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
        ) : !data?.length ? (
          <EmptyState className="m-3 border-0" icon={<UserPlus className="size-5" />} title={q ? t('patients.noneFound', { q }) : t('patients.noneYet')} body={t('patients.noneBody')} />
        ) : (
          <ul className="divide-y divide-line">
            {data.map((p) => (
              <li key={p.id}>
                <Link to={`/centre/patients/${p.id}`} className="group flex items-center gap-3 px-[var(--pad-card)] py-3 transition-colors hover:bg-surface-2">
                  <PatientInitials p={p} size={40} />
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate font-medium">{fullName(p)}</span>
                    <span className="truncate text-xs text-muted">
                      {p.code} · {t('patients.ageYears', { count: p.age ?? 0 })}
                      {p.phone && ` · ${p.phone}`}
                    </span>
                  </span>
                  <span className="hidden text-right text-xs text-muted sm:grid">
                    <span>{t('patients.testsCount', { count: p.screenings })}</span>
                    <span className="text-subtle">{p.lastScreeningAt ? t('patients.lastTest', { when: date(p.lastScreeningAt) }) : t('patients.noTest')}</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Dialog open={adding} onOpenChange={setAdding} title={t('patients.registerNew')} description={t('patients.registerBody')} size="lg">
        {adding && <RegisterPatient onCancel={() => setAdding(false)} onDone={(p) => { setAdding(false); navigate(`/centre/patients/${p.id}`); }} />}
      </Dialog>
    </div>
  );
}

interface PatientFileData {
  checkups: { id: string; number: string; status: 'open' | 'completed' | 'cancelled'; trial: boolean; tests: number; startedAt: string; completedAt: string | null }[] | null;
  vision: { id: string; number: string; status: 'in_progress' | 'completed' | 'abandoned'; outcome: VisionOutcome | null; trial: boolean; startedAt: string; completedAt: string | null }[] | null;
  reservations: { id: string; number: string | null; status: ReservationStatus; totalCents: number; statusChangedAt: string }[] | null;
  patient: Patient;
  screenings: { id: string; number: string; status: string; outcome: Screening['outcome']; trial: boolean; mode: string; startedAt: string; completedAt: string | null; operatorName: string | null }[];
  consults: { id: string; number: string; status: Consult['status']; kind: string; scheduledAt: string | null; preferredAt: string | null; createdAt: string }[];
}

function PatientFile({ id }: { id: string }) {
  const { t } = useTranslation();
  const [start, setStart] = useState(false);
  const [tele, setTele] = useState(false);
  const [edit, setEdit] = useState(false);
  const [signing, setSigning] = useState(false);
  const startRes = useStartReservation();
  const startVision = useStartVision();
  const navigate = useNavigate();
  // Screening 112 (kept here as a plain request, so the patient file does not load Miko's test engine).
  const startCheckup = useMutation({
    mutationFn: (patientId: string) => post<{ checkup: { id: string } }>('/api/centre/checkups', { patientId }),
    onSuccess: (r) => navigate(`/centre/screening112/${r.checkup.id}`),
  });
  const { data, isLoading } = useQuery({ queryKey: ['patient', id], queryFn: () => get<PatientFileData>(`/api/centre/patients/${id}`) });
  if (isLoading || !data) return <Skeleton className="h-[60vh] rounded-[var(--radius)]" />;
  const p = data.patient;
  const lastDone = data.screenings.find((s) => s.status === 'completed');
  // Nothing goes further until the details are complete and the form is signed (Miko, December 2026).
  const identityMissing = p.missing.filter((m) => m !== 'signature');
  const fixFirst = () => {
    toast.warning(t('identity.notReadyToast'));
    if (identityMissing.length) setEdit(true);
    else setSigning(true);
  };
  const guard = (fn: () => void) => () => (p.ready ? fn() : fixFirst());
  const openConsult = data.consults.find((c) => ['requested', 'scheduled', 'in_progress'].includes(c.status));
  const address = [p.addressLine && `${p.addressLine}${p.streetNumber ? ` ${p.streetNumber}` : ''}`, [p.postcode, p.town, p.province && `(${p.province})`].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Link to="/centre/patients" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" />
        {t('centre.nav.patients')}
      </Link>
      <section className="card flex flex-wrap items-center gap-4 p-5 sm:p-6">
        <PatientInitials p={p} size={56} />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h1 className="truncate text-[24px] font-semibold tracking-[-0.02em]">{fullName(p)}</h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
            <span>{p.code}</span>
            {p.age !== null && <span>{t('patients.ageYears', { count: p.age })}</span>}
            {p.phone && (
              <a href={`tel:${p.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1 hover:text-fg">
                <Phone className="size-3.5" />
                {p.phone}
              </a>
            )}
          </p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Button variant="primary" onClick={guard(() => setStart(true))} className="flex-1 sm:flex-none">
            <Ear />
            {t('audiotest.start')}
          </Button>
          {openConsult ? (
            <Button variant="secondary" asChild className="flex-1 sm:flex-none">
              <Link to={`/centre/tele/${openConsult.id}`}>
                <Video />
                {openConsult.number}
              </Link>
            </Button>
          ) : (
            <Button variant="secondary" onClick={guard(() => setTele(true))} className="flex-1 sm:flex-none">
              <Video />
              {t('tele.ctaShort')}
            </Button>
          )}
        </div>
      </section>

      {!p.ready && (
        <section className="flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-warning/50 bg-warning-soft px-5 py-4">
          <TriangleAlert className="size-5 shrink-0 text-[oklch(0.55_0.13_70)]" />
          <div className="grid min-w-0 flex-1 gap-0.5">
            <p className="text-sm font-semibold">{t('identity.notReadyTitle')}</p>
            <p className="text-[13px] text-muted">{t('identity.missingList', { list: p.missing.map((m) => t(`identity.req.${m}`)).join(', ') })}</p>
          </div>
          <Button variant="primary" onClick={() => (identityMissing.length ? setEdit(true) : setSigning(true))}>
            {identityMissing.length ? <Pencil /> : <PenLine />}
            {identityMissing.length ? t('identity.completeNow') : t('identity.signNow')}
          </Button>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid content-start gap-5">
          <section className="card">
            <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
              <Ear className="size-4 text-accent-text" />
              <h2 className="text-[15px] font-semibold">{t('patients.screenings')}</h2>
            </header>
            <div className="grid gap-0.5 p-2">
              {!data.screenings.length ? (
                <p className="px-3 py-8 text-center text-sm text-muted">{t('patients.noTest')}</p>
              ) : (
                data.screenings.map((s) => (
                  <Link key={s.id} to={`/centre/audiotest/${s.id}`} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-3 text-muted">
                      <Ear className="size-4" />
                    </span>
                    <span className="grid min-w-0 flex-1">
                      <span className="truncate text-sm font-medium">{s.number}</span>
                      <span className="truncate text-xs text-muted">
                        {dateTime(s.completedAt ?? s.startedAt)}
                        {s.operatorName && ` · ${s.operatorName}`}
                      </span>
                    </span>
                    {s.status === 'abandoned' ? <Badge tone="neutral">{t('audiotest.abandoned')}</Badge> : <OutcomeBadge outcome={s.outcome} trial={s.trial} />}
                    <ChevronRight className="size-4 shrink-0 text-subtle" />
                  </Link>
                ))
              )}
            </div>
          </section>
          {data.vision && (
            <section className="card">
              <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
                <Eye className="size-4 text-accent-text" />
                <h2 className="flex-1 text-[15px] font-semibold">VISTATEST</h2>
                <Button variant="ghost" size="sm" onClick={() => startVision.mutate(p.id)} loading={startVision.isPending}>
                  <Plus />
                  {data.vision.some((x) => x.status === 'in_progress') ? t('vision.resume') : t('vision.new')}
                </Button>
              </header>
              <div className="grid gap-0.5 p-2">
                {!data.vision.length ? (
                  <p className="px-3 py-8 text-center text-sm text-muted">{t('vision.noneForPatient')}</p>
                ) : (
                  data.vision.map((x) => (
                    <Link key={x.id} to={`/centre/vista/${x.id}`} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-3 text-muted">
                        <Eye className="size-4" />
                      </span>
                      <span className="grid min-w-0 flex-1">
                        <span className="truncate text-sm font-medium">{x.number}</span>
                        <span className="truncate text-xs text-muted">{dateTime(x.completedAt ?? x.startedAt)}</span>
                      </span>
                      <VisionOutcomeBadge outcome={x.outcome} status={x.status} />
                      <ChevronRight className="size-4 shrink-0 text-subtle" />
                    </Link>
                  ))
                )}
              </div>
            </section>
          )}
          {data.checkups && (
            <section className="card">
              <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
                <LayoutGrid className="size-4 text-accent-text" />
                <h2 className="flex-1 text-[15px] font-semibold">Screening 112</h2>
                <Button variant="ghost" size="sm" onClick={() => startCheckup.mutate(p.id)} loading={startCheckup.isPending}>
                  <Plus />
                  {data.checkups.some((x) => x.status === 'open') ? t('checkup.goOn') : t('checkup.new')}
                </Button>
              </header>
              <div className="grid gap-0.5 p-2">
                {!data.checkups.length ? (
                  <p className="px-3 py-8 text-center text-sm text-muted">{t('checkup.noneForPatient')}</p>
                ) : (
                  data.checkups.map((x) => (
                    <Link key={x.id} to={`/centre/screening112/${x.id}`} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-3 text-muted">
                        <LayoutGrid className="size-4" />
                      </span>
                      <span className="grid min-w-0 flex-1">
                        <span className="truncate text-sm font-medium">{x.number}</span>
                        <span className="truncate text-xs text-muted">
                          {t('checkup.testsCount', { count: x.tests })} · {dateTime(x.completedAt ?? x.startedAt)}
                        </span>
                      </span>
                      <Badge tone={x.status === 'completed' ? 'success' : x.status === 'cancelled' ? 'neutral' : 'accent'}>{t(`checkup.status.${x.status}`)}</Badge>
                      <ChevronRight className="size-4 shrink-0 text-subtle" />
                    </Link>
                  ))
                )}
              </div>
            </section>
          )}
          {data.reservations && (
            <section className="card">
              <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
                <FilePenLine className="size-4 text-accent-text" />
                <h2 className="flex-1 text-[15px] font-semibold">{t('centre.nav.reservations')}</h2>
                {!data.reservations.some((x) => x.status !== 'cancelled' && x.status !== 'delivered') && (
                  <Button variant="ghost" size="sm" onClick={() => startRes.mutate({ patientId: p.id, screeningId: lastDone?.id ?? null })} loading={startRes.isPending}>
                    <Plus />
                    {t('res.new')}
                  </Button>
                )}
              </header>
              <div className="grid gap-0.5 p-2">
                {!data.reservations.length ? (
                  <p className="px-3 py-8 text-center text-sm text-muted">{t('res.noneForPatient')}</p>
                ) : (
                  data.reservations.map((x) => (
                    <Link key={x.id} to={`/centre/reservations/${x.id}`} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-3 text-muted">
                        <FilePenLine className="size-4" />
                      </span>
                      <span className="grid min-w-0 flex-1">
                        <span className="truncate text-sm font-medium">{x.number ?? t('res.draftNumber')}</span>
                        <span className="truncate text-xs text-muted">
                          {money(x.totalCents)} · {dateTime(x.statusChangedAt)}
                        </span>
                      </span>
                      <ReservationStatusBadge status={x.status} />
                      <ChevronRight className="size-4 shrink-0 text-subtle" />
                    </Link>
                  ))
                )}
              </div>
            </section>
          )}
          <section className="card">
            <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
              <Video className="size-4 text-accent-text" />
              <h2 className="text-[15px] font-semibold">{t('centre.nav.tele')}</h2>
            </header>
            <div className="grid gap-0.5 p-2">
              {!data.consults.length ? (
                <p className="px-3 py-8 text-center text-sm text-muted">{t('tele.noneForPatient')}</p>
              ) : (
                data.consults.map((c) => (
                  <Link key={c.id} to={`/centre/tele/${c.id}`} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-3 text-muted">
                      <Video className="size-4" />
                    </span>
                    <span className="grid min-w-0 flex-1">
                      <span className="truncate text-sm font-medium">{c.number}</span>
                      <span className="truncate text-xs text-muted">{c.scheduledAt ? dateTime(c.scheduledAt) : t(`tele.kind.${c.kind}`)}</span>
                    </span>
                    <TeleStatusBadge status={c.status} />
                    <ChevronRight className="size-4 shrink-0 text-subtle" />
                  </Link>
                ))
              )}
            </div>
          </section>
        </div>
        <div className="grid content-start gap-5">
          <PatientFormCard p={p} />
          <section className="card p-[var(--pad-card)]">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[15px] font-semibold">{t('patients.details')}</h2>
              <Button variant="ghost" size="sm" onClick={() => setEdit(true)}>
                <Pencil />
                {t('common.edit')}
              </Button>
            </div>
            <dl className="grid gap-2.5 text-sm">
              <Info label={t('identity.sex')} value={p.sex ? t(`identity.sexValue.${p.sex}`) : null} />
              <Info label={t('patients.birth')} value={[p.birthDate && date(p.birthDate), p.birthPlace].filter(Boolean).join(' · ') || null} />
              <Info label={t('patients.taxCode')} value={p.taxCode} mono />
              <Info label={t('patients.email')} value={p.email} />
              <Info label={t('patients.address')} value={address || null} />
              <Info label={t('patients.notes')} value={p.notes} />
            </dl>
            <p className="mt-3 text-xs text-subtle">{t('patients.detailsHint')}</p>
          </section>
          <section className="card p-[var(--pad-card)]">
            <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
              <ShieldCheck className="size-4 text-accent-text" />
              {t('patients.consents')}
            </h2>
            <ul className="grid gap-2.5 text-sm">
              <ConsentLine label={t('patients.consentPrivacyShort')} at={p.consent.privacyAt} />
              <ConsentLine label={t('patients.consentHealthShort')} at={p.consent.healthAt} />
              <ConsentLine label={t('patients.consentTeleShort')} at={p.consent.teleAt} />
            </ul>
            <p className="mt-3 text-xs text-subtle">
              {t('patients.consentRecorded', { version: p.consent.version ?? '—', name: p.consentByName ?? '—' })}
            </p>
          </section>
        </div>
      </div>
      <StartScreeningDialog open={start} onOpenChange={setStart} patient={p} repeatOf={lastDone && (lastDone.outcome === 'incomplete' || lastDone.outcome === 'unreliable') ? lastDone.id : null} />
      <TeleRequestDialog open={tele} onOpenChange={setTele} patient={p} screeningId={lastDone?.id ?? null} />
      <EditPatient open={edit} onOpenChange={setEdit} p={p} onSaved={(u) => u && !u.ready && !u.missing.some((m) => m !== 'signature') && setSigning(true)} />
      <SignNowDialog open={signing} onOpenChange={setSigning} id={p.id} />
    </div>
  );
}

function Info({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[128px_minmax(0,1fr)] gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className={cn('min-w-0 break-words', !value && 'text-subtle', mono && 'font-mono text-[13px]')}>{value || '—'}</dd>
    </div>
  );
}

function ConsentLine({ label, at }: { label: string; at: string | null }) {
  const { t } = useTranslation();
  return (
    <li className="flex items-start gap-2.5">
      {at ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <span className="mt-1 size-3 shrink-0 rounded-full border-2 border-line-strong" />}
      <span className="grid">
        <span className={cn(!at && 'text-muted')}>{label}</span>
        <span className="text-xs text-subtle">{at ? dateTime(at) : t('patients.notGiven')}</span>
      </span>
    </li>
  );
}

export function EditPatient({ open, onOpenChange, p, onSaved, title }: { open: boolean; onOpenChange: (o: boolean) => void; p: Patient; onSaved?: (p?: Patient) => void; title?: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const init = () => ({
    phone: p.phone ?? '',
    email: p.email ?? '',
    addressLine: p.addressLine ?? '',
    streetNumber: p.streetNumber ?? '',
    town: p.town ?? '',
    province: p.province ?? '',
    postcode: p.postcode ?? '',
    notes: p.notes ?? '',
  });
  const [f, setF] = useState(init);
  const [who, setWho] = useState<IdentityValue>(() => identityFromPatient(p));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof ReturnType<typeof init>) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const taxCode = identityTaxCode(who);
  const emailOk = !f.email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim());
  const capOk = !f.postcode.trim() || /^\d{5}$/.test(f.postcode.trim());
  const save = useMutation({
    meta: { silent: true },
    mutationFn: () =>
      patch<{ patient: Patient; signAgain?: boolean }>(`/api/centre/patients/${p.id}`, {
        lockVersion: p.lockVersion,
        firstName: who.firstName.trim(),
        lastName: who.lastName.trim(),
        ...(who.sex ? { sex: who.sex } : {}),
        ...(who.birthDate ? { birthDate: who.birthDate } : {}),
        ...(who.place ? { birthPlaceCode: who.place.code } : {}),
        ...(taxCode ? { taxCode } : {}),
        phone: f.phone.trim(),
        email: f.email,
        addressLine: f.addressLine,
        streetNumber: f.streetNumber,
        town: f.town,
        province: f.province,
        postcode: f.postcode,
        notes: f.notes,
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['patient', p.id] });
      void qc.invalidateQueries({ queryKey: ['patients'] });
      toast.success(r.signAgain ? t('identity.savedSignAgain') : t('patients.saved'));
      onSaved?.(r.patient);
      onOpenChange(false);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else toast.error(e instanceof ApiError && e.status === 409 ? t('errors.conflict') : e instanceof Error ? e.message : String(e));
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setF(init());
          setWho(identityFromPatient(p));
          setErrors({});
        }
        onOpenChange(o);
      }}
      title={title ?? t('patients.editTitle')}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={save.isPending} disabled={!who.firstName.trim() || !who.lastName.trim() || !identityComplete(who) || !emailOk || !capOk} onClick={() => save.mutate()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        {p.form.signedAt && <p className="rounded-xl bg-surface-2 px-3 py-2 text-[12.5px] text-muted">{t('identity.editSignedNote')}</p>}
        <IdentityFields value={who} onChange={(v) => (setWho(v), setErrors({}))} errors={errors} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('patients.phone')} required error={errors.phone}>{(id) => <Input id={id} value={f.phone} onChange={set('phone')} inputMode="tel" />}</Field>
          <Field label={t('patients.email')} error={errors.email ?? (emailOk ? undefined : t('identity.emailCheck'))}>{(id) => <Input id={id} type="email" value={f.email} onChange={set('email')} />}</Field>
        </div>
        <div className="grid gap-1">
          <p className="text-sm font-semibold">{t('patients.contractData')}</p>
          <p className="text-[13px] text-muted">{t('patients.contractDataBody')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('patients.addressLine')} error={errors.addressLine} className="sm:col-span-2">
            {(id) => (
              <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-2">
                <Input id={id} value={f.addressLine} onChange={set('addressLine')} />
                <Input value={f.streetNumber} onChange={set('streetNumber')} aria-label={t('patients.streetNumber')} placeholder={t('patients.streetNumberPh')} />
              </div>
            )}
          </Field>
          <Field label={t('patients.town')} error={errors.town}>{(id) => <Input id={id} value={f.town} onChange={set('town')} />}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('patients.province')} error={errors.province}>{(id) => <Input id={id} value={f.province} onChange={(e) => set('province')({ target: { value: e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) } })} />}</Field>
            <Field label={t('patients.postcode')} error={errors.postcode ?? (capOk ? undefined : t('identity.capCheck'))}>{(id) => <Input id={id} value={f.postcode} onChange={(e) => set('postcode')({ target: { value: e.target.value.replace(/\D/g, '').slice(0, 5) } })} inputMode="numeric" maxLength={5} />}</Field>
          </div>
          <Field label={t('patients.notes')} className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={f.notes} onChange={set('notes')} />}</Field>
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Teleaudiology (facility side)

export function TelePage() {
  const { id } = useParams();
  if (id) return <ConsultPage id={id} />;
  return <TeleList />;
}

function TeleList() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const view = (['open', 'done', 'all'] as const).find((v) => v === params.get('view')) ?? 'open';
  const [pick, setPick] = useState(false);
  const [patient, setPatient] = useState<PatientBrief | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['tele', 'centre', view], queryFn: () => get<{ items: ConsultRow[]; counts: { open: number; done: number } }>(`/api/centre/tele?view=${view}`) });
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title={t('centre.nav.tele')}
        subtitle={t('tele.subtitle')}
        actions={
          <Button variant="primary" onClick={() => setPick(true)}>
            <Video />
            {t('tele.new')}
          </Button>
        }
      />
      <div className="flex flex-wrap gap-2">
        {(['open', 'done', 'all'] as const).map((k) => (
          <button key={k} onClick={() => setParams(k === 'open' ? {} : { view: k }, { replace: true })} aria-pressed={view === k} className={cn('flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors', view === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}>
            {t(`tele.view.${k}`)}
            {k !== 'all' && data && <span className="tabular-nums text-subtle">{data.counts[k]}</span>}
          </button>
        ))}
      </div>
      <section className="card">
        {isLoading ? (
          <div className="grid gap-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
        ) : !data?.items.length ? (
          <EmptyState className="m-3 border-0" icon={<Video className="size-5" />} title={t(`tele.empty.${view}`)} body={t('tele.emptyBody')} />
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((c) => (
              <li key={c.id}>
                <ConsultLine c={c} to={`/centre/tele/${c.id}`} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <PatientDialog
        open={pick}
        onOpenChange={setPick}
        title={t('tele.new')}
        description={t('tele.pickPatient')}
        onPick={(p) => {
          setPick(false);
          setPatient(p);
        }}
      />
      <TeleRequestDialog open={!!patient} onOpenChange={(o) => !o && setPatient(null)} patient={patient} />
    </div>
  );
}

export function ConsultLine({ c, to, showLocation }: { c: ConsultRow; to: string; showLocation?: boolean }) {
  const { t } = useTranslation();
  const when = c.scheduledAt ? dateTime(c.scheduledAt) : c.kind === 'immediate' ? t('tele.asSoonAsPossible') : c.preferredAt ? t('tele.preferredShort', { when: dateTime(c.preferredAt) }) : '—';
  return (
    <Link to={to} className="group flex items-center gap-3 px-[var(--pad-card)] py-3 transition-colors hover:bg-surface-2">
      <PatientInitials p={c.patient} size={40} />
      <span className="grid min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{fullName(c.patient)}</span>
          {c.kind === 'immediate' && c.status === 'requested' && <span className="shrink-0 rounded-full bg-[oklch(0.62_0.17_35/0.15)] px-2 py-px text-[10.5px] font-bold uppercase tracking-wide text-[oklch(0.5_0.17_35)] dark:text-[oklch(0.8_0.12_35)]">{t('tele.now')}</span>}
        </span>
        <span className="truncate text-xs text-muted">
          {c.number} · {when}
          {showLocation && c.location && ` · ${c.location.name}`}
          {c.specialistName && ` · ${c.specialistName}`}
        </span>
      </span>
      {c.hasScreening && <Ear className="hidden size-4 shrink-0 text-subtle sm:block" aria-label={t('tele.withScreening')} />}
      <TeleStatusBadge status={c.status} />
      <ChevronRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

const TELE_STEPS = ['requested', 'scheduled', 'in_progress', 'completed'] as const;

export function TeleSteps({ status }: { status: Consult['status'] }) {
  const { t } = useTranslation();
  const at = status === 'cancelled' ? -1 : TELE_STEPS.indexOf(status);
  return (
    <ol className="grid grid-cols-4 gap-2">
      {TELE_STEPS.map((k, i) => (
        <li key={k} className="grid gap-1.5">
          <span className={cn('h-1.5 rounded-full', i <= at ? 'bg-accent' : 'bg-surface-3')} />
          <span className={cn('text-[11.5px] font-medium leading-tight', i === at ? 'text-fg' : 'text-subtle')}>{t(`tele.status.${k}`)}</span>
        </li>
      ))}
    </ol>
  );
}

function ConsultPage({ id }: { id: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const can = useCan();
  const { data: c, isLoading } = useQuery({ queryKey: ['tele', 'one', id], queryFn: () => get<{ consult: Consult }>(`/api/centre/tele/${id}`).then((r) => r.consult), refetchInterval: 30_000 });
  const { data: pf } = useQuery({
    queryKey: ['patient', c?.patient?.id],
    queryFn: () => get<PatientFileData>(`/api/centre/patients/${c!.patient!.id}`),
    enabled: !!c?.patient && c.status === 'completed' && can('reservation.manage'),
  });
  const openReservation = pf?.reservations?.find((x) => x.status !== 'cancelled' && x.status !== 'delivered') ?? null;
  const cancel = useMutation({
    mutationFn: (reason: string) => post(`/api/centre/tele/${id}/cancel`, { reason }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tele'] });
      toast.success(t('tele.cancelled'));
    },
  });
  if (isLoading || !c) return <Skeleton className="h-[60vh] rounded-[var(--radius)]" />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Link to="/centre/tele" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" />
        {t('centre.nav.tele')}
      </Link>
      <ConsultHeader c={c} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid content-start gap-5">
          <ConsultMain c={c} />
          {c.status === 'completed' && c.patient && can('reservation.manage') && <ReserveCta patientId={c.patient.id} screeningId={c.screening?.id ?? null} open={openReservation} />}
          {c.screening && <ScreeningSummaryCard s={c.screening} to={`/centre/audiotest/${c.screening.id}`} />}
        </div>
        <div className="grid content-start gap-5">
          <ConsultFacts c={c} />
          {(c.status === 'requested' || c.status === 'scheduled') && (
            <Button
              variant="ghost"
              className="justify-center text-danger hover:bg-danger-soft hover:text-danger"
              loading={cancel.isPending}
              onClick={async () => {
                const reason = await confirm({ title: t('tele.cancelTitle'), body: t('tele.cancelBody'), confirmLabel: t('tele.cancelConfirm'), danger: true, reason: { label: t('tele.cancelReason'), minLength: 3 } });
                if (typeof reason === 'string') cancel.mutate(reason);
              }}
            >
              <XCircle />
              {t('tele.cancelTitle')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function ConsultHeader({ c, actions }: { c: Consult; actions?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <section className="card grid gap-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-4">
        {c.patient && <PatientInitials p={c.patient} size={52} />}
        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent-text">
            {t('centre.nav.tele')} · {c.number}
          </p>
          <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em]">{c.patient ? fullName(c.patient) : '—'}</h1>
          <p className="text-[13px] text-muted">
            {c.patient?.code}
            {c.patient?.age != null && ` · ${t('patients.ageYears', { count: c.patient.age })}`}
            {c.location && ` · ${c.location.name}`}
          </p>
        </div>
        <TeleStatusBadge status={c.status} />
        {actions}
      </div>
      {c.status !== 'cancelled' && <TeleSteps status={c.status} />}
    </section>
  );
}

function ConsultMain({ c }: { c: Consult }) {
  const { t } = useTranslation();
  if (c.status === 'cancelled') {
    return (
      <section className="card flex items-start gap-3 p-[var(--pad-card)]">
        <XCircle className="mt-0.5 size-5 shrink-0 text-muted" />
        <div>
          <p className="font-semibold">{t('tele.cancelledTitle')}</p>
          {c.cancelReason && <p className="mt-1 text-sm text-muted">{c.cancelReason}</p>}
        </div>
      </section>
    );
  }
  if (c.status === 'completed') {
    return (
      <section className="card p-[var(--pad-card)]">
        <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
          <Stethoscope className="size-4 text-accent-text" />
          {t('tele.report')}
        </h2>
        <p className="whitespace-pre-line text-[15px] leading-relaxed">{c.report}</p>
        <p className="mt-4 text-xs text-subtle">{t('tele.reportBy', { name: c.reportByName ?? c.specialistName ?? '—', when: dateTime(c.reportAt) })}</p>
      </section>
    );
  }
  return (
    <section className="card overflow-hidden">
      <div className="grid gap-4 p-5 sm:p-6">
        {c.status === 'requested' ? (
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-warning-soft text-warning">
              <Clock className="size-5" />
            </span>
            <div>
              <p className="text-[17px] font-semibold">{c.kind === 'immediate' ? t('tele.waitingNowTitle') : t('tele.waitingBookingTitle')}</p>
              <p className="mt-1 text-sm text-muted">{c.kind === 'immediate' ? t('tele.waitingNowBody') : t('tele.waitingBookingBody', { when: c.preferredAt ? dateTime(c.preferredAt) : '—' })}</p>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
              <CalendarClock className="size-5" />
            </span>
            <div>
              <p className="text-[17px] font-semibold">{c.status === 'in_progress' ? t('tele.liveTitle') : t('tele.scheduledTitle', { when: dateTime(c.scheduledAt) })}</p>
              <p className="mt-1 text-sm text-muted">{c.specialistName ? t('tele.withSpecialist', { name: c.specialistName }) : t('tele.specialistTbd')}</p>
            </div>
          </div>
        )}
        {c.joinUrl && (
          <a href={c.joinUrl} target="_blank" rel="noopener noreferrer" className="flex h-14 items-center justify-center gap-3 rounded-2xl bg-[oklch(0.5_0.1_205)] px-6 text-[16px] font-bold text-white shadow-md transition-colors hover:bg-[oklch(0.46_0.1_205)]">
            <Video className="size-5" />
            {t('tele.join')}
            <ExternalLink className="size-4 opacity-80" />
          </a>
        )}
        {!c.joinUrl && c.status !== 'requested' && <p className="text-[13px] text-muted">{t('tele.linkSoon')}</p>}
      </div>
    </section>
  );
}

export function ConsultFacts({ c }: { c: Consult }) {
  const { t } = useTranslation();
  return (
    <section className="card p-[var(--pad-card)]">
      <dl className="grid gap-2.5 text-sm">
        <Info label={t('tele.fact.kind')} value={t(`tele.kind.${c.kind}`)} />
        <Info label={t('tele.fact.requested')} value={`${dateTime(c.createdAt)}${c.requestedByName ? ` · ${c.requestedByName}` : ''}`} />
        {c.preferredAt && <Info label={t('tele.fact.preferred')} value={dateTime(c.preferredAt)} />}
        <Info label={t('tele.fact.scheduled')} value={c.scheduledAt ? dateTime(c.scheduledAt) : null} />
        <Info label={t('tele.fact.specialist')} value={c.specialistName} />
        <Info label={t('tele.fact.notes')} value={c.notes} />
        <Info label={t('tele.fact.consent')} value={c.patient?.teleConsentAt ? dateTime(c.patient.teleConsentAt) : null} />
      </dl>
    </section>
  );
}

export function ScreeningSummaryCard({ s, to }: { s: Screening; to: string }) {
  const { t } = useTranslation();
  const it = s.interpretation;
  return (
    <Link to={to} className="card hover-lift group flex flex-wrap items-center gap-4 p-[var(--pad-card)]">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[oklch(0.55_0.1_205)] text-white">
        <Ear className="size-5" />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="font-semibold">
          {t('tele.attachedScreening')} · {s.number}
        </span>
        <span className="text-[13px] text-muted">
          {dateTime(s.completedAt)}
          {it && it.affected.length > 0 && ` · ${t('tele.affectedFreqs', { list: it.affected.map((f) => `${f} Hz`).join(', ') })}`}
        </span>
      </span>
      <OutcomeBadge outcome={s.outcome} trial={s.trial} />
      <ChevronRight className="size-4 text-subtle transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

