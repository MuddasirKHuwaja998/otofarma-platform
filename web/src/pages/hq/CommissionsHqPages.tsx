import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Ban,
  BadgeCheck,
  CheckCircle2,
  Copy,
  Globe2,
  Landmark,
  LayoutDashboard,
  ListChecks,
  Pencil,
  Plus,
  Power,
  Receipt,
  Scale,
  Sparkles,
  Store,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';
import { toast } from 'sonner';
import {
  CommissionFigures,
  CommissionFilters,
  CommissionTable,
  commissionError,
  EarningsChart,
  ListSkeleton,
  NoCommissionAccess,
  PaymentStatusBadge,
  PaymentsTable,
  periodText,
  RowMenu,
  ruleProducts,
  ruleTerms,
  StatementMenu,
  useCommissionAccess,
  useCommissionFilters,
  useCommissions,
  withLang,
  type CommissionItem,
  type FacilityCommissions,
  type PaymentItem,
} from '@/components/care/commissions';
import { THIS_YEAR_BG } from '@/components/care/charts';
import { EmptyReservations } from '@/components/care/reservations';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, MoneyInput, Select, Textarea } from '@/components/ui/input';
import { PageHeader, Skeleton, SwitchField } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/overlay';
import { ApiError, del, get, patch, post } from '@/lib/api';
import { date, money, toDateInput } from '@/lib/format';
import { cn, euroInputToCents } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Shared header: the three parts of module 06 at head office

function CommissionsNav() {
  const { t } = useTranslation();
  const { data } = useQuery({ queryKey: ['home'], queryFn: () => get<{ commissions?: { toApprove: number; readyToPay: number } | null }>('/api/home') });
  const tabs = [
    { to: '/hq/commissions', label: t('commission.hq.tabs.overview'), icon: LayoutDashboard, end: true, count: data?.commissions?.toApprove },
    { to: '/hq/commissions/payments', label: t('commission.hq.tabs.payments'), icon: Landmark, count: data?.commissions?.readyToPay },
    { to: '/hq/commissions/rules', label: t('commission.hq.tabs.rules'), icon: Scale },
  ];
  return (
    <nav className="scroll-thin -mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-line px-1" aria-label={t('commission.title')}>
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end}
          className={({ isActive }) => cn('relative -mb-px flex items-center gap-2 whitespace-nowrap rounded-t-md border-b-2 px-3 py-2.5 text-sm font-medium outline-none transition-colors focus-visible:bg-accent-soft', isActive ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg')}
        >
          <tab.icon className="size-4" />
          {tab.label}
          {!!tab.count && <span className="rounded-full bg-accent-soft px-1.5 py-px text-[11px] font-semibold tabular-nums text-accent-text">{tab.count}</span>}
        </NavLink>
      ))}
    </nav>
  );
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['commissions'] });
    void qc.invalidateQueries({ queryKey: ['commission-payments'] });
    void qc.invalidateQueries({ queryKey: ['commission-rules'] });
    void qc.invalidateQueries({ queryKey: ['home'] });
    void qc.invalidateQueries({ queryKey: ['sales'] });
  };
}

interface Options {
  facilities: { id: string; name: string; code: string; town: string | null }[];
  products: { id: string; name: string; code: string; category: string; line: string | null; salePriceCents: number | null }[];
}
const useOptions = () => useQuery({ queryKey: ['commission-options'], queryFn: () => get<Options>('/api/hq/commissions/options'), staleTime: 60_000 });

// ---------------------------------------------------------------------------
// Overview and transactions

export function CommissionsHqPage() {
  return useCommissionAccess('commission.manage') ? <CommissionsHqPageBody /> : <NoCommissionAccess hq />;
}

function CommissionsHqPageBody() {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const invalidate = useInvalidate();
  const { f, set, query, active, clear } = useCommissionFilters(true);
  const { data, isLoading, isFetching } = useCommissions('/api/hq/commissions', query, 'hq');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adjust, setAdjust] = useState(false);
  const [cancelling, setCancelling] = useState<CommissionItem | null>(null);
  const year = data?.year ?? (Number(f.year) || new Date().getFullYear());
  const period = periodText(year, f.month);
  const facility = f.locationId ? data?.facilities?.find((x) => x.location.id === f.locationId)?.location : undefined;
  useEffect(() => setSelected(new Set()), [JSON.stringify(query)]);

  const approve = useMutation({
    meta: { silent: true },
    mutationFn: (ids: string[]) => post<{ approved: number; skipped: number; cents: number }>('/api/hq/commissions/approve', { ids }),
    onSuccess: (x) => {
      toast.success(t('commission.hq.approved', { count: x.approved, amount: money(x.cents) }));
      setSelected(new Set());
      invalidate();
    },
    onError: (e) => toast.error(commissionError(e)),
  });
  const selectedRows = data?.items.filter((c) => selected.has(c.id)) ?? [];
  const selectedCents = selectedRows.reduce((s, c) => s + c.amountCents, 0);
  const askApprove = async (ids: string[], cents: number) => {
    const ok = await confirm({ title: t('commission.hq.approveTitle', { count: ids.length }), body: t('commission.hq.approveBody', { amount: money(cents) }), confirmLabel: t('commission.hq.approveConfirm') });
    if (ok) approve.mutate(ids);
  };
  const toApproveShown = data?.items.filter((c) => c.status === 'accrued') ?? [];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader
        eyebrow={t('commission.hq.eyebrow')}
        title={t('commission.hq.title')}
        subtitle={t('commission.hq.subtitle')}
        actions={
          <Button variant="primary" onClick={() => setAdjust(true)}>
            <Plus />
            {t('commission.hq.newAdjustment')}
          </Button>
        }
      />
      <CommissionsNav />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        {!!data?.counts?.toApprove && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-accent/40 bg-accent-soft px-4 py-3 text-[13.5px]">
            <BadgeCheck className="size-5 text-accent-text" />
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{t('commission.hq.toApprove', { count: data.counts.toApprove })}</span> <span className="text-muted">{t('commission.hq.toApproveSub', { amount: money(data.counts.toApproveCents) })}</span>
            </span>
            {f.status !== 'accrued' && (
              <Button variant="secondary" size="sm" onClick={() => set({ status: 'accrued', year: '', month: '' })}>
                {t('commission.hq.review')}
              </Button>
            )}
          </div>
        )}
        {facility && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-accent/40 bg-accent-soft px-4 py-2.5 text-[13.5px]">
            <Store className="size-4 text-accent-text" />
            <span className="min-w-0 flex-1 font-medium">{t('sales.onlyFacility', { name: `${facility.name} · ${facility.code}` })}</span>
            <Button variant="ghost" size="sm" onClick={() => set({ locationId: '' })}>
              {t('sales.allFacilities')}
            </Button>
          </div>
        )}

        <CommissionFigures s={data?.summary} status={f.status} onStatus={(v) => set({ status: v })} periodLabel={period} />
        {data ? <EarningsChart perf={data.performance} onYear={(y) => set({ year: String(y) })} /> : <Skeleton className="h-[330px] rounded-[var(--radius)]" />}
        {!!data?.facilities?.length && <FacilityTable rows={data.facilities} selected={f.locationId} onSelect={(id) => set({ locationId: id === f.locationId ? '' : id })} />}

        <section className="card overflow-hidden">
          <CommissionFilters
            f={f}
            set={set}
            active={active}
            clear={clear}
            year={year}
            years={data?.performance.years.map((y) => y.year) ?? []}
            busy={isFetching && !isLoading}
            extra={
              toApproveShown.length > 0 && !selected.size ? (
                <Button variant="subtle" size="sm" onClick={() => askApprove(toApproveShown.map((c) => c.id), toApproveShown.reduce((s, c) => s + c.amountCents, 0))} loading={approve.isPending}>
                  <CheckCircle2 />
                  {t('commission.hq.approveAll', { count: toApproveShown.length })}
                </Button>
              ) : null
            }
            statement={<StatementMenu href={(format) => withLang('/api/hq/commissions/export', { ...query, year: String(year) }, format)} hint={facility ? t('commission.statementHint') : t('commission.hq.exportHint')} disabled={!data?.summary.total} />}
          />
          {selected.size > 0 && (
            <div className="flex flex-wrap items-center gap-3 border-b border-line bg-accent-soft/60 px-[var(--pad-card)] py-2.5 text-[13.5px]">
              <span className="font-medium">{t('commission.hq.selected', { count: selected.size, amount: money(selectedCents) })}</span>
              <Button variant="primary" size="sm" onClick={() => askApprove([...selected], selectedCents)} loading={approve.isPending}>
                <CheckCircle2 />
                {t('commission.hq.approveSelected')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
                {t('common.cancel')}
              </Button>
            </div>
          )}
          {isLoading ? (
            <ListSkeleton />
          ) : !data?.items.length ? (
            <EmptyReservations title={active ? t('commission.noMatch') : t('commission.empty', { period })} body={active ? undefined : t('commission.hq.emptyBody')} action={active ? <Button variant="secondary" size="sm" onClick={clear}>{t('sales.clearAll')}</Button> : undefined} />
          ) : (
            <CommissionTable
              items={data.items}
              hq
              selected={selected}
              onToggle={(id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
              onToggleAll={(ids, on) => setSelected(on ? new Set(ids) : new Set())}
              actions={(c) => <RowMenu c={c} onCancel={setCancelling} />}
            />
          )}
          {!!data?.more && <p className="border-t border-line px-[var(--pad-card)] py-2.5 text-center text-xs text-muted">{t('commission.more', { count: data.more })}</p>}
        </section>
      </div>
      <AdjustmentDialog open={adjust} onOpenChange={setAdjust} defaultLocation={f.locationId} />
      <CancelDialog item={cancelling} onClose={() => setCancelling(null)} />
    </div>
  );
}

/** The network facility by facility; choosing one filters the page. */
function FacilityTable({ rows, selected, onSelect }: { rows: FacilityCommissions[]; selected: string; onSelect: (id: string) => void }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 8);
  const max = Math.max(...rows.map((r) => r.earnedCents), 1);
  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-[var(--pad-card)] py-3">
        <Store className="size-4 text-accent-text" />
        <h2 className="text-[15px] font-semibold">{t('sales.byFacility')}</h2>
        <span className="text-[13px] text-muted">{t('commission.hq.byFacilityHint')}</span>
      </header>
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[780px] text-sm">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-muted">
              <th className="px-4 py-2 font-medium">{t('sales.col.facility')}</th>
              <th className="px-3 py-2 font-medium">{t('commission.kpi.earned')}</th>
              <th className="px-3 py-2 text-right font-medium">{t('commission.hq.homeToApprove')}</th>
              <th className="px-3 py-2 text-right font-medium">{t('commission.hq.notPaid')}</th>
              <th className="px-3 py-2 text-right font-medium">{t('commission.kpi.paid')}</th>
              <th className="px-3 py-2 text-right font-medium">{t('commission.kpi.expected')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.location.id} onClick={() => onSelect(r.location.id)} aria-selected={selected === r.location.id} className={cn('cursor-pointer border-b border-line/70 transition-colors last:border-0 hover:bg-surface-2', selected === r.location.id && 'bg-accent-soft hover:bg-accent-soft')}>
                <td className="px-4 py-2.5">
                  <span className="font-medium">{r.location.name}</span>
                  <span className="ml-1.5 text-xs text-subtle">
                    {r.location.code}
                    {r.location.town && ` · ${r.location.town}`}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-2">
                    <span className="h-2 w-24 overflow-hidden rounded-full bg-surface-3">
                      <span className={cn('block h-full rounded-full', THIS_YEAR_BG)} style={{ width: `${Math.max(0, (r.earnedCents / max) * 100)}%` }} />
                    </span>
                    <span className="font-semibold tabular-nums">{money(r.earnedCents)}</span>
                  </span>
                </td>
                <td className={cn('px-3 py-2.5 text-right tabular-nums', r.counts.accrued ? 'font-semibold text-accent-text' : 'text-muted')}>{r.counts.accrued ? `${r.counts.accrued} · ${money(r.accruedCents)}` : '—'}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.approvedCents + r.awaitingCents ? money(r.approvedCents + r.awaitingCents) : '—'}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">{r.paidCents ? money(r.paidCents) : '—'}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-muted">{r.expectedCents ? money(r.expectedCents) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 8 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="w-full border-t border-line py-2.5 text-center text-[13px] font-medium text-accent-text hover:bg-surface-2">
          {all ? t('sales.showLess') : t('sales.showAll', { count: rows.length })}
        </button>
      )}
    </section>
  );
}

function AdjustmentDialog({ open, onOpenChange, defaultLocation }: { open: boolean; onOpenChange: (o: boolean) => void; defaultLocation: string }) {
  const { t } = useTranslation();
  const invalidate = useInvalidate();
  const { data: options } = useOptions();
  const [locationId, setLocationId] = useState('');
  const [sign, setSign] = useState<'add' | 'deduct'>('add');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) {
      setLocationId(defaultLocation);
      setSign('add');
      setAmount('');
      setReason('');
      setErrors({});
    }
  }, [open, defaultLocation]);
  const cents = euroInputToCents(amount);
  const save = useMutation({
    meta: { silent: true },
    mutationFn: () => post<{ number: string }>('/api/hq/commissions/adjustments', { locationId, amountCents: (sign === 'deduct' ? -1 : 1) * (cents ?? 0), reason: reason.trim() }),
    onSuccess: (x) => {
      toast.success(t('commission.hq.adjustmentSaved', { number: x.number }));
      invalidate();
      onOpenChange(false);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      toast.error(commissionError(e));
    },
  });
  const submit = () => {
    const errs: Record<string, string> = {};
    if (!locationId) errs.locationId = t('commission.hq.chooseFacility');
    if (!cents || cents <= 0) errs.amountCents = t('commission.hq.enterAmount');
    if (reason.trim().length < 5) errs.reason = t('commission.hq.enterReason');
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('commission.hq.adjustmentTitle')}
      description={t('commission.hq.adjustmentBody')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={submit} loading={save.isPending}>
            {t('commission.hq.adjustmentSave')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={t('sales.col.facility')} required error={errors.locationId}>
          {(id) => (
            <Select id={id} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">{t('commission.hq.chooseFacility')}</option>
              {options?.facilities.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} · {l.code}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid gap-1.5">
          <span className="text-[13px] font-medium">{t('commission.hq.adjustmentKind')}</span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup">
            {(['add', 'deduct'] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={sign === k} onClick={() => setSign(k)} className={cn('rounded-xl border px-3 py-2.5 text-left text-[13px] transition-colors', sign === k ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2')}>
                <span className="block font-semibold">{t(`commission.hq.sign.${k}`)}</span>
                <span className="text-xs text-muted">{t(`commission.hq.signHint.${k}`)}</span>
              </button>
            ))}
          </div>
        </div>
        <Field label={t('commission.col.amount')} required error={errors.amountCents}>
          {(id) => <MoneyInput id={id} value={amount} onChange={setAmount} invalid={!!errors.amountCents} />}
        </Field>
        <Field label={t('commission.hq.reason')} hint={t('commission.hq.reasonHint')} required error={errors.reason}>
          {(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} />}
        </Field>
        {cents ? (
          <p className="rounded-xl bg-surface-2 px-3 py-2 text-[13px]">
            {t('commission.hq.adjustmentPreview', { amount: money((sign === 'deduct' ? -1 : 1) * cents) })}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

function CancelDialog({ item, onClose }: { item: CommissionItem | null; onClose: () => void }) {
  const { t } = useTranslation();
  const invalidate = useInvalidate();
  const [reason, setReason] = useState('');
  useEffect(() => setReason(''), [item]);
  const paid = item?.status === 'paid';
  const run = useMutation({
    meta: { silent: true },
    mutationFn: () => post<{ outcome: string }>(`/api/hq/commissions/${item!.id}/cancel`, { reason: reason.trim(), lockVersion: item!.lockVersion }),
    onSuccess: (x) => {
      toast.success(x.outcome === 'reversed' ? t('commission.hq.reversed') : t('commission.hq.cancelled'));
      invalidate();
      onClose();
    },
    onError: (e) => toast.error(commissionError(e)),
  });
  return (
    <Dialog
      open={!!item}
      onOpenChange={(o) => !o && onClose()}
      title={paid ? t('commission.hq.reverseTitle', { number: item?.number }) : t('commission.hq.cancelTitle', { number: item?.number ?? t('commission.estimate') })}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" disabled={reason.trim().length < 5} loading={run.isPending} onClick={() => run.mutate()}>
            {paid ? t('commission.reverse') : t('commission.cancel')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 text-sm text-muted">
        <p>{paid ? t('commission.hq.reverseBody', { amount: money(item?.amountCents ?? 0) }) : item?.status === 'awaiting_payment' ? t('commission.hq.cancelInRun', { number: item.payment?.number }) : t('commission.hq.cancelBody')}</p>
        {item?.kind === 'commission' && !paid && <p className="text-xs text-subtle">{t('commission.hq.cancelStays')}</p>}
        <Field label={t('commission.hq.reason')} required>
          {(id) => <Textarea id={id} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} />}
        </Field>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Payments

interface PaymentsResponse {
  payments: PaymentItem[];
  ready: { location: { id: string; name: string; code: string; town: string | null }; count: number; cents: number; from: string; to: string }[];
}

export function CommissionPaymentsHqPage() {
  return useCommissionAccess('commission.manage') ? <CommissionPaymentsHqPageBody /> : <NoCommissionAccess hq />;
}

function CommissionPaymentsHqPageBody() {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const invalidate = useInvalidate();
  const [status, setStatus] = useState<'all' | 'awaiting' | 'paid' | 'cancelled'>('all');
  const { data, isLoading } = useQuery({ queryKey: ['commission-payments', status], queryFn: () => get<PaymentsResponse>(`/api/hq/commission-payments?status=${status}`) });
  const [paying, setPaying] = useState<PaymentItem | null>(null);
  const [open, setOpen] = useState<PaymentItem | null>(null);
  const create = useMutation({
    meta: { silent: true },
    mutationFn: (locationId: string) => post<{ number: string }>('/api/hq/commission-payments', { locationId }),
    onSuccess: (x) => {
      toast.success(t('commission.hq.runCreated', { number: x.number }));
      invalidate();
    },
    onError: (e) => toast.error(commissionError(e)),
  });
  const cancelRun = useMutation({
    meta: { silent: true },
    mutationFn: (v: { p: PaymentItem; reason: string }) => post(`/api/hq/commission-payments/${v.p.id}/cancel`, { reason: v.reason, lockVersion: v.p.lockVersion }),
    onSuccess: () => {
      toast.success(t('commission.hq.runCancelled'));
      invalidate();
    },
    onError: (e) => toast.error(commissionError(e)),
  });
  const askCreate = async (r: PaymentsResponse['ready'][number]) => {
    const ok = await confirm({ title: t('commission.hq.runTitle', { name: r.location.name }), body: t('commission.hq.runBody', { count: r.count, amount: money(r.cents) }), confirmLabel: t('commission.hq.runConfirm') });
    if (ok) create.mutate(r.location.id);
  };
  const askCancel = async (p: PaymentItem) => {
    const reason = await confirm({ title: t('commission.hq.cancelRunTitle', { number: p.number }), body: t('commission.hq.cancelRunBody'), confirmLabel: t('commission.hq.cancelRun'), danger: true, reason: { label: t('commission.hq.reason'), minLength: 5 } });
    if (typeof reason === 'string') cancelRun.mutate({ p, reason });
  };
  const readyTotal = data?.ready.reduce((s, r) => s + r.cents, 0) ?? 0;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader eyebrow={t('commission.hq.eyebrow')} title={t('commission.hq.paymentsTitle')} subtitle={t('commission.hq.paymentsSubtitle')} />
      <CommissionsNav />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        <section className="card overflow-hidden">
          <header className="flex flex-wrap items-center gap-2 border-b border-line px-[var(--pad-card)] py-3">
            <Wallet className="size-4 text-accent-text" />
            <h2 className="text-[15px] font-semibold">{t('commission.hq.readyTitle')}</h2>
            {!!data?.ready.length && <span className="text-[13px] text-muted">{t('commission.hq.readyHint', { count: data.ready.length, amount: money(readyTotal) })}</span>}
          </header>
          {isLoading ? (
            <ListSkeleton />
          ) : !data?.ready.length ? (
            <p className="px-[var(--pad-card)] py-8 text-center text-sm text-muted">{t('commission.hq.readyNone')}</p>
          ) : (
            <ul className="grid gap-3 p-[var(--pad-card)] sm:grid-cols-2 xl:grid-cols-3">
              {data.ready.map((r) => (
                <li key={r.location.id} className="grid gap-3 rounded-xl border border-line p-4">
                  <div className="grid gap-0.5">
                    <span className="font-semibold">{r.location.name}</span>
                    <span className="text-xs text-subtle">
                      {r.location.code}
                      {r.location.town && ` · ${r.location.town}`}
                    </span>
                  </div>
                  <div className="flex items-end justify-between gap-2">
                    <div className="grid">
                      <span className={cn('text-[22px] font-semibold tabular-nums', r.cents <= 0 && 'text-danger')}>{money(r.cents)}</span>
                      <span className="text-xs text-muted">
                        {t('commission.entriesN', { count: r.count })} · {r.from === r.to ? date(r.from) : t('commission.payPeriod', { from: date(r.from), to: date(r.to) })}
                      </span>
                    </div>
                    <Button variant="primary" size="sm" disabled={r.cents <= 0} loading={create.isPending && create.variables === r.location.id} onClick={() => askCreate(r)}>
                      <Receipt />
                      {t('commission.hq.createRun')}
                    </Button>
                  </div>
                  {r.cents <= 0 && (
                    <p className="flex items-center gap-1.5 text-xs text-danger">
                      <AlertTriangle className="size-3.5" />
                      {t('commission.error.negative_total')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card overflow-hidden">
          <header className="flex flex-wrap items-center gap-3 border-b border-line px-[var(--pad-card)] py-3">
            <h2 className="text-[15px] font-semibold">{t('commission.paymentsTitle')}</h2>
            <div className="ml-auto flex gap-1" role="radiogroup" aria-label={t('commission.statusFilter')}>
              {(['all', 'awaiting', 'paid', 'cancelled'] as const).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={status === s} onClick={() => setStatus(s)} className={cn('rounded-full px-3 py-1 text-[12.5px] font-medium transition-colors', status === s ? 'bg-accent-soft text-accent-text' : 'text-muted hover:bg-surface-2')}>
                  {s === 'all' ? t('commission.allPayments') : t(`commission.payStatus.${s}`)}
                </button>
              ))}
            </div>
          </header>
          {isLoading ? (
            <ListSkeleton />
          ) : (
            <PaymentsTable
              payments={data?.payments ?? []}
              hq
              onOpen={setOpen}
              actions={(p) =>
                p.status === 'awaiting' ? (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => askCancel(p)}>
                      <Ban />
                      {t('commission.hq.cancelRun')}
                    </Button>
                    <Button variant="primary" size="sm" onClick={() => setPaying(p)}>
                      <Landmark />
                      {t('commission.hq.recordPayment')}
                    </Button>
                  </>
                ) : null
              }
            />
          )}
        </section>
      </div>
      <PaidDialog payment={paying} onClose={() => setPaying(null)} />
      <PaymentDetail payment={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function PaidDialog({ payment, onClose }: { payment: PaymentItem | null; onClose: () => void }) {
  const { t } = useTranslation();
  const invalidate = useInvalidate();
  const [paidOn, setPaidOn] = useState('');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    if (payment) {
      setPaidOn(toDateInput(new Date()));
      setReference('');
      setNote(payment.note ?? '');
    }
  }, [payment]);
  const save = useMutation({
    meta: { silent: true },
    mutationFn: () => post(`/api/hq/commission-payments/${payment!.id}/paid`, { paidOn, reference: reference.trim(), note: note.trim() || null, lockVersion: payment!.lockVersion }),
    onSuccess: () => {
      toast.success(t('commission.hq.paidSaved', { number: payment!.number }));
      invalidate();
      onClose();
    },
    onError: (e) => toast.error(commissionError(e)),
  });
  return (
    <Dialog
      open={!!payment}
      onOpenChange={(o) => !o && onClose()}
      title={t('commission.hq.paidTitle', { number: payment?.number })}
      description={payment ? t('commission.hq.paidBody', { name: payment.location.name, amount: money(payment.totalCents) }) : undefined}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!paidOn || reference.trim().length < 3} loading={save.isPending} onClick={() => save.mutate()}>
            <CheckCircle2 />
            {t('commission.hq.paidConfirm')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={t('commission.hq.paidOn')} required>
          {(id) => <Input id={id} type="date" value={paidOn} max={toDateInput(new Date())} onChange={(e) => setPaidOn(e.target.value)} />}
        </Field>
        <Field label={t('commission.hq.reference')} hint={t('commission.hq.referenceHint')} required>
          {(id) => <Input id={id} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} placeholder="CRO 1234567890" />}
        </Field>
        <Field label={t('commission.hq.note')}>
          {(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} />}
        </Field>
        <p className="text-xs text-subtle">{t('commission.hq.paidNotice')}</p>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Rules and agreements

export interface RuleRow {
  id: string;
  name: string;
  description: string | null;
  kind: 'percent' | 'fixed';
  value: number;
  base: 'net' | 'gross';
  products: 'all' | 'hearing_aids' | 'accessories' | 'item';
  itemId: string | null;
  itemName: string | null;
  locationId: string | null;
  location: { id: string; name: string; code: string } | null;
  eligibility: 'approved' | 'delivered' | 'delivered_paid';
  validFrom: string | null;
  validTo: string | null;
  promo: boolean;
  active: boolean;
  lockVersion: number;
  contracts: number;
  earnedCents: number;
  expectedCents: number;
  updatedAt: string;
  updatedByName: string | null;
}

export function CommissionRulesHqPage() {
  return useCommissionAccess('commission.manage') ? <CommissionRulesHqPageBody /> : <NoCommissionAccess hq />;
}

function CommissionRulesHqPageBody() {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const invalidate = useInvalidate();
  const { data, isLoading } = useQuery({ queryKey: ['commission-rules'], queryFn: () => get<{ items: RuleRow[]; today: string }>('/api/hq/commission-rules') });
  const [editing, setEditing] = useState<RuleRow | 'new' | null>(null);
  const [copyFrom, setCopyFrom] = useState<RuleRow | null>(null);
  const toggle = useMutation({
    meta: { silent: true },
    mutationFn: (r: RuleRow) => patch<{ accrued: number }>(`/api/hq/commission-rules/${r.id}`, { ...ruleBody(r), active: !r.active, lockVersion: r.lockVersion }),
    onSuccess: (x, r) => {
      toast.success(r.active ? t('commission.rules.deactivated', { name: r.name }) : t('commission.rules.activated', { name: r.name }));
      if (x.accrued) toast.info(t('commission.rules.accruedNow', { count: x.accrued }));
      invalidate();
    },
    onError: (e) => toast.error(commissionError(e)),
  });
  const remove = useMutation({
    meta: { silent: true },
    mutationFn: (r: RuleRow) => del(`/api/hq/commission-rules/${r.id}`),
    onSuccess: () => {
      toast.success(t('commission.rules.deleted'));
      invalidate();
    },
    onError: (e) => toast.error(commissionError(e)),
  });
  const askToggle = async (r: RuleRow) => {
    const ok = await confirm({
      title: r.active ? t('commission.rules.deactivateTitle', { name: r.name }) : t('commission.rules.activateTitle', { name: r.name }),
      body: r.active ? t('commission.rules.deactivateBody') : t('commission.rules.activateBody'),
      confirmLabel: r.active ? t('commission.rules.deactivate') : t('commission.rules.activate'),
      danger: r.active,
    });
    if (ok) toggle.mutate(r);
  };
  const askDelete = async (r: RuleRow) => {
    const ok = await confirm({ title: t('commission.rules.deleteTitle', { name: r.name }), body: t('commission.rules.deleteBody'), confirmLabel: t('commission.rules.delete'), danger: true });
    if (ok) remove.mutate(r);
  };
  const groups = useMemo(() => {
    const items = data?.items ?? [];
    return [
      { key: 'standard', title: t('commission.rules.groupStandard'), hint: t('commission.rules.groupStandardHint'), rows: items.filter((r) => r.active && !r.promo) },
      { key: 'promo', title: t('commission.rules.groupPromo'), hint: t('commission.rules.groupPromoHint'), rows: items.filter((r) => r.active && r.promo) },
      { key: 'inactive', title: t('commission.rules.groupInactive'), hint: t('commission.rules.groupInactiveHint'), rows: items.filter((r) => !r.active) },
    ].filter((g) => g.rows.length || g.key === 'standard');
  }, [data, t]);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader
        eyebrow={t('commission.hq.eyebrow')}
        title={t('commission.rules.title')}
        subtitle={t('commission.rules.subtitle')}
        actions={
          <Button variant="primary" onClick={() => (setCopyFrom(null), setEditing('new'))}>
            <Plus />
            {t('commission.rules.new')}
          </Button>
        }
      />
      <CommissionsNav />
      <div className="mb-5 grid gap-1 rounded-xl border border-line bg-surface-2/60 px-4 py-3 text-[13px] text-muted">
        <p className="font-medium text-fg">{t('commission.rules.howTitle')}</p>
        <p>{t('commission.rules.how')}</p>
      </div>
      {isLoading ? (
        <div className="grid gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-[var(--radius)]" />)}</div>
      ) : (
        <div className="grid gap-6">
          {groups.map((g) => (
            <section key={g.key} className="grid gap-3">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2 className="text-[15px] font-semibold">{g.title}</h2>
                <span className="text-[13px] text-muted">{g.hint}</span>
              </div>
              {!g.rows.length ? (
                <EmptyReservations title={t('commission.rules.none')} body={t('commission.rules.noneBody')} action={<Button variant="primary" size="sm" onClick={() => setEditing('new')}><Plus />{t('commission.rules.new')}</Button>} />
              ) : (
                <ul className="grid gap-3 lg:grid-cols-2">
                  {g.rows.map((r) => (
                    <RuleCard key={r.id} r={r} today={data!.today} onEdit={() => setEditing(r)} onCopy={() => (setCopyFrom(r), setEditing('new'))} onToggle={() => askToggle(r)} onDelete={() => askDelete(r)} />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
      <RuleDialog rule={editing} copyFrom={copyFrom} onClose={() => setEditing(null)} />
    </div>
  );
}

function RuleCard({ r, today, onEdit, onCopy, onToggle, onDelete }: { r: RuleRow; today: string; onEdit: () => void; onCopy: () => void; onToggle: () => void; onDelete: () => void }) {
  const { t } = useTranslation();
  const expired = !!r.validTo && r.validTo < today;
  const upcoming = !!r.validFrom && r.validFrom > today;
  return (
    <li className={cn('card grid gap-3 p-4 sm:p-5', !r.active && 'opacity-80')}>
      <div className="flex items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{r.name}</span>
            {r.promo && (
              <Badge tone="warning" className="gap-1">
                <Sparkles className="size-3" />
                {t('commission.promo')}
              </Badge>
            )}
            {!r.active && <Badge tone="neutral">{t('commission.rules.inactive')}</Badge>}
            {r.active && expired && <Badge tone="neutral">{t('commission.rules.expired')}</Badge>}
            {r.active && upcoming && <Badge tone="outline">{t('commission.rules.upcoming')}</Badge>}
          </span>
          <span className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
            {r.location ? (
              <span className="flex items-center gap-1">
                <Store className="size-3.5" />
                {r.location.name}
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <Globe2 className="size-3.5" />
                {t('commission.rules.network')}
              </span>
            )}
            <span className="text-subtle">·</span>
            <span>{ruleProducts(r)}</span>
          </span>
        </div>
        <span className="shrink-0 rounded-xl bg-accent-soft px-3 py-1.5 text-[15px] font-semibold tabular-nums text-accent-text">{ruleTerms(r)}</span>
      </div>
      {r.description && <p className="text-[13px] leading-relaxed text-muted">{r.description}</p>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[12.5px] sm:grid-cols-4">
        <div>
          <dt className="text-subtle">{t('commission.rules.due')}</dt>
          <dd className="font-medium">{t(`commission.eligibility.${r.eligibility}`)}</dd>
        </div>
        <div>
          <dt className="text-subtle">{t('commission.rules.validity')}</dt>
          <dd className="font-medium">{r.validFrom && r.validTo ? t('commission.validRange', { from: date(r.validFrom), to: date(r.validTo) }) : r.validTo ? t('commission.validUntil', { date: date(r.validTo) }) : r.validFrom ? t('commission.validFrom', { date: date(r.validFrom) }) : t('commission.rules.always')}</dd>
        </div>
        <div>
          <dt className="text-subtle">{t('commission.rules.contracts')}</dt>
          <dd className="font-medium tabular-nums">{r.contracts}</dd>
        </div>
        <div>
          <dt className="text-subtle">{t('commission.rules.earnedExpected')}</dt>
          <dd className="font-medium tabular-nums">
            {money(r.earnedCents)} <span className="font-normal text-subtle">+ {money(r.expectedCents)}</span>
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <span className="text-xs text-subtle">{r.updatedByName ? t('commission.rules.updatedBy', { name: r.updatedByName, date: date(r.updatedAt) }) : t('commission.rules.updated', { date: date(r.updatedAt) })}</span>
        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" size="sm" onClick={onEdit}>
            <Pencil />
            {t('common.edit')}
          </Button>
          <Button variant="ghost" size="sm" onClick={onCopy}>
            <Copy />
            {t('commission.rules.copy')}
          </Button>
          <Button variant="ghost" size="sm" onClick={onToggle}>
            <Power />
            {r.active ? t('commission.rules.deactivate') : t('commission.rules.activate')}
          </Button>
          {r.earnedCents === 0 && (
            <Button variant="ghost" size="sm" onClick={onDelete} aria-label={t('commission.rules.delete')}>
              <Trash2 />
            </Button>
          )}
        </div>
      </div>
    </li>
  );
}

const ruleBody = (r: Pick<RuleRow, 'name' | 'description' | 'kind' | 'value' | 'base' | 'products' | 'itemId' | 'locationId' | 'eligibility' | 'validFrom' | 'validTo' | 'promo' | 'active'>) => ({
  name: r.name,
  description: r.description,
  kind: r.kind,
  value: r.value,
  base: r.base,
  products: r.products,
  itemId: r.products === 'item' ? r.itemId : null,
  locationId: r.locationId,
  eligibility: r.eligibility,
  validFrom: r.validFrom,
  validTo: r.validTo,
  promo: r.promo,
  active: r.active,
});

interface Form {
  name: string;
  description: string;
  kind: 'percent' | 'fixed';
  percent: string;
  fixed: string;
  base: 'net' | 'gross';
  products: RuleRow['products'];
  itemId: string;
  locationId: string;
  eligibility: RuleRow['eligibility'];
  validFrom: string;
  validTo: string;
  promo: boolean;
  active: boolean;
}

const emptyForm: Form = { name: '', description: '', kind: 'percent', percent: '', fixed: '', base: 'net', products: 'hearing_aids', itemId: '', locationId: '', eligibility: 'delivered', validFrom: '', validTo: '', promo: false, active: true };

function formOf(r: RuleRow, copy: boolean): Form {
  return {
    name: copy ? `${r.name} (2)` : r.name,
    description: r.description ?? '',
    kind: r.kind,
    percent: r.kind === 'percent' ? String(r.value / 100).replace('.', ',') : '',
    fixed: r.kind === 'fixed' ? (r.value / 100).toFixed(2).replace(/\.00$/, '').replace('.', ',') : '',
    base: r.base,
    products: r.products,
    itemId: r.itemId ?? '',
    locationId: r.locationId ?? '',
    eligibility: r.eligibility,
    validFrom: r.validFrom ?? '',
    validTo: r.validTo ?? '',
    promo: r.promo,
    active: copy ? true : r.active,
  };
}

function valueOf(f: Form): number | null {
  if (f.kind === 'percent') {
    const n = Number(f.percent.replace(',', '.'));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
  }
  const c = euroInputToCents(f.fixed);
  return c && c > 0 ? c : null;
}

function RuleDialog({ rule, copyFrom, onClose }: { rule: RuleRow | 'new' | null; copyFrom: RuleRow | null; onClose: () => void }) {
  const { t } = useTranslation();
  const invalidate = useInvalidate();
  const { data: options } = useOptions();
  const [f, setF] = useState<Form>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const editing = rule && rule !== 'new' ? rule : null;
  useEffect(() => {
    if (!rule) return;
    setErrors({});
    setF(editing ? formOf(editing, false) : copyFrom ? formOf(copyFrom, true) : emptyForm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rule]);
  const up = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }));
  const value = valueOf(f);
  const body = value
    ? {
        name: f.name.trim(),
        description: f.description.trim() || null,
        kind: f.kind,
        value,
        base: f.base,
        products: f.products,
        itemId: f.products === 'item' ? f.itemId || null : null,
        locationId: f.locationId || null,
        eligibility: f.eligibility,
        validFrom: f.validFrom || null,
        validTo: f.validTo || null,
        promo: f.promo,
        active: f.active,
      }
    : null;
  const previewReady = !!body && body.name.length >= 3 && (f.products !== 'item' || !!f.itemId) && !(f.validFrom && f.validTo && f.validTo < f.validFrom);
  const [debounced, setDebounced] = useState<string>('');
  useEffect(() => {
    const id = setTimeout(() => setDebounced(previewReady ? JSON.stringify(body) : ''), 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(body), previewReady]);
  const preview = useQuery({
    queryKey: ['commission-rule-preview', editing?.id ?? 'new', debounced],
    queryFn: () => post<{ contracts: number; estimateDeltaCents: number; accrueNow: number; accrueCents: number }>('/api/hq/commission-rules/preview', { id: editing?.id ?? null, rule: JSON.parse(debounced) }),
    enabled: !!rule && !!debounced,
    placeholderData: (p) => p,
  });
  const save = useMutation({
    meta: { silent: true },
    mutationFn: () => (editing ? patch<{ accrued: number }>(`/api/hq/commission-rules/${editing.id}`, { ...body!, lockVersion: editing.lockVersion }) : post<{ accrued: number }>('/api/hq/commission-rules', body!)),
    onSuccess: (x) => {
      toast.success(editing ? t('commission.rules.saved') : t('commission.rules.created'));
      if (x.accrued) toast.info(t('commission.rules.accruedNow', { count: x.accrued }));
      invalidate();
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      toast.error(commissionError(e));
    },
  });
  const submit = () => {
    const errs: Record<string, string> = {};
    if (f.name.trim().length < 3) errs.name = t('commission.rules.nameRequired');
    if (!value) errs.value = t('commission.rules.valueRequired');
    else if (f.kind === 'percent' && value > 10000) errs.value = t('commission.rules.percentMax');
    if (f.products === 'item' && !f.itemId) errs.itemId = t('commission.rules.itemRequired');
    if (f.validFrom && f.validTo && f.validTo < f.validFrom) errs.validTo = t('commission.rules.datesOrder');
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate();
  };
  const aids = options?.products.filter((p) => p.category === 'hearing_aids') ?? [];
  const others = options?.products.filter((p) => p.category !== 'hearing_aids') ?? [];
  const p = preview.data;

  return (
    <Dialog
      open={!!rule}
      onOpenChange={(o) => !o && onClose()}
      title={editing ? t('commission.rules.editTitle', { name: editing.name }) : t('commission.rules.newTitle')}
      description={t('commission.rules.dialogHint')}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" onClick={submit} loading={save.isPending}>
            {editing ? t('common.save') : t('commission.rules.create')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('commission.rules.name')} required error={errors.name} className="sm:col-span-2">
            {(id) => <Input id={id} value={f.name} onChange={(e) => up({ name: e.target.value })} maxLength={120} placeholder={t('commission.rules.namePlaceholder')} />}
          </Field>
          <Field label={t('commission.rules.scope')} hint={f.locationId ? t('commission.rules.scopeFacilityHint') : t('commission.rules.scopeNetworkHint')}>
            {(id) => (
              <Select id={id} value={f.locationId} onChange={(e) => up({ locationId: e.target.value })}>
                <option value="">{t('commission.rules.network')}</option>
                {options?.facilities.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} · {l.code}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('commission.rules.productsLabel')}>
            {(id) => (
              <Select id={id} value={f.products} onChange={(e) => up({ products: e.target.value as Form['products'] })}>
                {(['hearing_aids', 'accessories', 'all', 'item'] as const).map((x) => (
                  <option key={x} value={x}>
                    {t(`commission.products.${x}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {f.products === 'item' && (
            <Field label={t('commission.rules.item')} required error={errors.itemId} className="sm:col-span-2">
              {(id) => (
                <Select id={id} value={f.itemId} onChange={(e) => up({ itemId: e.target.value })}>
                  <option value="">{t('commission.rules.chooseItem')}</option>
                  <optgroup label={t('commission.products.hearing_aids')}>
                    {aids.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label={t('commission.products.accessories')}>
                    {others.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </optgroup>
                </Select>
              )}
            </Field>
          )}
        </div>

        <div className="grid gap-3 rounded-xl border border-line p-4">
          <span className="text-[13px] font-medium">{t('commission.rules.howMuch')}</span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup">
            {(['percent', 'fixed'] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={f.kind === k} onClick={() => up({ kind: k })} className={cn('rounded-xl border px-3 py-2.5 text-left text-[13px] transition-colors', f.kind === k ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2')}>
                <span className="block font-semibold">{t(`commission.rules.kind.${k}`)}</span>
                <span className="text-xs text-muted">{t(`commission.rules.kindHint.${k}`)}</span>
              </button>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {f.kind === 'percent' ? (
              <>
                <Field label={t('commission.rules.percent')} required error={errors.value}>
                  {(id) => (
                    <div className="relative">
                      <Input id={id} inputMode="decimal" value={f.percent} onChange={(e) => up({ percent: e.target.value })} className="pr-8 tabular-nums" placeholder="10" aria-invalid={!!errors.value || undefined} />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-subtle">%</span>
                    </div>
                  )}
                </Field>
                <Field label={t('commission.rules.base')} hint={t(`commission.rules.baseHint.${f.base}`)}>
                  {(id) => (
                    <Select id={id} value={f.base} onChange={(e) => up({ base: e.target.value as Form['base'] })}>
                      <option value="net">{t('commission.rules.baseNet')}</option>
                      <option value="gross">{t('commission.rules.baseGross')}</option>
                    </Select>
                  )}
                </Field>
              </>
            ) : (
              <Field label={f.products === 'hearing_aids' ? t('commission.rules.fixedAid') : t('commission.rules.fixedUnit')} hint={t('commission.rules.fixedHint')} required error={errors.value}>
                {(id) => <MoneyInput id={id} value={f.fixed} onChange={(v) => up({ fixed: v })} invalid={!!errors.value} placeholder="150" />}
              </Field>
            )}
          </div>
        </div>

        <div className="grid gap-2">
          <span className="text-[13px] font-medium">{t('commission.rules.due')}</span>
          <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
            {(['delivered', 'delivered_paid', 'approved'] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={f.eligibility === k} onClick={() => up({ eligibility: k })} className={cn('rounded-xl border px-3 py-2.5 text-left text-[13px] transition-colors', f.eligibility === k ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2')}>
                <span className="block font-semibold">{t(`commission.eligibility.${k}`)}</span>
                <span className="text-xs text-muted">{t(`commission.eligibilityHint.${k}`)}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('commission.rules.validFrom')} hint={t('commission.rules.validHint')}>
            {(id) => <Input id={id} type="date" value={f.validFrom} max={f.validTo || undefined} onChange={(e) => up({ validFrom: e.target.value })} />}
          </Field>
          <Field label={t('commission.rules.validTo')} error={errors.validTo}>
            {(id) => <Input id={id} type="date" value={f.validTo} min={f.validFrom || undefined} onChange={(e) => up({ validTo: e.target.value })} />}
          </Field>
          <Field label={t('commission.rules.description')} className="sm:col-span-2">
            {(id) => <Textarea id={id} value={f.description} onChange={(e) => up({ description: e.target.value })} rows={2} maxLength={500} placeholder={t('commission.rules.descriptionPlaceholder')} />}
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1">
            <SwitchField checked={f.promo} onCheckedChange={(v) => up({ promo: v })} label={t('commission.rules.promo')} />
            <p className="pl-[54px] text-xs text-subtle">{t('commission.rules.promoHint')}</p>
          </div>
          <div className="grid gap-1">
            <SwitchField checked={f.active} onCheckedChange={(v) => up({ active: v })} label={t('commission.rules.activeLabel')} />
            <p className="pl-[54px] text-xs text-subtle">{t('commission.rules.activeHint')}</p>
          </div>
        </div>

        <PreviewBox ready={previewReady} loading={preview.isFetching} data={p} error={preview.error} />
      </div>
    </Dialog>
  );
}

function PreviewBox({ ready, loading, data, error }: { ready: boolean; loading: boolean; data?: { contracts: number; estimateDeltaCents: number; accrueNow: number; accrueCents: number }; error: unknown }) {
  const { t } = useTranslation();
  let body: ReactNode;
  if (!ready) body = <p className="text-muted">{t('commission.rules.previewFill')}</p>;
  else if (error) body = <p className="text-danger">{commissionError(error)}</p>;
  else if (!data) body = <p className="text-muted">{t('commission.rules.previewLoading')}</p>;
  else if (!data.contracts) body = <p className="text-muted">{t('commission.rules.previewNone')}</p>;
  else
    body = (
      <ul className="grid gap-1">
        <li>{t('commission.rules.previewContracts', { count: data.contracts })}</li>
        {data.estimateDeltaCents !== 0 && <li>{t(data.estimateDeltaCents > 0 ? 'commission.rules.previewUp' : 'commission.rules.previewDown', { amount: money(Math.abs(data.estimateDeltaCents)) })}</li>}
        {data.accrueNow > 0 && (
          <li className="font-medium text-fg">
            <AlertTriangle className="mr-1 inline size-3.5 text-warning" />
            {t('commission.rules.previewAccrue', { count: data.accrueNow, amount: money(data.accrueCents) })}
          </li>
        )}
      </ul>
    );
  return (
    <div className={cn('grid gap-1.5 rounded-xl border px-4 py-3 text-[13px] transition-opacity', loading && 'opacity-70', data?.accrueNow ? 'border-warning/50 bg-warning-soft/60' : 'border-line bg-surface-2/60')} aria-live="polite">
      <span className="flex items-center gap-1.5 font-semibold">
        <ListChecks className="size-4 text-accent-text" />
        {t('commission.rules.previewTitle')}
      </span>
      {body}
      <p className="text-xs text-subtle">{t('commission.rules.previewNote')}</p>
    </div>
  );
}

/** One payment run: what it pays, with its statement. */
function PaymentDetail({ payment, onClose }: { payment: PaymentItem | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { data } = useQuery({ queryKey: ['commission-payments', 'one', payment?.id], queryFn: () => get<{ payment: PaymentItem; items: CommissionItem[] }>(`/api/hq/commission-payments/${payment!.id}`), enabled: !!payment });
  const p = data?.payment ?? payment;
  return (
    <Dialog open={!!payment} onOpenChange={(o) => !o && onClose()} title={t('commission.hq.runDetail', { number: p?.number })} description={p ? `${p.location.name} · ${p.location.code}` : undefined} size="xl">
      {p && (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-line p-4 text-[13px] sm:grid-cols-4">
            <div className="grid gap-0.5">
              <span className="text-subtle">{t('commission.col.status')}</span>
              <span>
                <PaymentStatusBadge status={p.status} />
              </span>
            </div>
            <div className="grid gap-0.5">
              <span className="text-subtle">{t('commission.col.amount')}</span>
              <span className="text-[17px] font-semibold tabular-nums">{money(p.totalCents)}</span>
            </div>
            <div className="grid gap-0.5">
              <span className="text-subtle">{t('commission.hq.paidOn')}</span>
              <span className="font-medium">{p.paidOn ? date(p.paidOn) : '—'}</span>
            </div>
            <div className="grid gap-0.5">
              <span className="text-subtle">{t('commission.hq.reference')}</span>
              <span className="font-medium">{p.reference ?? '—'}</span>
            </div>
            <p className="col-span-full text-xs text-subtle">
              {t('commission.hq.runBy', { name: p.createdBy ?? '—', date: date(p.createdAt) })}
              {p.paidBy && ` · ${t('commission.hq.paidBy', { name: p.paidBy })}`}
              {p.note && ` · ${p.note}`}
              {p.cancelReason && ` · ${p.cancelReason}`}
            </p>
          </div>
          <div className="flex justify-end">{p.status !== 'cancelled' && <StatementMenu href={(format) => withLang(`/api/commission-payments/${p.id}/statement`, {}, format)} />}</div>
          <div className="overflow-hidden rounded-xl border border-line">{data ? <CommissionTable items={data.items} hq /> : <ListSkeleton />}</div>
        </div>
      )}
    </Dialog>
  );
}
