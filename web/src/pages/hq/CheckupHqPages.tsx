import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, LayoutGrid, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { Checkup, CheckupRow } from '@/components/checkup/checkup';
import { Button } from '@/components/ui/button';
import { PageHeader, Skeleton } from '@/components/ui/misc';
import { useConfirm } from '@/components/ui/overlay';
import { get, put } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useCan } from '@/lib/session';
import { cn } from '@/lib/utils';
import { CheckupFilterBar, CheckupLine, PatientHeader, Report, useCheckupFilter } from '../centre/CheckupPages';

/** Head office's clinical team: the completed Screening 112 check-ups of the shops it covers, with their reports. */
interface HqList {
  items: CheckupRow[];
  approval: { approved: boolean; approvedAt: string | null; approvedByName: string | null };
}

export function CheckupHqPage() {
  const { id } = useParams();
  return id ? <CheckupHqDetail id={id} /> : <CheckupHqList />;
}

function CheckupHqList() {
  const { t } = useTranslation();
  const can = useCan();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const alerts = params.get('alerts') === 'only' ? 'only' : 'all';
  const { data, isLoading } = useQuery({ queryKey: ['checkup-hq', alerts], queryFn: () => get<HqList>(`/api/hq/checkups?alerts=${alerts}`), placeholderData: (p) => p });
  const f = useCheckupFilter(data?.items);
  const approve = useMutation({
    mutationFn: (approved: boolean) => put('/api/hq/checkups/approval', { approved }),
    onSuccess: (_, approved) => {
      void qc.invalidateQueries({ queryKey: ['checkup-hq'] });
      toast.success(approved ? t('checkup.hq.approvedToast') : t('checkup.hq.revokedToast'));
    },
  });
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader eyebrow={t('nav.clinicalArea')} title={t('checkup.hq.title')} subtitle={t('checkup.hq.subtitle')} />
      {data && (
        <section className={cn('card flex flex-wrap items-center gap-4 p-[var(--pad-card)]', !data.approval.approved && 'border-warning/50 bg-warning-soft/40')}>
          <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', data.approval.approved ? 'bg-success-soft text-success' : 'bg-warning-soft text-[oklch(0.5_0.12_70)]')}>
            {data.approval.approved ? <ShieldCheck className="size-5" /> : <FlaskConical className="size-5" />}
          </span>
          <div className="grid min-w-0 flex-1 gap-0.5">
            <p className="font-semibold">{data.approval.approved ? t('checkup.hq.approved') : t('checkup.hq.trial')}</p>
            <p className="text-[13px] text-muted">
              {data.approval.approved ? t('checkup.hq.approvedBy', { name: data.approval.approvedByName ?? '—', when: dateTime(data.approval.approvedAt) }) : t('checkup.hq.trialBody')}
            </p>
          </div>
          {can('clinical.manage') &&
            (data.approval.approved ? (
              <Button
                variant="ghost"
                onClick={async () => {
                  if (await confirm({ title: t('checkup.hq.revokeQ'), body: t('checkup.hq.revokeBody'), confirmLabel: t('checkup.hq.revoke'), danger: true })) approve.mutate(false);
                }}
              >
                {t('checkup.hq.revoke')}
              </Button>
            ) : (
              <Button
                variant="primary"
                loading={approve.isPending}
                onClick={async () => {
                  if (await confirm({ title: t('checkup.hq.approveQ'), body: t('checkup.hq.approveBody'), confirmLabel: t('checkup.hq.approve') })) approve.mutate(true);
                }}
              >
                <ShieldCheck />
                {t('checkup.hq.approve')}
              </Button>
            ))}
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'only'] as const).map((k) => (
          <button
            key={k}
            onClick={() => setParams(k === 'all' ? {} : { alerts: k }, { replace: true })}
            aria-pressed={alerts === k}
            className={cn('rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors', alerts === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}
          >
            {k === 'all' ? t('checkup.hq.all') : t('checkup.hq.withAlerts')}
          </button>
        ))}
        <div className="min-w-[220px] flex-1">
          <CheckupFilterBar f={f} statuses={[]} />
        </div>
      </div>
      <section className="card overflow-hidden">
        {isLoading ? (
          <div className="grid gap-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
        ) : !data?.items.length ? (
          <div className="grid place-items-center gap-3 px-6 py-14 text-center text-muted">
            <LayoutGrid className="size-6" />
            <p>{t('checkup.hq.empty')}</p>
          </div>
        ) : !f.shown.length ? (
          <p className="px-6 py-10 text-center text-[14px] text-muted">{t('checkup.list.none')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {f.shown.map((r) => (
              <li key={r.id}>
                <CheckupLine r={r} to={`/hq/screening112/${r.id}`} showLocation />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function CheckupHqDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const { data: c, isLoading, error } = useQuery({ queryKey: ['checkup-hq-one', id], queryFn: () => get<{ checkup: Checkup }>(`/api/hq/checkups/${id}`).then((x) => x.checkup) });
  if (error) return <p className="card p-8 text-center text-muted">{t('checkup.notFound')}</p>;
  if (isLoading || !c) return <Skeleton className="h-[70vh] rounded-[var(--radius)]" />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PatientHeader c={c} back="/hq/screening112" backLabel={t('checkup.hq.title')} />
      <Report c={c} hq />
    </div>
  );
}
