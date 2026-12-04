import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Boxes, Check, Pencil, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, Skeleton, SwitchField } from '@/components/ui/misc';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/overlay';
import { ApiError, get, put } from '@/lib/api';
import { relative } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ItemIcon, Price, QtyStepper } from './shared';

interface StockRow {
  itemId: string;
  code: string;
  name: string;
  kind: string;
  category: string;
  unit: string;
  salePriceCents: number | null;
  quantity: number;
  updatedAt: string | null;
}

/** What a shop has on hand. The shop (or HQ) records a new count after selling or using items. */
export function ShopStock({ source, countUrl, queryKey }: { source: string; countUrl: (itemId: string) => string; queryKey: unknown[] }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey, queryFn: () => get<{ items: StockRow[]; canCount: boolean }>(source) });
  const [q, setQ] = useState('');
  const [onlyHere, setOnlyHere] = useState(true);
  const [kind, setKind] = useState<'all' | 'supply' | 'product'>('all');
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.items ?? []).filter((r) => (!onlyHere || r.quantity > 0) && (kind === 'all' || r.kind === kind) && (!s || `${r.name} ${r.code}`.toLowerCase().includes(s)));
  }, [data, q, onlyHere, kind]);
  const present = (data?.items ?? []).filter((r) => r.quantity > 0);
  const units = present.reduce((s, r) => s + r.quantity, 0);

  if (isLoading) return <Skeleton className="h-72 rounded-[var(--radius)]" />;
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Mini label={t('stock.itemsHere')} value={present.length} />
        <Mini label={t('stock.unitsHere')} value={units} />
        <Mini label={t('stock.products')} value={present.filter((r) => r.kind === 'product').length} className="hidden sm:grid" />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('supply.searchItems')} className="pl-9" aria-label={t('supply.searchItems')} />
        </div>
        <div className="flex gap-1.5">
          {(['all', 'supply', 'product'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k} className={cn('rounded-full border px-3 py-1 text-xs font-medium transition-colors', kind === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}>
              {t(`itemKind.filter.${k}`)}
            </button>
          ))}
        </div>
        <div className="ml-auto">
          <SwitchField checked={onlyHere} onCheckedChange={setOnlyHere} label={t('stock.onlyHere')} />
        </div>
      </div>
      {!rows.length ? (
        <EmptyState icon={<Boxes className="size-5" />} title={onlyHere ? t('stock.emptyHere') : t('supply.noItemsFound')} body={onlyHere ? t('stock.emptyHereBody') : undefined} action={onlyHere && (data?.items.length ?? 0) > 0 ? <Button variant="secondary" onClick={() => setOnlyHere(false)}>{t('stock.showAll')}</Button> : undefined} />
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.itemId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <ItemIcon kind={r.kind} />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate text-sm font-medium">{r.name}</span>
                  <span className="truncate text-xs text-muted">
                    {r.code} · {t(`itemCategory.${r.category}`)}
                    {r.updatedAt && r.quantity > 0 && <> · {t('stock.updated', { when: relative(r.updatedAt) })}</>}
                  </span>
                </span>
                {r.kind === 'product' && (
                  <span className="hidden w-24 text-right text-sm sm:block">
                    <Price cents={r.salePriceCents} />
                  </span>
                )}
                <span className={cn('w-20 text-right text-lg font-semibold tabular', r.quantity === 0 && 'text-subtle')}>
                  {r.quantity} <span className="text-xs font-normal text-muted">{r.unit}</span>
                </span>
                {data?.canCount && <CountButton row={r} url={countUrl(r.itemId)} onDone={() => qc.invalidateQueries({ queryKey })} />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Mini({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <div className={cn('card card-pad grid gap-1', className)}>
      <span className="text-xs text-muted">{label}</span>
      <span className="text-2xl font-semibold tabular">{value}</span>
    </div>
  );
}

function CountButton({ row, url, onDone }: { row: StockRow; url: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState(row.quantity);
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => put(url, { quantity: qty, reason: reason || null }),
    onSuccess: () => {
      toast.success(t('stock.countSaved', { name: row.name }));
      setOpen(false);
      onDone();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('errors.generic')),
  });
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setQty(row.quantity);
          setReason('');
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={t('stock.countFor', { name: row.name })}>
          <Pencil />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72">
        <div className="grid gap-3">
          <p className="text-sm font-semibold">{t('stock.countTitle')}</p>
          <p className="text-xs text-muted">{t('stock.countBody', { name: row.name })}</p>
          <QtyStepper value={qty} max={999999} onChange={setQty} />
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('stock.countReasonPh')} aria-label={t('stock.countReason')} />
          <Button variant="primary" size="sm" loading={save.isPending} disabled={qty === row.quantity} onClick={() => save.mutate()}>
            <Check />
            {t('common.save')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
