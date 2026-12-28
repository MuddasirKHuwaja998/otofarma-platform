import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Ear,
  FilePenLine,
  FlaskConical,
  Headphones,
  Play,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Stethoscope,
  Video,
  XCircle,
  Zap,
} from 'lucide-react';
import type { TFunction } from 'i18next';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { AUDIOTEST_FREQUENCIES, DEFAULT_PROTOCOL, type AudioFrequency, type ScreeningProtocol } from '@oto/shared';
import { ScreeningResult } from '@/components/care/result';
import type { Consult, ConsultRow, Screening, ScreeningRow } from '@/components/care/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { CountUp, EmptyState, PageHeader, Skeleton, Switch } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { ApiError, get, patch, post, qs } from '@/lib/api';
import { date, dateTime, fromDateTimeInput, toDateTimeInput } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ConsultFacts, ConsultHeader, ConsultLine, ScreeningLine } from '../centre/CarePages';

// ---------------------------------------------------------------------------
// Teleaudiology desk

const DESK_TABS = ['open', 'requested', 'scheduled', 'in_progress', 'completed', 'cancelled'] as const;
type DeskTab = (typeof DESK_TABS)[number];

interface DeskList {
  items: ConsultRow[];
  counts: Record<'requested' | 'scheduled' | 'in_progress' | 'completed' | 'cancelled' | 'open' | 'today', number>;
}

export function TeleDeskPage() {
  const { id } = useParams();
  if (id) return <DeskConsult id={id} />;
  return <DeskList />;
}

function DeskList() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = (DESK_TABS as readonly string[]).includes(params.get('status') ?? '') ? (params.get('status') as DeskTab) : 'open';
  const { data, isLoading } = useQuery({ queryKey: ['tele', 'desk', tab], queryFn: () => get<DeskList>(`/api/hq/tele?status=${tab}`), refetchInterval: 30_000 });
  const c = data?.counts;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader eyebrow={t('nav.clinicalArea')} title={t('nav.teleDesk')} subtitle={t('desk.subtitle')} />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <DeskStat label={t('desk.stat.waiting')} value={c?.requested} icon={Zap} hue="oklch(0.66 0.15 70)" onClick={() => setParams({ status: 'requested' })} />
        <DeskStat label={t('desk.stat.today')} value={c?.today} icon={CalendarClock} hue="oklch(0.55 0.1 205)" onClick={() => setParams({ status: 'scheduled' })} />
        <DeskStat label={t('desk.stat.live')} value={c?.in_progress} icon={Video} hue="oklch(0.55 0.1 175)" onClick={() => setParams({ status: 'in_progress' })} />
        <DeskStat label={t('desk.stat.done')} value={c?.completed} icon={CheckCircle2} hue="oklch(0.58 0.14 152)" onClick={() => setParams({ status: 'completed' })} />
      </div>
      <div className="flex flex-wrap gap-2">
        {DESK_TABS.map((k) => (
          <button key={k} onClick={() => setParams(k === 'open' ? {} : { status: k }, { replace: true })} aria-pressed={tab === k} className={cn('flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors', tab === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}>
            {k === 'open' ? t('tele.view.open') : t(`tele.status.${k}`)}
            {c && <span className="tabular-nums text-subtle">{c[k]}</span>}
          </button>
        ))}
      </div>
      <section className="card">
        {isLoading ? (
          <div className="grid gap-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
        ) : !data?.items.length ? (
          <EmptyState className="m-3 border-0" icon={<Video className="size-5" />} title={t('desk.empty')} body={t('desk.emptyBody')} />
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((x) => (
              <li key={x.id}>
                <ConsultLine c={x} to={`/hq/tele/${x.id}`} showLocation />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function DeskStat({ label, value, icon: Icon, hue, onClick }: { label: string; value?: number; icon: typeof Zap; hue: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="card hover-lift group relative overflow-hidden p-4 text-left sm:p-5">
      <div className="pointer-events-none absolute -right-6 -top-6 size-24 rounded-full opacity-[0.12] blur-xl" style={{ background: hue }} />
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-medium text-muted">{label}</span>
        <span className="grid size-8 place-items-center rounded-lg" style={{ background: `color-mix(in oklch, ${hue} 16%, transparent)`, color: hue }}>
          <Icon className="size-4" />
        </span>
      </div>
      <div className="mt-3 text-[30px] font-semibold leading-none tracking-[-0.03em]">{value === undefined ? '—' : <CountUp value={value} />}</div>
    </button>
  );
}

function DeskConsult({ id }: { id: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: c, isLoading } = useQuery({ queryKey: ['tele', 'hq', id], queryFn: () => get<{ consult: Consult }>(`/api/hq/tele/${id}`).then((r) => r.consult) });
  const [when, setWhen] = useState('');
  const [specialist, setSpecialist] = useState('');
  const [link, setLink] = useState('');
  const [report, setReport] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [seeded, setSeeded] = useState<string | null>(null);
  if (c && seeded !== `${c.id}:${c.lockVersion}`) {
    setSeeded(`${c.id}:${c.lockVersion}`);
    setWhen(toDateTimeInput(c.scheduledAt ?? c.preferredAt ?? new Date(Date.now() + 30 * 60_000)));
    setSpecialist(c.specialistName ?? '');
    setLink(c.joinUrl ?? '');
    setReport(c.report ?? '');
    setErrors({});
  }
  const act = useMutation({
    meta: { silent: true },
    mutationFn: (body: Record<string, unknown>) => post<{ consult: Consult }>(`/api/hq/tele/${id}/update`, { lockVersion: c!.lockVersion, ...body }),
    onSuccess: (r, body) => {
      qc.setQueryData(['tele', 'hq', id], r.consult);
      void qc.invalidateQueries({ queryKey: ['tele', 'desk'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      toast.success(t(`desk.done.${body.action as string}`, { number: r.consult.number }));
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else toast.error(e instanceof ApiError && e.status === 409 ? t('errors.conflict') : e instanceof Error ? e.message : String(e));
      void qc.invalidateQueries({ queryKey: ['tele', 'hq', id] });
    },
  });
  if (isLoading || !c) return <Skeleton className="h-[60vh] rounded-[var(--radius)]" />;
  const open = c.status === 'requested' || c.status === 'scheduled' || c.status === 'in_progress';
  const people = { specialistName: specialist.trim() || null, joinUrl: link.trim() || '' };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Link to="/hq/tele" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" />
        {t('nav.teleDesk')}
      </Link>
      <ConsultHeader c={c} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="grid content-start gap-5">
          {c.screening ? <ScreeningResult s={c.screening} still /> : <section className="card p-[var(--pad-card)] text-sm text-muted">{t('desk.noScreening')}</section>}
        </div>
        <div className="grid content-start gap-5 lg:sticky lg:top-20 lg:self-start">
          {open && (
            <section className="card grid gap-4 p-[var(--pad-card)]">
              <h2 className="text-[15px] font-semibold">{t('desk.actions')}</h2>
              {c.kind === 'immediate' && c.status === 'requested' && <p className="rounded-xl bg-[oklch(0.62_0.17_35/0.12)] px-3 py-2 text-[13px] font-medium text-[oklch(0.5_0.16_35)] dark:text-[oklch(0.8_0.12_40)]">{t('desk.immediateHint')}</p>}
              {c.location?.phone && (
                <a href={`tel:${c.location.phone.replace(/\s/g, '')}`} className="text-[13px] text-accent-text hover:underline">
                  {t('desk.callFacility', { phone: c.location.phone })}
                </a>
              )}
              <Field label={t('desk.when')} error={errors.scheduledAt}>{(fid) => <Input id={fid} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />}</Field>
              <Field label={t('desk.specialist')}>{(fid) => <Input id={fid} value={specialist} onChange={(e) => setSpecialist(e.target.value)} placeholder={t('desk.specialistPh')} />}</Field>
              <Field label={t('desk.link')} error={errors.joinUrl} hint={t('desk.linkHint')}>{(fid) => <Input id={fid} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" inputMode="url" />}</Field>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                {c.status !== 'in_progress' && (
                  <Button variant={c.status === 'requested' ? 'primary' : 'secondary'} loading={act.isPending && act.variables?.action === 'schedule'} onClick={() => act.mutate({ action: 'schedule', scheduledAt: fromDateTimeInput(when), ...people })}>
                    <CalendarClock />
                    {c.status === 'scheduled' ? t('desk.reschedule') : t('desk.schedule')}
                  </Button>
                )}
                {c.status !== 'in_progress' ? (
                  <Button variant="secondary" loading={act.isPending && act.variables?.action === 'start'} onClick={() => act.mutate({ action: 'start', ...people })}>
                    <Play />
                    {t('desk.start')}
                  </Button>
                ) : (
                  <Button variant="secondary" loading={act.isPending && act.variables?.action === 'edit'} onClick={() => act.mutate({ action: 'edit', ...people })}>
                    {t('common.save')}
                  </Button>
                )}
              </div>
              <div className="grid gap-2 border-t border-line pt-4">
                <Field label={t('tele.report')} error={errors.report} hint={t('desk.reportHint')}>{(fid) => <Textarea id={fid} rows={6} value={report} onChange={(e) => setReport(e.target.value)} maxLength={8000} />}</Field>
                <Button variant="primary" disabled={report.trim().length < 10} loading={act.isPending && act.variables?.action === 'complete'} onClick={() => act.mutate({ action: 'complete', report: report.trim(), ...people })}>
                  <Stethoscope />
                  {t('desk.complete')}
                </Button>
              </div>
              <Button
                variant="ghost"
                className="justify-center text-danger hover:bg-danger-soft hover:text-danger"
                onClick={async () => {
                  const reason = await confirm({ title: t('desk.cancelTitle'), body: t('desk.cancelBody'), confirmLabel: t('tele.cancelConfirm'), danger: true, reason: { label: t('tele.cancelReason'), minLength: 3 } });
                  if (typeof reason === 'string') act.mutate({ action: 'cancel', reason });
                }}
              >
                <XCircle />
                {t('desk.cancelTitle')}
              </Button>
            </section>
          )}
          {c.status === 'completed' && (
            <section className="card p-[var(--pad-card)]">
              <h2 className="mb-2 flex items-center gap-2 text-[15px] font-semibold">
                <Stethoscope className="size-4 text-accent-text" />
                {t('tele.report')}
              </h2>
              <p className="whitespace-pre-line text-sm leading-relaxed">{c.report}</p>
              <p className="mt-3 text-xs text-subtle">{t('tele.reportBy', { name: c.reportByName ?? '—', when: dateTime(c.reportAt) })}</p>
            </section>
          )}
          <ConsultFacts c={c} />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Screenings across the network

interface Monitor {
  totals: { total: number; pass: number; refer: number; incomplete: number; unreliable: number; trial: number };
  byLocation: { id: string; name: string; code: string; n: number; refer: number }[];
  items: ScreeningRow[];
}

export function ScreeningsMonitorPage() {
  const { id } = useParams();
  if (id) return <HqScreening id={id} />;
  return <Monitor />;
}

function Monitor() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const filters = { locationId: params.get('location') ?? '', outcome: params.get('outcome') ?? '', from: params.get('from') ?? '', to: params.get('to') ?? '' };
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const { data, isLoading } = useQuery({
    queryKey: ['screenings', 'hq', filters],
    queryFn: () => get<Monitor>(`/api/hq/screenings${qs({ locationId: filters.locationId, outcome: filters.outcome, from: filters.from, to: filters.to })}`),
    placeholderData: (p) => p,
  });
  const tt = data?.totals;
  const referRate = tt && tt.total ? Math.round((tt.refer / tt.total) * 100) : 0;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader eyebrow={t('nav.clinicalArea')} title={t('nav.screenings')} subtitle={t('monitor.subtitle')} />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <MiniStat label={t('monitor.total')} value={tt?.total} />
        <MiniStat label={t('audiotest.outcome.pass')} value={tt?.pass} tone="success" />
        <MiniStat label={t('audiotest.outcome.refer')} value={tt?.refer} sub={tt ? t('monitor.referRate', { pct: referRate }) : undefined} tone="warning" />
        <MiniStat label={t('monitor.toRepeat')} value={tt ? tt.incomplete + tt.unreliable : undefined} sub={tt?.trial ? t('monitor.trialCount', { count: tt.trial }) : undefined} />
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="card">
          <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
            <Select value={filters.outcome} onChange={(e) => set('outcome', e.target.value)} aria-label={t('monitor.outcome')} className="w-auto min-w-[160px]">
              <option value="">{t('monitor.allOutcomes')}</option>
              {(['pass', 'refer', 'incomplete', 'unreliable'] as const).map((o) => (
                <option key={o} value={o}>
                  {t(`audiotest.outcome.${o}`)}
                </option>
              ))}
            </Select>
            <Select value={filters.locationId} onChange={(e) => set('location', e.target.value)} aria-label={t('monitor.facility')} className="w-auto min-w-[180px]">
              <option value="">{t('monitor.allFacilities')}</option>
              {data?.byLocation.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
            <Input type="date" value={filters.from} onChange={(e) => set('from', e.target.value)} aria-label={t('monitor.from')} className="w-auto" />
            <Input type="date" value={filters.to} onChange={(e) => set('to', e.target.value)} aria-label={t('monitor.to')} className="w-auto" />
          </div>
          <div className="grid gap-0.5 p-2">
            {isLoading ? (
              [0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)
            ) : !data?.items.length ? (
              <p className="px-3 py-10 text-center text-sm text-muted">{t('monitor.empty')}</p>
            ) : (
              data.items.map((r) => <ScreeningLine key={r.id} r={r} to={`/hq/screenings/${r.id}`} showLocation />)
            )}
          </div>
        </section>
        <section className="card content-start self-start p-[var(--pad-card)]">
          <h2 className="mb-3 text-[15px] font-semibold">{t('monitor.byFacility')}</h2>
          {!data?.byLocation.length ? (
            <p className="text-sm text-muted">{t('monitor.empty')}</p>
          ) : (
            <ul className="grid gap-3">
              {data.byLocation.map((l) => (
                <li key={l.id}>
                  <button onClick={() => set('location', filters.locationId === l.id ? '' : l.id)} className={cn('grid w-full gap-1.5 rounded-lg p-1.5 text-left transition-colors hover:bg-surface-2', filters.locationId === l.id && 'bg-accent-soft')}>
                    <span className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="truncate font-medium">{l.name}</span>
                      <span className="shrink-0 tabular-nums text-muted">{l.n}</span>
                    </span>
                    <span className="flex h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <span className="bg-success" style={{ width: `${((l.n - l.refer) / Math.max(1, data.byLocation[0]!.n)) * 100}%` }} />
                      <span className="bg-warning" style={{ width: `${(l.refer / Math.max(1, data.byLocation[0]!.n)) * 100}%` }} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function MiniStat({ label, value, sub, tone }: { label: string; value?: number; sub?: string; tone?: 'success' | 'warning' }) {
  return (
    <div className="card p-4 sm:p-5">
      <p className="text-[13px] font-medium text-muted">{label}</p>
      <p className={cn('mt-2 text-[30px] font-semibold leading-none tracking-[-0.03em]', tone === 'success' && 'text-success', tone === 'warning' && 'text-[color-mix(in_oklch,var(--warning)_80%,var(--fg))]')}>{value === undefined ? '—' : <CountUp value={value} />}</p>
      {sub && <p className="mt-1.5 text-xs text-subtle">{sub}</p>}
    </div>
  );
}

function HqScreening({ id }: { id: string }) {
  const { t } = useTranslation();
  const { data: s, isLoading } = useQuery({ queryKey: ['screening', 'hq', id], queryFn: () => get<{ screening: Screening }>(`/api/hq/screenings/${id}`).then((r) => r.screening) });
  if (isLoading || !s) return <Skeleton className="h-[70vh] rounded-[var(--radius)]" />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Link to="/hq/screenings" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" />
        {t('nav.screenings')}
      </Link>
      <ScreeningResult s={s} actions={<Button variant="secondary" size="sm" onClick={() => window.print()}>{t('audiotest.print')}</Button>} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Clinical settings: protocol versions, approval, headphone profiles

interface ProtocolRow {
  id: string;
  version: number;
  active: boolean;
  config: ScreeningProtocol;
  notes: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  approvedByUser: string | null;
  createdByName: string | null;
  createdAt: string;
  screenings: number;
}

interface CalibrationRow {
  id: string;
  name: string;
  headphoneModel: string;
  deviceNote: string | null;
  volumeInstruction: string | null;
  referenceDbfs: Record<AudioFrequency, number>;
  maxLevel: number;
  validatedByName: string | null;
  validatedOn: string | null;
  validUntil: string | null;
  active: boolean;
  usable: boolean;
  ceilings: Record<AudioFrequency, number>;
  lockVersion: number;
}

interface ClinicalData {
  defaults: ScreeningProtocol;
  protocols: ProtocolRow[];
  calibrations: CalibrationRow[];
}

export function ClinicalSettingsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data, isLoading } = useQuery({ queryKey: ['clinical'], queryFn: () => get<ClinicalData>('/api/hq/clinical') });
  const [draft, setDraft] = useState<ScreeningProtocol | null>(null);
  const [cal, setCal] = useState<CalibrationRow | 'new' | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['clinical'] });
    void qc.invalidateQueries({ queryKey: ['audiotest-setup'] });
  };
  const activate = useMutation({ mutationFn: (pid: string) => post(`/api/hq/clinical/protocols/${pid}/activate`), onSuccess: () => { refresh(); toast.success(t('clinical.activated')); } });
  const approve = useMutation({ mutationFn: (v: { id: string; name: string }) => post(`/api/hq/clinical/protocols/${v.id}/approve`, { approvedByName: v.name, confirm: true }), onSuccess: () => { refresh(); toast.success(t('clinical.approved')); } });
  if (isLoading || !data) return <Skeleton className="h-[60vh] rounded-[var(--radius)]" />;
  const active = data.protocols.find((p) => p.active);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader eyebrow={t('nav.clinicalArea')} title={t('nav.clinicalSettings')} subtitle={t('clinical.subtitle')} />

      <section className={cn('flex flex-wrap items-start gap-4 rounded-[var(--radius)] border p-5', active?.approvedAt ? 'border-success/30 bg-success-soft' : 'border-warning/40 bg-warning-soft')}>
        {active?.approvedAt ? <ShieldCheck className="mt-0.5 size-6 shrink-0 text-success" /> : <FlaskConical className="mt-0.5 size-6 shrink-0 text-warning" />}
        <div className="grid min-w-0 flex-1 gap-1">
          <p className="text-[16px] font-semibold">{active ? (active.approvedAt ? t('clinical.inUseApproved', { n: active.version }) : t('clinical.inUseTrial', { n: active.version })) : t('clinical.noneActive')}</p>
          <p className="text-[13.5px] leading-relaxed text-muted">{active?.approvedAt ? t('clinical.approvedLine', { name: active.approvedByName, when: date(active.approvedAt) }) : t('clinical.trialExplain')}</p>
        </div>
        {active && !active.approvedAt && (
          <Button
            variant="primary"
            onClick={async () => {
              const name = await confirm({ title: t('clinical.approveTitle', { n: active.version }), body: t('clinical.approveBody'), confirmLabel: t('clinical.approve'), reason: { label: t('clinical.approverName'), minLength: 3 } });
              if (typeof name === 'string') approve.mutate({ id: active.id, name });
            }}
          >
            <ShieldCheck />
            {t('clinical.approve')}
          </Button>
        )}
      </section>

      <section className="card">
        <header className="flex flex-wrap items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
          <SlidersHorizontal className="size-4 text-accent-text" />
          <h2 className="text-[15px] font-semibold">{t('clinical.protocols')}</h2>
          <Button variant="secondary" size="sm" className="ml-auto" onClick={() => setDraft({ ...(active?.config ?? data.defaults) })}>
            <Plus />
            {t('clinical.newVersion')}
          </Button>
        </header>
        <ul className="divide-y divide-line">
          {data.protocols.map((p) => (
            <li key={p.id} className="grid gap-3 px-[var(--pad-card)] py-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
              <div className="grid gap-1.5">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  {t('audiotest.version', { n: p.version })}
                  {p.active && <Badge tone="accent">{t('clinical.inUse')}</Badge>}
                  {p.approvedAt ? <Badge tone="success">{t('clinical.approvedBadge')}</Badge> : <Badge tone="warning">{t('clinical.notApprovedBadge')}</Badge>}
                </p>
                <p className="text-[13px] text-muted">{protocolLine(p.config, t)}</p>
                <p className="text-xs text-subtle">
                  {p.createdByName ? t('clinical.versionMeta', { when: date(p.createdAt), name: p.createdByName, count: p.screenings }) : t('clinical.versionMetaAuto', { count: p.screenings })}
                  {p.approvedAt && ` · ${t('clinical.approvedLine', { name: p.approvedByName, when: date(p.approvedAt) })}`}
                </p>
                {p.notes && <p className="text-[13px] italic text-muted">“{p.notes}”</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="ghost" size="sm" onClick={() => setDraft({ ...p.config })}>
                  {t('clinical.copy')}
                </Button>
                {!p.active && (
                  <Button variant="secondary" size="sm" loading={activate.isPending && activate.variables === p.id} onClick={() => activate.mutate(p.id)}>
                    {t('clinical.use')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <header className="flex flex-wrap items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
          <Headphones className="size-4 text-accent-text" />
          <div className="grid">
            <h2 className="text-[15px] font-semibold">{t('clinical.calibrations')}</h2>
            <p className="text-[12.5px] text-muted">{t('clinical.calibrationsBody')}</p>
          </div>
          <Button variant="secondary" size="sm" className="ml-auto" onClick={() => setCal('new')}>
            <Plus />
            {t('clinical.newCalibration')}
          </Button>
        </header>
        {!data.calibrations.length ? (
          <EmptyState className="m-3 border-0" icon={<Headphones className="size-5" />} title={t('clinical.noCalibrations')} body={t('clinical.noCalibrationsBody')} />
        ) : (
          <ul className="divide-y divide-line">
            {data.calibrations.map((c) => (
              <li key={c.id}>
                <button onClick={() => setCal(c)} className="flex w-full flex-wrap items-center gap-3 px-[var(--pad-card)] py-3.5 text-left transition-colors hover:bg-surface-2">
                  <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', c.usable ? 'bg-success-soft text-success' : 'bg-surface-3 text-subtle')}>
                    <Headphones className="size-5" />
                  </span>
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate font-medium">{c.name}</span>
                    <span className="truncate text-xs text-muted">
                      {c.headphoneModel} · {t('clinical.maxLevel', { n: c.maxLevel })}
                      {c.validatedByName && ` · ${c.validatedByName}`}
                    </span>
                  </span>
                  <Badge tone={c.usable ? 'success' : 'neutral'}>{c.usable ? (c.validUntil ? t('clinical.validUntil', { date: date(c.validUntil) }) : t('clinical.valid')) : !c.active ? t('clinical.disabled') : t('clinical.expired')}</Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ProtocolEditor draft={draft} onClose={() => setDraft(null)} onSaved={refresh} />
      <CalibrationEditor row={cal} onClose={() => setCal(null)} onSaved={refresh} />
    </div>
  );
}

function protocolLine(p: ScreeningProtocol, t: TFunction): string {
  return [
    t(`clinical.method.${p.method}`),
    p.frequencies.map((f) => (f >= 1000 ? `${f / 1000}k` : String(f))).join(' · ') + ' Hz',
    p.method === 'threshold' ? t('clinical.levelsLine', { start: p.startLevel, min: p.minLevel, max: p.maxLevel, down: p.stepDown, up: p.stepUp }) : t('clinical.screenLine', { level: p.screeningLevel }),
    t('clinical.passLine', { n: p.passLimit }),
  ].join(' · ');
}

function NumField({ label, value, onChange, hint, step = 1, min, max }: { label: string; value: number; onChange: (v: number) => void; hint?: string; step?: number; min?: number; max?: number }) {
  return <Field label={label} hint={hint}>{(id) => <Input id={id} type="number" value={Number.isFinite(value) ? value : ''} step={step} min={min} max={max} onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))} />}</Field>;
}

function ProtocolEditor({ draft, onClose, onSaved }: { draft: ScreeningProtocol | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [p, setP] = useState<ScreeningProtocol>(DEFAULT_PROTOCOL);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key, setKey] = useState<ScreeningProtocol | null>(null);
  if (draft && draft !== key) {
    setKey(draft);
    setP(draft);
    setNotes('');
    setErrors({});
  }
  const save = useMutation({
    meta: { silent: true },
    mutationFn: () => post<{ version: number }>('/api/hq/clinical/protocols', { config: p, notes: notes.trim() || null }),
    onSuccess: (r) => {
      onSaved();
      toast.success(t('clinical.saved', { n: r.version }));
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else toast.error(e instanceof Error ? e.message : String(e));
    },
  });
  const set = <K extends keyof ScreeningProtocol>(k: K, v: ScreeningProtocol[K]) => setP((x) => ({ ...x, [k]: v }));
  const toggleFreq = (f: AudioFrequency) => set('frequencies', p.frequencies.includes(f) ? p.frequencies.filter((x) => x !== f) : [...p.frequencies, f]);
  return (
    <Dialog
      open={!!draft}
      onOpenChange={(o) => !o && onClose()}
      title={t('clinical.newVersion')}
      description={t('clinical.newVersionBody')}
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={save.isPending} disabled={!p.frequencies.length} onClick={() => save.mutate()}>{t('clinical.saveVersion')}</Button>
        </>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        {Object.keys(errors).length > 0 && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{t('clinical.invalid', { list: Object.keys(errors).map((k) => t(`clinical.issue.${k}`, { defaultValue: k })).join(', ') })}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('clinical.methodLabel')}>
            {(id) => (
              <Select id={id} value={p.method} onChange={(e) => set('method', e.target.value as ScreeningProtocol['method'])}>
                <option value="threshold">{t('clinical.method.threshold')}</option>
                <option value="screening">{t('clinical.method.screening')}</option>
              </Select>
            )}
          </Field>
          <div className="grid gap-1.5">
            <span className="text-[13px] font-medium">{t('clinical.frequencies')}</span>
            <div className="flex flex-wrap gap-2">
              {AUDIOTEST_FREQUENCIES.map((f) => (
                <button key={f} type="button" aria-pressed={p.frequencies.includes(f)} onClick={() => toggleFreq(f)} className={cn('rounded-full border px-3 py-1.5 text-[13px] font-medium tabular-nums', p.frequencies.includes(f) ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted')}>
                  {f} Hz
                </button>
              ))}
            </div>
            <span className="text-xs text-subtle">{t('clinical.orderHint', { list: p.frequencies.join(' → ') })}</span>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {p.method === 'threshold' ? (
            <>
              <NumField label={t('clinical.f.startLevel')} value={p.startLevel} onChange={(v) => set('startLevel', v)} step={5} />
              <NumField label={t('clinical.f.minLevel')} value={p.minLevel} onChange={(v) => set('minLevel', v)} step={5} />
              <NumField label={t('clinical.f.maxLevel')} value={p.maxLevel} onChange={(v) => set('maxLevel', v)} step={5} hint={t('clinical.f.maxHint')} />
              <NumField label={t('clinical.f.stepDown')} value={p.stepDown} onChange={(v) => set('stepDown', v)} />
              <NumField label={t('clinical.f.stepUp')} value={p.stepUp} onChange={(v) => set('stepUp', v)} />
            </>
          ) : (
            <NumField label={t('clinical.f.screeningLevel')} value={p.screeningLevel} onChange={(v) => set('screeningLevel', v)} step={5} />
          )}
          <NumField label={t('clinical.f.passLimit')} value={p.passLimit} onChange={(v) => set('passLimit', v)} step={5} />
          <NumField label={t('clinical.f.maxTrials')} value={p.maxTrialsPerPoint} onChange={(v) => set('maxTrialsPerPoint', v)} />
          <NumField label={t('clinical.f.catchRate')} value={Math.round(p.catchRate * 100)} onChange={(v) => set('catchRate', v / 100)} hint="%" />
          <NumField label={t('clinical.f.maxFalse')} value={p.maxFalseResponses} onChange={(v) => set('maxFalseResponses', v)} />
          <NumField label={t('clinical.f.toneMs')} value={p.toneMs} onChange={(v) => set('toneMs', v)} step={100} hint="ms" />
          <NumField label={t('clinical.f.responseMs')} value={p.responseWindowMs} onChange={(v) => set('responseWindowMs', v)} step={100} hint="ms" />
          <NumField label={t('clinical.f.gapMin')} value={p.gapMinMs} onChange={(v) => set('gapMinMs', v)} step={100} hint="ms" />
          <NumField label={t('clinical.f.gapMax')} value={p.gapMaxMs} onChange={(v) => set('gapMaxMs', v)} step={100} hint="ms" />
          {p.method === 'threshold' && <NumField label={t('clinical.f.retestTolerance')} value={p.retestTolerance} onChange={(v) => set('retestTolerance', v)} step={5} />}
        </div>
        <div className="flex flex-wrap gap-6">
          <label className="flex items-center gap-3 text-sm">
            <Switch checked={p.pulsed} onCheckedChange={(v) => set('pulsed', v)} />
            {t('clinical.f.pulsed')}
          </label>
          {p.method === 'threshold' && (
            <label className="flex items-center gap-3 text-sm">
              <Switch checked={p.retest} onCheckedChange={(v) => set('retest', v)} />
              {t('clinical.f.retest')}
            </label>
          )}
        </div>
        <Field label={t('clinical.notes')} hint={t('clinical.notesHint')}>{(id) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

function CalibrationEditor({ row, onClose, onSaved }: { row: CalibrationRow | 'new' | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const empty = { name: '', headphoneModel: '', deviceNote: '', volumeInstruction: '', ref: { 500: '', 1000: '', 2000: '', 4000: '' } as Record<AudioFrequency, string>, maxLevel: '80', validatedByName: '', validatedOn: '', validUntil: '', active: true };
  const [f, setF] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key, setKey] = useState<CalibrationRow | 'new' | null>(null);
  if (row && row !== key) {
    setKey(row);
    setErrors({});
    setF(
      row === 'new'
        ? empty
        : {
            name: row.name,
            headphoneModel: row.headphoneModel,
            deviceNote: row.deviceNote ?? '',
            volumeInstruction: row.volumeInstruction ?? '',
            ref: Object.fromEntries(AUDIOTEST_FREQUENCIES.map((x) => [x, String(row.referenceDbfs[x])])) as Record<AudioFrequency, string>,
            maxLevel: String(row.maxLevel),
            validatedByName: row.validatedByName ?? '',
            validatedOn: row.validatedOn ?? '',
            validUntil: row.validUntil ?? '',
            active: row.active,
          },
    );
  }
  const body = () => ({
    name: f.name.trim(),
    headphoneModel: f.headphoneModel.trim(),
    deviceNote: f.deviceNote.trim() || null,
    volumeInstruction: f.volumeInstruction.trim() || null,
    referenceDbfs: Object.fromEntries(AUDIOTEST_FREQUENCIES.map((x) => [String(x), Number(f.ref[x])])),
    maxLevel: Number(f.maxLevel),
    validatedByName: f.validatedByName.trim() || null,
    validatedOn: f.validatedOn || null,
    validUntil: f.validUntil || null,
    active: f.active,
  });
  const save = useMutation({
    meta: { silent: true },
    mutationFn: () => (row === 'new' ? post('/api/hq/clinical/calibrations', body()) : patch(`/api/hq/clinical/calibrations/${(row as CalibrationRow).id}`, { ...body(), lockVersion: (row as CalibrationRow).lockVersion })),
    onSuccess: () => {
      onSaved();
      toast.success(t('clinical.calibrationSaved'));
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else toast.error(e instanceof ApiError && e.status === 409 ? t('errors.conflict') : e instanceof Error ? e.message : String(e));
    },
  });
  const valid = f.name.trim().length >= 2 && f.headphoneModel.trim().length >= 2 && AUDIOTEST_FREQUENCIES.every((x) => f.ref[x] !== '' && Number(f.ref[x]) <= 0 && Number(f.ref[x]) >= -140) && Number(f.maxLevel) >= 20 && Number(f.maxLevel) <= 90;
  const set = (k: keyof typeof empty) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  return (
    <Dialog
      open={!!row}
      onOpenChange={(o) => !o && onClose()}
      title={row === 'new' ? t('clinical.newCalibration') : t('clinical.editCalibration')}
      description={t('clinical.calibrationHelp')}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>{t('common.save')}</Button>
        </>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('clinical.c.name')} required error={errors.name}>{(id) => <Input id={id} value={f.name} onChange={set('name')} placeholder={t('clinical.c.namePh')} />}</Field>
          <Field label={t('clinical.c.model')} required error={errors.headphoneModel}>{(id) => <Input id={id} value={f.headphoneModel} onChange={set('headphoneModel')} />}</Field>
          <Field label={t('clinical.c.device')}>{(id) => <Input id={id} value={f.deviceNote} onChange={set('deviceNote')} placeholder={t('clinical.c.devicePh')} />}</Field>
          <Field label={t('clinical.c.volume')}>{(id) => <Input id={id} value={f.volumeInstruction} onChange={set('volumeInstruction')} placeholder={t('clinical.c.volumePh')} />}</Field>
        </div>
        <div className="grid gap-2">
          <p className="text-[13px] font-medium">{t('clinical.c.reference')}</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {AUDIOTEST_FREQUENCIES.map((x) => (
              <Field key={x} label={`${x} Hz`} error={errors[`referenceDbfs.${x}`]}>
                {(id) => <Input id={id} type="number" step={0.5} max={0} value={f.ref[x]} onChange={(e) => setF((p) => ({ ...p, ref: { ...p.ref, [x]: e.target.value } }))} placeholder="-100" />}
              </Field>
            ))}
          </div>
          <p className="text-xs text-subtle">{t('clinical.c.referenceHint')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label={t('clinical.c.maxLevel')} error={errors.maxLevel}>{(id) => <Input id={id} type="number" min={20} max={90} step={5} value={f.maxLevel} onChange={set('maxLevel')} />}</Field>
          <Field label={t('clinical.c.validatedBy')}>{(id) => <Input id={id} value={f.validatedByName} onChange={set('validatedByName')} />}</Field>
          <Field label={t('clinical.c.validatedOn')}>{(id) => <Input id={id} type="date" value={f.validatedOn} onChange={set('validatedOn')} />}</Field>
          <Field label={t('clinical.c.validUntil')} error={errors.validUntil}>{(id) => <Input id={id} type="date" value={f.validUntil} onChange={set('validUntil')} />}</Field>
        </div>
        <label className="flex items-center gap-3 text-sm">
          <Switch checked={f.active} onCheckedChange={(v) => setF((x) => ({ ...x, active: v }))} />
          {t('clinical.c.active')}
        </label>
      </div>
    </Dialog>
  );
}

export function ClinicalHomeCard({ care }: { care: { teleWaiting: number; teleScheduled: number; teleInProgress: number; screeningsMonth: number; referMonth: number } }): ReactNode {
  const { t } = useTranslation();
  return (
    <section className="card">
      <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
        <Ear className="size-4 text-accent-text" />
        <h2 className="text-[15px] font-semibold">{t('nav.clinicalArea')}</h2>
      </header>
      <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-4">
        <HomeCell to="/hq/tele?status=requested" label={t('desk.stat.waiting')} value={care.teleWaiting} accent={care.teleWaiting > 0} />
        <HomeCell to="/hq/tele?status=scheduled" label={t('tele.status.scheduled')} value={care.teleScheduled} />
        <HomeCell to="/hq/screenings" label={t('monitor.thisMonth')} value={care.screeningsMonth} />
        <HomeCell to="/hq/screenings?outcome=refer" label={t('audiotest.outcome.refer')} value={care.referMonth} />
      </div>
    </section>
  );
}

/** Head-office home: the contracts office's queue at a glance. */
export function ContractsHomeCard({ contracts }: { contracts: { toReview: number; docsRequired: number; inProgress: number; readyToShip: number; delayed?: number } }): ReactNode {
  const { t } = useTranslation();
  return (
    <section className="card">
      <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
        <FilePenLine className="size-4 text-accent-text" />
        <h2 className="text-[15px] font-semibold">{t('nav.contractsArea')}</h2>
      </header>
      <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-5">
        <HomeCell to="/hq/reservations" label={t('contracts.stat.toReview')} value={contracts.toReview} accent={contracts.toReview > 0} />
        <HomeCell to="/hq/reservations?status=docs_required" label={t('contracts.stat.docs')} value={contracts.docsRequired} />
        <HomeCell to="/hq/deliveries?view=transit" label={t('contracts.tab.progress')} value={contracts.inProgress} />
        <HomeCell to="/hq/reservations?status=progress" label={t('res.status.ready_to_ship')} value={contracts.readyToShip} />
        <HomeCell to="/hq/deliveries?view=delayed" label={t('delivery.kpi.delayed')} value={contracts.delayed ?? 0} danger={!!contracts.delayed} className="col-span-2 sm:col-span-1" />
      </div>
    </section>
  );
}

function HomeCell({ to, label, value, accent, danger, className }: { to: string; label: string; value: number; accent?: boolean; danger?: boolean; className?: string }) {
  return (
    <Link to={to} className={cn('grid gap-1 bg-surface px-[var(--pad-card)] py-4 transition-colors hover:bg-surface-2', className)}>
      <span className="text-[12.5px] text-muted">{label}</span>
      <span className={cn('text-[26px] font-semibold leading-none tracking-tight', accent && 'text-[color-mix(in_oklch,var(--warning)_85%,var(--fg))]', danger && 'text-danger')}>{value}</span>
    </Link>
  );
}
