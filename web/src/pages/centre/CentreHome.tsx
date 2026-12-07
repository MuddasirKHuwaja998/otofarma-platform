import { useQuery } from '@tanstack/react-query';
import { Inbox, PackagePlus, Printer, Search, Tags } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'react-router-dom';
import { NewRequestDialog } from '@/components/supplies/NewRequest';
import { RequestDetail } from '@/components/supplies/RequestDetail';
import { ProductCard, ProductFilterBar, ProductQuickView, ProductRow, VatTag, useProductFilters, type Product } from '@/components/supplies/products';
import { Price, type RequestRow } from '@/components/supplies/shared';
import { ShopStock } from '@/components/supplies/ShopStock';
import { Button } from '@/components/ui/button';
import { EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { get, qs } from '@/lib/api';
import { cn } from '@/lib/utils';
import { RequestCard } from '../hq/RequestsPage';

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
