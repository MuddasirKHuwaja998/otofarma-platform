import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarClock, Inbox, PackagePlus, Search } from 'lucide-react';
import { m as motion } from 'motion/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { NewRequestDialog } from '@/components/supplies/NewRequest';
import { RequestDetail } from '@/components/supplies/RequestDetail';
import { FulfilmentBar, IssueBadge, PriorityBadge, SupplyStatusBadge, type RequestRow } from '@/components/supplies/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { get, qs } from '@/lib/api';
import { date, isPast, relative } from '@/lib/format';
import { useCan } from '@/lib/session';
import { cn } from '@/lib/utils';

const TABS = ['todo', 'open', 'issues', 'delivered', 'all'] as const;
type Tab = (typeof TABS)[number];

export function RequestsPage() {
  const { id } = useParams();
  if (id) return <RequestDetail id={id} backTo="/hq/requests" />;
  return <RequestQueue />;
}

function RequestQueue() {
  const { t } = useTranslation();
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.includes(params.get('tab') as Tab) ? params.get('tab') : 'todo') as Tab;
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(params.get('new') === '1');
  const { data, isLoading } = useQuery({
    queryKey: ['supply-requests', tab, q],
    queryFn: () => get<{ items: RequestRow[]; counts: { todo: number; open: number; issues: number; submitted: number }; can: { approve: boolean; ship: boolean } }>(`/api/supply-requests${qs({ status: tab, q: q || undefined })}`),
  });
  const counts = data?.counts;

  return (
    <div className="grid gap-5">
      <PageHeader
        title={t('nav.requests')}
        subtitle={t('supply.queueSubtitle')}
        actions={
          can('request.queue') && (
            <Button variant="primary" onClick={() => setNewOpen(true)}>
              <PackagePlus />
              {t('supply.newForShop')}
            </Button>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2">
          {TABS.map((k) => {
            const n = k === 'todo' ? counts?.todo : k === 'open' ? counts?.open : k === 'issues' ? counts?.issues : undefined;
            return (
              <button
                key={k}
                onClick={() => setParams({ tab: k }, { replace: true })}
                aria-pressed={tab === k}
                className={cn('inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors', tab === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}
              >
                {t(`supply.tab.${k}`)}
                {n !== undefined && n > 0 && <span className={cn('rounded-full px-1.5 text-[11px] font-semibold tabular', k === 'issues' ? 'bg-danger-soft text-danger' : 'bg-surface-3 text-fg')}>{n}</span>}
              </button>
            );
          })}
        </div>
        <div className="relative ml-auto w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('supply.searchQueue')} className="pl-9" aria-label={t('supply.searchQueue')} />
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20 rounded-[var(--radius)]" />
          ))}
        </div>
      ) : !data?.items.length ? (
        <EmptyState
          icon={<Inbox className="size-5" />}
          title={t(`supply.empty.${tab}`)}
          body={tab === 'todo' ? t('supply.emptyTodoBody') : undefined}
          action={
            can('request.queue') && tab === 'todo' ? (
              <Button variant="secondary" onClick={() => setNewOpen(true)}>
                <PackagePlus />
                {t('supply.newForShop')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid gap-2">
          {data.items.map((r, i) => (
            <motion.li key={r.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.025, 0.25) }}>
              <RequestCard r={r} to={`/hq/requests/${r.id}`} showShop />
            </motion.li>
          ))}
        </ul>
      )}
      <NewRequestDialog open={newOpen} onOpenChange={setNewOpen} mode="hq" />
    </div>
  );
}

export function RequestCard({ r, to, showShop }: { r: RequestRow; to: string; showShop?: boolean }) {
  const { t } = useTranslation();
  const late = r.neededBy && isPast(r.neededBy) && ['submitted', 'approved', 'in_delivery'].includes(r.status);
  const more = r.lines - 1;
  return (
    <Link to={to} className="card hover-lift group grid gap-3 px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-center">
      <div className="grid min-w-0 gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold tabular">{r.number}</span>
          <SupplyStatusBadge status={r.status} />
          <PriorityBadge priority={r.priority} status={r.status} />
          <IssueBadge count={r.qtyIssue} />
        </div>
        {showShop && (
          <span className="truncate text-sm font-medium">
            {r.locationName} <span className="font-normal text-muted">· {r.locationTown}</span>
          </span>
        )}
        <span className="truncate text-xs text-muted">
          {r.firstItem}
          {more > 0 && ` ${t('supply.andMore', { count: more })}`} · {t('supply.unitsN', { count: r.qtyRequested })}
        </span>
      </div>
      <div className="grid gap-1.5">
        <FulfilmentBar approved={r.status === 'submitted' ? r.qtyRequested : r.qtyApproved} shipped={r.qtyShipped} received={r.qtyReceived} issue={r.qtyIssue} />
        <span className="text-[11px] text-muted tabular">
          {r.status === 'submitted' ? t('supply.waitingDecision') : t('supply.receivedOfApproved', { received: r.qtyReceived, approved: r.qtyApproved })}
        </span>
      </div>
      <div className="flex items-center gap-3 sm:justify-end">
        <span className="grid text-right text-xs text-muted">
          <span>{relative(r.createdAt)}</span>
          {r.neededBy && (
            <span className={cn('inline-flex items-center justify-end gap-1', late && 'font-semibold text-danger')}>
              <CalendarClock className="size-3" />
              {date(r.neededBy)}
            </span>
          )}
        </span>
        <ArrowRight className="size-4 text-subtle transition-transform group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}
