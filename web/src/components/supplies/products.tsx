import { FORM_FACTORS, ITEM_CATEGORIES, PRICE_BANDS } from '@oto/shared';
import { ImageOff, LayoutGrid, List, PackageCheck, Pencil, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { m as motion } from 'motion/react';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Price, type CatalogueItem } from '@/components/supplies/shared';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Dialog } from '@/components/ui/overlay';
import { cn } from '@/lib/utils';

/** Product fields that drive the photo, the VAT note and the filters. */
export interface ProductInfo {
  imageUrl?: string | null;
  vatIncluded?: boolean | null;
  vatRate?: number | null;
  line?: string | null;
  formFactor?: string | null;
  brand?: string | null;
  model?: string | null;
  technologyLevel?: string | null;
  availability?: 'available' | 'on_order' | 'unavailable';
}
export type Product = CatalogueItem & ProductInfo;

// ------------------------------------------------------------------------------------------------
// Photo

/** The item's photo on a white tile (catalogue photos are shot on white), or a quiet placeholder. */
export function ItemThumb({ item, size = 40, className, rounded = 'rounded-lg' }: { item: Pick<Product, 'imageUrl' | 'kind' | 'name'>; size?: number; className?: string; rounded?: string }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size };
  if (item.imageUrl && !broken) {
    return (
      <span className={cn('grid shrink-0 place-items-center overflow-hidden bg-white ring-1 ring-line', rounded, className)} style={style}>
        <img src={item.imageUrl} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className="size-full object-contain" />
      </span>
    );
  }
  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center font-bold',
        rounded,
        item.kind === 'product' ? 'bg-[oklch(0.95_0.04_150)] text-[oklch(0.45_0.11_150)] dark:bg-[oklch(0.3_0.06_150)] dark:text-[oklch(0.85_0.1_150)]' : 'bg-[oklch(0.95_0.025_245)] text-[oklch(0.47_0.09_245)] dark:bg-[oklch(0.3_0.05_245)] dark:text-[oklch(0.85_0.08_245)]',
        className,
      )}
      style={{ ...style, fontSize: Math.max(11, size * 0.32) }}
      aria-hidden
    >
      {item.kind === 'product' ? '€' : <PackageCheck style={{ width: size * 0.45, height: size * 0.45 }} />}
    </span>
  );
}

// ------------------------------------------------------------------------------------------------
// VAT

export type VatKind = 'included' | 'plus' | 'unknown';
export const vatKind = (i: ProductInfo): VatKind => (i.vatIncluded === true ? 'included' : i.vatIncluded === false ? 'plus' : 'unknown');

export function useVatText() {
  const { t } = useTranslation();
  return (i: ProductInfo) => {
    const k = vatKind(i);
    if (k === 'included') return t('vat.included');
    if (k === 'plus') return i.vatRate ? t('vat.plus', { rate: i.vatRate }) : t('vat.plusNoRate');
    return t('vat.unknown');
  };
}

export function VatTag({ item, className }: { item: ProductInfo; className?: string }) {
  const text = useVatText();
  const k = vatKind(item);
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-px text-[11px] font-semibold',
        k === 'included' && 'bg-success-soft text-success',
        k === 'plus' && 'bg-[oklch(0.95_0.035_250)] text-[oklch(0.45_0.12_255)] dark:bg-[oklch(0.32_0.06_255)] dark:text-[oklch(0.86_0.08_255)]',
        k === 'unknown' && 'bg-warning-soft text-[color-mix(in_oklch,var(--warning)_75%,var(--fg))]',
        className,
      )}
    >
      {text(item)}
    </span>
  );
}

// ------------------------------------------------------------------------------------------------
// Filters (kept in the address, so a filtered list can be shared or reloaded)

export type SortKey = 'name' | 'price_asc' | 'price_desc';
const KEYS = { q: 'q', cat: 'cat', line: 'linea', type: 'tipo', price: 'prezzo', vat: 'iva', sort: 'ordine' } as const;

export function useProductFilters(items: Product[]) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const state = {
    q: params.get(KEYS.q) ?? '',
    cat: params.get(KEYS.cat) ?? '',
    line: params.get(KEYS.line) ?? '',
    type: params.get(KEYS.type) ?? '',
    price: params.get(KEYS.price) ?? '',
    vat: params.get(KEYS.vat) ?? '',
    sort: ((params.get(KEYS.sort) as SortKey) || 'name') as SortKey,
  };
  const set = (patch: Partial<typeof state>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      const key = KEYS[k as keyof typeof KEYS];
      if (v && !(k === 'sort' && v === 'name')) next.set(key, String(v));
      else next.delete(key);
    }
    // A product line belongs to one category: changing category clears a line that no longer fits.
    if (patch.cat !== undefined && patch.line === undefined) next.delete(KEYS.line);
    setParams(next, { replace: true });
  };
  const reset = () => {
    const next = new URLSearchParams(params);
    for (const k of Object.values(KEYS)) if (k !== KEYS.sort) next.delete(k);
    setParams(next, { replace: true });
  };

  const rank = (c: string) => ITEM_CATEGORIES.indexOf(c as (typeof ITEM_CATEGORIES)[number]);
  // Lines keep the order of the price list: a line sits where its first product code does (ART-0001 first).
  const lineOrder = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of items) if (i.line && (!m.has(i.line) || i.code.localeCompare(m.get(i.line)!, 'it', { numeric: true }) < 0)) m.set(i.line, i.code);
    return m;
  }, [items]);
  const orderKey = (i: Product) => (i.line ? lineOrder.get(i.line)! : i.code);
  const inCategory = useMemo(() => items.filter((i) => !state.cat || i.category === state.cat), [items, state.cat]);
  const options = useMemo(() => {
    const lines = new Map<string, { label: string; rank: number; count: number; order: string }>();
    for (const i of inCategory) {
      if (!i.line) continue;
      const cur = lines.get(i.line);
      lines.set(i.line, { label: i.line, rank: Math.min(cur?.rank ?? 99, rank(i.category)), count: (cur?.count ?? 0) + 1, order: lineOrder.get(i.line) ?? i.code });
    }
    const types = FORM_FACTORS.filter((f) => inCategory.some((i) => i.formFactor === f));
    const cats = ITEM_CATEGORIES.filter((c) => items.some((i) => i.category === c));
    return {
      cats,
      lines: [...lines.values()].sort((a, b) => a.rank - b.rank || a.order.localeCompare(b.order, 'it', { numeric: true })),
      types,
      hasVat: items.some((i) => i.kind === 'product'),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, inCategory, lineOrder]);

  const filtered = useMemo(() => {
    const s = state.q.trim().toLowerCase();
    const band = PRICE_BANDS.find((b) => b.id === state.price);
    const out = inCategory.filter(
      (i) =>
        (!state.line || i.line === state.line) &&
        (!state.type || i.formFactor === state.type) &&
        (!band || (i.salePriceCents !== null && i.salePriceCents >= band.from && i.salePriceCents < band.to)) &&
        (!state.vat || vatKind(i) === state.vat) &&
        (!s || `${i.name} ${i.code} ${i.line ?? ''} ${i.description ?? ''} ${t(`itemCategory.${i.category}`)}`.toLowerCase().includes(s)),
    );
    const price = (i: Product) => i.salePriceCents ?? Number.MAX_SAFE_INTEGER;
    return out.sort((a, b) => {
      if (state.sort === 'price_asc') return price(a) - price(b) || a.name.localeCompare(b.name, 'it');
      if (state.sort === 'price_desc') return (b.salePriceCents ?? -1) - (a.salePriceCents ?? -1) || a.name.localeCompare(b.name, 'it');
      return rank(a.category) - rank(b.category) || orderKey(a).localeCompare(orderKey(b), 'it', { numeric: true }) || a.code.localeCompare(b.code, 'it', { numeric: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inCategory, state.q, state.line, state.type, state.price, state.vat, state.sort, t, lineOrder]);

  const activeCount = [state.cat, state.line, state.type, state.price, state.vat, state.q.trim()].filter(Boolean).length;
  return { state, set, reset, options, filtered, activeCount, total: items.length };
}

type Filters = ReturnType<typeof useProductFilters>;

/** Search, category chips, line / type / price / VAT selects, sort, and the filters in use as removable chips. */
export function ProductFilterBar({ f, view, onView, extra }: { f: Filters; view?: 'grid' | 'list'; onView?: (v: 'grid' | 'list') => void; extra?: ReactNode }) {
  const { t } = useTranslation();
  const { state, set, options } = f;
  const [q, setQ] = useState(state.q);
  const [open, setOpen] = useState(Boolean(state.line || state.type || state.price || state.vat));
  const lineLabel = state.line;
  const chips: { key: string; label: string; clear: () => void }[] = [
    state.cat && { key: 'cat', label: t(`itemCategory.${state.cat}`), clear: () => set({ cat: '' }) },
    lineLabel && { key: 'line', label: lineLabel, clear: () => set({ line: '' }) },
    state.type && { key: 'type', label: t(`formFactor.${state.type}`), clear: () => set({ type: '' }) },
    state.price && { key: 'price', label: t(`priceBand.${state.price}`), clear: () => set({ price: '' }) },
    state.vat && { key: 'vat', label: t(`vatFilter.${state.vat}`), clear: () => set({ vat: '' }) },
  ].filter(Boolean) as { key: string; label: string; clear: () => void }[];

  return (
    <div className="grid gap-3 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              set({ q: e.target.value });
            }}
            placeholder={t('product.searchPlaceholder')}
            className="pl-9 pr-8"
            aria-label={t('product.searchPlaceholder')}
          />
          {q && (
            <button type="button" onClick={() => (setQ(''), set({ q: '' }))} className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-subtle hover:bg-surface-2 hover:text-fg" aria-label={t('common.clear')}>
              <X className="size-3.5" />
            </button>
          )}
        </div>
        <Button variant={open ? 'secondary' : 'ghost'} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <SlidersHorizontal />
          {t('product.filters')}
          {f.activeCount - (state.q.trim() ? 1 : 0) - (state.cat ? 1 : 0) > 0 && (
            <span className="ml-0.5 grid min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-bold text-accent-fg">{f.activeCount - (state.q.trim() ? 1 : 0) - (state.cat ? 1 : 0)}</span>
          )}
        </Button>
        <div className="ml-auto flex items-center gap-2">
          <Select value={state.sort} onChange={(e) => set({ sort: e.target.value as SortKey })} aria-label={t('product.sort')} className="h-9 w-auto min-w-[170px] text-[13px]">
            <option value="name">{t('product.sortName')}</option>
            <option value="price_asc">{t('product.sortPriceAsc')}</option>
            <option value="price_desc">{t('product.sortPriceDesc')}</option>
          </Select>
          {onView && (
            <div className="flex rounded-[10px] border border-line bg-surface p-0.5" role="radiogroup" aria-label={t('product.view')}>
              {(['grid', 'list'] as const).map((v) => (
                <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => onView(v)} className={cn('grid size-8 place-items-center rounded-lg transition-colors', view === v ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg')} title={t(`product.views.${v}`)} aria-label={t(`product.views.${v}`)}>
                  {v === 'grid' ? <LayoutGrid className="size-4" /> : <List className="size-4" />}
                </button>
              ))}
            </div>
          )}
          {extra}
        </div>
      </div>

      {options.cats.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <Chip active={!state.cat} onClick={() => set({ cat: '' })}>
            {t('location.all')} <span className="tabular text-subtle">{f.total}</span>
          </Chip>
          {options.cats.map((c) => (
            <Chip key={c} active={state.cat === c} onClick={() => set({ cat: state.cat === c ? '' : c })}>
              {t(`itemCategory.${c}`)}
            </Chip>
          ))}
        </div>
      )}

      {open && (
        <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="grid gap-2 rounded-2xl border border-line bg-surface-2/60 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <FilterSelect label={t('product.line')} value={state.line} onChange={(v) => set({ line: v })} disabled={!options.lines.length}>
            <option value="">{t('product.allLines')}</option>
            {options.lines.map((l) => (
              <option key={l.label} value={l.label}>
                {l.label} ({l.count})
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label={t('product.type')} value={state.type} onChange={(v) => set({ type: v })} disabled={!options.types.length}>
            <option value="">{t('product.allTypes')}</option>
            {options.types.map((ff) => (
              <option key={ff} value={ff}>
                {t(`formFactor.${ff}`)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label={t('product.price')} value={state.price} onChange={(v) => set({ price: v })}>
            <option value="">{t('product.anyPrice')}</option>
            {PRICE_BANDS.map((b) => (
              <option key={b.id} value={b.id}>
                {t(`priceBand.${b.id}`)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label={t('product.vat')} value={state.vat} onChange={(v) => set({ vat: v })}>
            <option value="">{t('product.anyVat')}</option>
            {(['included', 'plus', 'unknown'] as const).map((v) => (
              <option key={v} value={v}>
                {t(`vatFilter.${v}`)}
              </option>
            ))}
          </FilterSelect>
        </motion.div>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium tabular">{t('product.resultsN', { count: f.filtered.length })}</span>
        {chips.map((c) => (
          <button key={c.key} type="button" onClick={c.clear} className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent-text hover:bg-accent-soft/70" aria-label={t('product.removeFilter', { name: c.label })}>
            {c.label}
            <X className="size-3" />
          </button>
        ))}
        {f.activeCount > 0 && (
          <button type="button" onClick={() => (setQ(''), f.reset())} className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-fg">
            <RotateCcw className="size-3" />
            {t('product.reset')}
          </button>
        )}
      </div>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors', active ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}>
      {children}
    </button>
  );
}

function FilterSelect({ label, value, onChange, disabled, children }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <label className="grid gap-1">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-subtle">{label}</span>
      <Select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={cn('h-9 text-[13px]', value && 'border-accent/60 bg-accent-soft/40')}>
        {children}
      </Select>
    </label>
  );
}

// ------------------------------------------------------------------------------------------------
// Cards and quick view

/** A product as a card: photo, line and type, price with its VAT note, short description. */
export function ProductCard({ item, onOpen, footer, index = 0 }: { item: Product; onOpen: () => void; footer?: ReactNode; index?: number }) {
  const { t } = useTranslation();
  return (
    <motion.li initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index * 0.02, 0.24) }} className="break-inside-avoid">
      <button type="button" onClick={onOpen} className="card group grid h-full w-full content-start overflow-hidden text-left transition-[box-shadow,transform,border-color] hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <div className="relative aspect-[4/3] bg-white">
          {item.imageUrl ? (
            <img src={item.imageUrl} alt={item.name} loading="lazy" decoding="async" className="size-full object-contain p-4 transition-transform duration-300 group-hover:scale-[1.04]" />
          ) : (
            <div className="grid size-full place-items-center bg-surface-2 text-subtle">
              <ImageOff className="size-7" aria-hidden />
            </div>
          )}
          {item.line && <span className="absolute left-3 top-3 rounded-full bg-[oklch(0.22_0.04_150/0.82)] px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-white backdrop-blur">{item.line}</span>}
        </div>
        <div className="grid gap-2 border-t border-line p-4">
          <div className="grid gap-0.5">
            <span className="font-semibold leading-snug">{item.name}</span>
            <span className="text-xs text-muted">
              {item.code}
              {item.formFactor ? ` · ${t(`formFactor.${item.formFactor}`)}` : ''}
              {` · ${item.unit}`}
            </span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-xl">
              <Price cents={item.salePriceCents} />
            </span>
            {item.kind === 'product' && item.salePriceCents !== null && <VatTag item={item} />}
          </div>
          {item.description && <p className="line-clamp-2 text-[13px] leading-relaxed text-muted">{item.description}</p>}
          {footer}
        </div>
      </button>
    </motion.li>
  );
}

/** A compact row for the list view and printing. */
export function ProductRow({ item, onOpen, end }: { item: Product; onOpen: () => void; end?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2">
        <ItemThumb item={item} size={52} rounded="rounded-xl" />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="truncate font-medium">{item.name}</span>
          <span className="truncate text-xs text-muted">
            {[item.code, item.line, item.formFactor ? t(`formFactor.${item.formFactor}`) : null, t(`itemCategory.${item.category}`)].filter(Boolean).join(' · ')}
          </span>
        </span>
        {end}
        <span className="grid shrink-0 justify-items-end gap-1">
          <Price cents={item.salePriceCents} />
          {item.kind === 'product' && item.salePriceCents !== null && <VatTag item={item} />}
        </span>
      </button>
    </li>
  );
}

/** Everything about one product, with a large photo. */
export function ProductQuickView({ item, onClose, onEdit, aside }: { item: Product; onClose: () => void; onEdit?: () => void; aside?: ReactNode }) {
  const { t } = useTranslation();
  const facts: [string, ReactNode][] = [
    [t('product.code'), item.code],
    [t('product.category'), t(`itemCategory.${item.category}`)],
    ...(item.line ? ([[t('product.line'), item.line]] as [string, ReactNode][]) : []),
    ...(item.formFactor ? ([[t('product.type'), t(`formFactor.${item.formFactor}`)]] as [string, ReactNode][]) : []),
    [t('product.unit'), item.unit],
  ];
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={item.name}
      size="lg"
      footer={
        onEdit ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              {t('common.close')}
            </Button>
            <Button variant="primary" onClick={onEdit}>
              <Pencil />
              {t('common.edit')}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="grid gap-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid aspect-square place-items-center overflow-hidden rounded-2xl bg-white ring-1 ring-line">
          {item.imageUrl ? <img src={item.imageUrl} alt={item.name} className="size-full object-contain p-6" /> : <ImageOff className="size-10 text-subtle" aria-hidden />}
        </div>
        <div className="grid content-start gap-4">
          <div className="grid gap-1.5">
            <span className="text-3xl">
              <Price cents={item.salePriceCents} />
            </span>
            {item.kind === 'product' && item.salePriceCents !== null && <VatTag item={item} className="w-fit text-xs" />}
          </div>
          {item.description && <p className="whitespace-pre-line text-sm leading-relaxed text-fg/85">{item.description}</p>}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl bg-surface-2 p-3 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          {aside}
        </div>
      </div>
    </Dialog>
  );
}
