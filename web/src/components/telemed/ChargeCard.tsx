import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, CreditCard, Euro, Plus, Stethoscope, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/overlay';
import { get, post } from '@/lib/api';
import { dateTime, money } from '@/lib/format';

export interface Charge {
  id: string;
  service: string;
  amountCents: number;
  status: 'due' | 'paid' | 'cancelled';
  paidAt: string | null;
  paidMethod: string | null;
  note: string | null;
  parentId: string | null;
  createdAt: string;
  /** Screening 112: the check-up and the area charged. */
  checkupId?: string | null;
  areaName?: string | null;
  patient: { id: string; firstName?: string; lastName?: string; code?: string };
}

export function ChargeStatus({ c }: { c: Charge }) {
  const { t } = useTranslation();
  if (c.status === 'paid') return <Badge tone="success">{t('telemed.paid', { method: t(`telemed.method.${c.paidMethod ?? 'other'}`) })}</Badge>;
  if (c.status === 'cancelled') return <Badge tone="neutral">{t('telemed.cancelled')}</Badge>;
  return <Badge tone="warning">{t('telemed.due')}</Badge>;
}

/** Mark paid at the counter: cash, card or other. */
export function PayButtons({ c, onDone, size = 'sm' }: { c: Charge; onDone: () => void; size?: 'sm' | 'md' }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const pay = useMutation({ mutationFn: (method: string) => post(`/api/centre/telemed/charges/${c.id}/pay`, { method }), onSuccess: onDone });
  const unpay = useMutation({ mutationFn: () => post(`/api/centre/telemed/charges/${c.id}/unpay`), onSuccess: onDone });
  const waive = useMutation({ mutationFn: (reason: string) => post(`/api/centre/telemed/charges/${c.id}/cancel`, { reason }), onSuccess: onDone });
  const restore = useMutation({ mutationFn: () => post(`/api/centre/telemed/charges/${c.id}/restore`), onSuccess: onDone });
  const askWaive = async () => {
    // A practice test, a free test, a consultation added by mistake: no charge, with the reason kept.
    const reason = await confirm({ title: t('telemed.waiveTitle'), body: t('telemed.waiveBody'), confirmLabel: t('telemed.waive'), reason: { label: t('telemed.waiveReason'), minLength: 3 } });
    if (typeof reason === 'string') waive.mutate(reason);
  };
  if (c.status === 'paid')
    return (
      <Button variant="ghost" size="sm" onClick={() => unpay.mutate()} loading={unpay.isPending}>
        <Undo2 />
        {t('telemed.unpay')}
      </Button>
    );
  if (c.status === 'cancelled')
    return (
      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
        {c.note && <span>{t('telemed.waivedBecause', { reason: c.note })}</span>}
        <Button variant="ghost" size="sm" onClick={() => restore.mutate()} loading={restore.isPending}>
          <Undo2 />
          {t('telemed.restore')}
        </Button>
      </div>
    );
  if (c.status !== 'due') return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button variant="primary" size={size === 'md' ? undefined : 'sm'} onClick={() => pay.mutate('cash')} loading={pay.isPending && pay.variables === 'cash'}>
        <Banknote />
        {t('telemed.payCash')}
      </Button>
      <Button variant="secondary" size={size === 'md' ? undefined : 'sm'} onClick={() => pay.mutate('card')} loading={pay.isPending && pay.variables === 'card'}>
        <CreditCard />
        {t('telemed.payCard')}
      </Button>
      <Button variant="ghost" size={size === 'md' ? undefined : 'sm'} onClick={() => pay.mutate('other')} loading={pay.isPending && pay.variables === 'other'}>
        {t('telemed.payOther')}
      </Button>
      <Button variant="ghost" size={size === 'md' ? undefined : 'sm'} className="text-muted" onClick={() => void askWaive()} loading={waive.isPending}>
        {t('telemed.waive')}
      </Button>
    </div>
  );
}

/**
 * Under a completed test: what it costs (€20, or €49 with the doctor's consultation), add the consultation after the
 * test (+€29), and mark it paid at the counter.
 */
export function ChargeCard({ screeningId, visionId }: { screeningId?: string; visionId?: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const key = ['telemed-charge', screeningId ?? visionId];
  const { data } = useQuery({
    queryKey: key,
    queryFn: () => get<{ charge: Charge | null; consult: Charge | null }>(`/api/centre/telemed/charges/for-test?${screeningId ? `screening=${screeningId}` : `vision=${visionId}`}`),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ['telemed-charges'] });
  };
  const consult = useMutation({ mutationFn: () => post(`/api/centre/telemed/charges/${data!.charge!.id}/consult`), onSuccess: refresh });
  const bundle = useMutation({ mutationFn: () => post(`/api/centre/telemed/charges/${data!.charge!.id}/bundle`), onSuccess: refresh });
  const c = data?.charge;
  if (!c) return null;
  const isBundle = c.service.endsWith('_bundle');
  const k = data.consult;
  const total = c.amountCents + (k && k.status !== 'cancelled' ? k.amountCents : 0);
  return (
    <section className="card grid gap-3 p-4 print:hidden sm:p-5" aria-label={t('telemed.cardTitle')}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
          <Euro className="size-5" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className="text-[15px] font-semibold">
            {t(`telemed.service.${c.service}`)} · {money(c.amountCents)}
          </p>
          <p className="text-[12.5px] text-muted">{c.status === 'paid' && c.paidAt ? t('telemed.paidOn', { when: dateTime(c.paidAt) }) : t('telemed.cardHint')}</p>
        </div>
        <ChargeStatus c={c} />
      </div>
      <PayButtons c={c} onDone={refresh} />
      {isBundle ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px]">
          <Stethoscope className="size-4 text-accent-text" />
          <span className="flex-1">{t('telemed.consultIncluded')}</span>
          <Button variant="secondary" size="sm" asChild>
            <Link to="/centre/tele">{t('telemed.bookConsult')}</Link>
          </Button>
        </div>
      ) : k ? (
        <div className="grid gap-2 rounded-xl bg-surface-2 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <Stethoscope className="size-4 text-accent-text" />
            <span className="flex-1 font-medium">
              {t('telemed.service.consult')} · + {money(k.amountCents)}
            </span>
            <ChargeStatus c={k} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PayButtons c={k} onDone={refresh} />
            <Button variant="ghost" size="sm" asChild>
              <Link to="/centre/tele">{t('telemed.bookConsult')}</Link>
            </Button>
          </div>
        </div>
      ) : (
        c.status !== 'cancelled' && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => consult.mutate()} loading={consult.isPending}>
              <Plus />
              {t('telemed.addConsult', { price: money(2900) })}
            </Button>
            {c.status === 'due' && (
              <button type="button" onClick={() => bundle.mutate()} className="text-[12.5px] font-medium text-accent-text hover:underline">
                {t('telemed.makeBundle', { price: money(4900) })}
              </button>
            )}
          </div>
        )
      )}
      {k && <p className="text-right text-[13px] font-semibold">{t('telemed.total', { amount: money(total) })}</p>}
    </section>
  );
}
