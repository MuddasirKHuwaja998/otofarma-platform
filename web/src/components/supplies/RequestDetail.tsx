import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Ban, Check, CheckCircle2, CircleDot, Lock, MapPin, MessageSquare, PackageCheck, Phone, RotateCcw, Send, Truck, User, X } from 'lucide-react';
import { m as motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Avatar, EmptyState, Skeleton, SwitchField } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { ApiError, get, newIdempotencyKey, post } from '@/lib/api';
import { date, dateTime, relative } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FulfilmentBar, ItemIcon, PriorityBadge, QtyStepper, SupplyStatusBadge } from './shared';

interface Line {
  id: string;
  itemId: string;
  code: string;
  name: string;
  kind: string;
  unit: string;
  qtyRequested: number;
  qtyApproved: number | null;
  decisionReason: string | null;
  qtyShipped: number;
  qtyReceived: number;
  qtyIssue: number;
  qtyWrittenOff: number;
  toShip: number;
  warehouseStock?: number;
  reserved?: number;
  available?: number;
}
interface Shipment {
  id: string;
  number: string;
  status: string;
  carrier: string | null;
  tracking: string | null;
  ddtNumber: string | null;
  note: string | null;
  shippedAt: string;
  shippedByName: string | null;
  receivedAt: string | null;
  receivedByName: string | null;
  receiptNote: string | null;
  hasIssue: boolean;
  lines: { id: string; lineId: string; quantity: number; qtyAccepted: number | null }[];
}
interface EventRow {
  id: string;
  kind: string;
  body: string | null;
  internal: boolean;
  data: Record<string, unknown> | null;
  createdAt: string;
  actorId: string | null;
  actorName: string | null;
  avatarUrl: string | null;
}
export interface RequestDetailData {
  id: string;
  number: string;
  status: string;
  priority: string;
  neededBy: string | null;
  note: string | null;
  raisedByHq: boolean;
  createdAt: string;
  decidedAt: string | null;
  decisionNote: string | null;
  lockVersion: number;
  requestedByName: string | null;
  decidedByName: string | null;
  location: { id: string; code: string; name: string; status: string; addressLine: string | null; town: string; postcode: string | null; province: string | null; phone: string | null; managerName: string | null };
  lines: Line[];
  shipments: Shipment[];
  events: EventRow[];
  can: { decide: boolean; ship: boolean; receive: boolean; resolveIssues: boolean; cancel: boolean; comment: boolean; internal: boolean };
  viewer: 'hq' | 'centre';
}

const QUICK_REASONS = ['outOfStock', 'tooMany', 'alreadySent', 'notForShop'] as const;

export function RequestDetail({ id, backTo }: { id: string; backTo: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data, isLoading, error } = useQuery({ queryKey: ['supply-request', id], queryFn: () => get<RequestDetailData>(`/api/supply-requests/${id}`) });
  const [shipOpen, setShipOpen] = useState(false);
  const [receiveFor, setReceiveFor] = useState<Shipment | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['supply-request', id] });
    void qc.invalidateQueries({ queryKey: ['supply-requests'] });
    void qc.invalidateQueries({ queryKey: ['home'] });
    void qc.invalidateQueries({ queryKey: ['centre-home'] });
    void qc.invalidateQueries({ queryKey: ['items'] });
  };

  if (isLoading) {
    return (
      <div className="grid gap-4">
        <Skeleton className="h-24 rounded-[var(--radius)]" />
        <Skeleton className="h-72 rounded-[var(--radius)]" />
      </div>
    );
  }
  if (error || !data) return <EmptyState title={t('supply.notFound')} action={<Button asChild variant="secondary"><Link to={backTo}>{t('common.back')}</Link></Button>} />;

  const hq = data.viewer === 'hq';
  const totals = data.lines.reduce(
    (s, l) => ({ approved: s.approved + (l.qtyApproved ?? 0), shipped: s.shipped + l.qtyShipped, received: s.received + l.qtyReceived, issue: s.issue + l.qtyIssue, requested: s.requested + l.qtyRequested }),
    { approved: 0, shipped: 0, received: 0, issue: 0, requested: 0 },
  );

  const cancel = async () => {
    const reason = await confirm({ title: t('supply.cancelTitle', { number: data.number }), body: t('supply.cancelBody'), danger: true, confirmLabel: t('supply.cancel'), reason: { label: t('supply.cancelReason') } });
    if (typeof reason !== 'string') return;
    try {
      await post(`/api/supply-requests/${id}/cancel`, { reason });
      toast.success(t('supply.cancelled'));
      refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t('errors.generic'));
    }
  };

  return (
    <div className="grid gap-5">
      <div className="grid gap-3">
        <Link to={backTo} className="inline-flex w-fit items-center gap-1.5 text-sm text-muted transition-colors hover:text-fg">
          <ArrowLeft className="size-4" />
          {hq ? t('nav.requests') : t('centre.nav.requests')}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{data.number}</h1>
              <SupplyStatusBadge status={data.status} />
              <PriorityBadge priority={data.priority} status={data.status} />
              {totals.issue > 0 && (
                <Badge tone="danger">
                  <AlertTriangle className="size-3" />
                  {t('supply.issueCount', { count: totals.issue })}
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted">
              {hq ? (
                <Link to={`/hq/locations/${data.location.id}`} className="font-medium text-fg hover:underline">
                  {data.location.name}
                </Link>
              ) : (
                <span className="font-medium text-fg">{data.location.name}</span>
              )}{' '}
              · {data.location.code} · {t(data.raisedByHq ? 'supply.raisedByHqBy' : 'supply.raisedBy', { name: data.requestedByName ?? '—' })} · {relative(data.createdAt)}
              {data.neededBy && <> · {t('supply.neededByOn', { date: date(data.neededBy) })}</>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.can.cancel && (
              <Button variant="ghost" onClick={cancel}>
                <Ban />
                {t('supply.cancel')}
              </Button>
            )}
            {data.can.ship && (
              <Button variant="primary" onClick={() => setShipOpen(true)}>
                <Truck />
                {t('supply.ship')}
              </Button>
            )}
          </div>
        </div>
      </div>

      <Steps status={data.status} />

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid min-w-0 gap-5">
          {data.can.decide ? <DecisionPanel data={data} onDone={refresh} /> : <LinesCard data={data} onChanged={refresh} />}

          {data.shipments.length > 0 && (
            <section className="card">
              <header className="flex items-center gap-2 border-b border-line px-[var(--pad-card)] py-3.5">
                <Truck className="size-4 text-accent-text" />
                <h2 className="text-[15px] font-semibold">{t('supply.shipments')}</h2>
                <Badge>{data.shipments.length}</Badge>
              </header>
              <ul className="divide-y divide-line">
                {data.shipments.map((s) => (
                  <li key={s.id} className="grid gap-3 px-[var(--pad-card)] py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{s.number}</span>
                      {s.status === 'in_transit' ? (
                        <Badge tone="accent"><Truck className="size-3" />{t('supply.shipment.in_transit')}</Badge>
                      ) : s.hasIssue ? (
                        <Badge tone="danger"><AlertTriangle className="size-3" />{t('supply.shipment.received_issue')}</Badge>
                      ) : (
                        <Badge tone="success"><CheckCircle2 className="size-3" />{t('supply.shipment.received')}</Badge>
                      )}
                      <span className="text-xs text-muted">
                        {t('supply.shippedOn', { date: dateTime(s.shippedAt) })}
                        {s.shippedByName && ` · ${s.shippedByName}`}
                      </span>
                      {data.can.receive && s.status === 'in_transit' && (
                        <Button size="sm" variant="primary" className="ml-auto" onClick={() => setReceiveFor(s)}>
                          <PackageCheck />
                          {t('supply.confirmReceipt')}
                        </Button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
                      {s.ddtNumber && <span>{t('supply.ddt')}: <b className="font-semibold text-fg">{s.ddtNumber}</b></span>}
                      {s.carrier && <span>{t('supply.carrier')}: <b className="font-semibold text-fg">{s.carrier}</b></span>}
                      {s.tracking && <span>{t('supply.tracking')}: <b className="font-semibold text-fg">{s.tracking}</b></span>}
                      {s.receivedAt && <span>{t('supply.receivedOn', { date: dateTime(s.receivedAt), name: s.receivedByName ?? '' })}</span>}
                    </div>
                    <ul className="grid gap-1 rounded-xl bg-surface-2/60 p-2">
                      {s.lines.map((sl) => {
                        const line = data.lines.find((l) => l.id === sl.lineId);
                        const short = sl.qtyAccepted !== null && sl.qtyAccepted < sl.quantity;
                        return (
                          <li key={sl.id} className="flex items-center justify-between gap-3 px-2 py-1 text-sm">
                            <span className="truncate">{line?.name}</span>
                            <span className="shrink-0 tabular text-muted">
                              {sl.qtyAccepted !== null ? (
                                <span className={cn(short && 'font-semibold text-danger')}>{t('supply.acceptedOf', { accepted: sl.qtyAccepted, total: sl.quantity })}</span>
                              ) : (
                                <>{sl.quantity} {line?.unit}</>
                              )}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    {s.note && <p className="text-sm text-muted">“{s.note}”</p>}
                    {s.receiptNote && <p className="text-sm text-muted">{t('supply.shopSaid')}: “{s.receiptNote}”</p>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Timeline data={data} onPosted={refresh} />
        </div>

        <aside className="grid gap-4 xl:sticky xl:top-24">
          <section className="card card-pad grid gap-3">
            <h2 className="text-[13px] font-semibold uppercase tracking-wide text-subtle">{t('supply.progress')}</h2>
            <FulfilmentBar approved={totals.approved || totals.requested} shipped={totals.shipped} received={totals.received} issue={totals.issue} />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <Fig label={t('supply.col.requested')} value={totals.requested} />
              <Fig label={t('supply.col.approved')} value={data.status === 'submitted' ? '—' : totals.approved} />
              <Fig label={t('supply.col.shipped')} value={totals.shipped} />
              <Fig label={t('supply.col.received')} value={totals.received} />
            </dl>
            {data.decidedAt && (
              <p className="border-t border-line pt-3 text-xs text-muted">
                {t(data.status === 'rejected' ? 'supply.rejectedBy' : 'supply.decidedBy', { name: data.decidedByName ?? '—', when: dateTime(data.decidedAt) })}
                {data.decisionNote && <span className="mt-1 block text-fg">“{data.decisionNote}”</span>}
              </p>
            )}
          </section>
          <section className="card card-pad grid gap-2.5 text-sm">
            <h2 className="text-[13px] font-semibold uppercase tracking-wide text-subtle">{t('supply.deliverTo')}</h2>
            <p className="font-semibold">{data.location.name}</p>
            <p className="flex items-start gap-2 text-muted">
              <MapPin className="mt-0.5 size-4 shrink-0" />
              <span>
                {data.location.addressLine && <>{data.location.addressLine}<br /></>}
                {[data.location.postcode, data.location.town, data.location.province && `(${data.location.province})`].filter(Boolean).join(' ')}
              </span>
            </p>
            {data.location.managerName && <p className="flex items-center gap-2 text-muted"><User className="size-4" />{data.location.managerName}</p>}
            {data.location.phone && (
              <a href={`tel:${data.location.phone}`} className="flex items-center gap-2 text-accent-text hover:underline">
                <Phone className="size-4" />
                {data.location.phone}
              </a>
            )}
            {data.note && <p className="mt-1 rounded-xl bg-surface-2 px-3 py-2 text-muted">“{data.note}”</p>}
          </section>
        </aside>
      </div>

      {shipOpen && <ShipDialog data={data} onClose={() => setShipOpen(false)} onDone={refresh} />}
      {receiveFor && <ReceiveDialog data={data} shipment={receiveFor} onClose={() => setReceiveFor(null)} onDone={refresh} />}
    </div>
  );
}

function Fig({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-lg font-semibold tabular">{value}</dd>
    </div>
  );
}

function Steps({ status }: { status: string }) {
  const { t } = useTranslation();
  const flow = ['submitted', 'approved', 'in_delivery', 'delivered'];
  const stopped = status === 'rejected' || status === 'cancelled';
  const at = stopped ? (status === 'rejected' ? 1 : 0) : flow.indexOf(status);
  return (
    <ol className="card grid grid-cols-4 gap-1 p-2" aria-label={t('supply.progress')}>
      {flow.map((s, i) => {
        const done = !stopped && i < at;
        const current = i === at;
        const isStop = stopped && current;
        return (
          <li key={s} className={cn('flex items-center gap-2 rounded-xl px-3 py-2.5 text-[13px] font-medium transition-colors', current && !isStop && 'bg-accent-soft text-accent-text', isStop && 'bg-danger-soft text-danger', !current && 'text-muted')}>
            <span className={cn('grid size-6 shrink-0 place-items-center rounded-full border text-[11px] font-bold', done && 'border-success bg-success text-white', current && !isStop && 'border-accent bg-accent text-accent-fg', isStop && 'border-danger bg-danger text-white', !done && !current && 'border-line')}>
              {done ? <Check className="size-3.5" /> : isStop ? <X className="size-3.5" /> : i + 1}
            </span>
            <span className="hidden truncate sm:inline">{isStop ? t(`supply.status.${status}`) : t(`supply.step.${s}`)}</span>
          </li>
        );
      })}
    </ol>
  );
}

function LinesCard({ data, onChanged }: { data: RequestDetailData; onChanged: () => void }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const hq = data.viewer === 'hq';
  const resolve = async (line: Line, action: 'reship' | 'write_off') => {
    const reship = action === 'reship';
    const r = await confirm({
      title: reship ? t('supply.issue.reshipTitle', { count: line.qtyIssue, name: line.name }) : t('supply.issue.write_offTitle', { count: line.qtyIssue, name: line.name }),
      body: reship ? t('supply.issue.reshipBody') : t('supply.issue.write_offBody'),
      confirmLabel: reship ? t('supply.issue.reship') : t('supply.issue.write_off'),
      reason: reship ? undefined : { label: t('supply.issue.why') },
    });
    if (!r) return;
    try {
      await post(`/api/supply-requests/${data.id}/lines/${line.id}/issue`, { action, note: typeof r === 'string' ? r : null });
      toast.success(reship ? t('supply.issue.reshipDone') : t('supply.issue.write_offDone'));
      onChanged();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t('errors.generic'));
    }
  };
  return (
    <section className="card overflow-hidden">
      <header className="flex items-center gap-2 border-b border-line px-[var(--pad-card)] py-3.5">
        <PackageCheck className="size-4 text-accent-text" />
        <h2 className="text-[15px] font-semibold">{t('supply.items')}</h2>
        <Badge>{data.lines.length}</Badge>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-[var(--pad-card)] py-2.5 font-medium">{t('supply.col.item')}</th>
              <th className="px-2 py-2.5 text-right font-medium">{t('supply.col.requested')}</th>
              <th className="px-2 py-2.5 text-right font-medium">{t('supply.col.approved')}</th>
              <th className="px-2 py-2.5 text-right font-medium">{t('supply.col.shipped')}</th>
              <th className="px-[var(--pad-card)] py-2.5 text-right font-medium">{t('supply.col.received')}</th>
            </tr>
          </thead>
          <tbody>
            {data.lines.map((l) => (
              <tr key={l.id} className="border-b border-line last:border-0 align-top">
                <td className="px-[var(--pad-card)] py-3">
                  <div className="flex items-start gap-3">
                    <ItemIcon kind={l.kind} />
                    <div className="grid min-w-0 gap-0.5">
                      <span className="font-medium">{l.name}</span>
                      <span className="text-xs text-muted">{l.code} · {l.unit}{hq && l.available !== undefined && data.status !== 'delivered' && <> · {t('supply.warehouseN', { count: l.warehouseStock ?? 0 })}</>}</span>
                      {l.decisionReason && <span className="text-xs text-[color-mix(in_oklch,var(--warning)_75%,var(--fg))]">{t('supply.reasonShort')}: {l.decisionReason}</span>}
                      {l.qtyIssue > 0 && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          <Badge tone="danger"><AlertTriangle className="size-3" />{t('supply.issueCount', { count: l.qtyIssue })}</Badge>
                          {data.can.resolveIssues && (
                            <>
                              <Button size="sm" variant="secondary" onClick={() => resolve(l, 'reship')}><RotateCcw />{t('supply.issue.reship')}</Button>
                              <Button size="sm" variant="ghost" onClick={() => resolve(l, 'write_off')}>{t('supply.issue.write_off')}</Button>
                            </>
                          )}
                        </div>
                      )}
                      {l.qtyWrittenOff > 0 && <span className="text-xs text-muted">{t('supply.writtenOffN', { count: l.qtyWrittenOff })}</span>}
                    </div>
                  </div>
                </td>
                <td className="px-2 py-3 text-right tabular">{l.qtyRequested}</td>
                <td className={cn('px-2 py-3 text-right font-semibold tabular', l.qtyApproved !== null && l.qtyApproved < l.qtyRequested && 'text-[color-mix(in_oklch,var(--warning)_75%,var(--fg))]')}>{l.qtyApproved ?? '—'}</td>
                <td className="px-2 py-3 text-right tabular">{l.qtyShipped}</td>
                <td className="px-[var(--pad-card)] py-3 text-right tabular">
                  <span className={cn(l.qtyApproved !== null && l.qtyApproved > 0 && l.qtyReceived + l.qtyWrittenOff >= l.qtyApproved && 'font-semibold text-success')}>{l.qtyReceived}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Approve, reduce or decline each line. Reducing asks for a reason the shop will see. */
function DecisionPanel({ data, onDone }: { data: RequestDetailData; onDone: () => void }) {
  const { t } = useTranslation();
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(data.lines.map((l) => [l.id, l.qtyRequested])));
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [key] = useState(newIdempotencyKey);

  const submit = async (rejectAll: boolean) => {
    setBusy(rejectAll ? 'reject' : 'approve');
    setErrors({});
    try {
      const res = await post<{ status: string }>(
        `/api/supply-requests/${data.id}/decision`,
        {
          lockVersion: data.lockVersion,
          note: note || null,
          lines: data.lines.map((l) => ({ lineId: l.id, qtyApproved: rejectAll ? 0 : qty[l.id] ?? 0, reason: (rejectAll ? note || reasons[l.id] : reasons[l.id]) || null })),
        },
        rejectAll ? undefined : key,
      );
      toast.success(t(res.status === 'rejected' ? 'supply.rejectedToast' : 'supply.approvedToast', { number: data.number }));
      onDone();
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(e.fields ?? {});
        toast.error(e.message);
      } else toast.error(t('errors.generic'));
    } finally {
      setBusy(null);
    }
  };

  const reduced = data.lines.some((l) => (qty[l.id] ?? 0) < l.qtyRequested);
  return (
    <section className="card overflow-hidden ring-1 ring-accent/25">
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-accent-soft/40 px-[var(--pad-card)] py-3.5">
        <CircleDot className="size-4 text-accent-text" />
        <h2 className="text-[15px] font-semibold">{t('supply.decideTitle')}</h2>
        <span className="text-xs text-muted">{t('supply.decideHint')}</span>
      </header>
      <ul className="divide-y divide-line">
        {data.lines.map((l, i) => {
          const q = qty[l.id] ?? 0;
          const cut = q < l.qtyRequested;
          const short = l.available !== undefined && q > l.available;
          return (
            <li key={l.id} className="grid gap-2.5 px-[var(--pad-card)] py-3.5">
              <div className="flex flex-wrap items-center gap-3">
                <ItemIcon kind={l.kind} />
                <div className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">{l.name}</span>
                  <span className="text-xs text-muted">
                    {t('supply.askedFor', { count: l.qtyRequested, unit: l.unit })}
                    {l.available !== undefined && (
                      <>
                        {' · '}
                        <span className={cn(short ? 'font-semibold text-[color-mix(in_oklch,var(--warning)_75%,var(--fg))]' : '')}>{t('supply.availableN', { count: l.available })}</span>
                      </>
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" className="text-xs font-medium text-muted hover:text-danger" onClick={() => setQty({ ...qty, [l.id]: 0 })}>
                    {t('supply.declineLine')}
                  </button>
                  <QtyStepper value={q} max={l.qtyRequested} onChange={(v) => setQty({ ...qty, [l.id]: v })} invalid={!!errors[`lines.${i}.qtyApproved`]} label={t('supply.qtyFor', { name: l.name })} />
                </div>
              </div>
              {cut && (
                <div className="grid gap-2 pl-11 animate-fade-in">
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_REASONS.map((r) => (
                      <button key={r} type="button" onClick={() => setReasons({ ...reasons, [l.id]: t(`supply.quickReason.${r}`) })} className="rounded-full border border-line px-2.5 py-0.5 text-xs text-muted transition-colors hover:border-accent hover:text-fg">
                        {t(`supply.quickReason.${r}`)}
                      </button>
                    ))}
                  </div>
                  <Input value={reasons[l.id] ?? ''} onChange={(e) => setReasons({ ...reasons, [l.id]: e.target.value })} placeholder={t('supply.reasonPh')} aria-label={t('supply.reasonFor', { name: l.name })} aria-invalid={!!errors[`lines.${i}.reason`] || undefined} className={cn(errors[`lines.${i}.reason`] && 'border-danger')} />
                  {errors[`lines.${i}.reason`] && <p className="text-xs font-medium text-danger">{t('supply.reasonNeeded')}</p>}
                </div>
              )}
              {short && !cut && <p className="pl-11 text-xs text-muted">{t('supply.willBackorder')}</p>}
            </li>
          );
        })}
      </ul>
      <div className="grid gap-3 border-t border-line bg-surface-2/40 px-[var(--pad-card)] py-4">
        <Field label={t('supply.noteToShop')} hint={t('supply.noteToShopHint')}>
          {(id, h) => <Textarea id={id} aria-describedby={h} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" loading={busy === 'reject'} disabled={!!busy} onClick={() => (note.trim().length >= 3 ? submit(true) : toast.error(t('supply.rejectNeedsNote')))}>
            <X />
            {t('supply.rejectAll')}
          </Button>
          <Button variant="primary" loading={busy === 'approve'} disabled={!!busy || data.lines.every((l) => (qty[l.id] ?? 0) === 0)} onClick={() => submit(false)}>
            <Check />
            {reduced ? t('supply.approvePartly') : t('supply.approveAll')}
          </Button>
        </div>
      </div>
    </section>
  );
}

function ShipDialog({ data, onClose, onDone }: { data: RequestDetailData; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const open = data.lines.filter((l) => l.toShip > 0);
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(open.map((l) => [l.id, Math.max(0, Math.min(l.toShip, l.warehouseStock ?? l.toShip))])));
  const [form, setForm] = useState({ ddtNumber: '', carrier: '', tracking: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [key] = useState(newIdempotencyKey);
  const ship = useMutation({
    mutationFn: () => post<{ number: string }>(`/api/supply-requests/${data.id}/shipments`, { lines: open.map((l) => ({ lineId: l.id, quantity: qty[l.id] ?? 0 })), ...form }, key),
    onSuccess: (r) => {
      toast.success(t('supply.shippedToast', { number: r.number }));
      onDone();
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        setErrors(e.fields ?? {});
        toast.error(e.message);
      }
    },
  });
  const units = Object.values(qty).reduce((s, n) => s + n, 0);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title={t('supply.shipTitle', { number: data.number })}
      description={t('supply.shipBody', { shop: data.location.name })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={ship.isPending} disabled={!units} onClick={() => ship.mutate()}>
            <Truck />
            {t('supply.shipUnits', { count: units })}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <ul className="grid gap-1.5">
          {open.map((l, i) => (
            <li key={l.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-3 py-2.5">
              <ItemIcon kind={l.kind} />
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-sm font-medium">{l.name}</span>
                <span className={cn('text-xs', (l.warehouseStock ?? 0) < l.toShip ? 'font-medium text-[color-mix(in_oklch,var(--warning)_75%,var(--fg))]' : 'text-muted')}>
                  {t('supply.toShipN', { count: l.toShip })} · {t('supply.warehouseN', { count: l.warehouseStock ?? 0 })}
                </span>
                {errors[`lines.${i}.quantity`] && <span className="text-xs font-medium text-danger">{errors[`lines.${i}.quantity`]}</span>}
              </span>
              <QtyStepper value={qty[l.id] ?? 0} max={l.toShip} onChange={(v) => setQty({ ...qty, [l.id]: v })} label={t('supply.qtyFor', { name: l.name })} />
            </li>
          ))}
        </ul>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t('supply.ddt')} hint={t('supply.ddtHint')}>{(id, h) => <Input id={id} aria-describedby={h} value={form.ddtNumber} onChange={(e) => setForm({ ...form, ddtNumber: e.target.value })} />}</Field>
          <Field label={t('supply.carrier')}>{(id) => <Input id={id} value={form.carrier} onChange={(e) => setForm({ ...form, carrier: e.target.value })} placeholder="BRT, GLS, SDA…" />}</Field>
          <Field label={t('supply.tracking')}>{(id) => <Input id={id} value={form.tracking} onChange={(e) => setForm({ ...form, tracking: e.target.value })} />}</Field>
        </div>
        <Field label={t('supply.shipNote')}>{(id) => <Textarea id={id} rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />}</Field>
      </div>
    </Dialog>
  );
}

function ReceiveDialog({ data, shipment, onClose, onDone }: { data: RequestDetailData; shipment: Shipment; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [acc, setAcc] = useState<Record<string, number>>(() => Object.fromEntries(shipment.lines.map((l) => [l.id, l.quantity])));
  const [note, setNote] = useState('');
  const [key] = useState(newIdempotencyKey);
  const short = shipment.lines.reduce((s, l) => s + (l.quantity - (acc[l.id] ?? 0)), 0);
  const receive = useMutation({
    mutationFn: () => post<{ short: number }>(`/api/shipments/${shipment.id}/receipt`, { lines: shipment.lines.map((l) => ({ shipmentLineId: l.id, qtyAccepted: acc[l.id] ?? 0 })), note: note || null }, key),
    onSuccess: (r) => {
      toast.success(r.short ? t('supply.receivedIssueToast') : t('supply.receivedToast'));
      onDone();
      onClose();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('errors.generic')),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title={t('supply.receiveTitle', { number: shipment.number })}
      description={t('supply.receiveBody')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={receive.isPending} disabled={short > 0 && note.trim().length < 3} onClick={() => receive.mutate()}>
            <PackageCheck />
            {short ? t('supply.confirmWithIssue') : t('supply.confirmAll')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <ul className="grid gap-1.5">
          {shipment.lines.map((sl) => {
            const line = data.lines.find((l) => l.id === sl.lineId)!;
            const missing = sl.quantity - (acc[sl.id] ?? 0);
            return (
              <li key={sl.id} className={cn('flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors', missing ? 'border-danger/50 bg-danger-soft/40' : 'border-line')}>
                <ItemIcon kind={line.kind} />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate text-sm font-medium">{line.name}</span>
                  <span className="text-xs text-muted">{missing ? t('supply.missingN', { count: missing }) : t('supply.sentN', { count: sl.quantity, unit: line.unit })}</span>
                </span>
                <QtyStepper value={acc[sl.id] ?? 0} max={sl.quantity} onChange={(v) => setAcc({ ...acc, [sl.id]: v })} label={t('supply.qtyFor', { name: line.name })} />
              </li>
            );
          })}
        </ul>
        <Field label={short ? t('supply.whatHappened') : t('supply.receiptNote')} required={short > 0}>
          {(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={short ? t('supply.whatHappenedPh') : undefined} />}
        </Field>
      </div>
    </Dialog>
  );
}

function Timeline({ data, onPosted }: { data: RequestDetailData; onPosted: () => void }) {
  const { t } = useTranslation();
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [sending, setSending] = useState(false);
  useEffect(() => setInternal(false), [data.id]);
  const send = async () => {
    if (!body.trim()) return;
    setSending(true);
    try {
      await post(`/api/supply-requests/${data.id}/comments`, { body: body.trim(), internal });
      setBody('');
      onPosted();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t('errors.generic'));
    } finally {
      setSending(false);
    }
  };
  const label = (e: EventRow) => {
    const d = e.data ?? {};
    switch (e.kind) {
      case 'submitted':
        return t(d.raisedByHq ? 'supply.ev.submittedHq' : 'supply.ev.submitted', { count: Number(d.lines ?? 0) });
      case 'approved':
        return t(d.reduced ? 'supply.ev.approvedPartly' : 'supply.ev.approved');
      case 'shipped':
        return t('supply.ev.shipped', { shipment: String(d.shipment ?? ''), count: Number(d.units ?? 0) });
      case 'received':
        return t('supply.ev.received', { shipment: String(d.shipment ?? '') });
      case 'received_with_issue':
        return t('supply.ev.receivedIssue', { shipment: String(d.shipment ?? ''), count: Number(d.short ?? 0) });
      case 'issue_reship':
        return t('supply.ev.reship', { count: Number(d.units ?? 0) });
      case 'issue_written_off':
        return t('supply.ev.writtenOff', { count: Number(d.units ?? 0) });
      default:
        return t(`supply.ev.${e.kind}`, { defaultValue: e.kind });
    }
  };
  return (
    <section className="card">
      <header className="flex items-center gap-2 border-b border-line px-[var(--pad-card)] py-3.5">
        <MessageSquare className="size-4 text-accent-text" />
        <h2 className="text-[15px] font-semibold">{t('supply.history')}</h2>
      </header>
      <ol className="grid gap-0 px-[var(--pad-card)] py-3">
        {data.events.map((e, i) => (
          <motion.li key={e.id} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.03, 0.3) }} className="relative flex gap-3 pb-4 last:pb-1">
            {i < data.events.length - 1 && <span className="absolute left-[13px] top-8 bottom-0 w-px bg-line" aria-hidden />}
            <Avatar name={e.actorName ?? '—'} src={e.avatarUrl} size={28} />
            <div className={cn('grid min-w-0 flex-1 gap-1', e.kind === 'comment' && 'rounded-xl px-3 py-2', e.kind === 'comment' && (e.internal ? 'bg-warning-soft/60' : 'bg-surface-2'))}>
              <p className="text-sm">
                <span className="font-semibold">{e.actorName ?? t('supply.system')}</span>{' '}
                {e.kind !== 'comment' && <span className="text-muted">{label(e)}</span>}
                {e.internal && (
                  <Badge tone="warning" className="ml-1.5 align-middle">
                    <Lock className="size-3" />
                    {t('supply.internal')}
                  </Badge>
                )}
              </p>
              {e.body && <p className="whitespace-pre-wrap text-sm">{e.body}</p>}
              <time className="text-xs text-subtle" dateTime={e.createdAt}>{dateTime(e.createdAt)}</time>
            </div>
          </motion.li>
        ))}
      </ol>
      {data.can.comment && (
        <div className="grid gap-2 border-t border-line px-[var(--pad-card)] py-4">
          <Textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} placeholder={data.viewer === 'hq' ? t('supply.messagePhHq') : t('supply.messagePhShop')} aria-label={t('supply.message')} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            {data.can.internal ? <SwitchField checked={internal} onCheckedChange={setInternal} label={t('supply.internalToggle')} /> : <span />}
            <Button variant="primary" size="sm" loading={sending} disabled={!body.trim()} onClick={send}>
              <Send />
              {internal ? t('supply.addInternal') : t('supply.send')}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
