import type { ContractSignature } from '@oto/shared';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  ExternalLink,
  Factory,
  FileText,
  FileWarning,
  Headphones,
  Inbox,
  PackageCheck,
  Search,
  Send,
  ShieldCheck,
  Store,
  Truck,
  XCircle,
  type LucideIcon,
  FileSignature,
} from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import type { DeliveryStage, ReservationDoc, ReservationStatus } from '@oto/shared';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/overlay';
import { post } from '@/lib/api';
import { date, dateTime, money, relative } from '@/lib/format';
import { bytes, cn } from '@/lib/utils';
import { EAR_COLOR } from './Audiogram';
import { fullName, PatientInitials } from './patients';
import type { PatientBrief } from './types';

// ---------------------------------------------------------------------------
// Types (as the API returns them)

export type Side = 'right' | 'left' | 'both';

export interface ReservationLine {
  id: string;
  itemId: string | null;
  kind: 'hearing_aid' | 'accessory';
  side: Side | null;
  quantity: number;
  code: string;
  name: string;
  brand: string | null;
  model: string | null;
  technologyLevel: string | null;
  listPriceCents: number;
  vatIncluded: boolean | null;
  vatRate: number | null;
  unitCents: number;
  serialRight: string | null;
  serialLeft: string | null;
  imageUrl: string | null;
}

export interface ReservationDocument {
  id: string;
  kind: ReservationDoc | 'delivery';
  page: number;
  filename: string;
  mime: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  qualityFlags: string[];
  reviewStatus: 'pending' | 'accepted' | 'rejected';
  reviewNote: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  uploadedByName: string | null;
  createdAt: string;
  url: string;
}

export interface ReservationEvent {
  id: string;
  kind: string;
  fromStatus: string | null;
  toStatus: string | null;
  body: string | null;
  data: Record<string, unknown> | null;
  actorName: string | null;
  createdAt: string;
}

export interface Check {
  code: 'patient' | 'patient_invalid' | 'lines_none' | 'payment' | 'payment_invalid' | 'contract' | 'doc' | 'doc_rejected';
  field?: string;
}

export interface ContractPatient {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  age: number | null;
  birthDate: string | null;
  birthPlace: string | null;
  taxCode: string | null;
  email: string | null;
  addressLine: string | null;
  streetNumber: string | null;
  town: string | null;
  province: string | null;
  postcode: string | null;
  lockVersion: number;
}

export interface Reservation {
  id: string;
  number: string | null;
  status: ReservationStatus;
  statusChangedAt: string;
  createdAt: string;
  submittedAt: string | null;
  firstSubmittedAt: string | null;
  approvedAt: string | null;
  deliveredAt: string | null;
  lockVersion: number;
  subtotalCents: number;
  discountCents: number;
  discountReason: string | null;
  discountByName: string | null;
  totalCents: number;
  payment: {
    method: 'cash' | 'bank_transfer' | 'cheque' | 'installments' | 'other' | null;
    other: string | null;
    financingProvider: string | null;
    installmentsCount: number | null;
    installmentCents: number | null;
    initialDepositCents: number | null;
    financingStatus: 'not_requested' | 'pending' | 'approved' | 'rejected' | null;
    depositReceivedCents: number;
    balanceCents: number;
    status: 'unpaid' | 'deposit' | 'paid';
    notes: string | null;
  };
  requirements: string | null;
  notes: string | null;
  /** The ODIENS form's own boxes and the patient's signatures. */
  contract: {
    prescriptionSource: 'televisita' | 'cliente' | null;
    insurance: boolean | null;
    aslPractice: boolean;
    asl: string | null;
    audioprosthetist: string | null;
    signedAt: string | null;
    signMethod: 'screen' | 'paper' | null;
    requiredSignatures: ContractSignature[];
    pdfUrl: string;
  };
  requestMessage: string | null;
  shipping: { carrier: string | null; tracking: string | null; expectedDeliveryOn: string | null; shippedAt: string | null };
  delivery: {
    stage: DeliveryStage | null;
    productionStartedAt: string | null;
    deliveredOn: string | null;
    confirmedByName: string | null;
    delayed: boolean;
    receiptRequired: boolean;
    documents: ReservationDocument[];
  };
  cancelReason: string | null;
  createdByName: string | null;
  submittedByName: string | null;
  approvedByName: string | null;
  patient: ContractPatient | null;
  patientSnapshot: Partial<ContractPatient> | null;
  location: { id: string; code: string; name: string; town: string | null; province: string | null; phone: string | null; email: string | null } | null;
  screening: { id: string; number: string; outcome: string | null; completedAt: string | null } | null;
  lines: ReservationLine[];
  documents: ReservationDocument[];
  events: ReservationEvent[];
  requiredDocs: ReservationDoc[];
  checks: Check[];
  can: {
    edit: boolean;
    discount: boolean;
    submit: boolean;
    cancel: boolean;
    deleteDraft: boolean;
    confirmDelivery: boolean;
    deliveryDocs: boolean;
    deleteDeliveryDocs: boolean;
    receipt: boolean;
    deliveryDetails: boolean;
    review: boolean;
    advance: ReservationStatus[];
    hqCancel: boolean;
    payment: boolean;
  };
}

export interface ReservationRow {
  id: string;
  number: string | null;
  status: ReservationStatus;
  totalCents: number;
  paymentStatus: string;
  sides: (Side | null)[];
  products: string[];
  statusChangedAt: string;
  submittedAt: string | null;
  createdAt: string;
  patient: PatientBrief;
  location: { id: string; name: string; code: string; town: string | null };
}

// ---------------------------------------------------------------------------
// Status

const STATUS_TONE: Record<ReservationStatus, Tone> = {
  draft: 'neutral',
  submitted: 'accent',
  under_review: 'accent',
  docs_required: 'warning',
  approved: 'success',
  payment_pending: 'warning',
  in_production: 'accent',
  ready_to_ship: 'accent',
  shipped: 'accent',
  ready_for_delivery: 'success',
  delivered: 'success',
  cancelled: 'neutral',
};

export function ReservationStatusBadge({ status, className }: { status: ReservationStatus; className?: string }) {
  const { t } = useTranslation();
  return (
    <Badge tone={STATUS_TONE[status]} dot={status !== 'draft' && status !== 'cancelled' && status !== 'delivered'} className={className}>
      {t(`res.status.${status}`)}
    </Badge>
  );
}

/** The journey the patient's hearing aids take, as seen from the facility. */
const TRACK: { id: string; icon: LucideIcon; covers: ReservationStatus[] }[] = [
  { id: 'sent', icon: Send, covers: ['submitted'] },
  { id: 'review', icon: Search, covers: ['under_review', 'docs_required'] },
  { id: 'approved', icon: ShieldCheck, covers: ['approved', 'payment_pending'] },
  { id: 'production', icon: Factory, covers: ['in_production', 'ready_to_ship'] },
  { id: 'shipped', icon: Truck, covers: ['shipped'] },
  { id: 'arrived', icon: Store, covers: ['ready_for_delivery'] },
  { id: 'delivered', icon: PackageCheck, covers: ['delivered'] },
];

export function StatusTracker({ r }: { r: Pick<Reservation, 'status' | 'events'> }) {
  const { t } = useTranslation();
  if (r.status === 'cancelled' || r.status === 'draft') return null;
  const current = TRACK.findIndex((s) => s.covers.includes(r.status));
  // When the order first reached each step (as the delivery card shows it).
  const reachedAt = (s: (typeof TRACK)[number]) => r.events.find((e) => e.toStatus && s.covers.includes(e.toStatus as ReservationStatus))?.createdAt;
  return (
    <ol className="scroll-thin -mx-1 flex gap-1 overflow-x-auto px-1 pb-1" aria-label={t('res.trackerLabel')}>
      {TRACK.map((s, i) => {
        const done = i < current || r.status === 'delivered';
        const now = i === current && r.status !== 'delivered';
        const warn = now && (r.status === 'docs_required' || r.status === 'payment_pending');
        const Icon = s.icon;
        const at = reachedAt(s);
        return (
          <li key={s.id} className="flex min-w-[104px] flex-1 flex-col items-center gap-1.5 text-center" aria-current={now ? 'step' : undefined}>
            <div className="flex w-full items-center">
              <span className={cn('h-0.5 flex-1 rounded-full', i === 0 ? 'opacity-0' : done || now ? 'bg-accent' : 'bg-line')} />
              <span
                className={cn(
                  'grid size-9 shrink-0 place-items-center rounded-full border-2 transition-colors',
                  done && 'border-accent bg-accent text-accent-fg',
                  now && !warn && 'border-accent bg-accent-soft text-accent-text ring-4 ring-accent/15',
                  warn && 'border-warning bg-warning-soft text-[oklch(0.5_0.12_70)] ring-4 ring-warning/15',
                  !done && !now && 'border-line bg-surface text-subtle',
                )}
              >
                {done ? <Check className="size-4" strokeWidth={3} /> : <Icon className="size-4" />}
              </span>
              <span className={cn('h-0.5 flex-1 rounded-full', i === TRACK.length - 1 ? 'opacity-0' : done ? 'bg-accent' : 'bg-line')} />
            </div>
            <span className={cn('text-[12px] font-semibold leading-tight', !done && !now && 'text-subtle')}>{warn ? t(`res.status.${r.status}`) : t(`res.track.${s.id}`)}</span>
            <span className="text-[11px] leading-tight text-subtle">{at && (done || now) ? dateTime(at) : ' '}</span>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// Products and money

export function SideTag({ side, className }: { side: Side | null; className?: string }) {
  const { t } = useTranslation();
  if (!side) return null;
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-surface-3 px-1.5 py-px text-[11px] font-semibold text-muted', className)}>
      {side === 'both' ? (
        <span className="flex -space-x-0.5">
          <span className="size-2 rounded-full ring-1 ring-surface" style={{ background: EAR_COLOR.right }} />
          <span className="size-2 rounded-full ring-1 ring-surface" style={{ background: EAR_COLOR.left }} />
        </span>
      ) : (
        <span className="size-2 rounded-full" style={{ background: EAR_COLOR[side] }} />
      )}
      {t(`res.side.${side}`)}
    </span>
  );
}

export function LineThumb({ src, size = 44 }: { src: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="grid shrink-0 place-items-center overflow-hidden rounded-xl bg-white ring-1 ring-line" style={{ width: size, height: size }}>
      {src && !broken ? <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} className="size-full object-contain p-0.5" /> : <PackageCheck className="size-1/2 text-[oklch(0.6_0.05_250)]" />}
    </span>
  );
}

export function LinesList({ lines }: { lines: ReservationLine[] }) {
  const { t } = useTranslation();
  if (!lines.length) return <p className="py-6 text-center text-sm text-muted">{t('res.noLines')}</p>;
  return (
    <ul className="divide-y divide-line">
      {lines.map((l) => (
        <li key={l.id} className="flex items-center gap-3 py-3">
          <LineThumb src={l.imageUrl} />
          <span className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1 gap-0.5">
            <span className="truncate text-sm font-medium">{l.name}</span>
            <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
              {l.kind === 'hearing_aid' ? <SideTag side={l.side} /> : <span>{t('res.accessory')}</span>}
              {l.technologyLevel && <span>· {l.technologyLevel}</span>}
              <span className="text-subtle">· {l.code}</span>
            </span>
          </span>
          <span className="grid shrink-0 text-right">
            <span className="text-sm font-semibold tabular-nums">{money(l.unitCents * l.quantity)}</span>
            {l.quantity > 1 && <span className="text-xs text-muted tabular-nums">{t('res.qtyTimes', { count: l.quantity, price: money(l.unitCents) })}</span>}
            {l.vatIncluded === null && <span className="text-[11px] font-medium text-[color-mix(in_oklch,var(--warning)_75%,var(--fg))]">{t('vat.unknown')}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Totals({ r, compact }: { r: Pick<Reservation, 'subtotalCents' | 'discountCents' | 'discountReason' | 'totalCents' | 'payment'>; compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-1.5 text-sm', !compact && 'rounded-xl bg-surface-2 p-3.5')}>
      <dl className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
      <div className="flex justify-between gap-3">
        <dt className="text-muted">{t('res.subtotal')}</dt>
        <dd className="tabular-nums">{money(r.subtotalCents)}</dd>
      </div>
      {r.discountCents > 0 && (
        <div className="flex justify-between gap-3">
          <dt className="min-w-0 truncate text-muted">
            {t('res.discount')}
            {r.discountReason && <span className="text-subtle"> · {r.discountReason}</span>}
          </dt>
          <dd className="tabular-nums text-success">−{money(r.discountCents)}</dd>
        </div>
      )}
      <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-line pt-2">
        <dt className="font-semibold">{t('res.total')}</dt>
        <dd className="text-[20px] font-semibold tracking-tight tabular-nums">{money(r.totalCents)}</dd>
      </div>
      </dl>
      <p className="text-[11.5px] text-subtle">{t('res.vatNote')}</p>
      {r.payment.depositReceivedCents > 0 && (
        <dl className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{t('res.depositReceived')}</dt>
            <dd className="tabular-nums">{money(r.payment.depositReceivedCents)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{t('res.balance')}</dt>
            <dd className="font-medium tabular-nums">{money(r.payment.balanceCents)}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}

/** The ODIENS contract at a glance: the form's boxes, whether the customer signed, and the PDF. */
export function ContractSummary({ r }: { r: Pick<Reservation, 'contract' | 'documents'> }) {
  const { t } = useTranslation();
  const c = r.contract;
  const signed = c.signMethod === 'screen' && !!c.signedAt;
  const paper = r.documents.some((d) => d.kind === 'contract');
  const rows: [string, ReactNode][] = [
    [t('res.contract.prescription'), c.prescriptionSource ? t(`res.contract.prescriptionValue.${c.prescriptionSource}`) : '—'],
    [t('res.contract.insurance'), c.insurance === null ? '—' : t(c.insurance ? 'res.contract.insuranceYes' : 'res.contract.insuranceNo')],
  ];
  if (c.aslPractice || c.asl) rows.push([t('res.contract.asl'), [c.aslPractice ? t('res.contract.aslPractice') : null, c.asl].filter(Boolean).join(' · ')]);
  if (c.audioprosthetist) rows.push([t('res.contract.audioprosthetist'), c.audioprosthetist]);
  rows.push([t('res.contract.signTitle'), signed ? t('res.contract.signedBody', { date: dateTime(c.signedAt!) }) : paper ? t('res.contract.paperDone') : '—']);
  return (
    <div className="grid gap-3">
      <dl className="grid gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-[auto_minmax(0,1fr)]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      <a href={c.pdfUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 justify-self-start text-[13px] font-medium text-accent-text hover:underline">
        <FileSignature className="size-4" />
        {signed ? t('res.contract.downloadSigned') : t('res.contract.preview')}
      </a>
    </div>
  );
}

export function PaymentSummary({ r }: { r: Pick<Reservation, 'payment'> }) {
  const { t } = useTranslation();
  const p = r.payment;
  if (!p.method) return <p className="text-sm text-muted">{t('res.paymentMissing')}</p>;
  const rows: [string, ReactNode][] = [[t('res.payMethod'), p.method === 'other' && p.other ? `${t('res.method.other')}: ${p.other}` : t(`res.method.${p.method}`)]];
  if (p.method === 'installments') {
    if (p.financingProvider) rows.push([t('res.financingProvider'), p.financingProvider]);
    if (p.installmentsCount) rows.push([t('res.installments'), t('res.installmentsValue', { count: p.installmentsCount, amount: money(p.installmentCents ?? 0) })]);
    if (p.initialDepositCents) rows.push([t('res.initialDeposit'), money(p.initialDepositCents)]);
    if (p.financingStatus) rows.push([t('res.financingStatus'), t(`res.financing.${p.financingStatus}`)]);
  }
  rows.push([t('res.paymentStatus'), <PaymentBadge key="s" status={p.status} />]);
  if (p.notes) rows.push([t('res.paymentNotes'), p.notes]);
  return (
    <dl className="grid gap-2 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[132px_minmax(0,1fr)] gap-3">
          <dt className="text-muted">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PaymentBadge({ status }: { status: 'unpaid' | 'deposit' | 'paid' | string }) {
  const { t } = useTranslation();
  return <Badge tone={status === 'paid' ? 'success' : status === 'deposit' ? 'accent' : 'neutral'}>{t(`res.payStatus.${status}`)}</Badge>;
}

// ---------------------------------------------------------------------------
// Documents

export const DOC_ORDER: ReservationDoc[] = ['contract', 'id_front', 'id_back', 'tax_front', 'tax_back', 'prescription', 'consent', 'ear_right', 'ear_left', 'other'];

export function DocReviewBadge({ d }: { d: Pick<ReservationDocument, 'reviewStatus'> }) {
  const { t } = useTranslation();
  if (d.reviewStatus === 'accepted')
    return (
      <Badge tone="success" className="gap-1">
        <CheckCircle2 className="size-3" />
        {t('res.doc.accepted')}
      </Badge>
    );
  if (d.reviewStatus === 'rejected')
    return (
      <Badge tone="danger" className="gap-1">
        <XCircle className="size-3" />
        {t('res.doc.rejected')}
      </Badge>
    );
  return <Badge tone="neutral">{t('res.doc.pending')}</Badge>;
}

/** Thumbnail of an uploaded document: the photo itself, or a PDF tile. */
export function DocThumb({ d, onOpen, className }: { d: ReservationDocument; onOpen: () => void; className?: string }) {
  const { t } = useTranslation();
  const [broken, setBroken] = useState(false);
  const isImage = d.mime.startsWith('image/');
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn('group relative grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-xl border border-line bg-surface-2 outline-none transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-accent', className)}
      aria-label={t('res.doc.open', { name: t(`res.docKind.${d.kind}`) })}
    >
      {isImage && !broken ? (
        <img src={d.url} alt="" loading="lazy" onError={() => setBroken(true)} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
      ) : (
        <span className="grid place-items-center gap-1 text-muted">
          <FileText className="size-8 text-[oklch(0.6_0.15_25)]" />
          <span className="text-[11px] font-semibold uppercase">{d.mime === 'application/pdf' ? 'PDF' : bytes(d.sizeBytes)}</span>
        </span>
      )}
      {d.qualityFlags.length > 0 && d.reviewStatus !== 'accepted' && (
        <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-warning px-1.5 py-0.5 text-[10.5px] font-bold text-white shadow-sm">
          <AlertTriangle className="size-3" />
          {t(`res.quality.${d.qualityFlags[0]}`)}
        </span>
      )}
    </button>
  );
}

/** Full-size view of one document, with its review state. */
export function DocViewer({ d, onClose, actions }: { d: ReservationDocument | null; onClose: () => void; actions?: (d: ReservationDocument) => ReactNode }) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={!!d}
      onOpenChange={(o) => !o && onClose()}
      size="xl"
      title={d ? `${t(`res.docKind.${d.kind}`)}${d.page > 1 || ['contract', 'prescription', 'consent', 'other', 'delivery'].includes(d.kind) ? ` · ${t('res.doc.page', { n: d.page })}` : ''}` : ''}
      description={d ? `${d.uploadedByName ?? ''} · ${dateTime(d.createdAt)}${d.width ? ` · ${d.width}×${d.height}` : ''} · ${bytes(d.sizeBytes)}` : undefined}
      footer={
        d && (
          <>
            <Button variant="ghost" asChild>
              <a href={d.url} target="_blank" rel="noopener">
                <ExternalLink />
                {t('res.doc.newTab')}
              </a>
            </Button>
            <Button variant="ghost" asChild>
              <a href={`${d.url}?download=1`}>
                <Download />
                {t('res.doc.download')}
              </a>
            </Button>
            {actions?.(d)}
          </>
        )
      }
    >
      {d && (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <DocReviewBadge d={d} />
            {d.reviewedByName && <span className="text-xs text-muted">{t('res.doc.reviewedBy', { name: d.reviewedByName, when: dateTime(d.reviewedAt) })}</span>}
          </div>
          {d.reviewNote && (
            <p className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
              <FileWarning className="mt-0.5 size-4 shrink-0" />
              {d.reviewNote}
            </p>
          )}
          {d.qualityFlags.length > 0 && (
            <p className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-[13px] text-[oklch(0.42_0.1_70)] dark:text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {t('res.quality.uploadedWith', { issues: d.qualityFlags.map((f) => t(`res.quality.${f}`)).join(', ') })}
            </p>
          )}
          {d.mime.startsWith('image/') ? (
            <div className="grid place-items-center rounded-xl bg-[repeating-conic-gradient(var(--surface-2)_0_25%,var(--surface)_0_50%)] bg-[length:16px_16px] p-2">
              <img src={d.url} alt={t(`res.docKind.${d.kind}`)} className="max-h-[60vh] w-auto rounded-lg object-contain shadow-sm" />
            </div>
          ) : (
            <div className="grid place-items-center gap-3 rounded-xl border border-dashed border-line py-14 text-center">
              <FileText className="size-10 text-[oklch(0.6_0.15_25)]" />
              <p className="text-sm text-muted">{t('res.doc.pdfHint')}</p>
              <Button variant="secondary" asChild>
                <a href={d.url} target="_blank" rel="noopener">
                  <ExternalLink />
                  {t('res.doc.openPdf')}
                </a>
              </Button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** Every uploaded document, grouped by kind, read-only (with optional per-document actions). */
export function DocumentGrid({ docs, required, actions, extra }: { docs: ReservationDocument[]; required: ReservationDoc[]; actions?: (d: ReservationDocument) => ReactNode; extra?: (d: ReservationDocument) => ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<ReservationDocument | null>(null);
  const kinds = DOC_ORDER.filter((k) => required.includes(k) || docs.some((d) => d.kind === k));
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {kinds.flatMap((k) => {
          const list = docs.filter((d) => d.kind === k);
          if (!list.length)
            return [
              <div key={k} className="grid gap-1.5">
                <div className="grid aspect-[4/3] place-items-center rounded-xl border border-dashed border-danger/40 bg-danger-soft/40 text-center text-xs font-medium text-danger">{t('res.doc.missing')}</div>
                <span className="truncate text-[12.5px] font-medium">{t(`res.docKind.${k}`)}</span>
              </div>,
            ];
          return list.map((d) => (
            <div key={d.id} className="grid gap-1.5">
              <DocThumb d={d} onOpen={() => setOpen(d)} />
              <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-1.5 gap-y-1">
                <span className="min-w-0 text-[12.5px] font-medium leading-snug">
                  {t(`res.docKind.${k}`)}
                  {list.length > 1 && <span className="text-subtle"> · {d.page}</span>}
                </span>
                <DocReviewBadge d={d} />
              </span>
              {extra?.(d)}
            </div>
          ));
        })}
      </div>
      <DocViewer d={open ? (docs.find((x) => x.id === open.id) ?? null) : null} onClose={() => setOpen(null)} actions={actions} />
    </>
  );
}

// ---------------------------------------------------------------------------
// History

const EVENT_ICON: Record<string, LucideIcon> = { created: FileText, submitted: Send, resubmitted: Send, cancelled: Ban, docs_required: FileWarning, discount: CheckCircle2, payment: CheckCircle2, status: ChevronRight, details: Truck };

export function EventTimeline({ events }: { events: ReservationEvent[] }) {
  const { t } = useTranslation();
  return (
    <ol className="relative grid gap-4 before:absolute before:bottom-2 before:left-[13px] before:top-2 before:w-px before:bg-line">
      {[...events].reverse().map((e) => {
        const Icon = EVENT_ICON[e.kind] ?? ChevronRight;
        const label =
          e.kind === 'status' && e.toStatus
            ? t('res.event.status', { status: t(`res.status.${e.toStatus}`) })
            : e.kind === 'discount'
              ? t('res.event.discount', { amount: money(Number(e.data?.cents ?? 0)) })
              : t(`res.event.${e.kind}`, { defaultValue: e.kind });
        const shipped = e.toStatus === 'shipped' && e.data?.carrier ? `${String(e.data.carrier)}${e.data.tracking ? ` · ${String(e.data.tracking)}` : ''}` : null;
        const detail =
          e.kind === 'details'
            ? [
                e.data?.expectedDeliveryOn ? t('res.event.detailsDate', { date: date(String(e.data.expectedDeliveryOn)) }) : null,
                e.data?.serials ? t('res.event.detailsSerials', { count: Number(e.data.serials) }) : null,
                e.data?.carrier || e.data?.tracking ? [e.data?.carrier, e.data?.tracking].filter(Boolean).map(String).join(' · ') : null,
              ]
                .filter(Boolean)
                .join(' · ') || null
            : e.toStatus === 'delivered' && e.data?.deliveredOn
              ? t('res.event.deliveredOn', { date: date(String(e.data.deliveredOn)) })
              : null;
        return (
          <li key={e.id} className="relative flex gap-3">
            <span className="z-[1] grid size-7 shrink-0 place-items-center rounded-full border border-line bg-surface text-muted">
              <Icon className="size-3.5" />
            </span>
            <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-0.5 pt-0.5">
              <p className="text-[13.5px] font-medium leading-snug">{label}</p>
              {(e.body || shipped || detail) && <p className="whitespace-pre-line break-words text-[13px] text-muted">{[e.body ?? shipped, detail].filter(Boolean).join('\n')}</p>}
              <p className="text-xs text-subtle">
                {e.actorName ?? '—'} · {dateTime(e.createdAt)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// Lists

export function ReservationLineItem({ r, to, showLocation }: { r: ReservationRow; to: string; showLocation?: boolean }) {
  const { t } = useTranslation();
  return (
    <Link to={to} className="group flex items-center gap-3 px-[var(--pad-card)] py-3 transition-colors hover:bg-surface-2">
      <PatientInitials p={r.patient} size={40} />
      <span className="grid min-w-0 grid-cols-[minmax(0,1fr)] flex-1 gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{fullName(r.patient)}</span>
          <span className="hidden shrink-0 text-xs text-subtle sm:inline">{r.number ?? t('res.draftNumber')}</span>
        </span>
        <span className="truncate text-xs text-muted">
          {r.products.length ? r.products.join(', ') : t('res.noLinesShort')}
          {r.sides.length > 0 && ` · ${r.sides.includes('both') || (r.sides.includes('right') && r.sides.includes('left')) ? t('res.binaural') : t(`res.side.${r.sides[0]}`)}`}
          {showLocation && ` · ${r.location.name}`}
        </span>
      </span>
      <span className="hidden shrink-0 text-right sm:grid">
        <span className="text-sm font-semibold tabular-nums">{money(r.totalCents)}</span>
        <span className="text-xs text-subtle">{relative(r.statusChangedAt)}</span>
      </span>
      <ReservationStatusBadge status={r.status} className="shrink-0" />
      <ChevronRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

export function EmptyReservations({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="grid place-items-center gap-3 px-6 py-14 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent-text">
        <Inbox className="size-5" />
      </span>
      <div className="grid gap-1">
        <p className="font-semibold">{title}</p>
        {body && <p className="max-w-sm text-sm text-muted">{body}</p>}
      </div>
      {action}
    </div>
  );
}

/** Patient details as fixed on the contract (the snapshot once sent, the live record while a draft). */
export function ContractPatientCard({ r }: { r: Pick<Reservation, 'patient' | 'patientSnapshot'> }) {
  const { t } = useTranslation();
  const p = (r.patientSnapshot ?? r.patient ?? {}) as Partial<ContractPatient>;
  const address = [p.addressLine && `${p.addressLine}${p.streetNumber ? ` ${p.streetNumber}` : ''}`, [p.postcode, p.town, p.province && `(${p.province})`].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const rows: [string, string | null | undefined, boolean?][] = [
    [t('patients.birth'), [p.birthDate && date(p.birthDate), p.birthPlace].filter(Boolean).join(' · ') || null],
    [t('patients.taxCode'), p.taxCode, true],
    [t('patients.address'), address || null],
    [t('patients.phone'), p.phone],
    [t('patients.email'), p.email],
  ];
  return (
    <dl className="grid gap-2 text-sm">
      {rows.map(([k, v, mono]) => (
        <div key={k} className="grid grid-cols-[112px_minmax(0,1fr)] gap-3">
          <dt className="text-muted">{k}</dt>
          <dd className={cn('min-w-0 break-words', !v && 'text-subtle', mono && 'font-mono text-[13px]')}>{v || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Starts a reservation for a patient (from a screening or a teleaudiology report) and opens it. */
export function useStartReservation() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { patientId: string; screeningId?: string | null }) => post<{ reservation: Reservation }>('/api/centre/reservations', v),
    onSuccess: (r) => {
      qc.setQueryData(['reservation', r.reservation.id], r.reservation);
      void qc.invalidateQueries({ queryKey: ['reservations'] });
      navigate(`/centre/reservations/${r.reservation.id}`);
    },
  });
}

/** The way into a reservation once a patient has a result: shown under a teleaudiology report and in the patient file. */
export function ReserveCta({ patientId, screeningId, open }: { patientId: string; screeningId?: string | null; open?: { id: string; number: string | null; status: ReservationStatus } | null }) {
  const { t } = useTranslation();
  const start = useStartReservation();
  if (open) {
    return (
      <Link to={`/centre/reservations/${open.id}`} className="flex items-center justify-between gap-3 rounded-2xl border border-[oklch(0.5_0.13_255/0.35)] bg-[oklch(0.5_0.13_255/0.08)] px-5 py-4 transition-colors hover:bg-[oklch(0.5_0.13_255/0.13)]">
        <span className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[oklch(0.5_0.13_255)] text-white">
            <Headphones className="size-5" />
          </span>
          <span className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
            <span className="truncate font-semibold">{t('res.openAlready', { number: open.number ?? t('res.draftNumber') })}</span>
            <span className="text-xs text-muted">{t(`res.status.${open.status}`)}</span>
          </span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted" />
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={() => start.mutate({ patientId, screeningId })}
      disabled={start.isPending}
      className="group flex w-full items-center justify-between gap-3 rounded-2xl bg-[oklch(0.5_0.13_255)] px-5 py-4 text-left text-white shadow-md transition-all hover:-translate-y-0.5 hover:shadow-lg disabled:opacity-70"
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15">
          <Headphones className="size-5" />
        </span>
        <span className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
          <span className="font-semibold">{t('res.ctaTitle')}</span>
          <span className="text-[13px] text-white/80">{t('res.ctaBody')}</span>
        </span>
      </span>
      <ChevronRight className="size-5 shrink-0 transition-transform group-hover:translate-x-0.5" />
    </button>
  );
}

// ---------------------------------------------------------------------------
// Delivery (module 05)

/** The hearing aids one by one, with the ear and the serial number (a binaural kit is two devices). */
export function SerialList({ lines }: { lines: ReservationLine[] }) {
  const { t } = useTranslation();
  const devices = lines
    .filter((l) => l.kind === 'hearing_aid')
    .flatMap((l) => (l.side === 'both' ? (['right', 'left'] as const) : [l.side]).map((ear) => ({ key: `${l.id}-${ear}`, ear, name: l.model ?? l.name, serial: ear === 'right' ? l.serialRight : ear === 'left' ? l.serialLeft : null })));
  if (!devices.length) return null;
  return (
    <ul className="grid gap-1.5">
      {devices.map((d) => (
        <li key={d.key} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px]">
          {d.ear && <SideTag side={d.ear} />}
          <span className="min-w-0 truncate">{d.name}</span>
          <span className={cn('ml-auto font-mono text-[12.5px]', d.serial ? '' : 'font-sans text-subtle')}>{d.serial ?? t('delivery.serialLater')}</span>
        </li>
      ))}
    </ul>
  );
}

/** Where the order is: carrier, dates and serial numbers, as head office records them. */
export function DeliveryFacts({ r }: { r: Reservation }) {
  const { t } = useTranslation();
  const rows: [string, ReactNode][] = [];
  if (r.delivery.productionStartedAt) rows.push([t('delivery.step.production'), date(r.delivery.productionStartedAt)]);
  if (r.shipping.shippedAt) rows.push([t('delivery.step.shipped'), date(r.shipping.shippedAt)]);
  if (r.shipping.carrier) rows.push([t('res.carrier'), r.shipping.carrier]);
  if (r.shipping.tracking) rows.push([t('res.tracking'), <span key="tr" className="font-mono text-[13px]">{r.shipping.tracking}</span>]);
  if (r.delivery.deliveredOn)
    rows.push([
      t('delivery.step.delivered'),
      <span key="dl">
        {date(r.delivery.deliveredOn)}
        {r.delivery.confirmedByName && <span className="text-muted"> · {r.delivery.confirmedByName}</span>}
      </span>,
    ]);
  else if (r.shipping.expectedDeliveryOn)
    rows.push([
      t('res.expected'),
      <span key="ex" className={cn('inline-flex flex-wrap items-center gap-1.5', r.delivery.delayed && 'font-semibold text-danger')}>
        {date(r.shipping.expectedDeliveryOn)}
        {r.delivery.delayed && (
          <Badge tone="danger" className="gap-1">
            <AlertTriangle className="size-3" />
            {t('delivery.late')}
          </Badge>
        )}
      </span>,
    ]);
  return (
    <div className="grid gap-3">
      {rows.length > 0 ? (
        <dl className="grid gap-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[112px_minmax(0,1fr)] gap-3">
              <dt className="text-muted">{k}</dt>
              <dd className="min-w-0 break-words">{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-muted">{t('delivery.noDetails')}</p>
      )}
      <div className="grid gap-1.5 border-t border-line pt-3">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-subtle">{t('delivery.serials')}</p>
        <SerialList lines={r.lines} />
      </div>
    </div>
  );
}

/** The receipt the patient signs, as a PDF in the reader's language. */
export function receiptUrl(id: string, lang: string, download = false) {
  return `/api/reservations/${id}/delivery-receipt?lang=${lang.startsWith('en') ? 'en' : 'it'}${download ? '&download=1' : ''}`;
}

/** The signed delivery receipt, read-only (head office). */
export function ReceiptDocs({ docs }: { docs: ReservationDocument[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<ReservationDocument | null>(null);
  if (!docs.length) return <p className="text-sm text-muted">{t('delivery.receipt.none')}</p>;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        {docs.map((d) => (
          <div key={d.id} className="grid gap-1">
            <DocThumb d={d} onOpen={() => setOpen(d)} />
            <span className="text-[12px] text-muted">
              {t('res.doc.page', { n: d.page })} · {d.uploadedByName ?? '—'}
            </span>
          </div>
        ))}
      </div>
      <DocViewer d={open} onClose={() => setOpen(null)} />
    </>
  );
}
