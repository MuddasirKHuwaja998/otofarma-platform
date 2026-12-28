import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Eye, FlaskConical, ShieldCheck, Store } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { VISION_OUTCOMES, type VisionOutcome } from '@oto/shared';
import { fullName, PatientInitials } from '@/components/care/patients';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageHeader, Skeleton } from '@/components/ui/misc';
import { useConfirm } from '@/components/ui/overlay';
import { VisionOutcomeBadge, type VisionRow, type VisionScreening } from '@/components/vision/vision';
import { get, put } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useCan } from '@/lib/session';
import { cn } from '@/lib/utils';
import { VisionLine, VisionResultView } from '../centre/VisionPages';

interface HqList {
  items: VisionRow[];
  counts: Record<VisionOutcome, number>;
  approval: { approved: boolean; approvedAt: string | null; approvedByName: string | null };
}

export function VisionHqPage() {
  const { id } = useParams();
  return id ? <VisionHqDetail id={id} /> : <VisionHqList />;
}

function VisionHqList() {
  const { t } = useTranslation();
  const can = useCan();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const outcome = (VISION_OUTCOMES as readonly string[]).includes(params.get('outcome') ?? '') ? params.get('outcome')! : 'all';
  const { data, isLoading } = useQuery({ queryKey: ['vision-hq', outcome], queryFn: () => get<HqList>(`/api/hq/vision?outcome=${outcome}`), placeholderData: (p) => p });
  const approve = useMutation({
    mutationFn: (approved: boolean) => put('/api/hq/vision/approval', { approved }),
    onSuccess: (_, approved) => {
      void qc.invalidateQueries({ queryKey: ['vision-hq'] });
      toast.success(approved ? t('vision.hq.approvedToast') : t('vision.hq.revokedToast'));
    },
  });
  const total = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : undefined;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader eyebrow={t('nav.clinicalArea')} title={t('vision.hq.title')} subtitle={t('vision.hq.subtitle')} />
      {data && (
        <section className={cn('card flex flex-wrap items-center gap-4 p-[var(--pad-card)]', !data.approval.approved && 'border-warning/50 bg-warning-soft/40')}>
          <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', data.approval.approved ? 'bg-success-soft text-success' : 'bg-warning-soft text-[oklch(0.5_0.12_70)]')}>
            {data.approval.approved ? <ShieldCheck className="size-5" /> : <FlaskConical className="size-5" />}
          </span>
          <div className="grid min-w-0 flex-1 gap-0.5">
            <p className="font-semibold">{data.approval.approved ? t('vision.hq.approved') : t('vision.hq.trial')}</p>
            <p className="text-[13px] text-muted">
              {data.approval.approved ? t('vision.hq.approvedBy', { name: data.approval.approvedByName ?? '—', when: dateTime(data.approval.approvedAt) }) : t('vision.hq.trialBody')}
            </p>
          </div>
          {can('clinical.manage') &&
            (data.approval.approved ? (
              <Button
                variant="ghost"
                onClick={async () => {
                  if (await confirm({ title: t('vision.hq.revokeQ'), body: t('vision.hq.revokeBody'), confirmLabel: t('vision.hq.revoke'), danger: true })) approve.mutate(false);
                }}
              >
                {t('vision.hq.revoke')}
              </Button>
            ) : (
              <Button
                variant="primary"
                loading={approve.isPending}
                onClick={async () => {
                  if (await confirm({ title: t('vision.hq.approveQ'), body: t('vision.hq.approveBody'), confirmLabel: t('vision.hq.approve') })) approve.mutate(true);
                }}
              >
                <ShieldCheck />
                {t('vision.hq.approve')}
              </Button>
            ))}
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        {(['all', ...VISION_OUTCOMES] as const).map((k) => (
          <button
            key={k}
            onClick={() => setParams(k === 'all' ? {} : { outcome: k }, { replace: true })}
            aria-pressed={outcome === k}
            className={cn('flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors', outcome === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}
          >
            {k === 'all' ? t('vision.hq.all') : t(`vision.outcome.${k}`)}
            <span className="tabular-nums text-subtle">{k === 'all' ? total : data?.counts[k]}</span>
          </button>
        ))}
      </div>
      <section className="card overflow-hidden">
        {isLoading ? (
          <div className="grid gap-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
        ) : !data?.items.length ? (
          <div className="grid place-items-center gap-3 px-6 py-14 text-center text-muted">
            <Eye className="size-6" />
            <p>{t('vision.hq.empty')}</p>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((r) => (
              <li key={r.id}>
                <VisionLine r={r} to={`/hq/vision/${r.id}`} showLocation />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function VisionHqDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const { data: s, isLoading, error } = useQuery({ queryKey: ['vision-hq-one', id], queryFn: () => get<{ screening: VisionScreening }>(`/api/hq/vision/${id}`).then((x) => x.screening) });
  if (error) return <p className="card p-8 text-center text-muted">{t('vision.notFound')}</p>;
  if (isLoading || !s) return <Skeleton className="h-[70vh] rounded-[var(--radius)]" />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Link to="/hq/vision" className="inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg print:hidden">
        <ArrowLeft className="size-4" />
        {t('vision.hq.title')}
      </Link>
      <section className="card flex flex-wrap items-center gap-4 p-5 sm:p-6 print:hidden">
        {s.patient && <PatientInitials p={s.patient} size={52} />}
        <div className="grid min-w-0 flex-1 gap-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[oklch(0.48_0.13_290)] dark:text-[oklch(0.8_0.08_290)]">VISTATEST · {s.number}</p>
          <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em]">{s.patient ? fullName(s.patient) : '—'}</h1>
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted">
            <VisionOutcomeBadge outcome={s.outcome} status={s.status} />
            {s.trial && <Badge tone="outline">{t('vision.trial')}</Badge>}
            {s.location && (
              <span className="inline-flex items-center gap-1">
                <Store className="size-3.5" />
                {s.location.name} · {s.location.code}
              </span>
            )}
            <span>· {s.operatorName ?? '—'}</span>
            <span>· {dateTime(s.completedAt ?? s.startedAt)}</span>
          </p>
        </div>
      </section>
      <VisionResultView s={s} />
    </div>
  );
}
