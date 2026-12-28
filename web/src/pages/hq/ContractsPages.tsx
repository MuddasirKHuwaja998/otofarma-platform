import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  ClipboardCheck,
  Factory,
  FileCheck2,
  FilePenLine,
  FileText,
  FileWarning,
  Headphones,
  PackageCheck,
  Pencil,
  Receipt,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Store,
  Truck,
  UserRound,
  Wallet,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { CONDITIONAL_DOCS, RESERVATION_DOCS, SERIAL_PATTERN, type ReservationDoc, type ReservationStatus } from '@oto/shared';
import { fullName, PatientInitials } from '@/components/care/patients';
import {
  ContractPatientCard,
  DeliveryFacts,
  DocumentGrid,
  EmptyReservations,
  EventTimeline,
  LinesList,
  PaymentSummary,
  ContractSummary,
  ReceiptDocs,
  receiptUrl,
  ReservationLineItem,
  ReservationStatusBadge,
  SideTag,
  StatusTracker,
  Totals,
  type Reservation,
  type ReservationDocument,
  type ReservationRow,
} from '@/components/care/reservations';
import { Button } from '@/components/ui/button';
import { Field, Input, MoneyInput, Select, Textarea } from '@/components/ui/input';
import { Checkbox, CountUp, PageHeader, Skeleton } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { ApiError, get, post, put, qs } from '@/lib/api';
import { date, dateTime, money, toDateInput } from '@/lib/format';
import { useCan } from '@/lib/session';
import { centsToInput, cn, euroInputToCents } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Queue

const TABS = ['todo', 'docs_required', 'progress', 'ready_for_delivery', 'delivered', 'cancelled', 'all'] as const;
type Tab = (typeof TABS)[number];
type Counts = Record<ReservationStatus, number>;

export function ContractsPage() {
  const { id } = useParams();
  if (id) return <ContractDetail id={id} />;
  return <ContractQueue />;
}

function ContractQueue() {
  const { t } = useTranslation();
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const tab = (TABS as readonly string[]).includes(params.get('status') ?? '') ? (params.get('status') as Tab) : 'todo';
  const [q, setQ] = useState('');
  const [settings, setSettings] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ['reservations', 'hq', tab, q.trim()],
    queryFn: () => get<{ items: ReservationRow[]; counts: Counts }>(`/api/hq/reservations${qs({ status: tab, q: q.trim() || undefined })}`),
    placeholderData: (p) => p,
    refetchInterval: 45_000,
  });
  const c = data?.counts;
  const count = (k: Tab): number | undefined => {
    if (!c) return undefined;
    if (k === 'todo') return c.submitted + c.under_review;
    if (k === 'progress') return c.approved + c.payment_pending + c.in_production + c.ready_to_ship + c.shipped + c.ready_for_delivery;
    if (k === 'all') return Object.entries(c).reduce((s, [key, n]) => (key === 'draft' ? s : s + n), 0);
    return c[k];
  };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        eyebrow={t('nav.contractsArea')}
        title={t('nav.contracts')}
        subtitle={t('contracts.subtitle')}
        actions={
          can('reservation.review') && (
            <Button variant="secondary" onClick={() => setSettings(true)}>
              <Settings2 />
              {t('contracts.requiredDocs')}
            </Button>
          )
        }
      />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label={t('contracts.stat.toReview')} value={count('todo')} icon={ClipboardCheck} hue="oklch(0.5 0.13 255)" onClick={() => setParams({})} />
        <Stat label={t('contracts.stat.docs')} value={c?.docs_required} icon={FileWarning} hue="oklch(0.66 0.15 70)" onClick={() => setParams({ status: 'docs_required' })} />
        <Stat label={t('contracts.stat.toShip')} value={c ? c.approved + c.payment_pending + c.in_production + c.ready_to_ship : undefined} icon={Factory} hue="oklch(0.55 0.1 205)" onClick={() => setParams({ status: 'progress' })} />
        <Stat label={t('contracts.stat.delivered')} value={c?.delivered} icon={PackageCheck} hue="oklch(0.58 0.14 152)" onClick={() => setParams({ status: 'delivered' })} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((k) => (
          <button
            key={k}
            onClick={() => setParams(k === 'todo' ? {} : { status: k }, { replace: true })}
            aria-pressed={tab === k}
            className={cn('flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors', tab === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}
          >
            {t(`contracts.tab.${k}`)}
            {count(k) !== undefined && <span className="tabular-nums text-subtle">{count(k)}</span>}
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('contracts.searchPh')} className="pl-9" aria-label={t('contracts.searchPh')} />
        </div>
      </div>
      <section className="card overflow-hidden">
        {isLoading ? (
          <div className="grid gap-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
        ) : !data?.items.length ? (
          <EmptyReservations title={q ? t('contracts.noMatch', { q }) : t(`contracts.empty.${tab === 'todo' ? 'todo' : 'other'}`)} body={tab === 'todo' && !q ? t('contracts.emptyBody') : undefined} />
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((r) => (
              <li key={r.id}>
                <ReservationLineItem r={r} to={`/hq/reservations/${r.id}`} showLocation />
              </li>
            ))}
          </ul>
        )}
      </section>
      <RequiredDocsDialog open={settings} onOpenChange={setSettings} />
    </div>
  );
}

function Stat({ label, value, icon: Icon, hue, onClick }: { label: string; value?: number; icon: LucideIcon; hue: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="card hover-lift group relative overflow-hidden p-4 text-left sm:p-5">
      <div className="pointer-events-none absolute -right-6 -top-6 size-24 rounded-full opacity-[0.12] blur-xl" style={{ background: hue }} />
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-medium leading-snug text-muted">{label}</span>
        <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in oklch, ${hue} 16%, transparent)`, color: hue }}>
          <Icon className="size-4" />
        </span>
      </div>
      <div className="mt-3 text-[30px] font-semibold leading-none tracking-[-0.03em]">{value === undefined ? '—' : <CountUp value={value} />}</div>
    </button>
  );
}

function RequiredDocsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['reservation-settings'], queryFn: () => get<{ requiredDocs: ReservationDoc[]; deliveryReceiptRequired: boolean }>('/api/reservations/settings'), enabled: open });
  const [sel, setSel] = useState<ReservationDoc[]>([]);
  const [receipt, setReceipt] = useState(true);
  useEffect(() => {
    if (data && open) {
      setSel(data.requiredDocs);
      setReceipt(data.deliveryReceiptRequired);
    }
  }, [data, open]);
  const save = useMutation({
    mutationFn: () => put<{ requiredDocs: ReservationDoc[]; deliveryReceiptRequired: boolean }>('/api/reservations/settings', { requiredDocs: sel, deliveryReceiptRequired: receipt }),
    onSuccess: (x) => {
      qc.setQueryData(['reservation-settings'], x);
      void qc.invalidateQueries({ queryKey: ['reservation'] });
      toast.success(t('contracts.requiredSaved'));
      onOpenChange(false);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('contracts.requiredDocs')}
      description={t('contracts.requiredDocsBody')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={save.isPending} disabled={!data} onClick={() => save.mutate()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      {!data ? (
        <Skeleton className="h-48 rounded-xl" />
      ) : (
        <div className="grid gap-2">
          {RESERVATION_DOCS.filter((d) => d !== 'other' && !CONDITIONAL_DOCS.includes(d)).map((d) => (
            <label key={d} className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 text-sm hover:bg-surface-2">
              <Checkbox checked={sel.includes(d)} onCheckedChange={(v) => setSel((x) => (v ? [...x, d] : x.filter((k) => k !== d)))} />
              <span>{t(`res.docKind.${d}`)}</span>
            </label>
          ))}
          <p className="mt-2 text-xs text-subtle">{t('contracts.requiredDocsHint')}</p>
          <p className="text-xs text-subtle">{t('contracts.prescriptionAlways')}</p>
          <div className="mt-3 grid gap-1 border-t border-line pt-4">
            <p className="text-[13px] font-semibold">{t('contracts.deliverySection')}</p>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg px-1 py-1.5 text-sm hover:bg-surface-2">
              <Checkbox checked={receipt} onCheckedChange={setReceipt} className="mt-0.5" />
              <span className="grid gap-0.5">
                <span>{t('contracts.receiptRequired')}</span>
                <span className="text-xs text-subtle">{t('contracts.receiptRequiredHint')}</span>
              </span>
            </label>
          </div>
        </div>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// One reservation, as the contracts office handles it

function ContractDetail({ id }: { id: string }) {
  const can = useCan();
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: r, isLoading, error } = useQuery({ queryKey: ['reservation', 'hq', id], queryFn: () => get<{ reservation: Reservation }>(`/api/hq/reservations/${id}`).then((x) => x.reservation) });
  const [request, setRequest] = useState(false);
  const [ship, setShip] = useState<ReservationStatus | null>(null);
  const [details, setDetails] = useState(false);
  const [reject, setReject] = useState<ReservationDocument | null>(null);
  const set = (x: { reservation: Reservation }) => {
    qc.setQueryData(['reservation', 'hq', id], x.reservation);
    void qc.invalidateQueries({ queryKey: ['reservations'] });
    void qc.invalidateQueries({ queryKey: ['home'] });
  };
  const onError = (e: unknown) => {
    if (e instanceof ApiError && e.status === 409) void qc.invalidateQueries({ queryKey: ['reservation', 'hq', id] });
    toast.error(e instanceof ApiError && e.status === 409 ? t('errors.conflict') : e instanceof Error ? e.message : String(e));
  };
  const action = useMutation({
    meta: { silent: true },
    mutationFn: (body: Record<string, unknown>) => post<{ reservation: Reservation }>(`/api/hq/reservations/${id}/action`, { lockVersion: r!.lockVersion, ...body }),
    onSuccess: (x, body) => {
      set(x);
      toast.success(t(`contracts.done.${String(body.action)}`, { status: t(`res.status.${x.reservation.status}`) }));
    },
    onError,
  });
  const review = useMutation({
    meta: { silent: true },
    mutationFn: (v: { docId: string; status: 'accepted' | 'rejected' | 'pending'; note?: string }) => post<{ reservation: Reservation }>(`/api/hq/reservations/${id}/documents/${v.docId}/review`, { status: v.status, note: v.note ?? null }),
    onSuccess: set,
    onError,
  });

  if (error) return <EmptyReservations title={t('res.notFound')} action={<Button variant="secondary" asChild><Link to="/hq/reservations">{t('res.backToList')}</Link></Button>} />;
  if (isLoading || !r) return <Skeleton className="h-[70vh] rounded-[var(--radius)]" />;
  const rejected = r.documents.filter((d) => d.reviewStatus === 'rejected').length;
  const pending = r.documents.filter((d) => d.reviewStatus === 'pending').length;

  const docActions = (d: ReservationDocument) =>
    r.can.review ? (
      <>
        {d.reviewStatus !== 'rejected' && (
          <Button variant="danger" onClick={() => setReject(d)} disabled={review.isPending}>
            <XCircle />
            {t('contracts.rejectDoc')}
          </Button>
        )}
        {d.reviewStatus !== 'accepted' && (
          <Button variant="primary" onClick={() => review.mutate({ docId: d.id, status: 'accepted' })} loading={review.isPending}>
            <CheckCircle2 />
            {t('contracts.acceptDoc')}
          </Button>
        )}
      </>
    ) : null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {/* Finance opens contracts from its commissions: back goes there. */}
      <Link to={can('reservation.review') ? '/hq/reservations' : '/hq/commissions'} className="inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" />
        {can('reservation.review') ? t('nav.contracts') : t('nav.commissions')}
      </Link>

      <section className="card flex flex-wrap items-center gap-4 p-5 sm:p-6">
        {r.patient && <PatientInitials p={r.patient} size={52} />}
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1 gap-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[oklch(0.5_0.12_255)] dark:text-[oklch(0.8_0.08_255)]">{t('res.contractN', { number: r.number })}</p>
          <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em] sm:text-[24px]">{r.patient ? fullName(r.patient) : '—'}</h1>
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted">
            <ReservationStatusBadge status={r.status} />
            {r.location && (
              <span className="inline-flex items-center gap-1">
                <Store className="size-3.5" />
                {r.location.name} · {r.location.code}
              </span>
            )}
            <span className="text-subtle">·</span>
            <span>{t('res.sentBy', { name: r.submittedByName ?? '—', when: dateTime(r.submittedAt) })}</span>
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] text-subtle">{t('res.totalVat')}</p>
          <p className="text-[24px] font-semibold tracking-tight tabular-nums">{money(r.totalCents)}</p>
        </div>
      </section>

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
        </section>
      )}

      {/* What to do now */}
      {(r.can.review || r.can.advance.length > 0 || r.status === 'docs_required' || r.status === 'ready_for_delivery') && (
        <section className="card grid gap-4 border-accent/40 p-[var(--pad-card)] ring-1 ring-accent/20">
          {r.can.review ? (
            <>
              <div className="flex flex-wrap items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
                  <ShieldCheck className="size-5" />
                </span>
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1 gap-0.5">
                  <p className="font-semibold">{t('contracts.verifyTitle')}</p>
                  <p className="text-[13px] text-muted">{rejected ? t('contracts.verifyRejected', { count: rejected }) : pending ? t('contracts.verifyPending', { count: pending }) : t('contracts.verifyAllOk')}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {r.status === 'submitted' && (
                  <Button variant="secondary" onClick={() => action.mutate({ action: 'start_review' })} loading={action.isPending && action.variables?.action === 'start_review'}>
                    <ClipboardCheck />
                    {t('contracts.startReview')}
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setRequest(true)}>
                  <FileWarning />
                  {t('contracts.requestDocs')}
                </Button>
                <Button
                  variant="primary"
                  disabled={rejected > 0}
                  loading={action.isPending && action.variables?.action === 'approve'}
                  onClick={async () => {
                    if (await confirm({ title: t('contracts.approveQ', { number: r.number }), body: pending ? t('contracts.approveBodyPending', { count: pending }) : t('contracts.approveBody'), confirmLabel: t('contracts.approve') })) action.mutate({ action: 'approve' });
                  }}
                >
                  <FileCheck2 />
                  {t('contracts.approve')}
                </Button>
              </div>
            </>
          ) : r.status === 'docs_required' ? (
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning-soft text-[oklch(0.5_0.12_70)]">
                <FileWarning className="size-5" />
              </span>
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-0.5">
                <p className="font-semibold">{t('contracts.waitingFacility')}</p>
                {r.requestMessage && <p className="whitespace-pre-line text-[13px] text-muted">{r.requestMessage}</p>}
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
                  <Factory className="size-5" />
                </span>
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1 gap-0.5">
                  <p className="font-semibold">{t('contracts.nextStep')}</p>
                  <p className="text-[13px] text-muted">{t(`res.statusHintHq.${r.status}`)}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {r.can.advance.map((to, i) => (
                  <Button
                    key={to}
                    variant={i === r.can.advance.length - 1 ? 'primary' : 'secondary'}
                    loading={action.isPending && action.variables?.to === to}
                    onClick={() => (to === 'shipped' ? setShip(to) : action.mutate({ action: 'advance', to }))}
                  >
                    <NextIcon to={to} />
                    {t(`contracts.advance.${to}`)}
                  </Button>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          {can('reservation.review') && (
          <Card icon={FileText} title={t('contracts.documents')} subtitle={r.can.review ? t('contracts.documentsHint') : undefined}>
            <DocumentGrid
              docs={r.documents}
              required={r.requiredDocs}
              actions={docActions}
              extra={(d) =>
                r.can.review ? (
                  <div className="flex gap-1">
                    <Button variant={d.reviewStatus === 'accepted' ? 'subtle' : 'ghost'} size="sm" className="flex-1" aria-pressed={d.reviewStatus === 'accepted'} onClick={() => review.mutate({ docId: d.id, status: d.reviewStatus === 'accepted' ? 'pending' : 'accepted' })}>
                      <CheckCircle2 className={cn(d.reviewStatus === 'accepted' && 'text-success')} />
                      {t('contracts.ok')}
                    </Button>
                    <Button variant={d.reviewStatus === 'rejected' ? 'subtle' : 'ghost'} size="sm" className="flex-1" aria-pressed={d.reviewStatus === 'rejected'} onClick={() => (d.reviewStatus === 'rejected' ? review.mutate({ docId: d.id, status: 'pending' }) : setReject(d))}>
                      <XCircle className={cn(d.reviewStatus === 'rejected' && 'text-danger')} />
                      {t('contracts.no')}
                    </Button>
                  </div>
                ) : d.reviewNote ? (
                  <p className="text-[12px] text-danger">{d.reviewNote}</p>
                ) : null
              }
            />
          </Card>
          )}
          <Card icon={Headphones} title={t('res.step.products')}>
            <LinesList lines={r.lines} />
            <div className="mt-3">
              <Totals r={r} />
            </div>
            {r.discountCents > 0 && <p className="mt-2 text-xs text-muted">{t('res.discountBy', { amount: money(r.discountCents), name: r.discountByName ?? '—', reason: r.discountReason ?? '' })}</p>}
          </Card>
          <Card icon={FilePenLine} title={t('res.history')}>
            <EventTimeline events={r.events} />
          </Card>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-5">
          <Card icon={UserRound} title={t('res.contractPatient')}>
            <ContractPatientCard r={r} />
            {r.screening && can('clinical.view') && (
              <Link to={`/hq/screenings/${r.screening.id}`} className="mt-3 inline-flex text-[13px] font-medium text-accent-text hover:underline">
                {t('res.linkedScreening', { number: r.screening.number })}
              </Link>
            )}
          </Card>
          <PaymentCard r={r} onSave={(body) => action.mutate({ action: 'payment', ...body })} saving={action.isPending && action.variables?.action === 'payment'} />
          {r.delivery.stage && (
            <Card icon={Truck} title={t('delivery.card')}>
              <DeliveryFacts r={r} />
              <div className="mt-3 flex flex-wrap gap-2">
                {r.can.deliveryDetails && (
                  <Button variant="secondary" size="sm" onClick={() => setDetails(true)}>
                    <Pencil />
                    {t('contracts.editDetails')}
                  </Button>
                )}
                {r.can.receipt && (
                  <Button variant="ghost" size="sm" asChild>
                    <a href={receiptUrl(r.id, i18n.language)} target="_blank" rel="noopener">
                      <Receipt />
                      {t('delivery.receipt.open')}
                    </a>
                  </Button>
                )}
              </div>
            </Card>
          )}
          {(r.status === 'ready_for_delivery' || r.status === 'delivered') && (
            <Card icon={Receipt} title={t('res.docKind.delivery')} subtitle={r.delivery.receiptRequired ? t('delivery.receipt.requiredHint') : undefined}>
              <ReceiptDocs docs={r.delivery.documents} />
            </Card>
          )}
          {(r.requirements || r.notes) && (
            <Card icon={FileText} title={t('res.requirementsTitle')}>
              {r.requirements && <p className="whitespace-pre-line text-sm">{r.requirements}</p>}
              {r.notes && <p className="mt-1 whitespace-pre-line text-sm text-muted">{r.notes}</p>}
            </Card>
          )}
          {r.location && (
            <Card icon={Store} title={t('contracts.facility')}>
              <dl className="grid gap-2 text-sm">
                <Pair k={t('common.name')} v={`${r.location.name} · ${r.location.code}`} />
                {r.location.town && <Pair k={t('patients.town')} v={`${r.location.town}${r.location.province ? ` (${r.location.province})` : ''}`} />}
                {r.location.phone && <Pair k={t('common.phone')} v={<a className="hover:underline" href={`tel:${r.location.phone.replace(/\s/g, '')}`}>{r.location.phone}</a>} />}
                {r.location.email && <Pair k={t('common.email')} v={<a className="hover:underline" href={`mailto:${r.location.email}`}>{r.location.email}</a>} />}
              </dl>
            </Card>
          )}
          {r.can.hqCancel && (
            <Button
              variant="ghost"
              className="justify-self-start text-danger"
              onClick={async () => {
                const reason = await confirm({ title: t('contracts.cancelQ', { number: r.number }), body: t('contracts.cancelBody'), confirmLabel: t('res.cancel'), danger: true, reason: { label: t('res.cancelReason'), minLength: 3 } });
                if (typeof reason === 'string') action.mutate({ action: 'cancel', message: reason });
              }}
            >
              <Ban />
              {t('contracts.cancel')}
            </Button>
          )}
        </div>
      </div>

      <RequestDocsDialog open={request} onOpenChange={setRequest} r={r} loading={action.isPending} onSend={(message) => action.mutate({ action: 'request_docs', message }, { onSuccess: () => setRequest(false) })} />
      <DeliveryDialog mode="ship" open={!!ship} onOpenChange={(o) => !o && setShip(null)} r={r} loading={action.isPending} onSend={(v) => action.mutate({ action: 'advance', to: 'shipped', ...v }, { onSuccess: () => setShip(null) })} />
      <DeliveryDialog mode="details" open={details} onOpenChange={setDetails} r={r} loading={action.isPending} onSend={(v) => action.mutate({ action: 'details', ...v }, { onSuccess: () => setDetails(false) })} />
      <RejectDocDialog doc={reject} onClose={() => setReject(null)} loading={review.isPending} onSend={(note) => review.mutate({ docId: reject!.id, status: 'rejected', note }, { onSuccess: () => setReject(null) })} />
    </div>
  );
}

function NextIcon({ to }: { to: ReservationStatus }) {
  const Icon = to === 'payment_pending' ? Wallet : to === 'in_production' ? Factory : to === 'ready_to_ship' ? PackageCheck : to === 'shipped' ? Truck : to === 'ready_for_delivery' ? Store : to === 'delivered' ? CheckCircle2 : Send;
  return <Icon />;
}

function Card({ icon: Icon, title, subtitle, children }: { icon: LucideIcon; title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="card">
      <header className="flex items-start gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
        <Icon className="mt-0.5 size-4 shrink-0 text-accent-text" />
        <div className="grid gap-0.5">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {subtitle && <p className="text-[12.5px] text-muted">{subtitle}</p>}
        </div>
      </header>
      <div className="p-[var(--pad-card)]">{children}</div>
    </section>
  );
}

function Pair({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-3">
      <dt className="text-muted">{k}</dt>
      <dd className="min-w-0 break-words">{v}</dd>
    </div>
  );
}

function PaymentCard({ r, onSave, saving }: { r: Reservation; onSave: (b: Record<string, unknown>) => void; saving: boolean }) {
  const { t } = useTranslation();
  const [edit, setEdit] = useState(false);
  const [status, setStatus] = useState(r.payment.status);
  const [deposit, setDeposit] = useState(centsToInput(r.payment.depositReceivedCents || null));
  const [fin, setFin] = useState(r.payment.financingStatus ?? 'not_requested');
  const [err, setErr] = useState('');
  useEffect(() => {
    setStatus(r.payment.status);
    setDeposit(centsToInput(r.payment.depositReceivedCents || null));
    setFin(r.payment.financingStatus ?? 'not_requested');
    setEdit(false);
  }, [r.lockVersion, r.payment.status, r.payment.depositReceivedCents, r.payment.financingStatus]);
  return (
    <section className="card">
      <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
        <Wallet className="size-4 text-accent-text" />
        <h2 className="flex-1 text-[15px] font-semibold">{t('res.step.payment')}</h2>
        {r.can.payment && !edit && (
          <Button variant="ghost" size="sm" onClick={() => setEdit(true)}>
            {t('contracts.updatePayment')}
          </Button>
        )}
      </header>
      <div className="p-[var(--pad-card)]">
        {edit ? (
          <div className="grid gap-3">
            <Field label={t('res.paymentStatus')}>
              {(id) => (
                <Select id={id} value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
                  {(['unpaid', 'deposit', 'paid'] as const).map((s) => (
                    <option key={s} value={s}>
                      {t(`res.payStatus.${s}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('res.depositReceived')} error={err}>
              {(id) => <MoneyInput id={id} value={deposit} onChange={setDeposit} invalid={!!err} />}
            </Field>
            {r.payment.method === 'installments' && (
              <Field label={t('res.financingStatus')}>
                {(id) => (
                  <Select id={id} value={fin} onChange={(e) => setFin(e.target.value as typeof fin)}>
                    {(['not_requested', 'pending', 'approved', 'rejected'] as const).map((s) => (
                      <option key={s} value={s}>
                        {t(`res.financing.${s}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setEdit(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={saving}
                onClick={() => {
                  const cents = deposit.trim() ? euroInputToCents(deposit) : 0;
                  if (cents === null) return setErr(t('validation.amount'));
                  if (cents > r.totalCents) return setErr(t('res.depositTooLarge'));
                  setErr('');
                  onSave({ paymentStatus: status, depositReceivedCents: cents, ...(r.payment.method === 'installments' ? { financingStatus: fin } : {}) });
                }}
              >
                {t('common.save')}
              </Button>
            </div>
          </div>
        ) : (
          <PaymentSummary r={r} />
        )}
        <div className="mt-4 border-t border-line pt-4">
          <ContractSummary r={r} />
        </div>
      </div>
    </section>
  );
}

function RequestDocsDialog({ open, onOpenChange, r, onSend, loading }: { open: boolean; onOpenChange: (o: boolean) => void; r: Reservation; onSend: (m: string) => void; loading: boolean }) {
  const { t } = useTranslation();
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (!open) return;
    const bad = r.documents.filter((d) => d.reviewStatus === 'rejected');
    setMsg(bad.length ? bad.map((d) => `• ${t(`res.docKind.${d.kind}`)}${d.reviewNote ? `: ${d.reviewNote}` : ''}`).join('\n') : '');
  }, [open, r.documents, t]);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('contracts.requestDocs')}
      description={t('contracts.requestBody', { shop: r.location?.name ?? '' })}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={msg.trim().length < 5} loading={loading} onClick={() => onSend(msg.trim())}>
            <Send />
            {t('contracts.sendRequest')}
          </Button>
        </>
      }
    >
      <Field label={t('contracts.requestMessage')} hint={t('contracts.requestHint')}>
        {(id) => <Textarea id={id} rows={5} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} autoFocus />}
      </Field>
    </Dialog>
  );
}

function RejectDocDialog({ doc, onClose, onSend, loading }: { doc: ReservationDocument | null; onClose: () => void; onSend: (note: string) => void; loading: boolean }) {
  const { t } = useTranslation();
  const [note, setNote] = useState('');
  const presets = ['blurry', 'cut', 'expired', 'wrong', 'unsigned'] as const;
  useEffect(() => setNote(''), [doc]);
  return (
    <Dialog
      open={!!doc}
      onOpenChange={(o) => !o && onClose()}
      title={doc ? t('contracts.rejectTitle', { doc: t(`res.docKind.${doc.kind}`) }) : ''}
      description={t('contracts.rejectBody')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" disabled={note.trim().length < 3} loading={loading} onClick={() => onSend(note.trim())}>
            <XCircle />
            {t('contracts.rejectDoc')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button key={p} type="button" onClick={() => setNote(t(`contracts.reason.${p}`))} className="rounded-full border border-line px-3 py-1 text-[12.5px] text-muted transition-colors hover:bg-surface-2 hover:text-fg">
              {t(`contracts.reason.${p}`)}
            </button>
          ))}
        </div>
        <Field label={t('contracts.rejectNote')}>{(id) => <Textarea id={id} rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} autoFocus />}</Field>
      </div>
    </Dialog>
  );
}

interface DeliveryValues {
  carrier: string | null;
  tracking: string | null;
  expectedDeliveryOn: string | null;
  serials: { lineId: string; right?: string; left?: string }[];
}

/**
 * Shipping and delivery details: the serial numbers of each hearing aid, the carrier and the expected date.
 * "ship" moves the order to shipped; "details" only saves them (at any point after approval).
 */
function DeliveryDialog({ mode, open, onOpenChange, r, onSend, loading }: { mode: 'ship' | 'details'; open: boolean; onOpenChange: (o: boolean) => void; r: Reservation; onSend: (v: DeliveryValues) => void; loading: boolean }) {
  const { t } = useTranslation();
  const [carrier, setCarrier] = useState('');
  const [tracking, setTracking] = useState('');
  const [when, setWhen] = useState('');
  const [serials, setSerials] = useState<Record<string, { right: string; left: string }>>({});
  const aids = r.lines.filter((l) => l.kind === 'hearing_aid');
  useEffect(() => {
    if (open) {
      setCarrier(r.shipping.carrier ?? '');
      setTracking(r.shipping.tracking ?? '');
      setWhen(toDateInput(r.shipping.expectedDeliveryOn));
      setSerials(Object.fromEntries(r.lines.map((l) => [l.id, { right: l.serialRight ?? '', left: l.serialLeft ?? '' }])));
    }
  }, [open, r.shipping, r.lines]);
  const bad = (v: string) => !!v.trim() && !SERIAL_PATTERN.test(v.trim());
  const invalid = aids.some((l) => bad(serials[l.id]?.right ?? '') || bad(serials[l.id]?.left ?? ''));
  const values = (): DeliveryValues => ({
    carrier: carrier.trim() || null,
    tracking: tracking.trim() || null,
    expectedDeliveryOn: when || null,
    serials: aids.map((l) => ({ lineId: l.id, ...(l.side !== 'left' ? { right: serials[l.id]?.right.trim() ?? '' } : {}), ...(l.side !== 'right' ? { left: serials[l.id]?.left.trim() ?? '' } : {}) })),
  });
  const changed = () => {
    const v = values();
    return (
      mode === 'ship' ||
      v.carrier !== r.shipping.carrier ||
      v.tracking !== r.shipping.tracking ||
      v.expectedDeliveryOn !== (r.shipping.expectedDeliveryOn ?? null) ||
      aids.some((l) => (serials[l.id]?.right.trim() || null) !== l.serialRight || (serials[l.id]?.left.trim() || null) !== l.serialLeft)
    );
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={mode === 'ship' ? t('contracts.shipTitle', { number: r.number }) : t('contracts.detailsTitle', { number: r.number })}
      description={mode === 'ship' ? t('contracts.shipBody', { shop: r.location?.name ?? '' }) : t('contracts.detailsBody', { shop: r.location?.name ?? '' })}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={loading} disabled={invalid} onClick={() => (changed() ? onSend(values()) : onOpenChange(false))}>
            <Truck />
            {mode === 'ship' ? t('contracts.advance.shipped') : t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {aids.length > 0 && (
          <fieldset className="grid gap-2.5">
            <legend className="mb-1 text-[13px] font-semibold">{t('delivery.serials')}</legend>
            {aids.flatMap((l) =>
              (l.side === 'both' ? (['right', 'left'] as const) : l.side === 'left' ? (['left'] as const) : (['right'] as const)).map((ear) => {
                const v = serials[l.id]?.[ear] ?? '';
                return (
                  <div key={`${l.id}-${ear}`} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_200px]">
                    <span className="flex min-w-0 items-center gap-2 text-sm">
                      <SideTag side={ear} />
                      <span className="truncate">{l.model ?? l.name}</span>
                    </span>
                    <Input
                      value={v}
                      onChange={(e) => setSerials((x) => ({ ...x, [l.id]: { right: x[l.id]?.right ?? '', left: x[l.id]?.left ?? '', [ear]: e.target.value } }))}
                      maxLength={40}
                      placeholder={t('delivery.serialPh')}
                      aria-label={`${t('delivery.serial')} · ${t(`res.side.${ear}`)} · ${l.name}`}
                      aria-invalid={bad(v) || undefined}
                      className={cn('font-mono', bad(v) && 'border-danger')}
                    />
                  </div>
                );
              }),
            )}
            <p className="text-xs text-subtle">{invalid ? <span className="text-danger">{t('delivery.serialInvalid')}</span> : t('delivery.serialHint')}</p>
          </fieldset>
        )}
        <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
          <Field label={t('res.carrier')}>{(id) => <Input id={id} value={carrier} onChange={(e) => setCarrier(e.target.value)} maxLength={80} />}</Field>
          <Field label={t('res.tracking')}>{(id) => <Input id={id} value={tracking} onChange={(e) => setTracking(e.target.value)} maxLength={120} className="font-mono" />}</Field>
          <Field label={t('res.expected')} hint={t('contracts.expectedHint')} className="sm:col-span-2">
            {(id) => <Input id={id} type="date" value={when} onChange={(e) => setWhen(e.target.value)} className="w-[180px]" />}
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

