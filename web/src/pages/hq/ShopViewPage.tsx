import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Check, Ear, Eye, FilePenLine, Search, Store, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useShopView } from '@/components/shopview/ShopView';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';

interface ShopRow {
  id: string;
  code: string;
  name: string;
  town: string;
  province: string | null;
  status: string;
  patients: number;
  hearingTests: number;
  eyeTests: number;
}

/** Owner only: pick a shop and use it exactly as its staff do. */
export function ShopViewPage() {
  const { t } = useTranslation();
  const { data: s } = useSession();
  const [params] = useSearchParams();
  const next = params.get('next') ?? '/centre';
  const [q, setQ] = useState('');
  const { open, busy } = useShopView();
  const [opening, setOpening] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ['shop-view', 'shops', q],
    queryFn: () => get<{ current: string | null; items: ShopRow[] }>(`/api/shop-view/shops${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`),
    enabled: !!s?.owner,
    placeholderData: (prev) => prev,
  });
  if (s && !s.owner) return <Navigate to="/hq" replace />;
  const steps = [
    { icon: UsersRound, key: 'patients' },
    { icon: Ear, key: 'audiotest' },
    { icon: Eye, key: 'vista' },
    { icon: FilePenLine, key: 'reservations' },
  ];
  return (
    <div className="grid gap-6">
      <PageHeader title={t('shopView.pickTitle')} subtitle={t('shopView.pickSubtitle')} />

      <section className="card card-pad">
        <h2 className="text-[14px] font-semibold">{t('shopView.flowTitle')}</h2>
        <ol className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map(({ icon: Icon, key }, i) => (
            <li key={key} className="flex items-start gap-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent-text">{i + 1}</span>
              <span className="grid gap-0.5">
                <span className="flex items-center gap-1.5 text-[13.5px] font-semibold">
                  <Icon className="size-4 text-accent-text" aria-hidden />
                  {t(`shopView.task.${key}`)}
                </span>
                <span className="text-[12.5px] leading-snug text-muted">{t(`shopView.taskBody.${key}`)}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-4 rounded-xl bg-surface-2 px-3 py-2 text-[12.5px] text-muted">{t('shopView.realNote')}</p>
      </section>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('shopView.search')} className="pl-9" aria-label={t('shopView.search')} />
      </div>

      {isLoading && !data ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 rounded-[var(--radius)]" />
          ))}
        </div>
      ) : !data?.items.length ? (
        <EmptyState icon={<Store className="size-5" />} title={q ? t('shopView.noMatch') : t('shopView.noShops')} body={q ? undefined : t('shopView.noShopsBody')} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.items.map((l) => {
            const current = data.current === l.id;
            return (
              <li key={l.id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setOpening(l.id);
                    await open(l.id, next);
                    setOpening(null);
                  }}
                  className={cn(
                    'card group grid h-full w-full gap-3 p-4 text-left transition-colors hover:border-accent/60 hover:bg-surface-2 disabled:opacity-70',
                    current && 'border-accent/60 ring-1 ring-accent/30',
                  )}
                >
                  <span className="flex items-start gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-text">
                      <Store className="size-4" />
                    </span>
                    <span className="grid min-w-0 flex-1 leading-tight">
                      <span className="truncate text-[14px] font-semibold">{l.name}</span>
                      <span className="truncate text-[12px] text-muted">
                        {l.code} · {l.town}
                        {l.province ? ` (${l.province})` : ''}
                      </span>
                    </span>
                    {current ? (
                      <Badge tone="accent">
                        <Check className="size-3" />
                        {t('shopView.openNow')}
                      </Badge>
                    ) : (
                      <Badge tone={l.status === 'active' ? 'success' : 'neutral'}>{t(`location.status.${l.status}`)}</Badge>
                    )}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
                    <span>{t('shopView.patients', { count: l.patients })}</span>
                    <span>{t('shopView.hearingTests', { count: l.hearingTests })}</span>
                    <span>{t('shopView.eyeTests', { count: l.eyeTests })}</span>
                    <span className="ml-auto inline-flex items-center gap-1 font-semibold text-accent-text">
                      {opening === l.id ? t('shopView.opening') : current ? t('shopView.continue') : t('shopView.open')}
                      <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
