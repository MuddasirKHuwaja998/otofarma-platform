import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Boxes, CheckCircle2, Clock3, Inbox, MapPin, PackageCheck, PackagePlus, Phone, Printer, Search, Tags, Truck } from 'lucide-react';
import { m as motion } from 'motion/react';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ITEM_CATEGORIES } from '@oto/shared';
import { NewRequestDialog } from '@/components/supplies/NewRequest';
import { RequestDetail } from '@/components/supplies/RequestDetail';
import { ProductCard, ProductFilterBar, ProductQuickView, ProductRow, VatTag, useProductFilters, type Product } from '@/components/supplies/products';
import { LocationStatusBadge, Price, type CatalogueItem, type RequestRow } from '@/components/supplies/shared';
import { ShopStock } from '@/components/supplies/ShopStock';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CountUp, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { get, qs } from '@/lib/api';
import { relative } from '@/lib/format';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { RequestCard } from '../hq/RequestsPage';

interface CentreHomeData {
  location: { id: string; code: string; name: string; status: string; addressLine: string | null; town: string; province: string | null; phone: string | null; managerName: string | null };
  recent: RequestRow[];
  incoming: { id: string; number: string; requestId: string; requestNumber: string; shippedAt: string; carrier: string | null; tracking: string | null }[];
  counts: { waiting: number; approved: number; delivered: number; stockItems: number; stockUnits: number; products: number };
}

/** The shop's home: what is coming, what waits for head office, and quick ways in. */
export function CentreHome() {
  const { t } = useTranslation();
  const { data: s } = useSession();
  const [newOpen, setNewOpen] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['centre-home'], queryFn: () => get<CentreHomeData>('/api/centre/home') });
  const hour = new Date().getHours();
  const greet = hour < 12 ? t('home.morning') : hour < 18 ? t('home.afternoon') : t('home.evening');

  if (isLoading || !data) {
    return (
      <div className="grid gap-6">
        <Skeleton className="h-9 w-72" />
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 rounded-[var(--radius)]" />
          ))}
        </div>
        <Skeleton className="h-64 rounded-[var(--radius)]" />
      </div>
    );
  }
  const blocked = data.location.status === 'suspended' || data.location.status === 'closed';
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4 animate-fade-in">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.025em]">
            {greet}, {s?.user?.name.split(' ')[0]}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            {data.location.name} <LocationStatusBadge status={data.location.status} />
          </p>
        </div>
        {!blocked && (
          <Button variant="primary" onClick={() => setNewOpen(true)}>
            <PackagePlus />
            {t('centre.askMaterials')}
          </Button>
        )}
      </div>

      {blocked && <div className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">{t('centre.blocked')}</div>}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Tile to="/centre/requests?status=open" label={t('centre.tile.incoming')} value={data.incoming.length} icon={<Truck className="size-4" />} tone="var(--accent)" />
        <Tile to="/centre/requests?status=submitted" label={t('centre.tile.waiting')} value={data.counts.waiting} icon={<Clock3 className="size-4" />} tone="oklch(0.66 0.15 70)" delay={0.05} />
        <Tile to="/centre/stock" label={t('centre.tile.stock')} value={data.counts.stockItems} icon={<Boxes className="size-4" />} tone="oklch(0.6 0.12 245)" delay={0.1} />
        <Tile to="/centre/listino" label={t('centre.tile.products')} value={data.counts.products} icon={<Tags className="size-4" />} tone="oklch(0.62 0.14 152)" delay={0.15} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="card">
          <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
            <Inbox className="size-4 text-accent-text" />
            <h2 className="text-[15px] font-semibold">{t('centre.recent')}</h2>
            <Link to="/centre/requests" className="ml-auto text-xs font-medium text-accent-text hover:underline">{t('common.viewAll')}</Link>
          </header>
          <div className="grid gap-2 p-2">
            {!data.recent.length ? (
              <EmptyState
                className="m-2 border-0 py-8"
                icon={<PackagePlus className="size-5" />}
                title={t('centre.noRequests')}
                body={t('centre.noRequestsBody')}
                action={!blocked ? <Button variant="secondary" onClick={() => setNewOpen(true)}>{t('centre.askMaterials')}</Button> : undefined}
              />
            ) : (
              data.recent.map((r) => <RequestCard key={r.id} r={r} to={`/centre/requests/${r.id}`} />)
            )}
          </div>
        </section>
        <div className="grid content-start gap-4">
          <section className="card">
            <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
              <Truck className="size-4 text-accent-text" />
              <h2 className="text-[15px] font-semibold">{t('centre.onTheWay')}</h2>
              <Badge tone={data.incoming.length ? 'accent' : 'neutral'}>{data.incoming.length}</Badge>
            </header>
            <div className="p-2">
              {!data.incoming.length ? (
                <p className="flex items-center gap-2 px-3 py-6 text-sm text-muted">
                  <CheckCircle2 className="size-4 text-success" />
                  {t('centre.nothingOnTheWay')}
                </p>
              ) : (
                data.incoming.map((s) => (
                  <Link key={s.id} to={`/centre/requests/${s.requestId}`} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
                    <PackageCheck className="size-4 shrink-0 text-accent-text" />
                    <span className="grid min-w-0 flex-1">
                      <span className="truncate text-sm font-medium">{s.number} · {s.requestNumber}</span>
                      <span className="truncate text-xs text-muted">{t('supply.shippedAgo', { when: relative(s.shippedAt) })}{s.carrier && ` · ${s.carrier}`}</span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-accent-text">{t('centre.confirm')}</span>
                  </Link>
                ))
              )}
            </div>
          </section>
          <section className="card card-pad grid gap-2 text-sm">
            <h2 className="text-[13px] font-semibold uppercase tracking-wide text-subtle">{t('centre.yourShop')}</h2>
            <p className="font-semibold">{data.location.name}</p>
            <p className="flex items-start gap-2 text-muted">
              <MapPin className="mt-0.5 size-4 shrink-0" />
              {[data.location.addressLine, [data.location.town, data.location.province && `(${data.location.province})`].filter(Boolean).join(' ')].filter(Boolean).join(', ')}
            </p>
            {data.location.phone && <p className="flex items-center gap-2 text-muted"><Phone className="size-4" />{data.location.phone}</p>}
            <p className="text-xs text-subtle">{t('centre.code', { code: data.location.code })}</p>
          </section>
        </div>
      </div>
      <NewRequestDialog open={newOpen} onOpenChange={setNewOpen} mode="centre" />
    </div>
  );
}

function Tile({ to, label, value, icon, tone, delay = 0 }: { to: string; label: string; value: number; icon: ReactNode; tone: string; delay?: number }) {
  return (
    <Link to={to}>
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.35 }} className="card hover-lift card-pad group relative h-full overflow-hidden">
        <div className="pointer-events-none absolute -right-6 -top-6 size-24 rounded-full opacity-[0.12] blur-xl transition-opacity group-hover:opacity-25" style={{ background: tone }} />
        <div className="flex items-start justify-between gap-2">
          <span className="text-[13px] font-medium leading-snug text-muted">{label}</span>
          <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in oklch, ${tone} 16%, transparent)`, color: tone }}>
            {icon}
          </span>
        </div>
        <div className="mt-3 text-[32px] font-semibold leading-none tracking-[-0.03em]">
          <CountUp value={value} />
        </div>
      </motion.div>
    </Link>
  );
}

const CENTRE_TABS = ['all', 'open', 'submitted', 'delivered'] as const;

export function CentreRequestsPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [newOpen, setNewOpen] = useState(params.get('new') === '1');
  const status = (CENTRE_TABS as readonly string[]).includes(params.get('status') ?? '') ? params.get('status')! : 'all';
  const { data, isLoading } = useQuery({
    queryKey: ['supply-requests', 'centre', status],
    queryFn: () => get<{ items: RequestRow[] }>(`/api/centre/requests${qs({ status })}`).then((r) => r.items),
    enabled: !id,
  });
  if (id) return <RequestDetail id={id} backTo="/centre/requests" />;
  return (
    <div className="grid gap-5">
      <PageHeader
        title={t('centre.nav.requests')}
        subtitle={t('centre.requestsSubtitle')}
        actions={
          <Button variant="primary" onClick={() => setNewOpen(true)}>
            <PackagePlus />
            {t('centre.askMaterials')}
          </Button>
        }
      />
      <div className="flex flex-wrap gap-2">
        {CENTRE_TABS.map((k) => (
          <button key={k} onClick={() => setParams(k === 'all' ? {} : { status: k }, { replace: true })} aria-pressed={status === k} className={cn('rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors', status === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}>
            {t(`centre.tab.${k}`)}
          </button>
        ))}
      </div>
      {isLoading ? (
        <Skeleton className="h-60 rounded-[var(--radius)]" />
      ) : !data?.length ? (
        <EmptyState icon={<Inbox className="size-5" />} title={t('centre.noRequests')} body={status === 'all' ? t('centre.noRequestsBody') : undefined} />
      ) : (
        <ul className="grid gap-2">
          {data.map((r) => (
            <li key={r.id}>
              <RequestCard r={r} to={`/centre/requests/${r.id}`} />
            </li>
          ))}
        </ul>
      )}
      <NewRequestDialog open={newOpen} onOpenChange={setNewOpen} mode="centre" />
    </div>
  );
}

export function CentreStockPage() {
  const { t } = useTranslation();
  return (
    <div className="grid gap-5">
      <PageHeader title={t('centre.nav.stock')} subtitle={t('centre.stockSubtitle')} />
      <ShopStock source="/api/centre/stock" countUrl={(itemId) => `/api/centre/stock/${itemId}`} queryKey={['centre-stock']} />
    </div>
  );
}

/** What the shop can sell, with photos and prices: filter, browse, open a product, print for the counter. */
export function SellingListPage() {
  const { t } = useTranslation();
  const { data, isLoading } = useQuery({ queryKey: ['centre-catalogue', 'product'], queryFn: () => get<{ items: Product[] }>('/api/centre/catalogue?kind=product').then((r) => r.items) });
  const f = useProductFilters(data ?? []);
  const [view, setView] = useState<'grid' | 'list'>(() => (localStorage.getItem('oto-selling-view') as 'grid' | 'list') || 'grid');
  const [open, setOpen] = useState<Product | null>(null);
  const changeView = (v: 'grid' | 'list') => {
    localStorage.setItem('oto-selling-view', v);
    setView(v);
  };
  const stockNote = (i: Product) => (
    <span className={cn('text-xs font-medium', (i.inShop ?? 0) > 0 ? 'text-success' : 'text-subtle')}>{(i.inShop ?? 0) > 0 ? t('centre.inShop', { count: i.inShop }) : t('centre.notInShop')}</span>
  );
  return (
    <div className="grid gap-5">
      <PageHeader
        title={t('centre.nav.sellingList')}
        subtitle={t('centre.sellingSubtitle')}
        actions={
          <Button variant="secondary" className="print:hidden" onClick={() => window.print()}>
            <Printer />
            {t('centre.print')}
          </Button>
        }
      />
      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-80 rounded-[var(--radius)]" />
          ))}
        </div>
      ) : !data?.length ? (
        <EmptyState icon={<Tags className="size-5" />} title={t('centre.noProducts')} body={t('centre.noProductsBody')} />
      ) : (
        <>
          <ProductFilterBar f={f} view={view} onView={changeView} />
          {!f.filtered.length ? (
            <EmptyState
              icon={<Search className="size-5" />}
              title={t('product.noMatch')}
              body={t('product.noMatchBody')}
              action={
                <Button variant="secondary" onClick={f.reset}>
                  {t('product.reset')}
                </Button>
              }
            />
          ) : view === 'grid' ? (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 print:hidden">
              {f.filtered.map((i, n) => (
                <ProductCard key={i.id} item={i} index={n} onOpen={() => setOpen(i)} footer={stockNote(i)} />
              ))}
            </ul>
          ) : (
            <ul className="card divide-y divide-line overflow-hidden print:hidden">
              {f.filtered.map((i) => (
                <ProductRow key={i.id} item={i} onOpen={() => setOpen(i)} end={<span className="hidden sm:block">{stockNote(i)}</span>} />
              ))}
            </ul>
          )}
          {/* Printed price list: compact, every filtered product on its own line. */}
          <table className="hidden w-full text-[11px] print:table">
            <thead>
              <tr className="border-b text-left">
                <th className="py-1 pr-2">{t('product.code')}</th>
                <th className="py-1 pr-2">{t('catalogue.col.item')}</th>
                <th className="py-1 pr-2">{t('product.line')}</th>
                <th className="py-1 pr-2 text-right">{t('catalogue.col.price')}</th>
                <th className="py-1 text-right">{t('product.vat')}</th>
              </tr>
            </thead>
            <tbody>
              {f.filtered.map((i) => (
                <tr key={i.id} className="border-b border-black/10">
                  <td className="py-1 pr-2">{i.code}</td>
                  <td className="py-1 pr-2">{i.name}</td>
                  <td className="py-1 pr-2">{i.line ?? ''}</td>
                  <td className="py-1 pr-2 text-right">
                    <Price cents={i.salePriceCents} />
                  </td>
                  <td className="py-1 text-right">
                    <VatTag item={i} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <p className="text-xs text-subtle">{t('centre.pricesNote')}</p>
      {open && (
        <ProductQuickView
          item={open}
          onClose={() => setOpen(null)}
          aside={<div className={cn('rounded-xl border p-3 text-sm', (open.inShop ?? 0) > 0 ? 'border-success/30 bg-success-soft' : 'border-line')}>{stockNote(open)}</div>}
        />
      )}
    </div>
  );
}
