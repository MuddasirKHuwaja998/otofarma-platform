import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Download,
  FileSignature,
  PenLine,
  Sparkles,
  Upload,
  ArrowLeft,
  ArrowRight,
  Ban,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Copy,
  Ear,
  FilePenLine,
  FileText,
  FileUp,
  Headphones,
  ImagePlus,
  Info,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  Trash2,
  Truck,
  UserRound,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { m as motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useBottomBar } from '../../lib/bottomBar';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { grossCents, MULTI_PAGE_DOCS, ODIENS_OFFER, PAYMENT_METHODS, SIGNATURE_TEXTS, type ContractSignature, type ReservationDoc } from '@oto/shared';
import { EAR_COLOR } from '@/components/care/Audiogram';
import { prepareFile, uploadDocument, type PreparedFile } from '@/components/care/capture';
import { fullName, PatientDialog, PatientInitials } from '@/components/care/patients';
import {
  ContractPatientCard,
  DeliveryFacts,
  DOC_ORDER,
  DocReviewBadge,
  DocThumb,
  DocViewer,
  DocumentGrid,
  EmptyReservations,
  EventTimeline,
  LinesList,
  LineThumb,
  PaymentBadge,
  PaymentSummary,
  ContractSummary,
  receiptUrl,
  ReservationLineItem,
  ReservationStatusBadge,
  SideTag,
  StatusTracker,
  Totals,
  type Check as ResCheck,
  type Reservation,
  type ReservationDocument,
  type ReservationRow,
  type Side,
  useStartReservation,
} from '@/components/care/reservations';
import { OutcomeBadge } from '@/components/care/result';
import type { Patient, PatientBrief } from '@/components/care/types';
import { useVatText, VatTag } from '@/components/supplies/products';
import { QtyStepper } from '@/components/supplies/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SignaturePad, type Strokes } from '@/components/care/identity';
import { Field, Input, MoneyInput, Select, Textarea } from '@/components/ui/input';
import { Checkbox, Skeleton } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { ApiError, del, get, patch, post } from '@/lib/api';
import { date, dateTime, money } from '@/lib/format';
import { centsToInput, cn, euroInputToCents } from '@/lib/utils';
import { EditPatient } from './CarePages';

// ---------------------------------------------------------------------------
// Data

export interface CatalogueProduct {
  id: string;
  code: string;
  name: string;
  kind: 'product' | 'supply';
  category: string;
  unit: string;
  description: string | null;
  salePriceCents: number | null;
  vatIncluded: boolean | null;
  vatRate: number | null;
  line: string | null;
  formFactor: string | null;
  brand: string | null;
  model: string | null;
  technologyLevel: string | null;
  availability: 'available' | 'on_order' | 'unavailable';
  imageUrl: string | null;
}

/** A hearing aid worn on one ear (not a kit, not an add-on like Sistema 3S). */
const isEarDevice = (i: CatalogueProduct) => i.category === 'hearing_aids' && i.unit !== 'kit' && (!!i.formFactor || !!i.brand);
const isKit = (i: CatalogueProduct) => i.category === 'hearing_aids' && i.unit === 'kit';
const gross = (i: CatalogueProduct) => (i.salePriceCents === null ? null : grossCents(i.salePriceCents, i.vatIncluded, i.vatRate));

function useReservation(id: string | undefined) {
  return useQuery({ queryKey: ['reservation', id], queryFn: () => get<{ reservation: Reservation }>(`/api/centre/reservations/${id}`).then((r) => r.reservation), enabled: !!id });
}

function useCatalogue() {
  return useQuery({ queryKey: ['centre-catalogue', 'product'], queryFn: () => get<{ items: CatalogueProduct[] }>('/api/centre/catalogue?kind=product').then((r) => r.items), staleTime: 60_000 });
}

// ---------------------------------------------------------------------------
// List

const VIEWS = ['action', 'review', 'progress', 'done', 'all'] as const;
type View = (typeof VIEWS)[number];

export function ReservationsPage() {
  const { id } = useParams();
  if (id) return <ReservationScreen id={id} />;
  return <ReservationList />;
}

function ReservationList() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const view = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'all';
  const [picking, setPicking] = useState(params.get('new') === '1');
  const start = useStartReservation();
  const { data, isLoading } = useQuery({
    queryKey: ['reservations', 'centre', view],
    queryFn: () => get<{ items: ReservationRow[]; counts: Record<View, number> }>(`/api/centre/reservations?view=${view}`),
    placeholderData: (p) => p,
  });
  const counts = data?.counts;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <section className="card relative overflow-hidden p-6 sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-20 size-72 rounded-full bg-[radial-gradient(closest-side,oklch(0.5_0.13_255/0.22),transparent)]" />
        <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="flex items-start gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[oklch(0.5_0.13_255)] text-white shadow-md">
              <FilePenLine className="size-7" strokeWidth={1.9} />
            </span>
            <div className="grid gap-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[oklch(0.5_0.12_255)] dark:text-[oklch(0.8_0.08_255)]">{t('facility.module.reservations.title')}</p>
              <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em]">{t('res.homeTitle')}</h1>
              <p className="max-w-xl text-sm text-muted">{t('res.homeBody')}</p>
            </div>
          </div>
          <Button variant="primary" size="lg" onClick={() => setPicking(true)} className="w-full lg:w-auto" loading={start.isPending}>
            <Plus />
            {t('res.new')}
          </Button>
        </div>
        <ol className="relative mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {(
            [
              ['patient', UserRound],
              ['products', Headphones],
              ['payment', Wallet],
              ['contract', PenLine],
              ['documents', Camera],
              ['send', Send],
            ] as [string, LucideIcon][]
          ).map(([k, Icon], i) => (
            <li key={k} className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface text-accent-text shadow-sm">
                <Icon className="size-4" />
              </span>
              <span className="grid leading-tight">
                <span className="text-[11px] font-semibold tabular-nums text-subtle">{String(i + 1).padStart(2, '0')}</span>
                <span className="text-[13px] font-medium">{t(`res.flow.${k}`)}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <div className="scroll-thin -mx-1 flex gap-1.5 overflow-x-auto px-1" role="tablist" aria-label={t('res.filter')}>
        {VIEWS.map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            onClick={() => setParams(v === 'all' ? {} : { view: v }, { replace: true })}
            className={cn(
              'flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors',
              view === v ? 'border-accent bg-accent-soft text-accent-text' : 'border-line bg-surface text-muted hover:bg-surface-2 hover:text-fg',
            )}
          >
            {t(`res.view.${v}`)}
            {counts && counts[v] > 0 && <span className={cn('rounded-full px-1.5 text-[11px] font-bold tabular-nums', v === 'action' ? 'bg-warning text-white' : 'bg-surface-3 text-muted')}>{counts[v]}</span>}
          </button>
        ))}
      </div>

      <section className="card overflow-hidden">
        {isLoading ? (
          <div className="grid gap-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
        ) : !data?.items.length ? (
          <EmptyReservations
            title={view === 'all' ? t('res.noneYet') : t('res.noneInView')}
            body={view === 'all' ? t('res.noneBody') : undefined}
            action={
              view === 'all' && (
                <Button variant="secondary" onClick={() => setPicking(true)}>
                  <Plus />
                  {t('res.new')}
                </Button>
              )
            }
          />
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((r) => (
              <li key={r.id}>
                <ReservationLineItem r={r} to={`/centre/reservations/${r.id}`} />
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
        title={t('res.pickPatient')}
        description={t('res.pickPatientBody')}
        onPick={(p: PatientBrief) => {
          setPicking(false);
          start.mutate({ patientId: p.id });
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// One reservation: the wizard while it can be changed, the tracking page afterwards

function ReservationScreen({ id }: { id: string }) {
  const { data: r, isLoading, error } = useReservation(id);
  const { t } = useTranslation();
  if (error) return <EmptyReservations title={t('res.notFound')} action={<Button variant="secondary" asChild><Link to="/centre/reservations">{t('res.backToList')}</Link></Button>} />;
  if (isLoading || !r) return <Skeleton className="h-[70vh] rounded-[var(--radius)]" />;
  return r.can.edit ? <Wizard r={r} /> : <ReservationDetail r={r} />;
}

function BackLink() {
  const { t } = useTranslation();
  return (
    <Link to="/centre/reservations" className="inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg print:hidden">
      <ArrowLeft className="size-4" />
      {t('centre.nav.reservations')}
    </Link>
  );
}

function Header({ r, actions }: { r: Reservation; actions?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <section className="card flex flex-wrap items-center gap-4 p-5 sm:p-6">
      {r.patient && <PatientInitials p={r.patient} size={52} />}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1 gap-1">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[oklch(0.5_0.12_255)] dark:text-[oklch(0.8_0.08_255)]">{r.number ? t('res.contractN', { number: r.number }) : t('res.draftTitle')}</p>
        <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em] sm:text-[24px]">{r.patient ? fullName(r.patient) : '—'}</h1>
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted">
          <ReservationStatusBadge status={r.status} />
          {r.patient && <span>{r.patient.code}</span>}
          <span className="text-subtle">·</span>
          <span>{r.submittedAt ? t('res.sentOn', { when: dateTime(r.submittedAt) }) : t('res.startedOn', { when: dateTime(r.createdAt) })}</span>
        </p>
      </div>
      {actions && <div className="flex w-full flex-wrap gap-2 sm:w-auto">{actions}</div>}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Wizard

const STEPS = ['patient', 'products', 'payment', 'contract', 'documents', 'summary'] as const;
/** The page scrolls inside <main>, not the window. */
const scrollTop = () => document.getElementById('main')?.scrollTo({ top: 0, behavior: 'smooth' });
type Step = (typeof STEPS)[number];

function stepOf(c: ResCheck): Step {
  if (c.code === 'patient' || c.code === 'patient_invalid') return 'patient';
  if (c.code === 'lines_none') return 'products';
  if (c.code === 'payment' || c.code === 'payment_invalid') return 'payment';
  if (c.code === 'contract') return 'contract';
  return 'documents';
}

function firstStep(r: Reservation): Step {
  if (r.status === 'docs_required') return 'documents';
  if (!r.lines.length) return r.checks.some((c) => stepOf(c) === 'patient') ? 'patient' : 'products';
  for (const s of STEPS) if (r.checks.some((c) => stepOf(c) === s)) return s;
  return 'summary';
}

/** Saves a change and keeps the cached reservation (and its lock) current. */
function useSave(r: Reservation) {
  const qc = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    meta: { silent: true },
    mutationFn: (body: Record<string, unknown>) => patch<{ reservation: Reservation }>(`/api/centre/reservations/${r.id}`, { lockVersion: qc.getQueryData<Reservation>(['reservation', r.id])?.lockVersion ?? r.lockVersion, ...body }),
    onSuccess: (x) => qc.setQueryData(['reservation', r.id], x.reservation),
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        toast.error(t('errors.conflict'));
        void qc.invalidateQueries({ queryKey: ['reservation', r.id] });
      } else toast.error(e instanceof Error ? e.message : String(e));
    },
  });
}

function Wizard({ r }: { r: Reservation }) {
  const bar = useRef<HTMLDivElement>(null);
  useBottomBar(bar); // Oto's robot sits above Indietro / Avanti, not on top of them
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const confirm = useConfirm();
  // Where to start is decided once: the page must not jump to another step as details are filled in.
  const [initial] = useState(() => firstStep(r));
  const step = (STEPS as readonly string[]).includes(params.get('step') ?? '') ? (params.get('step') as Step) : initial;
  const go = (s: Step) => {
    setParams({ step: s }, { replace: true });
    scrollTop();
  };
  const idx = STEPS.indexOf(step);
  const issuesBy = (s: Step) => r.checks.filter((c) => stepOf(c) === s).length;
  const remove = useMutation({
    mutationFn: () => del(`/api/centre/reservations/${r.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['reservations'] });
      toast.success(t('res.draftDeleted'));
      navigate('/centre/reservations');
    },
  });
  const cancel = useMutation({
    mutationFn: (reason: string) => post<{ reservation: Reservation }>(`/api/centre/reservations/${r.id}/cancel`, { reason }),
    onSuccess: (x) => {
      qc.setQueryData(['reservation', r.id], x.reservation);
      void qc.invalidateQueries({ queryKey: ['reservations'] });
    },
  });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <BackLink />
      <Header
        r={r}
        actions={
          r.can.deleteDraft ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                if (await confirm({ title: t('res.deleteDraftQ'), body: t('res.deleteDraftBody'), confirmLabel: t('res.deleteDraft'), danger: true })) remove.mutate();
              }}
            >
              <Trash2 />
              {t('res.deleteDraft')}
            </Button>
          ) : r.can.cancel ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={async () => {
                const reason = await confirm({ title: t('res.cancelQ'), body: t('res.cancelBody'), confirmLabel: t('res.cancel'), danger: true, reason: { label: t('res.cancelReason'), minLength: 3 } });
                if (typeof reason === 'string') cancel.mutate(reason);
              }}
            >
              <Ban />
              {t('res.cancel')}
            </Button>
          ) : null
        }
      />

      {r.status === 'docs_required' && r.requestMessage && (
        <div className="flex items-start gap-3 rounded-2xl border border-warning/50 bg-warning-soft px-4 py-3.5 text-[oklch(0.38_0.09_70)] dark:text-warning">
          <AlertTriangle className="mt-0.5 size-5 shrink-0" />
          <div className="grid gap-0.5">
            <p className="text-sm font-semibold">{t('res.requestTitle')}</p>
            <p className="whitespace-pre-line text-[13.5px]">{r.requestMessage}</p>
          </div>
        </div>
      )}

      {/* Steps */}
      <nav aria-label={t('res.stepsLabel')} className="card p-2">
        <ol className="grid grid-cols-6 gap-1">
          {STEPS.map((s, i) => {
            const issues = issuesBy(s);
            const done = s !== 'summary' && issues === 0 && (s !== 'products' || r.lines.length > 0);
            return (
              <li key={s}>
                <button
                  type="button"
                  onClick={() => go(s)}
                  aria-current={step === s ? 'step' : undefined}
                  aria-label={t(`res.step.${s}`)}
                  className={cn('flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 text-center transition-colors sm:flex-row sm:gap-2.5 sm:px-3 sm:text-left', step === s ? 'bg-accent-soft text-accent-text' : 'text-muted hover:bg-surface-2 hover:text-fg')}
                >
                  <span
                    className={cn(
                      'grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-bold tabular-nums',
                      step === s ? 'bg-accent text-accent-fg' : done ? 'bg-success-soft text-success' : 'bg-surface-3 text-subtle',
                    )}
                  >
                    {done && step !== s ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
                  </span>
                  <span className="hidden min-w-0 grid-cols-[minmax(0,1fr)] leading-tight sm:grid">
                    <span className="truncate text-[11.5px] font-semibold sm:text-[13px]">{t(`res.step.${s}`)}</span>
                    {issues > 0 && s !== 'summary' && <span className="hidden text-[11px] font-medium text-[color-mix(in_oklch,var(--warning)_80%,var(--fg))] sm:block">{t('res.toComplete', { count: issues })}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        {/* Phones: six whole names do not fit; the circles above, and here where you are and what is left. */}
        <p className="flex items-baseline justify-between gap-2 px-2 pb-1 pt-1.5 text-[13px] sm:hidden">
          <span className="font-semibold">
            {t('res.stepOf', { n: STEPS.indexOf(step) + 1, total: STEPS.length })} · {t(`res.step.${step}`)}
          </span>
          {step !== 'summary' && issuesBy(step) > 0 && <span className="text-[12px] font-medium text-[color-mix(in_oklch,var(--warning)_80%,var(--fg))]">{t('res.toComplete', { count: issuesBy(step) })}</span>}
        </p>
      </nav>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <motion.div key={step} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          {step === 'patient' && <PatientStep r={r} />}
          {step === 'products' && <ProductsStep r={r} />}
          {step === 'payment' && <PaymentStep r={r} onNext={() => go('contract')} />}
          {step === 'contract' && <ContractStep r={r} go={go} />}
          {step === 'documents' && <DocumentsStep r={r} />}
          {step === 'summary' && <SummaryStep r={r} go={go} />}
        </motion.div>
        <aside className="hidden min-w-0 content-start gap-4 lg:grid">
          <div className="card sticky top-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 p-[var(--pad-card)]">
            <h2 className="text-[15px] font-semibold">{t('res.summary')}</h2>
            {r.lines.length ? (
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
                {r.lines.map((l) => (
                  <li key={l.id} className="flex items-center gap-2.5">
                    <LineThumb src={l.imageUrl} size={34} />
                    <span className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1">
                      <span className="truncate text-[13px] font-medium">{l.name}</span>
                      <span className="text-[11.5px] text-muted">{l.kind === 'hearing_aid' ? t(`res.side.${l.side}`) : t('res.qty', { count: l.quantity })}</span>
                    </span>
                    <span className="text-[13px] tabular-nums">{money(l.unitCents * l.quantity)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">{t('res.noLines')}</p>
            )}
            <Totals r={r} compact />
            <ChecksList r={r} go={go} compact />
          </div>
        </aside>
      </div>

      {/* Bottom bar: stays in view while the step scrolls */}
      <div ref={bar} className="sticky bottom-0 z-20 -mx-4 -mb-6 border-t border-line bg-surface/95 backdrop-blur print:hidden sm:-mx-6 lg:-mx-8 lg:-mb-8">
        <div className="flex items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <Button variant="ghost" onClick={() => go(STEPS[Math.max(0, idx - 1)]!)} disabled={idx === 0}>
            <ArrowLeft />
            <span className="hidden sm:inline">{t('common.back')}</span>
          </Button>
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1 text-center leading-tight lg:hidden">
            <span className="text-[11px] text-subtle">{t('res.totalVat')}</span>
            <span className="font-semibold tabular-nums">{money(r.totalCents)}</span>
          </div>
          <p className="hidden flex-1 text-center text-[12.5px] text-subtle lg:block">{t('res.autosaved')}</p>
          {step !== 'summary' && step !== 'payment' && (
            <Button variant="primary" onClick={() => go(STEPS[idx + 1]!)}>
              {t('common.next')}
              <ArrowRight />
            </Button>
          )}
          {step === 'payment' && (
            <Button variant="primary" type="submit" form="payment-form">
              {t('common.next')}
              <ArrowRight />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function StepCard({ icon: Icon, title, body, children, actions }: { icon: LucideIcon; title: string; body?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      <header className="flex flex-wrap items-start gap-3 border-b border-line px-[var(--pad-card)] py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
          <Icon className="size-[18px]" />
        </span>
        {/* A minimum width for the text, so on a phone the buttons move to their own line instead of squeezing it. */}
        <div className="grid min-w-[13rem] grid-cols-[minmax(0,1fr)] flex-1 basis-[13rem] gap-0.5">
          <h2 className="text-[16px] font-semibold">{title}</h2>
          {body && <p className="text-[13px] text-muted">{body}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:pl-12">{actions}</div>}
      </header>
      <div className="p-[var(--pad-card)]">{children}</div>
    </section>
  );
}

function ChecksList({ r, go, compact }: { r: Reservation; go: (s: Step) => void; compact?: boolean }) {
  const { t } = useTranslation();
  if (!r.checks.length)
    return (
      <p className="flex items-center gap-2 rounded-xl bg-success-soft px-3 py-2.5 text-[13px] font-medium text-success">
        <CheckCircle2 className="size-4" />
        {t('res.readyToSend')}
      </p>
    );
  const label = (c: ResCheck) =>
    c.code === 'patient'
      ? t('res.check.patient', { field: t(`res.field.${c.field}`) })
      : c.code === 'patient_invalid'
        ? t('res.check.patientInvalid', { field: t(`res.field.${c.field}`) })
        : c.code === 'doc'
          ? t('res.check.doc', { doc: t(`res.docKind.${c.field}`) })
          : c.code === 'doc_rejected'
            ? t('res.check.docRejected', { doc: t(`res.docKind.${c.field}`) })
            : c.code === 'payment'
              ? t(`res.check.payment.${c.field}`)
              : c.code === 'contract'
                ? t(`res.check.contract.${c.field}`)
                : t(`res.check.${c.code}`);
  const shown = compact ? r.checks.slice(0, 5) : r.checks;
  return (
    <div className="grid gap-2">
      {!compact && <p className="text-sm font-semibold">{t('res.stillMissing', { count: r.checks.length })}</p>}
      {compact && <p className="text-[12px] font-semibold uppercase tracking-wide text-subtle">{t('res.stillMissing', { count: r.checks.length })}</p>}
      <ul className="grid gap-1">
        {shown.map((c, i) => (
          <li key={i}>
            <button type="button" onClick={() => go(stepOf(c))} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-surface-2">
              <CircleAlert className={cn('size-4 shrink-0', c.code === 'doc_rejected' ? 'text-danger' : 'text-warning')} />
              <span className="min-w-0 flex-1">{label(c)}</span>
              <ChevronRight className="size-3.5 shrink-0 text-subtle" />
            </button>
          </li>
        ))}
      </ul>
      {compact && r.checks.length > shown.length && <p className="px-2 text-xs text-subtle">{t('res.andMore', { count: r.checks.length - shown.length })}</p>}
    </div>
  );
}

// ---- Step 1: the patient's details for the contract

const CONTRACT_FIELDS = ['firstName', 'lastName', 'birthDate', 'birthPlace', 'taxCode', 'addressLine', 'streetNumber', 'town', 'province', 'postcode', 'phone', 'email'] as const;

function PatientStep({ r }: { r: Reservation }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [edit, setEdit] = useState(false);
  const { data } = useQuery({ queryKey: ['patient', r.patient?.id], queryFn: () => get<{ patient: Patient }>(`/api/centre/patients/${r.patient!.id}`), enabled: !!r.patient });
  const p = r.patient;
  if (!p) return null;
  const missing = new Set(r.checks.filter((c) => c.code === 'patient' || c.code === 'patient_invalid').map((c) => c.field));
  const value = (f: (typeof CONTRACT_FIELDS)[number]) => {
    const v = p[f];
    if (f === 'birthDate' && v) return date(String(v));
    return v ? String(v) : null;
  };
  return (
    <>
      <StepCard
        icon={UserRound}
        title={t('res.patientTitle')}
        body={t('res.patientBody')}
        actions={
          <Button variant={missing.size ? 'primary' : 'secondary'} size="sm" onClick={() => setEdit(true)} disabled={!data}>
            <Pencil />
            {missing.size ? t('res.completeDetails') : t('common.edit')}
          </Button>
        }
      >
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {CONTRACT_FIELDS.map((f) => (
            <div key={f} className={cn('grid gap-0.5 rounded-xl px-3 py-2', missing.has(f) ? 'bg-warning-soft ring-1 ring-warning/40' : 'bg-surface-2/60')}>
              <dt className="flex items-center gap-1.5 text-[11.5px] font-medium text-muted">
                {t(`res.field.${f}`)}
                {f === 'email' && <span className="text-subtle">· {t('common.optional')}</span>}
              </dt>
              <dd className={cn('min-w-0 break-words text-sm', f === 'taxCode' && 'font-mono', !value(f) && 'text-subtle')}>
                {value(f) ?? (missing.has(f) ? <span className="font-medium text-[color-mix(in_oklch,var(--warning)_80%,var(--fg))]">{t('res.toFill')}</span> : '—')}
                {value(f) && missing.has(f) && <span className="ml-1.5 text-xs font-medium text-danger">{t('res.checkThis')}</span>}
              </dd>
            </div>
          ))}
        </dl>
        {missing.size === 0 && (
          <p className="mt-4 flex items-center gap-2 text-[13px] font-medium text-success">
            <CheckCircle2 className="size-4" />
            {t('res.patientComplete')}
          </p>
        )}
      </StepCard>
      {r.screening && (
        <Link to={`/centre/audiotest/${r.screening.id}`} className="card group flex items-center gap-3 p-4 transition-colors hover:bg-surface-2">
          <span className="grid size-10 place-items-center rounded-xl bg-[oklch(0.55_0.1_205)] text-white">
            <Ear className="size-5" />
          </span>
          <span className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1">
            <span className="text-sm font-medium">{t('res.linkedScreening', { number: r.screening.number })}</span>
            <span className="text-xs text-muted">{dateTime(r.screening.completedAt)}</span>
          </span>
          <OutcomeBadge outcome={r.screening.outcome as never} />
          <ChevronRight className="size-4 text-subtle" />
        </Link>
      )}
      {data && <EditPatient open={edit} onOpenChange={setEdit} p={data.patient} title={t('res.patientEditTitle')} onSaved={() => void qc.invalidateQueries({ queryKey: ['reservation', r.id] })} />}
    </>
  );
}

// ---- Step 2: hearing aids and accessories

type DraftLine = { itemId: string; kind: 'hearing_aid' | 'accessory'; side?: Side | null; quantity: number };
const toDraft = (r: Reservation): DraftLine[] => r.lines.filter((l) => l.itemId).map((l) => ({ itemId: l.itemId!, kind: l.kind, side: l.side, quantity: l.quantity }));

function ProductsStep({ r }: { r: Reservation }) {
  const { t } = useTranslation();
  const save = useSave(r);
  const { data: catalogue } = useCatalogue();
  const [picker, setPicker] = useState<null | { mode: 'ear' | 'kit' | 'accessory'; side?: Side }>(null);
  const lines = toDraft(r);
  const aid = (side: Side) => r.lines.find((l) => l.kind === 'hearing_aid' && l.side === side);
  const kit = aid('both');
  const accessories = r.lines.filter((l) => l.kind === 'accessory');
  const setLines = (next: DraftLine[]) => save.mutate({ lines: next.map((l) => ({ itemId: l.itemId, kind: l.kind, side: l.kind === 'hearing_aid' ? l.side : null, quantity: l.quantity })) });
  const putAid = (side: Side, itemId: string | null) => {
    let next = lines.filter((l) => !(l.kind === 'hearing_aid' && (l.side === side || side === 'both' || l.side === 'both')));
    if (itemId) next = [...next.filter((l) => l.kind === 'hearing_aid'), { itemId, kind: 'hearing_aid', side, quantity: 1 }, ...next.filter((l) => l.kind === 'accessory')];
    setLines(next);
  };
  const putAccessory = (itemId: string, quantity: number) => {
    const exists = lines.some((l) => l.kind === 'accessory' && l.itemId === itemId);
    const next = quantity <= 0 ? lines.filter((l) => !(l.kind === 'accessory' && l.itemId === itemId)) : exists ? lines.map((l) => (l.kind === 'accessory' && l.itemId === itemId ? { ...l, quantity } : l)) : [...lines, { itemId, kind: 'accessory' as const, quantity }];
    setLines(next);
  };

  // The ODIENS offer, as on the form: N. 02 or N. 01 hearing aids, ENDO or RETRO (right or left for one).
  const offer = { endo: catalogue?.find((i) => i.code === ODIENS_OFFER.codes.endo), retro: catalogue?.find((i) => i.code === ODIENS_OFFER.codes.retro) };
  const aidLines = r.lines.filter((l) => l.kind === 'hearing_aid');
  const offerStyle = aidLines.length && aidLines.every((l) => l.code === ODIENS_OFFER.codes.endo) ? 'endo' : aidLines.length && aidLines.every((l) => l.code === ODIENS_OFFER.codes.retro) ? 'retro' : null;
  const offerCount = offerStyle ? aidLines.reduce((n, l) => n + (l.side === 'both' ? 2 : 1), 0) : 0;
  const setOffer = (count: 1 | 2, style: 'endo' | 'retro', side: 'right' | 'left' = 'right') => {
    const item = offer[style];
    if (!item) return;
    const ears: DraftLine[] = count === 2 ? (['right', 'left'] as const).map((sd) => ({ itemId: item.id, kind: 'hearing_aid' as const, side: sd, quantity: 1 })) : [{ itemId: item.id, kind: 'hearing_aid', side, quantity: 1 }];
    setLines([...ears, ...lines.filter((l) => l.kind === 'accessory')]);
  };
  const singleSide = offerCount === 1 ? (aidLines[0]?.side as 'right' | 'left') : 'right';

  return (
    <>
      {offer.endo && offer.retro && (
        <StepCard icon={Sparkles} title={t('res.odiens.title')} body={t('res.odiens.body')}>
          <div className="grid gap-4">
            <div className="grid gap-2 sm:grid-cols-2">
              {([2, 1] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={save.isPending}
                  onClick={() => setOffer(n, offerStyle ?? 'retro', singleSide)}
                  aria-pressed={offerCount === n}
                  className={cn('flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors', offerCount === n ? 'border-accent bg-accent-soft ring-2 ring-accent/20' : 'border-line bg-surface hover:bg-surface-2')}
                >
                  <span className="grid">
                    <span className="text-[14px] font-semibold">{t(n === 2 ? 'res.odiens.two' : 'res.odiens.one')}</span>
                    <span className="text-[12px] text-muted">{t(n === 2 ? 'res.odiens.twoHint' : 'res.odiens.oneHint')}</span>
                  </span>
                  <span className="grid shrink-0 text-right">
                    <span className="text-[17px] font-semibold tabular-nums">{money(ODIENS_OFFER.unitCents * n)}</span>
                    <span className="text-[11px] text-subtle">{t('res.odiens.vatIncluded')}</span>
                  </span>
                </button>
              ))}
            </div>
            {offerCount > 0 && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <div className="flex items-center gap-2" role="group" aria-label={t('res.odiens.style')}>
                  <span className="text-[13px] font-medium">{t('res.odiens.style')}</span>
                  {(['endo', 'retro'] as const).map((st) => (
                    <Button key={st} size="sm" variant={offerStyle === st ? 'primary' : 'secondary'} disabled={save.isPending} onClick={() => setOffer(offerCount as 1 | 2, st, singleSide)}>
                      {t(`res.odiens.${st}`)}
                    </Button>
                  ))}
                </div>
                {offerCount === 1 && (
                  <div className="flex items-center gap-2" role="group" aria-label={t('res.odiens.side')}>
                    <span className="text-[13px] font-medium">{t('res.odiens.side')}</span>
                    {(['right', 'left'] as const).map((sd) => (
                      <Button key={sd} size="sm" variant={singleSide === sd ? 'primary' : 'secondary'} disabled={save.isPending} onClick={() => setOffer(1, offerStyle ?? 'retro', sd)}>
                        {t(`res.odiens.${sd}`)}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <p className="text-[12.5px] text-muted">{t('res.odiens.note')}</p>
          </div>
        </StepCard>
      )}
      <StepCard icon={Headphones} title={t('res.aidsTitle')} body={t('res.aidsBody')}>
        {kit ? (
          <EarSlot side="both" line={kit} busy={save.isPending} onPick={() => setPicker({ mode: 'kit' })} onRemove={() => putAid('both', null)} />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {(['right', 'left'] as const).map((side) => {
              const other = aid(side === 'right' ? 'left' : 'right');
              return (
                <EarSlot
                  key={side}
                  side={side}
                  line={aid(side)}
                  busy={save.isPending}
                  onPick={() => setPicker({ mode: 'ear', side })}
                  onRemove={() => putAid(side, null)}
                  copy={!aid(side) && other?.itemId ? { name: other.name, run: () => putAid(side, other.itemId!) } : undefined}
                />
              );
            })}
          </div>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
          <Info className="size-4 shrink-0 text-subtle" />
          {kit ? (
            <button type="button" className="font-medium text-accent-text hover:underline" onClick={() => putAid('both', null)}>
              {t('res.useSingleEars')}
            </button>
          ) : (
            <span>
              {t('res.kitHint')}{' '}
              <button type="button" className="font-medium text-accent-text hover:underline" onClick={() => setPicker({ mode: 'kit' })}>
                {t('res.chooseKit')}
              </button>
            </span>
          )}
        </div>
      </StepCard>

      <StepCard
        icon={PackageCheck}
        title={t('res.accessoriesTitle')}
        body={t('res.accessoriesBody')}
        actions={
          <Button variant="secondary" size="sm" onClick={() => setPicker({ mode: 'accessory' })}>
            <Plus />
            {t('res.addAccessory')}
          </Button>
        }
      >
        {accessories.length ? (
          <ul className="divide-y divide-line">
            {accessories.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <LineThumb src={l.imageUrl} size={40} />
                <span className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1">
                  <span className="truncate text-sm font-medium">{l.name}</span>
                  <span className="text-xs text-muted tabular-nums">{t('res.each', { price: money(l.unitCents) })}</span>
                </span>
                <QtyStepper value={l.quantity} min={0} max={20} size="sm" onChange={(q) => putAccessory(l.itemId!, q)} />
                <span className="w-20 text-right text-sm font-semibold tabular-nums">{money(l.unitCents * l.quantity)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{t('res.noAccessories')}</p>
        )}
      </StepCard>

      <DiscountCard r={r} />

      <ProductPicker
        open={!!picker}
        mode={picker?.mode ?? 'ear'}
        side={picker?.side}
        items={catalogue ?? []}
        onClose={() => setPicker(null)}
        onPick={(item) => {
          if (picker?.mode === 'accessory') putAccessory(item.id, (accessories.find((a) => a.itemId === item.id)?.quantity ?? 0) + 1);
          else putAid(picker?.mode === 'kit' ? 'both' : picker!.side!, item.id);
          setPicker(null);
        }}
      />
    </>
  );
}

function EarSlot({ side, line, busy, onPick, onRemove, copy }: { side: Side; line?: Reservation['lines'][number]; busy: boolean; onPick: () => void; onRemove: () => void; copy?: { name: string; run: () => void } }) {
  const { t } = useTranslation();
  const color = side === 'both' ? `linear-gradient(90deg, ${EAR_COLOR.right}, ${EAR_COLOR.left})` : EAR_COLOR[side];
  return (
    <div className={cn('relative grid gap-3 overflow-hidden rounded-2xl border p-4 transition-colors', line ? 'border-line bg-surface' : 'border-dashed border-line-strong bg-surface-2/40')}>
      <span className="absolute inset-x-0 top-0 h-1" style={{ background: color }} />
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-[13px] font-semibold">
          <Ear className="size-4" style={{ color: side === 'both' ? undefined : EAR_COLOR[side] }} />
          {t(`res.ear.${side}`)}
        </span>
        {line && (
          <Button variant="ghost" size="icon-sm" onClick={onRemove} disabled={busy} aria-label={t('res.removeAid')}>
            <X />
          </Button>
        )}
      </div>
      {line ? (
        <button type="button" onClick={onPick} className="flex items-center gap-3 rounded-xl text-left" disabled={busy}>
          <LineThumb src={line.imageUrl} size={64} />
          <span className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1 gap-0.5">
            <span className="truncate font-semibold">{line.name}</span>
            <span className="truncate text-xs text-muted">{[line.brand, line.technologyLevel].filter(Boolean).join(' · ') || line.code}</span>
            <span className="text-sm font-semibold tabular-nums">{money(line.unitCents)}</span>
          </span>
          <Pencil className="size-4 shrink-0 text-subtle" />
        </button>
      ) : (
        <div className="grid gap-2">
          <Button variant="secondary" onClick={onPick} disabled={busy} className="h-12 justify-center">
            <Plus />
            {t('res.chooseAid')}
          </Button>
          {copy && (
            <Button variant="ghost" size="sm" onClick={copy.run} disabled={busy} className="justify-center">
              <Copy />
              <span className="truncate">{t('res.sameModel', { name: copy.name })}</span>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function ProductPicker({ open, mode, side, items, onClose, onPick }: { open: boolean; mode: 'ear' | 'kit' | 'accessory'; side?: Side; items: CatalogueProduct[]; onClose: () => void; onPick: (i: CatalogueProduct) => void }) {
  const { t } = useTranslation();
  const vatText = useVatText();
  const [q, setQ] = useState('');
  const [line, setLine] = useState('');
  useEffect(() => {
    if (open) {
      setQ('');
      setLine('');
    }
  }, [open]);
  const pool = useMemo(() => items.filter((i) => (mode === 'ear' ? isEarDevice(i) : mode === 'kit' ? isKit(i) : !isEarDevice(i) && !isKit(i))), [items, mode]);
  const lines = useMemo(() => [...new Set(pool.map((i) => i.line).filter((x): x is string => !!x))].sort(), [pool]);
  const shown = pool.filter((i) => (!line || i.line === line) && (!q.trim() || `${i.name} ${i.code} ${i.line ?? ''} ${i.description ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())));
  const title = mode === 'accessory' ? t('res.pickAccessory') : mode === 'kit' ? t('res.pickKit') : t('res.pickAid', { ear: t(`res.ear.${side}`) });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} size="xl" title={title} description={t('res.pickBody')}>
      <div className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('res.searchProducts')} className="pl-9" autoFocus aria-label={t('res.searchProducts')} />
          </div>
          {lines.length > 1 && (
            <Select value={line} onChange={(e) => setLine(e.target.value)} className="w-auto min-w-[160px]" aria-label={t('product.line')}>
              <option value="">{t('res.allLines')}</option>
              {lines.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </div>
        {!shown.length ? (
          <p className="py-10 text-center text-sm text-muted">{pool.length ? t('res.noMatch') : mode === 'kit' ? t('res.noKits') : t('res.noProducts')}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((i) => {
              const price = gross(i);
              const disabled = i.availability === 'unavailable' || price === null;
              return (
                <li key={i.id}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onPick(i)}
                    className={cn('group flex h-full w-full flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3 text-left transition-all', disabled ? 'cursor-not-allowed opacity-55' : 'hover:-translate-y-0.5 hover:border-accent hover:shadow-md')}
                  >
                    <span className="grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-xl bg-white ring-1 ring-line">
                      {i.imageUrl ? <img src={i.imageUrl} alt="" loading="lazy" className="size-full object-contain p-2 transition-transform group-hover:scale-105" /> : <Headphones className="size-8 text-subtle" />}
                    </span>
                    <span className="grid gap-1">
                      <span className="text-[14px] font-semibold leading-snug">{i.name}</span>
                      <span className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
                        {i.line && <span>{i.line}</span>}
                        {i.formFactor && <span>· {t(`formFactor.${i.formFactor}`, { defaultValue: i.formFactor })}</span>}
                        {i.technologyLevel && <span>· {i.technologyLevel}</span>}
                      </span>
                    </span>
                    <span className="mt-auto flex flex-wrap items-end justify-between gap-2">
                      <span className="grid">
                        <span className="text-[16px] font-semibold tabular-nums">{price === null ? t('res.noPrice') : money(price)}</span>
                        {i.salePriceCents !== null && i.vatIncluded === false && <span className="text-[11px] text-subtle">{t('res.listPlusVat', { price: money(i.salePriceCents), vat: vatText(i) })}</span>}
                      </span>
                      {i.availability === 'unavailable' ? (
                        <Badge tone="danger">{t('res.availability.unavailable')}</Badge>
                      ) : i.availability === 'on_order' ? (
                        <Badge tone="warning">{t('res.availability.on_order')}</Badge>
                      ) : i.vatIncluded === null ? (
                        <VatTag item={i} />
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

function DiscountCard({ r }: { r: Reservation }) {
  const { t } = useTranslation();
  const save = useSave(r);
  const [amount, setAmount] = useState(centsToInput(r.discountCents || null));
  const [reason, setReason] = useState(r.discountReason ?? '');
  const [err, setErr] = useState<Record<string, string>>({});
  useEffect(() => {
    setAmount(centsToInput(r.discountCents || null));
    setReason(r.discountReason ?? '');
  }, [r.discountCents, r.discountReason]);
  if (!r.lines.length) return null;
  if (!r.can.discount) {
    return r.discountCents > 0 ? (
      <p className="text-[13px] text-muted">{t('res.discountBy', { amount: money(r.discountCents), name: r.discountByName ?? '—', reason: r.discountReason ?? '' })}</p>
    ) : (
      <p className="flex items-center gap-2 text-[13px] text-subtle">
        <Info className="size-4" />
        {t('res.discountManagerOnly')}
      </p>
    );
  }
  const cents = amount.trim() ? euroInputToCents(amount) : 0;
  const changed = (cents ?? -1) !== r.discountCents || (reason.trim() || null) !== (r.discountReason || null);
  const apply = () => {
    const e: Record<string, string> = {};
    if (cents === null) e.amount = t('validation.amount');
    else if (cents > r.subtotalCents) e.amount = t('res.discountTooLarge');
    if (cents && reason.trim().length < 3) e.reason = t('res.discountReasonNeeded');
    setErr(e);
    if (Object.keys(e).length) return;
    save.mutate({ discount: { cents: cents ?? 0, reason: cents ? reason.trim() : null } }, { onSuccess: () => toast.success(cents ? t('res.discountApplied') : t('res.discountRemoved')) });
  };
  return (
    <StepCard icon={Wallet} title={t('res.discountTitle')} body={t('res.discountBody')}>
      <div className="grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)_auto] sm:items-end">
        <Field label={t('res.discountAmount')} error={err.amount}>
          {(id) => <MoneyInput id={id} value={amount} onChange={setAmount} invalid={!!err.amount} />}
        </Field>
        <Field label={t('res.discountReason')} error={err.reason}>
          {(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('res.discountReasonPh')} maxLength={300} aria-invalid={!!err.reason || undefined} />}
        </Field>
        <Button variant="secondary" onClick={apply} loading={save.isPending} disabled={!changed}>
          {t('res.applyDiscount')}
        </Button>
      </div>
    </StepCard>
  );
}

// ---- Step 3: payment

function PaymentStep({ r, onNext }: { r: Reservation; onNext: () => void }) {
  const { t } = useTranslation();
  const save = useSave(r);
  const p = r.payment;
  const [f, setF] = useState({
    method: p.method ?? '',
    other: p.other ?? '',
    financingProvider: p.financingProvider ?? '',
    installmentsCount: p.installmentsCount ? String(p.installmentsCount) : '',
    installmentCents: centsToInput(p.installmentCents),
    initialDepositCents: centsToInput(p.initialDepositCents),
    financingStatus: p.financingStatus ?? 'not_requested',
    depositReceived: centsToInput(p.depositReceivedCents || null),
    status: p.status,
    notes: p.notes ?? '',
    requirements: r.requirements ?? '',
    resNotes: r.notes ?? '',
  });
  const [err, setErr] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const submit = () => {
    const e: Record<string, string> = {};
    const deposit = f.depositReceived.trim() ? euroInputToCents(f.depositReceived) : 0;
    const inst = f.installmentCents.trim() ? euroInputToCents(f.installmentCents) : null;
    const initial = f.initialDepositCents.trim() ? euroInputToCents(f.initialDepositCents) : null;
    if (!f.method) e.method = t('res.check.payment.method');
    if (f.method === 'other' && !f.other.trim()) e.other = t('res.check.payment.other');
    if (f.method === 'installments') {
      if (!/^\d+$/.test(f.installmentsCount) || Number(f.installmentsCount) < 1) e.installmentsCount = t('res.check.payment.installmentsCount');
      if (!inst) e.installmentCents = t('res.check.payment.installmentCents');
    }
    if (deposit === null) e.depositReceived = t('validation.amount');
    else if (deposit > r.totalCents) e.depositReceived = t('res.depositTooLarge');
    setErr(e);
    if (Object.keys(e).length) return;
    save.mutate(
      {
        payment: {
          method: f.method || null,
          other: f.other.trim() || null,
          financingProvider: f.financingProvider.trim() || null,
          installmentsCount: f.installmentsCount ? Number(f.installmentsCount) : null,
          installmentCents: inst,
          initialDepositCents: initial,
          financingStatus: f.financingStatus,
          depositReceivedCents: deposit ?? 0,
          status: f.status,
          notes: f.notes.trim() || null,
        },
        requirements: f.requirements.trim() || null,
        notes: f.resNotes.trim() || null,
      },
      { onSuccess: onNext },
    );
  };
  return (
    <form
      id="payment-form"
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <StepCard icon={Wallet} title={t('res.paymentTitle')} body={t('res.paymentBody', { total: money(r.totalCents) })}>
        <div className="grid gap-5">
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-[13px] font-medium">{t('res.payMethod')}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => set('method')(m)}
                  aria-pressed={f.method === m}
                  className={cn('rounded-xl border px-3 py-3 text-center text-[13px] font-medium transition-colors', f.method === m ? 'border-accent bg-accent-soft text-accent-text ring-2 ring-accent/20' : 'border-line bg-surface hover:bg-surface-2')}
                >
                  {t(`res.method.${m}`)}
                </button>
              ))}
            </div>
            {err.method && <p className="text-xs font-medium text-danger">{err.method}</p>}
          </fieldset>
          {f.method === 'other' && (
            <Field label={t('res.payOther')} required error={err.other}>
              {(id) => <Input id={id} value={f.other} onChange={(e) => set('other')(e.target.value)} maxLength={200} />}
            </Field>
          )}
          {f.method === 'installments' && (
            <div className="grid gap-3 rounded-2xl border border-line bg-surface-2/50 p-4 sm:grid-cols-2">
              <Field label={t('res.financingProvider')}>{(id) => <Input id={id} value={f.financingProvider} onChange={(e) => set('financingProvider')(e.target.value)} maxLength={120} />}</Field>
              <Field label={t('res.financingStatus')}>
                {(id) => (
                  <Select id={id} value={f.financingStatus} onChange={(e) => set('financingStatus')(e.target.value)}>
                    {(['not_requested', 'pending', 'approved', 'rejected'] as const).map((s) => (
                      <option key={s} value={s}>
                        {t(`res.financing.${s}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label={t('res.installmentsCount')} required error={err.installmentsCount}>
                {(id) => <Input id={id} value={f.installmentsCount} onChange={(e) => set('installmentsCount')(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" />}
              </Field>
              <Field label={t('res.installmentAmount')} required error={err.installmentCents}>
                {(id) => <MoneyInput id={id} value={f.installmentCents} onChange={set('installmentCents')} invalid={!!err.installmentCents} />}
              </Field>
              <Field label={t('res.initialDeposit')}>{(id) => <MoneyInput id={id} value={f.initialDepositCents} onChange={set('initialDepositCents')} />}</Field>
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('res.depositReceived')} hint={t('res.depositHint')} error={err.depositReceived}>
              {(id) => <MoneyInput id={id} value={f.depositReceived} onChange={set('depositReceived')} invalid={!!err.depositReceived} />}
            </Field>
            <Field label={t('res.paymentStatus')}>
              {(id) => (
                <Select id={id} value={f.status} onChange={(e) => set('status')(e.target.value)}>
                  {(['unpaid', 'deposit', 'paid'] as const).map((s) => (
                    <option key={s} value={s}>
                      {t(`res.payStatus.${s}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('res.paymentNotes')} className="sm:col-span-2">
              {(id) => <Textarea id={id} rows={2} value={f.notes} onChange={(e) => set('notes')(e.target.value)} maxLength={1000} />}
            </Field>
          </div>
        </div>
      </StepCard>
      <StepCard icon={FileText} title={t('res.requirementsTitle')} body={t('res.requirementsBody')}>
        <div className="grid gap-3">
          <Field label={t('res.requirements')}>{(id) => <Textarea id={id} rows={3} value={f.requirements} onChange={(e) => set('requirements')(e.target.value)} placeholder={t('res.requirementsPh')} maxLength={2000} />}</Field>
          <Field label={t('res.notes')}>{(id) => <Textarea id={id} rows={2} value={f.resNotes} onChange={(e) => set('resNotes')(e.target.value)} maxLength={2000} />}</Field>
        </div>
      </StepCard>
      {save.isPending && <p className="text-center text-sm text-muted">{t('common.saving')}</p>}
    </form>
  );
}

// ---- Step 4: documents

// ---- Step 4: the ODIENS contract (Miko, December 2026): the form's boxes, then the patient signs on the screen

function ContractStep({ r, go }: { r: Reservation; go: (s: Step) => void }) {
  const { t } = useTranslation();
  const save = useSave(r);
  const c = r.contract;
  const [asl, setAsl] = useState(c.asl ?? '');
  const [audio, setAudio] = useState(c.audioprosthetist ?? '');
  const [book, setBook] = useState(false);
  const setC = (patch: Partial<Reservation['contract']>) => save.mutate({ contract: patch });
  const choice = (on: boolean) => cn('rounded-xl border px-3 py-3 text-center text-[13px] font-medium transition-colors', on ? 'border-accent bg-accent-soft text-accent-text ring-2 ring-accent/20' : 'border-line bg-surface hover:bg-surface-2');
  // Everything else must be complete before the patient signs (documents aside).
  const before = r.checks.filter((k) => !(k.code === 'contract' && k.field === 'signature') && k.code !== 'doc' && k.code !== 'doc_rejected');
  const signed = c.signMethod === 'screen' && !!c.signedAt;
  const paper = r.documents.some((d) => d.kind === 'contract' && d.reviewStatus !== 'rejected');
  return (
    <>
      <StepCard icon={FileText} title={t('res.contract.formTitle')} body={t('res.contract.formBody')}>
        <div className="grid gap-5">
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-[13px] font-medium">{t('res.contract.prescription')}</legend>
            <div className="grid grid-cols-2 gap-2">
              {(['televisita', 'cliente'] as const).map((v) => (
                <button key={v} type="button" disabled={!r.can.edit} aria-pressed={c.prescriptionSource === v} className={choice(c.prescriptionSource === v)} onClick={() => setC({ prescriptionSource: v })}>
                  {t(`res.contract.prescriptionValue.${v}`)}
                </button>
              ))}
            </div>
            {c.prescriptionSource === 'cliente' && (
              // The customer brought a prescription: it must be uploaded (Miko). The same slot is in Documents.
              <div className="mt-2 grid gap-2">
                <p className="text-[12.5px] text-muted">{t('res.contract.prescriptionUpload')}</p>
                <DocSlot r={r} kind="prescription" required />
              </div>
            )}
          </fieldset>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-[13px] font-medium">{t('res.contract.insurance')}</legend>
            <div className="grid grid-cols-2 gap-2">
              {[false, true].map((v) => (
                <button key={String(v)} type="button" disabled={!r.can.edit} aria-pressed={c.insurance === v} className={choice(c.insurance === v)} onClick={() => setC({ insurance: v })}>
                  {t(v ? 'res.contract.insuranceYes' : 'res.contract.insuranceNo')}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('res.contract.asl')} hint={t('res.contract.aslHint')}>
              {(id) => <Input id={id} value={asl} disabled={!r.can.edit} onChange={(e) => setAsl(e.target.value)} onBlur={() => asl !== (c.asl ?? '') && setC({ asl })} placeholder="ASL Napoli 1 Centro" maxLength={80} />}
            </Field>
            <Field label={t('res.contract.audioprosthetist')} hint={t('res.contract.audioprosthetistHint')}>
              {(id) => <Input id={id} value={audio} disabled={!r.can.edit} onChange={(e) => setAudio(e.target.value)} onBlur={() => audio !== (c.audioprosthetist ?? '') && setC({ audioprosthetist: audio })} maxLength={120} />}
            </Field>
          </div>
          <div className="flex items-center gap-2.5">
            <Checkbox id="asl-practice" checked={c.aslPractice} onCheckedChange={(v) => r.can.edit && setC({ aslPractice: v })} label={t('res.contract.aslPractice')} />
            <label htmlFor="asl-practice" className="text-[13.5px]">
              {t('res.contract.aslPractice')}
            </label>
          </div>
        </div>
      </StepCard>

      <StepCard
        icon={PenLine}
        title={t('res.contract.signTitle')}
        body={signed ? t('res.contract.signedBody', { date: dateTime(c.signedAt!) }) : t('res.contract.signBody')}
        actions={
          <Button variant="secondary" size="sm" asChild>
            <a href={c.pdfUrl} target="_blank" rel="noreferrer">
              <Download />
              {signed ? t('res.contract.downloadSigned') : t('res.contract.preview')}
            </a>
          </Button>
        }
      >
        {signed ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-success/40 bg-success-soft px-4 py-3">
            <CheckCircle2 className="size-5 text-success" />
            <span className="min-w-0 flex-1 text-[13.5px] font-medium">{t('res.contract.signedLines', { count: c.requiredSignatures.length })}</span>
            <Button variant="secondary" size="sm" asChild>
              <a href={c.pdfUrl} target="_blank" rel="noreferrer">
                <Printer />
                {t('res.contract.patientCopy')}
              </a>
            </Button>
          </div>
        ) : before.length ? (
          <div className="grid gap-3">
            <p className="text-[13px] text-muted">{t('res.contract.completeFirst')}</p>
            <ChecksList r={{ ...r, checks: before }} go={go} compact />
          </div>
        ) : (
          <div className="grid gap-4">
            <Button variant="primary" size="lg" className="justify-self-start" disabled={!r.can.edit} onClick={() => setBook(true)}>
              <PenLine />
              {t('res.contract.signNow', { count: c.requiredSignatures.length })}
            </Button>
            <div className="grid gap-2 rounded-xl border border-line bg-surface-2 p-4">
              <p className="flex items-center gap-2 text-[13px] font-semibold">
                <Printer className="size-4 text-accent-text" />
                {t('res.contract.paperTitle')}
              </p>
              <p className="text-[12.5px] text-muted">{paper ? t('res.contract.paperDone') : t('res.contract.paperBody')}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" asChild>
                  <a href={c.pdfUrl} target="_blank" rel="noreferrer">
                    <Download />
                    {t('res.contract.downloadToPrint')}
                  </a>
                </Button>
                <Button variant="secondary" size="sm" onClick={() => go('documents')}>
                  <Upload />
                  {t('res.contract.uploadSigned')}
                </Button>
              </div>
            </div>
          </div>
        )}
      </StepCard>
      <SignatureBook r={r} open={book} onOpenChange={setBook} />
    </>
  );
}

/** One signature line at a time, with the form's own words above the pad (as the patient would read them on paper). */
function SignatureBook({ r, open, onOpenChange }: { r: Reservation; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const kinds = r.contract.requiredSignatures;
  const [i, setI] = useState(0);
  const [sigs, setSigs] = useState<Partial<Record<ContractSignature, Strokes>>>({});
  const [padKey, setPadKey] = useState(0);
  const kind = kinds[Math.min(i, kinds.length - 1)]!;
  const send = useMutation({
    meta: { silent: true },
    mutationFn: () => post<{ reservation: Reservation }>(`/api/centre/reservations/${r.id}/contract-signatures`, { lockVersion: qc.getQueryData<Reservation>(['reservation', r.id])?.lockVersion ?? r.lockVersion, signatures: sigs }),
    onSuccess: (x) => {
      qc.setQueryData(['reservation', r.id], x.reservation);
      toast.success(t('res.contract.saved'));
      onOpenChange(false);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : String(e)),
  });
  const last = i === kinds.length - 1;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setI(0);
          setSigs({});
          setPadKey((k) => k + 1);
        }
        onOpenChange(o);
      }}
      title={t('res.contract.bookTitle')}
      description={t('res.contract.bookStep', { n: i + 1, total: kinds.length })}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => (i === 0 ? onOpenChange(false) : (setI(i - 1), setPadKey((k) => k + 1)))}>
            {i === 0 ? t('common.cancel') : t('common.back')}
          </Button>
          {last ? (
            <Button variant="primary" disabled={!sigs[kind]} loading={send.isPending} onClick={() => send.mutate()}>
              <FileSignature />
              {t('res.contract.saveSignatures')}
            </Button>
          ) : (
            <Button variant="primary" disabled={!sigs[kind]} onClick={() => (setI(i + 1), setPadKey((k) => k + 1))}>
              {t('common.next')}
              <ArrowRight />
            </Button>
          )}
        </>
      }
    >
      {open && (
        <div className="grid gap-4">
          <div className="flex gap-1.5" aria-hidden>
            {kinds.map((k, j) => (
              <span key={k} className={cn('h-1.5 flex-1 rounded-full', j < i || sigs[k] ? 'bg-accent' : j === i ? 'bg-accent/40' : 'bg-surface-3')} />
            ))}
          </div>
          <div className="grid gap-1">
            <p className="text-[15px] font-semibold">{t(`res.contract.sig.${kind}`)}</p>
            <p className="text-[12.5px] text-muted">{t(`res.contract.sigHint.${kind}`)}</p>
          </div>
          <div className="max-h-48 overflow-y-auto rounded-xl border border-line bg-surface-2 px-4 py-3 text-[12.5px] leading-relaxed" lang="it">
            {SIGNATURE_TEXTS[kind].map((p, j) => (
              <p key={j} className={cn(j > 0 && 'mt-2')}>
                {p}
              </p>
            ))}
          </div>
          <SignaturePad key={`${kind}-${padKey}`} onChange={(st) => setSigs((x) => ({ ...x, [kind]: st ?? undefined }))} height={170} />
        </div>
      )}
    </Dialog>
  );
}

function DocumentsStep({ r }: { r: Reservation }) {
  const { t } = useTranslation();
  const required = new Set(r.requiredDocs);
  const kinds = DOC_ORDER.filter((k) => required.has(k)).concat(DOC_ORDER.filter((k) => !required.has(k)));
  const doneRequired = r.requiredDocs.filter((k) => r.documents.some((d) => d.kind === k && d.reviewStatus !== 'rejected')).length;
  const pct = r.requiredDocs.length ? Math.round((doneRequired / r.requiredDocs.length) * 100) : 100;
  return (
    <>
      <StepCard icon={Camera} title={t('res.docsTitle')} body={t('res.docsBody')}>
        <div className="grid gap-2">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-medium">{t('res.docsProgress', { done: doneRequired, total: r.requiredDocs.length })}</span>
            <span className="tabular-nums text-muted">{pct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <motion.div className={cn('h-full rounded-full', pct === 100 ? 'bg-success' : 'bg-accent')} initial={false} animate={{ width: `${pct}%` }} transition={{ duration: 0.4 }} />
          </div>
          <ul className="mt-2 grid gap-1.5 text-[12.5px] text-muted sm:grid-cols-3">
            <li className="flex items-center gap-1.5">
              <Check className="size-3.5 text-success" />
              {t('res.docsTip1')}
            </li>
            <li className="flex items-center gap-1.5">
              <Check className="size-3.5 text-success" />
              {t('res.docsTip2')}
            </li>
            <li className="flex items-center gap-1.5">
              <Check className="size-3.5 text-success" />
              {t('res.docsTip3')}
            </li>
          </ul>
        </div>
      </StepCard>
      <div className="grid gap-3">
        {kinds.map((k) => (
          <DocSlot key={k} r={r} kind={k} required={required.has(k)} />
        ))}
      </div>
    </>
  );
}

function DocSlot({ r, kind, required }: { r: Reservation; kind: ReservationDoc; required: boolean }) {
  const { t } = useTranslation();
  return (
    <UploadSlot
      docs={r.documents.filter((d) => d.kind === kind)}
      title={t(`res.docKind.${kind}`)}
      hint={t(`res.docHint.${kind}`)}
      required={required}
      multi={(MULTI_PAGE_DOCS as readonly string[]).includes(kind)}
      uploadUrl={`/api/centre/reservations/${r.id}/documents`}
      fields={{ kind }}
      deleteUrl={(id) => `/api/centre/reservations/${r.id}/documents/${id}`}
      canReplace
      queryKey={['reservation', r.id]}
    />
  );
}

/**
 * One document to photograph or upload: camera or file, preview with rotation and a quality check, progress,
 * replace and delete. Used for the contract documents and for the signed delivery receipt.
 */
export function UploadSlot({
  docs,
  title,
  hint,
  required,
  multi,
  uploadUrl,
  fields = {},
  deleteUrl,
  canReplace,
  queryKey,
  icon,
  reviewed = true,
}: {
  docs: ReservationDocument[];
  title: string;
  hint: string;
  required: boolean;
  multi: boolean;
  uploadUrl: string;
  fields?: Record<string, string>;
  deleteUrl?: (docId: string) => string;
  canReplace: boolean;
  queryKey: unknown[];
  icon?: ReactNode;
  /** Whether head office checks these documents (the delivery receipt is kept, not checked). */
  reviewed?: boolean;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ file: File; prepared: PreparedFile; turns: number; replace?: string } | null>(null);
  const [replaceId, setReplaceId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [viewing, setViewing] = useState<ReservationDocument | null>(null);
  const rejected = docs.find((d) => d.reviewStatus === 'rejected');
  const done = docs.length > 0 && !rejected;

  useEffect(
    () => () => {
      if (pending?.prepared.preview) URL.revokeObjectURL(pending.prepared.preview);
    },
    [pending],
  );

  const pick = (replace?: string, useCamera = false) => {
    setReplaceId(replace);
    (useCamera ? camera : files).current?.click();
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      setBusy(true);
      const prepared = await prepareFile(file);
      setPending({ file, prepared, turns: 0, replace: replaceId });
    } catch {
      toast.error(t('res.doc.unreadable'));
    } finally {
      setBusy(false);
    }
  };
  const rotate = async (dir: 1 | -1) => {
    if (!pending) return;
    setBusy(true);
    const turns = pending.turns + dir;
    const prepared = await prepareFile(pending.file, turns);
    if (pending.prepared.preview) URL.revokeObjectURL(pending.prepared.preview);
    setPending({ ...pending, prepared, turns });
    setBusy(false);
  };
  const send = async () => {
    if (!pending) return;
    setBusy(true);
    setProgress(0);
    try {
      await uploadDocument(uploadUrl, pending.prepared, { ...fields, ...(pending.replace ? { replace: pending.replace } : {}) }, setProgress);
      toast.success(t('res.doc.uploaded', { name: title }));
      setPending(null);
      await qc.invalidateQueries({ queryKey });
    } catch (e) {
      toast.error(e instanceof Error && e.message !== 'network' ? e.message : t('errors.network'));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (d: ReservationDocument) => {
    if (!deleteUrl) return;
    if (!(await confirm({ title: t('res.doc.deleteQ'), confirmLabel: t('common.delete'), danger: true }))) return;
    try {
      await del(deleteUrl(d.id));
      setViewing(null);
      await qc.invalidateQueries({ queryKey });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section className={cn('card overflow-hidden', rejected && 'ring-2 ring-danger/40')}>
      <div className="flex flex-wrap items-center gap-3 px-[var(--pad-card)] py-3.5">
        <span className={cn('grid size-9 shrink-0 place-items-center rounded-full', done ? 'bg-success-soft text-success' : rejected ? 'bg-danger-soft text-danger' : 'bg-surface-3 text-subtle')}>
          {done ? <Check className="size-4" strokeWidth={3} /> : rejected ? <AlertTriangle className="size-4" /> : (icon ?? <FileUp className="size-4" />)}
        </span>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1 gap-0.5">
          <p className="flex flex-wrap items-center gap-2 text-[14.5px] font-semibold">
            <span>{title}</span>
            {required ? <Badge tone={done ? 'success' : 'warning'}>{t('res.doc.required')}</Badge> : <Badge tone="outline">{t('common.optional')}</Badge>}
          </p>
          <p className="text-[12.5px] text-muted">{hint}</p>
        </div>
        {!pending && (docs.length === 0 || multi) && (
          <div className="flex w-full gap-2 sm:w-auto">
            <Button variant={docs.length ? 'secondary' : 'primary'} size="sm" onClick={() => pick(undefined, true)} disabled={busy} className="flex-1 sm:flex-none">
              <Camera />
              {docs.length && multi ? t('res.doc.addPage') : t('res.doc.takePhoto')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => pick()} disabled={busy} className="flex-1 sm:flex-none">
              <ImagePlus />
              {t('res.doc.chooseFile')}
            </Button>
          </div>
        )}
      </div>

      {docs.length > 0 && (
        <div className="grid grid-cols-2 gap-3 border-t border-line px-[var(--pad-card)] py-3.5 sm:grid-cols-4">
          {docs.map((d) => (
            <div key={d.id} className="grid gap-1.5">
              <DocThumb d={d} onOpen={() => setViewing(d)} className={d.reviewStatus === 'rejected' ? 'ring-2 ring-danger' : undefined} />
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-[12px] text-muted">{multi ? t('res.doc.page', { n: d.page }) : dateTime(d.createdAt)}</span>
                {reviewed ? <DocReviewBadge d={d} /> : <span className="truncate text-[11.5px] text-subtle">{date(d.createdAt)}</span>}
              </div>
              {d.reviewNote && <p className="text-[12px] font-medium text-danger">{d.reviewNote}</p>}
              {(canReplace || deleteUrl) && (
                <div className="flex gap-1">
                  {canReplace && (
                    <Button variant={d.reviewStatus === 'rejected' ? 'primary' : 'ghost'} size="sm" className="flex-1" onClick={() => pick(d.id, true)} disabled={busy}>
                      <RotateCcw />
                      {t('res.doc.replace')}
                    </Button>
                  )}
                  {deleteUrl && (
                    <Button variant="ghost" size="icon-sm" onClick={() => remove(d)} disabled={busy} aria-label={t('common.delete')}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {pending && (
        <div className="grid gap-3 border-t border-line bg-surface-2/50 px-[var(--pad-card)] py-4">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_240px]">
            <div className="grid place-items-center overflow-hidden rounded-xl bg-[repeating-conic-gradient(var(--surface-2)_0_25%,var(--surface)_0_50%)] bg-[length:16px_16px] p-2">
              {pending.prepared.preview ? (
                <img src={pending.prepared.preview} alt={t('res.doc.preview')} className="max-h-[42vh] w-auto rounded-lg object-contain shadow-sm" />
              ) : (
                <span className="grid place-items-center gap-2 py-10 text-muted">
                  <FileText className="size-10 text-[oklch(0.6_0.15_25)]" />
                  <span className="text-sm">{pending.file.name}</span>
                </span>
              )}
            </div>
            <div className="grid content-start gap-3">
              {pending.prepared.flags.length ? (
                <div className="grid gap-1.5 rounded-xl border border-warning/40 bg-warning-soft p-3 text-[13px] text-[oklch(0.4_0.1_70)] dark:text-warning">
                  <p className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="size-4" />
                    {t('res.quality.title')}
                  </p>
                  <ul className="grid gap-0.5 pl-5">
                    {pending.prepared.flags.map((f) => (
                      <li key={f} className="list-disc">
                        {t(`res.quality.${f}Hint`)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : pending.prepared.preview ? (
                <p className="flex items-center gap-1.5 rounded-xl bg-success-soft p-3 text-[13px] font-medium text-success">
                  <CheckCircle2 className="size-4" />
                  {t('res.quality.ok')}
                </p>
              ) : null}
              {pending.prepared.preview && (
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => rotate(-1)} disabled={busy} aria-label={t('res.doc.rotateLeft')} className="flex-1">
                    <RotateCcw />
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => rotate(1)} disabled={busy} aria-label={t('res.doc.rotateRight')} className="flex-1">
                    <RotateCw />
                  </Button>
                </div>
              )}
              {busy && progress > 0 && (
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
              )}
              <Button variant="primary" onClick={send} loading={busy && progress > 0} disabled={busy}>
                <FileUp />
                {pending.prepared.flags.length ? t('res.doc.useAnyway') : t('res.doc.use')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => pick(pending.replace, true)} disabled={busy}>
                <Camera />
                {t('res.doc.retake')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setPending(null)} disabled={busy}>
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        </div>
      )}

      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => (void onFile(e.target.files?.[0]), (e.target.value = ''))} />
      <input ref={files} type="file" accept="image/jpeg,image/png,application/pdf" className="hidden" onChange={(e) => (void onFile(e.target.files?.[0]), (e.target.value = ''))} />
      <DocViewer
        d={viewing}
        onClose={() => setViewing(null)}
        actions={
          deleteUrl
            ? (d) => (
                <Button variant="danger" onClick={() => remove(d)}>
                  <Trash2 />
                  {t('common.delete')}
                </Button>
              )
            : undefined
        }
      />
    </section>
  );
}

// ---- Step 5: summary and sending

function SummaryStep({ r, go }: { r: Reservation; go: (s: Step) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [ok, setOk] = useState(false);
  const submit = useMutation({
    meta: { silent: true },
    mutationFn: () => post<{ reservation: Reservation }>(`/api/centre/reservations/${r.id}/submit`, { lockVersion: r.lockVersion }),
    onSuccess: (x) => {
      qc.setQueryData(['reservation', r.id], x.reservation);
      void qc.invalidateQueries({ queryKey: ['reservations'] });
      void qc.invalidateQueries({ queryKey: ['centre-dashboard'] });
      toast.success(t('res.sent', { number: x.reservation.number }));
      scrollTop();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 422) void qc.invalidateQueries({ queryKey: ['reservation', r.id] });
      toast.error(e instanceof ApiError && e.status === 409 ? t('errors.conflict') : e instanceof Error ? e.message : String(e));
    },
  });
  const sections: { step: Step; icon: LucideIcon; title: string; body: ReactNode }[] = [
    { step: 'patient', icon: UserRound, title: t('res.step.patient'), body: <ContractPatientCard r={r} /> },
    { step: 'products', icon: Headphones, title: t('res.step.products'), body: <><LinesList lines={r.lines} /><Totals r={r} /></> },
    { step: 'payment', icon: Wallet, title: t('res.step.payment'), body: <PaymentSummary r={r} /> },
    { step: 'contract', icon: FileSignature, title: t('res.step.contract'), body: <ContractSummary r={r} /> },
  ];
  return (
    <>
      {sections.map((s) => (
        <StepCard
          key={s.step}
          icon={s.icon}
          title={s.title}
          actions={
            <Button variant="ghost" size="sm" onClick={() => go(s.step)}>
              <Pencil />
              {t('common.edit')}
            </Button>
          }
        >
          {s.body}
        </StepCard>
      ))}
      {(r.requirements || r.notes) && (
        <StepCard icon={FileText} title={t('res.requirementsTitle')}>
          <div className="grid gap-2 text-sm">
            {r.requirements && <p className="whitespace-pre-line">{r.requirements}</p>}
            {r.notes && <p className="whitespace-pre-line text-muted">{r.notes}</p>}
          </div>
        </StepCard>
      )}
      <StepCard
        icon={Camera}
        title={t('res.step.documents')}
        actions={
          <Button variant="ghost" size="sm" onClick={() => go('documents')}>
            <Pencil />
            {t('common.edit')}
          </Button>
        }
      >
        <DocumentGrid docs={r.documents} required={r.requiredDocs} />
      </StepCard>
      <section className="card grid gap-4 p-[var(--pad-card)]">
        <ChecksList r={r} go={go} />
        {r.checks.length === 0 && (
          <>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface-2/60 p-3.5 text-sm">
              <Checkbox checked={ok} onCheckedChange={setOk} className="mt-0.5" />
              <span>{t('res.confirmTruth')}</span>
            </label>
            <Button variant="primary" size="lg" className="h-14 text-[15px]" disabled={!ok} loading={submit.isPending} onClick={() => submit.mutate()}>
              <Send />
              {r.status === 'docs_required' ? t('res.resend') : t('res.send')}
            </Button>
            <p className="text-center text-xs text-subtle">{t('res.sendHint')}</p>
          </>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------------------
// After sending: where the order is

function ReservationDetail({ r }: { r: Reservation }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [deliver, setDeliver] = useState(false);
  const cancel = useMutation({
    mutationFn: (reason: string) => post<{ reservation: Reservation }>(`/api/centre/reservations/${r.id}/cancel`, { reason }),
    onSuccess: (x) => {
      qc.setQueryData(['reservation', r.id], x.reservation);
      void qc.invalidateQueries({ queryKey: ['reservations'] });
    },
  });
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <BackLink />
      <Header
        r={r}
        actions={
          <>
            {r.can.receipt && (
              <Button variant="secondary" asChild className="print:hidden">
                <a href={receiptUrl(r.id, i18n.language)} target="_blank" rel="noopener">
                  <Receipt />
                  {t('delivery.receipt.print')}
                </a>
              </Button>
            )}
            <Button variant="secondary" size={r.can.receipt ? 'icon' : 'md'} onClick={() => window.print()} aria-label={t('res.print')} className="print:hidden">
              <Printer />
              {!r.can.receipt && t('res.print')}
            </Button>
            {r.can.cancel && (
              <Button
                variant="ghost"
                onClick={async () => {
                  const reason = await confirm({ title: t('res.cancelQ'), body: t('res.cancelBody'), confirmLabel: t('res.cancel'), danger: true, reason: { label: t('res.cancelReason'), minLength: 3 } });
                  if (typeof reason === 'string') cancel.mutate(reason);
                }}
                className="print:hidden"
              >
                <Ban />
                {t('res.cancel')}
              </Button>
            )}
          </>
        }
      />

      {r.status === 'cancelled' ? (
        <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface-2 px-4 py-3.5">
          <Ban className="mt-0.5 size-5 shrink-0 text-muted" />
          <div className="grid gap-0.5 text-sm">
            <p className="font-semibold">{t('res.cancelledTitle')}</p>
            {r.cancelReason && <p className="text-muted">{r.cancelReason}</p>}
          </div>
        </div>
      ) : (
        <section className="card p-[var(--pad-card)]">
          <StatusTracker r={r} />
          <p className="mt-3 text-center text-[13px] text-muted">{t(`res.statusHint.${r.status}`)}</p>
        </section>
      )}

      {r.status === 'ready_for_delivery' && <HandOver r={r} onConfirm={() => setDeliver(true)} />}
      {(r.status === 'ready_for_delivery' || (r.status === 'delivered' && (r.delivery.documents.length > 0 || r.can.deliveryDocs))) && (
        <UploadSlot
          docs={r.delivery.documents}
          title={t('res.docKind.delivery')}
          hint={r.status === 'delivered' ? t('delivery.receipt.hintAfter') : t('delivery.receipt.hint')}
          required={r.delivery.receiptRequired}
          multi
          uploadUrl={`/api/centre/reservations/${r.id}/delivery-documents`}
          deleteUrl={r.can.deleteDeliveryDocs ? (id) => `/api/centre/reservations/${r.id}/delivery-documents/${id}` : undefined}
          canReplace={r.status === 'ready_for_delivery'}
          queryKey={['reservation', r.id]}
          icon={<Receipt className="size-4" />}
          reviewed={false}
        />
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          <section className="card">
            <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
              <Headphones className="size-4 text-accent-text" />
              <h2 className="text-[15px] font-semibold">{t('res.step.products')}</h2>
            </header>
            <div className="grid gap-3 px-[var(--pad-card)] pb-[var(--pad-card)]">
              <LinesList lines={r.lines} />
              <Totals r={r} />
            </div>
          </section>
          <section className="card">
            <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
              <Camera className="size-4 text-accent-text" />
              <h2 className="text-[15px] font-semibold">{t('res.step.documents')}</h2>
            </header>
            <div className="p-[var(--pad-card)]">
              <DocumentGrid docs={r.documents} required={r.requiredDocs} />
            </div>
          </section>
          <section className="card">
            <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
              <FileText className="size-4 text-accent-text" />
              <h2 className="text-[15px] font-semibold">{t('res.history')}</h2>
            </header>
            <div className="p-[var(--pad-card)]">
              <EventTimeline events={r.events} />
            </div>
          </section>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          {r.delivery.stage && (
            <section className="card p-[var(--pad-card)]">
              <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
                <Truck className="size-4 text-accent-text" />
                {t('delivery.card')}
              </h2>
              <DeliveryFacts r={r} />
            </section>
          )}
          <section className="card p-[var(--pad-card)]">
            <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
              <Wallet className="size-4 text-accent-text" />
              {t('res.step.payment')}
            </h2>
            <PaymentSummary r={r} />
          </section>
          <section className="card p-[var(--pad-card)]">
            <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
              <FileSignature className="size-4 text-accent-text" />
              {t('res.step.contract')}
            </h2>
            <ContractSummary r={r} />
          </section>
          <section className="card p-[var(--pad-card)]">
            <h2 className="mb-3 flex items-center gap-2 text-[15px] font-semibold">
              <UserRound className="size-4 text-accent-text" />
              {t('res.contractPatient')}
            </h2>
            <ContractPatientCard r={r} />
            {r.patient && (
              <Button variant="ghost" size="sm" asChild className="mt-3">
                <Link to={`/centre/patients/${r.patient.id}`}>{t('audiotest.patientFile')}</Link>
              </Button>
            )}
          </section>
          {(r.requirements || r.notes) && (
            <section className="card p-[var(--pad-card)]">
              <h2 className="mb-2 text-[15px] font-semibold">{t('res.requirementsTitle')}</h2>
              {r.requirements && <p className="whitespace-pre-line text-sm">{r.requirements}</p>}
              {r.notes && <p className="mt-1 whitespace-pre-line text-sm text-muted">{r.notes}</p>}
            </section>
          )}
        </div>
      </div>
      <DeliverDialog r={r} open={deliver} onOpenChange={setDeliver} />
    </div>
  );
}

/** The three steps of handing the hearing aids over: print the receipt, have it signed and uploaded, confirm. */
function HandOver({ r, onConfirm }: { r: Reservation; onConfirm: () => void }) {
  const { t, i18n } = useTranslation();
  const receiptIn = r.delivery.documents.length > 0;
  const canConfirm = !r.delivery.receiptRequired || receiptIn;
  const steps: { n: number; title: string; body: string; done: boolean; action?: ReactNode }[] = [
    {
      n: 1,
      title: t('delivery.hand.print'),
      body: t('delivery.hand.printBody'),
      done: false,
      action: (
        <Button variant="secondary" size="sm" asChild>
          <a href={receiptUrl(r.id, i18n.language)} target="_blank" rel="noopener">
            <Printer />
            {t('delivery.receipt.print')}
          </a>
        </Button>
      ),
    },
    { n: 2, title: t('delivery.hand.sign'), body: r.delivery.receiptRequired ? t('delivery.hand.signBody') : t('delivery.hand.signOptional'), done: receiptIn },
    {
      n: 3,
      title: t('delivery.hand.confirm'),
      body: canConfirm ? t('delivery.hand.confirmBody') : t('delivery.hand.confirmWait'),
      done: false,
      action: (
        <Button variant="primary" size="sm" onClick={onConfirm} disabled={!canConfirm}>
          <PackageCheck />
          {t('res.confirmDelivery')}
        </Button>
      ),
    },
  ];
  return (
    <section className="card overflow-hidden border-success/40 ring-1 ring-success/20">
      <header className="flex items-start gap-3 bg-success-soft px-[var(--pad-card)] py-3.5 text-success">
        <PackageCheck className="mt-0.5 size-5 shrink-0" />
        <div className="grid min-w-0 gap-0.5">
          <p className="font-semibold">{t('delivery.hand.title')}</p>
          <p className="text-[13px] opacity-90">{r.patient ? t('delivery.hand.body', { name: fullName(r.patient) }) : t('res.readyBanner')}</p>
        </div>
      </header>
      <ol className="grid gap-4 p-[var(--pad-card)] md:grid-cols-3">
        {steps.map((s) => (
          <li key={s.n} className="flex gap-3">
            <span className={cn('grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-semibold', s.done ? 'bg-success text-white' : 'bg-surface-3 text-muted')}>{s.done ? <Check className="size-4" strokeWidth={3} /> : s.n}</span>
            <div className="grid min-w-0 content-start gap-1.5">
              <p className="text-[14px] font-semibold leading-snug">{s.title}</p>
              <p className="text-[12.5px] leading-snug text-muted">{s.body}</p>
              {s.action && <div className="mt-1">{s.action}</div>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function DeliverDialog({ r, open, onOpenChange }: { r: Reservation; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const [when, setWhen] = useState(todayLocal());
  const [checked, setChecked] = useState(false);
  const receiptMissing = r.delivery.receiptRequired && r.delivery.documents.length === 0;
  const go = useMutation({
    mutationFn: () => post<{ reservation: Reservation }>(`/api/centre/reservations/${r.id}/delivered`, { lockVersion: r.lockVersion, deliveredOn: when || null, note: note.trim() || null }),
    onSuccess: (x) => {
      qc.setQueryData(['reservation', r.id], x.reservation);
      void qc.invalidateQueries({ queryKey: ['reservations'] });
      void qc.invalidateQueries({ queryKey: ['deliveries'] });
      void qc.invalidateQueries({ queryKey: ['sales'] });
      void qc.invalidateQueries({ queryKey: ['centre-dashboard'] });
      toast.success(t('res.deliveredToast'));
      onOpenChange(false);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setNote('');
          setWhen(todayLocal());
          setChecked(false);
        }
        onOpenChange(o);
      }}
      title={t('res.confirmDelivery')}
      description={r.patient ? t('res.deliverBody', { name: fullName(r.patient) }) : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!checked || receiptMissing || !when} loading={go.isPending} onClick={() => go.mutate()}>
            <PackageCheck />
            {t('res.confirmDelivery')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <ul className="grid gap-2">
          {r.lines.map((l) => (
            <li key={l.id} className="flex items-center gap-2.5 text-sm">
              <LineThumb src={l.imageUrl} size={32} />
              <span className="grid min-w-0 flex-1">
                <span className="truncate">{l.name}</span>
                {l.kind === 'hearing_aid' && (l.serialRight || l.serialLeft) && <span className="truncate font-mono text-[11.5px] text-muted">S/N {[l.serialRight, l.serialLeft].filter(Boolean).join(' · ')}</span>}
              </span>
              {l.kind === 'hearing_aid' ? <SideTag side={l.side} /> : <span className="text-xs text-muted">×{l.quantity}</span>}
            </li>
          ))}
        </ul>
        {receiptMissing && (
          <p className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning-soft px-3 py-2.5 text-[13px] text-[oklch(0.42_0.1_70)] dark:text-warning">
            <Receipt className="mt-0.5 size-4 shrink-0" />
            {t('delivery.receipt.needed')}
          </p>
        )}
        {r.payment.balanceCents > 0 && (
          <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-[13px] text-[oklch(0.42_0.1_70)] dark:text-warning">
            <Wallet className="mt-0.5 size-4 shrink-0" />
            {t('res.balanceDue', { amount: money(r.payment.balanceCents) })}
            <PaymentBadge status={r.payment.status} />
          </p>
        )}
        <Field label={t('delivery.dateLabel')} hint={t('delivery.dateHint')}>
          {(id) => <Input id={id} type="date" value={when} max={todayLocal()} onChange={(e) => setWhen(e.target.value)} className="w-[180px]" />}
        </Field>
        <Field label={t('res.deliveryNote')}>{(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />}</Field>
        <label className="flex cursor-pointer items-start gap-3 text-sm">
          <Checkbox checked={checked} onCheckedChange={setChecked} className="mt-0.5" />
          <span>{t('res.deliveryConfirmCheck')}</span>
        </label>
      </div>
    </Dialog>
  );
}
