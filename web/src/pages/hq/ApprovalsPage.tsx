import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, ClipboardCheck } from 'lucide-react';
import { m as motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { OfferStatusBadge } from '@/components/deals/chips';
import { OfferView } from '@/components/deals/OfferView';
import { Avatar, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { money, relative } from '@/lib/format';
import { cn } from '@/lib/utils';

interface ApprovalRow {
  id: string;
  subjectId: string;
  status: string;
  requesterName: string | null;
  dealName: string;
  dealNumber: string;
  versionNo: number;
  kind: string;
  title: string;
  agreedPriceCents: number;
  changeSummary: string | null;
  versionStatus: string;
  createdAt: string;
  decidedAt: string | null;
}

export function ApprovalsPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<'pending' | 'decided' | 'submitted'>((params.get('tab') as 'pending') ?? 'pending');
  const { data, isLoading, refetch } = useQuery({ queryKey: ['approvals', tab], queryFn: () => get<ApprovalRow[]>(`/api/approvals?status=${tab}`) });
  const selected = params.get('version') ?? data?.[0]?.subjectId;

  useEffect(() => {
    if (!params.get('version') && data?.[0]) setParams({ tab, version: data[0].subjectId }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  return (
    <div className="grid gap-5">
      <PageHeader title={t('nav.approvals')} subtitle={t('approvals.subtitle')} />
      <div className="flex gap-2">
        {(['pending', 'decided', 'submitted'] as const).map((k) => (
          <button
            key={k}
            onClick={() => {
              setTab(k);
              setParams({ tab: k }, { replace: true });
            }}
            className={cn('rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors', tab === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}
            aria-pressed={tab === k}
          >
            {t(`approvals.tab.${k}`)}
          </button>
        ))}
      </div>
      {isLoading ? (
        <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
          <Skeleton className="h-72 rounded-[var(--radius)]" />
          <Skeleton className="h-96 rounded-[var(--radius)]" />
        </div>
      ) : !data?.length ? (
        <EmptyState icon={tab === 'pending' ? <CheckCircle2 className="size-5" /> : <ClipboardCheck className="size-5" />} title={t(`approvals.empty.${tab}`)} body={tab === 'pending' ? t('approvals.emptyPendingBody') : undefined} />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
          <ul className="card grid max-h-[calc(100vh-240px)] gap-1 overflow-y-auto p-2 scroll-thin lg:sticky lg:top-24">
            {data.map((a) => (
              <li key={a.id}>
                <button onClick={() => setParams({ tab, version: a.subjectId }, { replace: true })} className={cn('relative grid w-full gap-1 rounded-xl px-3 py-3 text-left transition-colors', selected === a.subjectId ? 'bg-accent-soft' : 'hover:bg-surface-2')}>
                  {selected === a.subjectId && <motion.span layoutId="approval-sel" className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-accent" />}
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{a.dealName}</span>
                    <span className="shrink-0 text-sm font-semibold tabular">{money(a.agreedPriceCents)}</span>
                  </span>
                  <span className="flex items-center justify-between gap-2 text-xs text-muted">
                    <span>
                      {a.dealNumber} · v{a.versionNo} · {t(`offerKind.${a.kind}`)}
                    </span>
                    <OfferStatusBadge status={a.versionStatus} />
                  </span>
                  <span className="flex items-center gap-2 text-xs text-subtle">
                    {a.requesterName && <Avatar name={a.requesterName} size={18} />}
                    {a.requesterName} · {relative(a.createdAt)}
                  </span>
                  {a.changeSummary && <span className="truncate text-xs italic text-muted">“{a.changeSummary}”</span>}
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0">{selected && <OfferView key={selected} id={selected} compact onDecided={() => void refetch()} />}</div>
        </div>
      )}
    </div>
  );
}
