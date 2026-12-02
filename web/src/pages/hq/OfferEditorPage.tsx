import { agreedPriceCents } from '@oto/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Info, Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { DealDetail } from '@/components/deals/types';
import { Button } from '@/components/ui/button';
import { Field, Input, MoneyInput, Select, Textarea } from '@/components/ui/input';
import { Checkbox, Skeleton } from '@/components/ui/misc';
import { ApiError, get, post, put } from '@/lib/api';
import { money } from '@/lib/format';
import { centsToInput, cn, euroInputToCents } from '@/lib/utils';

interface Obligation {
  type: string;
  description: string;
  payer: string;
  payee: string;
  basis: string;
  amount: string;
  percent: string;
  frequency: string;
  startOn: string;
  endOn: string;
}
interface Payment {
  kind: string;
  description: string;
  amount: string;
  dueOn: string;
  milestone: string;
}
interface PayFigure {
  personLabel: string;
  figureKind: string;
  amount: string;
  frequency: string;
}

interface Form {
  kind: string;
  title: string;
  validUntil: string;
  acquisitionType: string;
  percentAcquired: string;
  fixed: string;
  payable: string;
  payableTreatment: string;
  debt: string;
  debtTreatment: string;
  terms: string;
  changeSummary: string;
  siteIds: string[];
  obligations: Obligation[];
  payments: Payment[];
  payFigures: PayFigure[];
}

interface VersionFull {
  id: string;
  dealId: string;
  versionNo: number;
  kind: string;
  status: string;
  title: string;
  validUntil: string | null;
  acquisitionType: string;
  percentAcquiredBp: number | null;
  fixedConsiderationCents: number;
  payableToSellersCents: number;
  payableTreatment: string;
  debtAssumedCents: number;
  debtTreatment: string;
  terms: string | null;
  changeSummary: string | null;
  lockVersion: number;
  sites: { id: string }[];
  obligations: { type: string; description: string | null; payer: string; payee: string; basis: string; amountCents: number | null; percentBp: number | null; frequency: string; startOn: string | null; endOn: string | null }[];
  payments: { kind: string; description: string | null; amountCents: number; dueOn: string | null; milestone: string | null }[];
  payFigures: { personLabel: string; figureKind: string; amountCents: number; frequency: string }[];
  payrollVisible: boolean;
}

const OBL_TYPES = ['rent', 'franchise_fee', 'commission', 'management_pay', 'equipment_loan', 'group_funded_works'];
const FREQS = ['one_off', 'monthly', 'quarterly', 'yearly'];
const PAY_KINDS = ['deposit', 'instalment', 'milestone', 'balance'];

const blankObligation = (): Obligation => ({ type: 'rent', description: '', payer: 'Otofarma', payee: '', basis: 'fixed', amount: '', percent: '', frequency: 'monthly', startOn: '', endOn: '' });
const blankPayment = (): Payment => ({ kind: 'deposit', description: '', amount: '', dueOn: '', milestone: '' });
const blankPay = (): PayFigure => ({ personLabel: '', figureKind: 'gross_pay', amount: '', frequency: 'yearly' });

function Block({ step, title, description, children, aside }: { step: number; title: string; description?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="card">
      <header className="flex items-start gap-3 border-b border-line px-[var(--pad-card)] py-3.5">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent-text">{step}</span>
        <div className="grid flex-1 gap-0.5">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          {description && <p className="text-[13px] text-muted">{description}</p>}
        </div>
        {aside}
      </header>
      <div className="card-pad">{children}</div>
    </section>
  );
}

export function OfferEditorPage() {
  const { t } = useTranslation();
  const params = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const location = useLocation();
  const isEdit = location.pathname.endsWith('/edit');
  const editingId = isEdit ? params.id : undefined;
  const dealIdParam = isEdit ? undefined : params.id;

  const versionQ = useQuery({ queryKey: ['offer', editingId], queryFn: () => get<{ version: VersionFull }>(`/api/offers/${editingId}`), enabled: !!editingId });
  const dealId = dealIdParam ?? versionQ.data?.version.dealId;
  const dealQ = useQuery({ queryKey: ['deal', dealId], queryFn: () => get<DealDetail>(`/api/deals/${dealId}`), enabled: !!dealId });
  const deal = dealQ.data;
  const kinds = deal?.deal.stage === 'final_agreement' ? ['final_agreement'] : ['offer', 'loi'];
  const payrollVisible = editingId ? !!versionQ.data?.version.payrollVisible : !!deal?.visibility.docClasses.includes('payroll');

  const [f, setF] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (f || !deal) return;
    const v = versionQ.data?.version;
    if (editingId && !v) return;
    if (v) {
      setF({
        kind: v.kind,
        title: v.title,
        validUntil: v.validUntil ?? '',
        acquisitionType: v.acquisitionType,
        percentAcquired: v.percentAcquiredBp != null ? String(v.percentAcquiredBp / 100) : '',
        fixed: centsToInput(v.fixedConsiderationCents),
        payable: v.payableToSellersCents ? centsToInput(v.payableToSellersCents) : '',
        payableTreatment: v.payableTreatment,
        debt: v.debtAssumedCents ? centsToInput(v.debtAssumedCents) : '',
        debtTreatment: v.debtTreatment,
        terms: v.terms ?? '',
        changeSummary: v.changeSummary ?? '',
        siteIds: v.sites.map((s) => s.id),
        obligations: v.obligations.map((o) => ({ type: o.type, description: o.description ?? '', payer: o.payer, payee: o.payee, basis: o.basis, amount: centsToInput(o.amountCents), percent: o.percentBp != null ? String(o.percentBp / 100) : '', frequency: o.frequency, startOn: o.startOn ?? '', endOn: o.endOn ?? '' })),
        payments: v.payments.map((p) => ({ kind: p.kind, description: p.description ?? '', amount: centsToInput(p.amountCents), dueOn: p.dueOn ?? '', milestone: p.milestone ?? '' })),
        payFigures: v.payFigures.map((p) => ({ personLabel: p.personLabel, figureKind: p.figureKind, amount: centsToInput(p.amountCents), frequency: p.frequency })),
      });
    } else {
      const share = deal.deal.dealModel === 'share_purchase';
      const asset = deal.deal.dealModel === 'asset_purchase';
      const kind = kinds[0]!;
      setF({
        kind,
        title: kind === 'final_agreement' ? t('editor.defaultAgreementTitle', { name: deal.deal.name }) : t('editor.defaultTitle', { name: deal.deal.name }),
        validUntil: new Date(Date.now() + 21 * 86400_000).toISOString().slice(0, 10),
        acquisitionType: share ? 'share' : asset ? 'asset' : 'none',
        percentAcquired: share ? '100' : '',
        fixed: '',
        payable: '',
        payableTreatment: 'included',
        debt: '',
        debtTreatment: 'included',
        terms: '',
        changeSummary: '',
        siteIds: deal.sites.map((s) => s.id),
        obligations: [],
        payments: [],
        payFigures: [],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deal, versionQ.data]);

  const price = useMemo(() => {
    if (!f) return 0;
    return agreedPriceCents({
      fixedConsiderationCents: euroInputToCents(f.fixed) ?? 0,
      payableToSellersCents: euroInputToCents(f.payable) ?? 0,
      payableTreatment: f.payableTreatment as 'included',
      debtAssumedCents: euroInputToCents(f.debt) ?? 0,
      debtTreatment: f.debtTreatment as 'included',
    });
  }, [f]);
  const scheduled = f?.payments.reduce((s, p) => s + (euroInputToCents(p.amount) ?? 0), 0) ?? 0;

  if (!f || !deal) {
    return (
      <div className="grid gap-5">
        <Skeleton className="h-8 w-80" />
        <Skeleton className="h-64 rounded-[var(--radius)]" />
        <Skeleton className="h-64 rounded-[var(--radius)]" />
      </div>
    );
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => (p ? { ...p, [k]: v } : p));
  const upd = <K extends 'obligations' | 'payments' | 'payFigures'>(k: K, i: number, patch: Partial<Form[K][number]>) =>
    setF((p) => (p ? { ...p, [k]: (p[k] as Form[K][number][]).map((x, j) => (j === i ? { ...x, ...patch } : x)) } : p));
  const remove = (k: 'obligations' | 'payments' | 'payFigures', i: number) => setF((p) => (p ? { ...p, [k]: (p[k] as unknown[]).filter((_, j) => j !== i) } : p));

  const save = async () => {
    setSaving(true);
    setErrors({});
    const body = {
      kind: f.kind,
      title: f.title,
      validUntil: f.validUntil || null,
      acquisitionType: f.acquisitionType,
      percentAcquired: f.percentAcquired ? Number(f.percentAcquired.replace(',', '.')) : null,
      fixedConsiderationCents: euroInputToCents(f.fixed) ?? 0,
      payableToSellersCents: euroInputToCents(f.payable) ?? 0,
      payableTreatment: f.payableTreatment,
      debtAssumedCents: euroInputToCents(f.debt) ?? 0,
      debtTreatment: f.debtTreatment,
      terms: f.terms || null,
      changeSummary: f.changeSummary || null,
      siteIds: f.siteIds,
      obligations: f.obligations.map((o) => ({
        type: o.type,
        description: o.description || null,
        payer: o.payer,
        payee: o.payee,
        basis: o.basis,
        amountCents: o.basis === 'percent_of_revenue' ? null : (euroInputToCents(o.amount) ?? 0),
        percent: o.basis === 'percent_of_revenue' ? Number(o.percent.replace(',', '.')) || 0 : null,
        frequency: o.frequency,
        startOn: o.startOn || null,
        endOn: o.endOn || null,
      })),
      payments: f.payments.map((p) => ({ kind: p.kind, description: p.description || null, amountCents: euroInputToCents(p.amount) ?? 0, dueOn: p.dueOn || null, milestone: p.milestone || null })),
      payFigures: payrollVisible ? f.payFigures.map((p) => ({ personLabel: p.personLabel, figureKind: p.figureKind, amountCents: euroInputToCents(p.amount) ?? 0, frequency: p.frequency })) : [],
    };
    try {
      const res = editingId
        ? await put<{ id: string }>(`/api/offers/${editingId}`, { ...body, lockVersion: versionQ.data!.version.lockVersion })
        : await post<{ id: string }>(`/api/deals/${deal.deal.id}/offers`, body);
      await qc.invalidateQueries({ queryKey: ['deal', deal.deal.id] });
      await qc.invalidateQueries({ queryKey: ['offer'] });
      toast.success(t('editor.saved'));
      navigate(`/hq/offers/${editingId ?? res.id}`);
    } catch (e) {
      if (e instanceof ApiError) {
        if (e.fields) setErrors(e.fields);
        toast.error(e.code === 'conflict' ? t('errors.conflict') : e.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const errFor = (prefix: string) => Object.entries(errors).find(([k]) => k.startsWith(prefix))?.[1];

  return (
    <div className="grid gap-5">
      <nav className="flex items-center gap-1.5 text-[13px] text-muted" aria-label={t('common.breadcrumb')}>
        <Link to="/hq/deals" className="hover:text-fg">{t('nav.deals')}</Link>
        <ChevronRight className="size-3.5" />
        <Link to={`/hq/deals/${deal.deal.id}?tab=offers`} className="hover:text-fg">{deal.deal.name}</Link>
        <ChevronRight className="size-3.5" />
        <span className="text-fg">{editingId ? t('editor.editVersion', { n: versionQ.data?.version.versionNo }) : t('editor.newVersion')}</span>
      </nav>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{editingId ? t('editor.editTitle') : t('editor.newTitle')}</h1>
          <p className="mt-1 text-sm text-muted">{t('editor.subtitle')}</p>
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid gap-5">
          <Block step={1} title={t('editor.document')}>
            <div className="grid gap-4 sm:grid-cols-[1fr_2fr_1fr]">
              <Field label={t('editor.kind')}>
                {(id) => (
                  <Select id={id} value={f.kind} onChange={(e) => set('kind', e.target.value)}>
                    {kinds.map((k) => <option key={k} value={k}>{t(`offerKind.${k}`)}</option>)}
                  </Select>
                )}
              </Field>
              <Field label={t('editor.titleLabel')} error={errors.title}>{(id) => <Input id={id} value={f.title} onChange={(e) => set('title', e.target.value)} />}</Field>
              <Field label={t('editor.validUntil')}>{(id) => <Input id={id} type="date" value={f.validUntil} onChange={(e) => set('validUntil', e.target.value)} />}</Field>
            </div>
            {f.kind === 'loi' && (
              <p className="mt-3 flex items-center gap-2 text-xs text-muted">
                <Info className="size-3.5" />
                {t('editor.loiNote')}
              </p>
            )}
          </Block>

          <Block step={2} title={t('editor.acquisition')} description={t('editor.acquisitionBody')}>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={t('editor.acquisitionType')}>
                {(id) => (
                  <Select id={id} value={f.acquisitionType} onChange={(e) => set('acquisitionType', e.target.value)}>
                    {['share', 'asset', 'none'].map((a) => <option key={a} value={a}>{t(`acquisitionType.${a}`)}</option>)}
                  </Select>
                )}
              </Field>
              {f.acquisitionType === 'share' && (
                <Field label={t('editor.percentAcquired')} error={errors.percentAcquired}>{(id) => <Input id={id} inputMode="decimal" value={f.percentAcquired} onChange={(e) => set('percentAcquired', e.target.value)} placeholder="100" />}</Field>
              )}
              <Field label={t('editor.currency')}>{(id) => <Input id={id} value="EUR" disabled />}</Field>
            </div>
            <div className="mt-5 grid gap-3">
              <PriceRow label={t('editor.fixed')} hint={t('editor.fixedHint')} value={f.fixed} onValue={(v) => set('fixed', v)} />
              <PriceRow label={t('editor.payable')} hint={t('editor.payableHint')} value={f.payable} onValue={(v) => set('payable', v)} treatment={f.payableTreatment} onTreatment={(v) => set('payableTreatment', v)} />
              <PriceRow label={t('editor.debt')} hint={t('editor.debtHint')} value={f.debt} onValue={(v) => set('debt', v)} treatment={f.debtTreatment} onTreatment={(v) => set('debtTreatment', v)} />
            </div>
          </Block>

          <Block step={3} title={t('editor.sites')} description={t('editor.sitesBody')}>
            <div className="grid gap-2 sm:grid-cols-2">
              {deal.sites.map((s) => {
                const on = f.siteIds.includes(s.id);
                return (
                  <label key={s.id} className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors', on ? 'border-accent bg-accent-soft/50' : 'border-line hover:bg-surface-2')}>
                    <Checkbox checked={on} onCheckedChange={(v) => set('siteIds', v ? [...f.siteIds, s.id] : f.siteIds.filter((x) => x !== s.id))} label={s.label} />
                    <span className="grid text-sm">
                      <span className="font-medium">{s.label}</span>
                      <span className="text-xs text-muted">{s.addressLine}, {s.city}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            {errFor('siteIds') && <p className="mt-2 text-xs font-medium text-danger">{errFor('siteIds')}</p>}
          </Block>

          <Block
            step={4}
            title={t('editor.obligations')}
            description={t('editor.obligationsBody')}
            aside={<Button variant="ghost" size="sm" onClick={() => set('obligations', [...f.obligations, blankObligation()])}><Plus />{t('common.add')}</Button>}
          >
            {!f.obligations.length && <p className="text-sm text-muted">{t('editor.noObligations')}</p>}
            <div className="grid gap-3">
              {f.obligations.map((o, i) => (
                <div key={i} className="grid gap-3 rounded-xl border border-line bg-surface-2/40 p-3 sm:grid-cols-6">
                  <Select aria-label={t('editor.obligationType')} value={o.type} onChange={(e) => upd('obligations', i, { type: e.target.value })} className="sm:col-span-2">
                    {OBL_TYPES.map((x) => <option key={x} value={x}>{t(`obligation.${x}`)}</option>)}
                  </Select>
                  <Input aria-label={t('editor.payer')} placeholder={t('editor.payer')} value={o.payer} onChange={(e) => upd('obligations', i, { payer: e.target.value })} className="sm:col-span-2" />
                  <Input aria-label={t('editor.payee')} placeholder={t('editor.payee')} value={o.payee} onChange={(e) => upd('obligations', i, { payee: e.target.value })} className="sm:col-span-2" />
                  <Select aria-label={t('editor.basis')} value={o.basis} onChange={(e) => upd('obligations', i, { basis: e.target.value })} className="sm:col-span-2">
                    {['fixed', 'percent_of_revenue', 'per_unit'].map((x) => <option key={x} value={x}>{t(`basis.${x}`)}</option>)}
                  </Select>
                  {o.basis === 'percent_of_revenue' ? (
                    <Input aria-label="%" inputMode="decimal" placeholder="5 %" value={o.percent} onChange={(e) => upd('obligations', i, { percent: e.target.value })} />
                  ) : (
                    <MoneyInput value={o.amount} onChange={(v) => upd('obligations', i, { amount: v })} />
                  )}
                  <Select aria-label={t('editor.frequency')} value={o.frequency} onChange={(e) => upd('obligations', i, { frequency: e.target.value })}>
                    {FREQS.map((x) => <option key={x} value={x}>{t(`frequency.${x}`)}</option>)}
                  </Select>
                  <Input aria-label={t('editor.start')} type="date" value={o.startOn} onChange={(e) => upd('obligations', i, { startOn: e.target.value })} />
                  <Input aria-label={t('editor.end')} type="date" value={o.endOn} onChange={(e) => upd('obligations', i, { endOn: e.target.value })} />
                  <Input aria-label={t('common.notes')} placeholder={t('editor.obligationNote')} value={o.description} onChange={(e) => upd('obligations', i, { description: e.target.value })} className="sm:col-span-3" />
                  <Button variant="ghost" size="icon" aria-label={t('common.remove')} onClick={() => remove('obligations', i)} className="justify-self-end">
                    <Trash2 />
                  </Button>
                </div>
              ))}
            </div>
          </Block>

          <Block
            step={5}
            title={t('editor.payments')}
            description={t('editor.paymentsBody')}
            aside={<Button variant="ghost" size="sm" onClick={() => set('payments', [...f.payments, blankPayment()])}><Plus />{t('common.add')}</Button>}
          >
            {!f.payments.length && <p className="text-sm text-muted">{t('editor.noPayments')}</p>}
            <div className="grid gap-3">
              {f.payments.map((p, i) => (
                <div key={i} className="grid gap-3 rounded-xl border border-line bg-surface-2/40 p-3 sm:grid-cols-[1fr_1fr_1fr_1.4fr_auto]">
                  <Select aria-label={t('editor.paymentKind')} value={p.kind} onChange={(e) => upd('payments', i, { kind: e.target.value })}>
                    {PAY_KINDS.map((x) => <option key={x} value={x}>{t(`paymentKind.${x}`)}</option>)}
                  </Select>
                  <MoneyInput value={p.amount} onChange={(v) => upd('payments', i, { amount: v })} />
                  <Input aria-label={t('deals.due')} type="date" value={p.dueOn} onChange={(e) => upd('payments', i, { dueOn: e.target.value })} />
                  <Input aria-label={t('editor.milestone')} placeholder={t('editor.milestone')} value={p.milestone} onChange={(e) => upd('payments', i, { milestone: e.target.value })} />
                  <Button variant="ghost" size="icon" aria-label={t('common.remove')} onClick={() => remove('payments', i)}>
                    <Trash2 />
                  </Button>
                </div>
              ))}
            </div>
            {f.payments.length > 0 && price > 0 && scheduled !== price && (
              <p className="mt-3 flex items-center gap-2 rounded-lg bg-warning-soft px-3 py-2 text-xs font-medium">
                <Info className="size-3.5" />
                {t('editor.scheduleMismatch', { scheduled: money(scheduled), price: money(price) })}
              </p>
            )}
          </Block>

          {payrollVisible && (
            <Block
              step={6}
              title={t('editor.pay')}
              description={t('editor.payBody')}
              aside={<Button variant="ghost" size="sm" onClick={() => set('payFigures', [...f.payFigures, blankPay()])}><Plus />{t('common.add')}</Button>}
            >
              {!f.payFigures.length && <p className="text-sm text-muted">{t('editor.noPay')}</p>}
              <div className="grid gap-3">
                {f.payFigures.map((p, i) => (
                  <div key={i} className="grid gap-3 rounded-xl border border-line bg-surface-2/40 p-3 sm:grid-cols-[1.4fr_1fr_1fr_0.8fr_auto]">
                    <Input aria-label={t('editor.person')} placeholder={t('editor.person')} value={p.personLabel} onChange={(e) => upd('payFigures', i, { personLabel: e.target.value })} />
                    <Select aria-label={t('editor.figure')} value={p.figureKind} onChange={(e) => upd('payFigures', i, { figureKind: e.target.value })}>
                      {['employer_cost', 'gross_pay', 'net_pay'].map((x) => <option key={x} value={x}>{t(`payFigure.${x}`)}</option>)}
                    </Select>
                    <MoneyInput value={p.amount} onChange={(v) => upd('payFigures', i, { amount: v })} />
                    <Select aria-label={t('editor.frequency')} value={p.frequency} onChange={(e) => upd('payFigures', i, { frequency: e.target.value })}>
                      <option value="yearly">{t('frequency.yearly')}</option>
                      <option value="monthly">{t('frequency.monthly')}</option>
                    </Select>
                    <Button variant="ghost" size="icon" aria-label={t('common.remove')} onClick={() => remove('payFigures', i)}>
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              </div>
            </Block>
          )}

          <Block step={payrollVisible ? 7 : 6} title={t('editor.otherTerms')}>
            <div className="grid gap-4">
              <Textarea value={f.terms} onChange={(e) => set('terms', e.target.value)} rows={5} placeholder={t('editor.termsPlaceholder')} aria-label={t('editor.otherTerms')} />
              {editingId && versionQ.data && versionQ.data.version.versionNo > 1 && (
                <Field label={t('editor.changeSummary')} hint={t('editor.changeSummaryHint')}>{(id, h) => <Input id={id} aria-describedby={h} value={f.changeSummary} onChange={(e) => set('changeSummary', e.target.value)} />}</Field>
              )}
            </div>
          </Block>
        </div>

        <aside className="grid gap-4 lg:sticky lg:top-24">
          <section className="card accent-glow overflow-hidden">
            <div className="bg-gradient-to-br from-accent-soft to-surface p-5">
              <p className="label-caps">{t('editor.agreedPrice')}</p>
              <p className="mt-2 text-[32px] font-semibold leading-none tracking-[-0.03em] tabular">{money(price)}</p>
              <p className="mt-2 text-xs text-muted">{t('editor.agreedPriceHint')}</p>
            </div>
            <dl className="grid gap-2 border-t border-line p-4 text-sm">
              <SummaryRow label={t('editor.fixed')} value={money(euroInputToCents(f.fixed) ?? 0)} />
              {!!euroInputToCents(f.payable) && <SummaryRow label={`${t('editor.payable')} (${t(`treatment.${f.payableTreatment}`)})`} value={money(euroInputToCents(f.payable))} />}
              {!!euroInputToCents(f.debt) && <SummaryRow label={`${t('editor.debt')} (${t(`treatment.${f.debtTreatment}`)})`} value={money(euroInputToCents(f.debt))} />}
              <SummaryRow label={t('editor.sitesCount')} value={String(f.siteIds.length)} />
              <SummaryRow label={t('editor.obligations')} value={String(f.obligations.length)} />
              <SummaryRow label={t('editor.scheduled')} value={money(scheduled)} />
            </dl>
            <div className="grid gap-2 border-t border-line p-4">
              <Button variant="primary" loading={saving} disabled={!f.title.trim() || !f.siteIds.length} onClick={save}>
                <Save />
                {t('editor.saveDraft')}
              </Button>
              <Button variant="ghost" onClick={() => navigate(-1)}>{t('common.cancel')}</Button>
              <p className="text-center text-xs text-subtle">{t('editor.draftNote')}</p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function PriceRow({ label, hint, value, onValue, treatment, onTreatment }: { label: string; hint: string; value: string; onValue: (v: string) => void; treatment?: string; onTreatment?: (v: string) => void }) {
  const { t } = useTranslation();
  return (
    <div className="grid items-center gap-3 rounded-xl border border-line p-3 sm:grid-cols-[1.4fr_1fr_1fr]">
      <div className="grid">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-subtle">{hint}</span>
      </div>
      <MoneyInput value={value} onChange={onValue} />
      {onTreatment ? (
        <div className="flex rounded-[10px] bg-surface-2 p-0.5" role="radiogroup" aria-label={label}>
          {(['included', 'additional'] as const).map((x) => (
            <button
              key={x}
              type="button"
              role="radio"
              aria-checked={treatment === x}
              title={t(`treatment.${x}`)}
              onClick={() => onTreatment(x)}
              className={cn('h-8 flex-1 whitespace-nowrap rounded-lg px-2 text-xs font-medium transition-colors', treatment === x ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg')}
            >
              {t(`treatmentShort.${x}`)}
            </button>
          ))}
        </div>
      ) : (
        <span />
      )}
    </div>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium tabular">{value}</dd>
    </div>
  );
}
