import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Clock3, Minus, PackageCheck, Plus, Search, Truck, X, XCircle, Zap } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { get } from '@/lib/api';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';

export interface CatalogueItem {
  id: string;
  code: string;
  name: string;
  kind: 'supply' | 'product';
  category: string;
  unit: string;
  description?: string | null;
  salePriceCents: number | null;
  warehouseStock?: number;
  reserved?: number;
  available?: number;
  low?: boolean;
  active?: boolean;
  inShop?: number;
  reorderLevel?: number | null;
  lockVersion?: number;
  imageUrl?: string | null;
}

export interface RequestRow {
  id: string;
  number: string;
  status: string;
  priority: string;
  neededBy: string | null;
  raisedByHq: boolean;
  createdAt: string;
  updatedAt: string;
  locationId: string;
  locationCode: string;
  locationName: string;
  locationTown: string;
  requestedByName: string | null;
  lines: number;
  qtyRequested: number;
  qtyApproved: number;
  qtyShipped: number;
  qtyReceived: number;
  qtyIssue: number;
  firstItem: string | null;
}

const STATUS_TONE: Record<string, Tone> = {
  submitted: 'warning',
  approved: 'accent',
  in_delivery: 'accent',
  delivered: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
};
const STATUS_ICON: Record<string, ReactNode> = {
  submitted: <Clock3 className="size-3" />,
  approved: <CheckCircle2 className="size-3" />,
  in_delivery: <Truck className="size-3" />,
  delivered: <PackageCheck className="size-3" />,
  rejected: <XCircle className="size-3" />,
  cancelled: <X className="size-3" />,
};

export function SupplyStatusBadge({ status, className }: { status: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <Badge tone={STATUS_TONE[status] ?? 'neutral'} className={className}>
      {STATUS_ICON[status]}
      {t(`supply.status.${status}`)}
    </Badge>
  );
}

/** Urgent requests stand out while they are still open. */
export function PriorityBadge({ priority, status }: { priority: string; status?: string }) {
  const { t } = useTranslation();
  if (priority !== 'urgent' || (status && !['submitted', 'approved', 'in_delivery'].includes(status))) return null;
  return (
    <Badge tone="danger">
      <Zap className="size-3" />
      {t('supply.priority.urgent')}
    </Badge>
  );
}

export function IssueBadge({ count }: { count: number }) {
  const { t } = useTranslation();
  if (!count) return null;
  return (
    <Badge tone="danger">
      <AlertTriangle className="size-3" />
      {t('supply.issueCount', { count })}
    </Badge>
  );
}

const LOC_TONE: Record<string, Tone> = { onboarding: 'warning', active: 'success', suspended: 'danger', closed: 'neutral' };
export function LocationStatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  return (
    <Badge tone={LOC_TONE[status] ?? 'neutral'} dot>
      {t(`location.status.${status}`)}
    </Badge>
  );
}

/** Requested → approved → shipped → received, as one bar. */
export function FulfilmentBar({ approved, shipped, received, issue = 0, className }: { approved: number; shipped: number; received: number; issue?: number; className?: string }) {
  const { t } = useTranslation();
  const total = Math.max(approved, 1);
  const recv = Math.min(received, approved);
  const transit = Math.max(Math.min(shipped, approved) - recv - issue, 0);
  return (
    <div className={cn('grid gap-1', className)} title={t('supply.barTitle', { received, shipped, approved })}>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-surface-3">
        <span className="bg-success transition-[width] duration-500" style={{ width: `${(recv / total) * 100}%` }} />
        <span className="bg-accent/60 transition-[width] duration-500" style={{ width: `${(transit / total) * 100}%` }} />
        <span className="bg-danger transition-[width] duration-500" style={{ width: `${(issue / total) * 100}%` }} />
      </div>
    </div>
  );
}

export function QtyStepper({ value, onChange, min = 0, max = 9999, invalid, label, size = 'md' }: { value: number; onChange: (v: number) => void; min?: number; max?: number; invalid?: boolean; label?: string; size?: 'sm' | 'md' }) {
  const { t } = useTranslation();
  const h = size === 'sm' ? 'h-8' : 'h-9';
  return (
    <div className={cn('inline-flex items-stretch overflow-hidden rounded-[10px] border bg-surface', invalid ? 'border-danger' : 'border-line')}>
      <button type="button" className={cn('grid w-8 place-items-center text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40', h)} onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={t('supply.less')}>
        <Minus className="size-3.5" />
      </button>
      <input
        className={cn('w-12 border-x border-line bg-transparent text-center text-sm font-semibold tabular outline-none focus:bg-accent-soft', h)}
        inputMode="numeric"
        aria-label={label ?? t('supply.quantity')}
        aria-invalid={invalid || undefined}
        value={String(value)}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, '') || 0);
          onChange(Math.min(max, Math.max(min, n)));
        }}
        onFocus={(e) => e.target.select()}
      />
      <button type="button" className={cn('grid w-8 place-items-center text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-40', h)} onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={t('supply.more')}>
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

export interface DraftLine {
  item: CatalogueItem;
  quantity: number;
}

/**
 * Pick items and quantities: search the catalogue, tap to add, adjust with the stepper.
 * Used by the shop and by head office when it orders for a shop.
 */
export function LinePicker({ catalogue, lines, setLines, error, showStock }: { catalogue: CatalogueItem[]; lines: DraftLine[]; setLines: (l: DraftLine[]) => void; error?: string; showStock?: boolean }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'supply' | 'product'>('all');
  const chosen = new Set(lines.map((l) => l.item.id));
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    return catalogue
      .filter((i) => (kind === 'all' || i.kind === kind) && (!s || `${i.name} ${i.code} ${t(`itemCategory.${i.category}`)}`.toLowerCase().includes(s)))
      // Shop materials first (what shops ask for most), then the selling list; the list scrolls.
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'supply' ? -1 : 1))
      .slice(0, 300);
  }, [catalogue, q, kind, t]);
  const add = (item: CatalogueItem) => {
    if (chosen.has(item.id)) setLines(lines.map((l) => (l.item.id === item.id ? { ...l, quantity: l.quantity + 1 } : l)));
    else setLines([...lines, { item, quantity: 1 }]);
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="grid content-start gap-3">
        <div className="relative">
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
        <ul className="scroll-thin grid max-h-[340px] gap-1 overflow-y-auto rounded-xl border border-line p-1.5">
          {!results.length && <li className="px-3 py-6 text-center text-sm text-muted">{t('supply.noItemsFound')}</li>}
          {results.map((i) => (
            <li key={i.id}>
              <button type="button" onClick={() => add(i)} className={cn('flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-surface-2', chosen.has(i.id) && 'bg-accent-soft/60')}>
                <ItemIcon kind={i.kind} imageUrl={i.imageUrl} className="size-10" />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate text-sm font-medium">{i.name}</span>
                  <span className="truncate text-xs text-muted">
                    {i.code} · {t(`itemCategory.${i.category}`)} · {i.unit}
                    {showStock && i.available !== undefined && <> · {t('supply.availableN', { count: i.available })}</>}
                    {!showStock && i.inShop !== undefined && i.inShop > 0 && <> · {t('supply.inShopN', { count: i.inShop })}</>}
                  </span>
                </span>
                {chosen.has(i.id) ? <CheckCircle2 className="size-4 text-accent-text" /> : <Plus className="size-4 text-subtle" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid content-start gap-2">
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-semibold">{t('supply.yourList')}</span>
          <span className="text-xs text-muted">{t('supply.linesN', { count: lines.length })}</span>
        </div>
        <div className={cn('grid min-h-[140px] content-start gap-1.5 rounded-xl border border-dashed p-1.5', error ? 'border-danger' : 'border-line')}>
          {!lines.length && <p className="px-3 py-8 text-center text-sm text-muted">{t('supply.listEmpty')}</p>}
          {lines.map((l) => (
            <div key={l.item.id} className="flex items-center gap-3 rounded-lg bg-surface-2/70 px-2.5 py-2 animate-fade-in">
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-sm font-medium">{l.item.name}</span>
                <span className="text-xs text-muted">{l.item.unit}</span>
              </span>
              <QtyStepper size="sm" min={1} value={l.quantity} onChange={(v) => setLines(lines.map((x) => (x.item.id === l.item.id ? { ...x, quantity: v } : x)))} label={t('supply.qtyFor', { name: l.item.name })} />
              <Button type="button" variant="ghost" size="icon-sm" onClick={() => setLines(lines.filter((x) => x.item.id !== l.item.id))} aria-label={t('supply.removeLine', { name: l.item.name })}>
                <X />
              </Button>
            </div>
          ))}
        </div>
        {error && <p role="alert" className="text-xs font-medium text-danger">{error}</p>}
      </div>
    </div>
  );
}

export function ItemIcon({ kind, className, imageUrl }: { kind: string; className?: string; imageUrl?: string | null }) {
  if (imageUrl) {
    return (
      <span className={cn('grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg bg-white ring-1 ring-line', className)} aria-hidden>
        <img src={imageUrl} alt="" loading="lazy" className="size-full object-contain" />
      </span>
    );
  }
  return (
    <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg text-[11px] font-bold', kind === 'product' ? 'bg-[oklch(0.94_0.05_150)] text-[oklch(0.42_0.12_150)] dark:bg-[oklch(0.3_0.06_150)] dark:text-[oklch(0.85_0.1_150)]' : 'bg-[oklch(0.94_0.03_245)] text-[oklch(0.45_0.1_245)] dark:bg-[oklch(0.3_0.05_245)] dark:text-[oklch(0.85_0.08_245)]', className)} aria-hidden>
      {kind === 'product' ? '€' : <PackageCheck className="size-4" />}
    </span>
  );
}

export function Price({ cents }: { cents: number | null | undefined }) {
  const { t } = useTranslation();
  if (cents === null || cents === undefined) return <span className="text-xs text-subtle">{t('catalogue.noPrice')}</span>;
  return <span className="font-semibold tabular">{money(cents)}</span>;
}

/** Head-office catalogue, cached for pickers. */
export function useHqCatalogue(enabled = true) {
  return useQuery({ queryKey: ['items', 'picker'], queryFn: () => get<{ items: CatalogueItem[] }>('/api/items').then((r) => r.items), enabled, staleTime: 30_000 });
}
