import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArchiveRestore, Camera, Download, History, ImagePlus, MoreHorizontal, PackagePlus, Pencil, Search, Sparkles, Tags, Trash2, Warehouse } from 'lucide-react';
import { m as motion } from 'motion/react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { FORM_FACTORS, ITEM_CATEGORIES, ITEM_UNITS, VAT_RATES } from '@oto/shared';
import { ItemThumb, ProductFilterBar, ProductQuickView, VatTag, useProductFilters, type ProductInfo } from '@/components/supplies/products';
import { ItemIcon, Price, QtyStepper, type CatalogueItem } from '@/components/supplies/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, MoneyInput, Select, Textarea } from '@/components/ui/input';
import { Checkbox, EmptyState, PageHeader, Skeleton, SwitchField } from '@/components/ui/misc';
import { Dialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Sheet } from '@/components/ui/overlay';
import { ApiError, api, get, newIdempotencyKey, patch, post, qs } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { centsToInput, cn, euroInputToCents } from '@/lib/utils';
import i18n from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { ItemCommissionRules } from '@/components/care/commissions';

type Kind = 'supply' | 'product';
interface ListResponse {
  items: (CatalogueItem & ProductInfo & { active: boolean; warehouseStock: number; reserved: number; available: number; low: boolean; lockVersion: number; description: string | null; reorderLevel: number | null })[];
  totals: { active: number; products: number; supplies: number };
  canManage: boolean;
  canStock: boolean;
}

export function CataloguePage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const kind: Kind = params.get('kind') === 'product' ? 'product' : 'supply';
  const [q, setQ] = useState('');
  const [inactive, setInactive] = useState(false);
  const [edit, setEdit] = useState<ListResponse['items'][number] | 'new' | null>(null);
  const [stockFor, setStockFor] = useState<ListResponse['items'][number] | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [starterOpen, setStarterOpen] = useState(false);
  const [viewing, setViewing] = useState<ListResponse['items'][number] | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ['items', kind, inactive],
    queryFn: () => get<ListResponse>(`/api/items${qs({ kind, inactive: inactive ? 'true' : undefined })}`),
  });
  const isProducts = kind === 'product';
  const supplyRows = useMemo(() => {
    if (isProducts) return [];
    const s = q.trim().toLowerCase();
    return (data?.items ?? [])
      .filter((i) => !s || `${i.name} ${i.code} ${i.description ?? ''} ${t(`itemCategory.${i.category}`)}`.toLowerCase().includes(s))
      .sort((a, b) => t(`itemCategory.${a.category}`).localeCompare(t(`itemCategory.${b.category}`)) || a.name.localeCompare(b.name));
  }, [data, q, t, isProducts]);
  // The selling list has the full filters (line, type, price, VAT), kept in the address.
  const pf = useProductFilters(isProducts ? (data?.items ?? []) : []);
  const rows = (isProducts ? pf.filtered : supplyRows) as ListResponse['items'];
  const grouped = !isProducts || pf.state.sort === 'name';
  /** Items of the tab in view: the ready-made list is offered while this tab is still empty. */
  const kindTotal = kind === 'product' ? (data?.totals.products ?? 0) : (data?.totals.supplies ?? 0);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['items'] });
  const toggleActive = async (i: ListResponse['items'][number]) => {
    try {
      await patch(`/api/items/${i.id}`, { active: !i.active, lockVersion: i.lockVersion });
      toast.success(i.active ? t('catalogue.archived', { name: i.name }) : t('catalogue.restored', { name: i.name }));
      refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t('errors.generic'));
    }
  };
  const low = rows.filter((i) => i.low && i.active).length;

  return (
    <div className="grid gap-5">
      <PageHeader
        title={t('nav.catalogues')}
        subtitle={t('catalogue.subtitle')}
        actions={
          <>
            <Button variant="secondary" asChild>
              <a href={`/api/items/export.csv${qs({ kind })}`} download>
                <Download />
                {kind === 'product' ? t('catalogue.exportList') : t('catalogue.export')}
              </a>
            </Button>
            {data?.canManage && (
              <Button variant="primary" onClick={() => setEdit('new')}>
                <PackagePlus />
                {t('catalogue.new')}
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2">
        {(['supply', 'product'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setParams(k === 'product' ? { kind: k } : {}, { replace: true })}
            aria-pressed={kind === k}
            className={cn('card card-pad flex items-center gap-4 text-left transition-[box-shadow,border-color]', kind === k ? 'border-accent ring-2 ring-accent/20' : 'hover-lift')}
          >
            <ItemIcon kind={k} className="size-11 rounded-xl text-base" />
            <span className="grid flex-1 gap-0.5">
              <span className="font-semibold">{t(`catalogue.tab.${k}`)}</span>
              <span className="text-xs text-muted">{t(`catalogue.tabBody.${k}`)}</span>
            </span>
            <span className="text-2xl font-semibold tabular">{k === 'product' ? (data?.totals.products ?? '·') : (data?.totals.supplies ?? '·')}</span>
          </button>
        ))}
      </div>

      {isProducts && (data?.items.length ?? 0) > 0 ? (
        <ProductFilterBar f={pf} extra={<SwitchField checked={inactive} onCheckedChange={setInactive} label={t('catalogue.showArchived')} />} />
      ) : (
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('supply.searchItems')} className="pl-9" aria-label={t('supply.searchItems')} />
        </div>
        {low > 0 && (
          <Badge tone="warning">
            <AlertTriangle className="size-3" />
            {t('catalogue.lowN', { count: low })}
          </Badge>
        )}
        <div className="ml-auto">
          <SwitchField checked={inactive} onCheckedChange={setInactive} label={t('catalogue.showArchived')} />
        </div>
      </div>
      )}

      {isLoading ? (
        <Skeleton className="h-80 rounded-[var(--radius)]" />
      ) : !rows.length ? (
        <EmptyState
          icon={<Tags className="size-5" />}
          title={kindTotal ? t('supply.noItemsFound') : t(`catalogue.empty.${kind}`)}
          body={kindTotal ? undefined : t('catalogue.emptyBody')}
          action={
            isProducts && kindTotal && pf.activeCount ? (
              <Button variant="secondary" onClick={pf.reset}>
                {t('product.reset')}
              </Button>
            ) : data?.canManage && !kindTotal ? (
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="primary" onClick={() => setStarterOpen(true)}>
                  <Sparkles />
                  {t('catalogue.starter')}
                </Button>
                <Button variant="secondary" onClick={() => setEdit('new')}>
                  <PackagePlus />
                  {t('catalogue.new')}
                </Button>
              </div>
            ) : undefined
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="px-4 py-2.5 font-medium">{t('catalogue.col.item')}</th>
                  <th className="px-2 py-2.5 font-medium">{t('catalogue.col.category')}</th>
                  {kind === 'product' && <th className="px-2 py-2.5 text-right font-medium">{t('catalogue.col.price')}</th>}
                  <th className="px-2 py-2.5 text-right font-medium">{t('catalogue.col.warehouse')}</th>
                  <th className="px-2 py-2.5 text-right font-medium">{t('catalogue.col.available')}</th>
                  <th className="w-12 px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {rows.map((i, n) => (
                  <Fragment key={i.id}>
                  {grouped && (n === 0 || rows[n - 1]!.category !== i.category) && (
                    <tr className="border-b border-line bg-surface-2/60">
                      <td colSpan={kind === 'product' ? 6 : 5} className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-subtle">
                        {t(`itemCategory.${i.category}`)}
                      </td>
                    </tr>
                  )}
                  <motion.tr initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(n * 0.015, 0.2) }} className={cn('border-b border-line last:border-0', !i.active && 'opacity-55')}>
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => setViewing(i)} className="group flex w-full items-center gap-3 text-left">
                        <ItemThumb item={i} size={isProducts ? 48 : 36} rounded="rounded-xl" />
                        <div className="grid min-w-0">
                          <span className="truncate font-medium group-hover:text-accent-text">
                            {i.name}
                            {!i.active && <Badge className="ml-2">{t('catalogue.archivedBadge')}</Badge>}
                            {i.active && i.availability && i.availability !== 'available' && (
                              <Badge tone={i.availability === 'unavailable' ? 'danger' : 'warning'} className="ml-2">
                                {t(`res.availability.${i.availability}`)}
                              </Badge>
                            )}
                          </span>
                          <span className="truncate text-xs text-muted">
                            {[i.code, i.line, i.formFactor ? t(`formFactor.${i.formFactor}`) : null, i.unit].filter(Boolean).join(' · ')}
                            {i.description ? ` · ${i.description}` : ''}
                          </span>
                        </div>
                      </button>
                    </td>
                    <td className="px-2 py-3 text-muted">{t(`itemCategory.${i.category}`)}</td>
                    {kind === 'product' && (
                      <td className="px-2 py-3 text-right">
                        <span className="grid justify-items-end gap-1">
                          <Price cents={i.salePriceCents} />
                          {i.salePriceCents !== null && <VatTag item={i} />}
                        </span>
                      </td>
                    )}
                    <td className="px-2 py-3 text-right font-semibold tabular">{i.warehouseStock}</td>
                    <td className="px-2 py-3 text-right tabular">
                      <span className={cn(i.low && 'font-semibold text-[color-mix(in_oklch,var(--warning)_75%,var(--fg))]', i.available < 0 && 'font-semibold text-danger')}>{i.available}</span>
                      {i.reserved > 0 && <span className="block text-[11px] text-muted">{t('catalogue.reservedN', { count: i.reserved })}</span>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Menu>
                        <MenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={t('common.moreActions')}>
                            <MoreHorizontal />
                          </Button>
                        </MenuTrigger>
                        <MenuContent>
                          {data?.canStock && (
                            <MenuItem onSelect={() => setStockFor(i)}>
                              <Warehouse />
                              {t('catalogue.stockMove')}
                            </MenuItem>
                          )}
                          <MenuItem onSelect={() => setHistoryFor(i.id)}>
                            <History />
                            {t('catalogue.movements')}
                          </MenuItem>
                          {data?.canManage && (
                            <>
                              <MenuItem onSelect={() => setEdit(i)}>
                                <Pencil />
                                {t('common.edit')}
                              </MenuItem>
                              <MenuSeparator />
                              <MenuItem danger={i.active} onSelect={() => toggleActive(i)}>
                                <ArchiveRestore />
                                {i.active ? t('catalogue.archive') : t('catalogue.restore')}
                              </MenuItem>
                            </>
                          )}
                        </MenuContent>
                      </Menu>
                    </td>
                  </motion.tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {viewing && (
        <ProductQuickView
          item={viewing}
          onClose={() => setViewing(null)}
          onEdit={data?.canManage ? () => (setEdit(viewing), setViewing(null)) : undefined}
          aside={
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-xl border border-line p-3">
                <div className="text-xs text-muted">{t('catalogue.col.warehouse')}</div>
                <div className="text-lg font-semibold tabular">{viewing.warehouseStock}</div>
              </div>
              <div className="rounded-xl border border-line p-3">
                <div className="text-xs text-muted">{t('catalogue.col.available')}</div>
                <div className="text-lg font-semibold tabular">{viewing.available}</div>
              </div>
            </div>
          }
        />
      )}
      {edit && <ItemSheet item={edit === 'new' ? null : edit} defaultKind={kind} lines={[...new Set((data?.items ?? []).map((i) => i.line).filter((l): l is string => !!l))].sort()} onClose={() => setEdit(null)} onSaved={refresh} />}
      {stockFor && <StockDialog item={stockFor} onClose={() => setStockFor(null)} onSaved={refresh} />}
      {historyFor && <MovementsSheet id={historyFor} onClose={() => setHistoryFor(null)} />}
      {starterOpen && <StarterDialog initial={data?.totals.active ? [kind] : ['supply', 'product']} onClose={() => setStarterOpen(false)} onDone={refresh} />}
    </div>
  );
}

/** Resize in the browser (longest side 1000 px, white behind transparent PNGs) so uploads stay small. */
async function prepareProductPhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  const toBlob = (type: string) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, 0.86));
  const webp = await toBlob('image/webp');
  if (webp && webp.type === 'image/webp') return webp;
  const jpeg = await toBlob('image/jpeg');
  if (!jpeg) throw new Error('photo');
  return jpeg;
}

function PhotoField({ current, photo, onPick, onRemove }: { current: string | null; photo: { blob: Blob; url: string } | null | 'remove'; onPick: (f: File) => void; onRemove: () => void }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const shown = photo === 'remove' ? null : photo ? photo.url : current;
  return (
    <div className="flex items-center gap-4">
      <button type="button" onClick={() => input.current?.click()} className="group relative grid size-28 shrink-0 place-items-center overflow-hidden rounded-2xl border border-dashed border-line-strong bg-white transition-colors hover:border-accent" aria-label={t('catalogue.photo.choose')}>
        {shown ? <img src={shown} alt="" className="size-full object-contain p-2" /> : <ImagePlus className="size-7 text-subtle" />}
        <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-[oklch(0.2_0.02_150/0.6)] py-1 text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
          <Camera className="size-3" />
          {shown ? t('catalogue.photo.change') : t('catalogue.photo.add')}
        </span>
      </button>
      <div className="grid gap-2">
        <p className="text-xs text-muted">{t('catalogue.photo.hint')}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => input.current?.click()}>
            <ImagePlus />
            {shown ? t('catalogue.photo.change') : t('catalogue.photo.add')}
          </Button>
          {shown && (
            <Button variant="ghost" size="sm" onClick={onRemove}>
              <Trash2 />
              {t('catalogue.photo.remove')}
            </Button>
          )}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPick(file);
          e.target.value = '';
        }}
      />
    </div>
  );
}

/** New items start in the most likely category; hearing aids are sold at 4% VAT, the rest of the list has VAT included. */
const defaultCategory = (kind: Kind) => (kind === 'product' ? 'hearing_aids' : 'stationery');
const defaultVat = (category: string) => (category === 'hearing_aids' ? 'plus_4' : 'included');

function ItemSheet({ item, defaultKind, lines, onClose, onSaved }: { item: ListResponse['items'][number] | null; defaultKind: Kind; lines: string[]; onClose: () => void; onSaved: () => void }) {
  const { data: session } = useSession();
  const { t } = useTranslation();
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null | 'remove'>(null);
  useEffect(() => () => void (photo && photo !== 'remove' && URL.revokeObjectURL(photo.url)), [photo]);
  const pickPhoto = async (file: File) => {
    try {
      const blob = await prepareProductPhoto(file);
      setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch {
      toast.error(t('catalogue.photo.unreadable'));
    }
  };
  const [f, setF] = useState({
    name: item?.name ?? '',
    kind: (item?.kind ?? defaultKind) as Kind,
    category: item?.category ?? defaultCategory(defaultKind),
    unit: item?.unit ?? 'pz',
    code: item?.code ?? '',
    description: item?.description ?? '',
    price: centsToInput(item?.salePriceCents ?? null),
    reorderLevel: item?.reorderLevel != null ? String(item.reorderLevel) : '',
    initialStock: 0,
    line: item?.line ?? '',
    formFactor: item?.formFactor ?? '',
    brand: item?.brand ?? '',
    model: item?.model ?? '',
    technologyLevel: item?.technologyLevel ?? '',
    availability: item?.availability ?? 'available',
    vat: item ? (item.vatIncluded === true ? 'included' : item.vatIncluded === false ? `plus_${item.vatRate ?? 4}` : 'unknown') : defaultVat(defaultCategory(defaultKind)),
  });
  // For a new item, category and VAT follow the choices above until the person picks them.
  const [picked, setPicked] = useState({ category: !!item, vat: !!item });
  const setKind = (kind: Kind) => {
    const category = picked.category ? f.category : defaultCategory(kind);
    setF({ ...f, kind, category, vat: picked.vat ? f.vat : defaultVat(category) });
  };
  const setCategory = (category: string) => {
    setPicked((p) => ({ ...p, category: true }));
    setF({ ...f, category, vat: picked.vat ? f.vat : defaultVat(category) });
  };
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: async () => {
      const vat = f.vat === 'included' ? { vatIncluded: true, vatRate: null } : f.vat.startsWith('plus_') ? { vatIncluded: false, vatRate: Number(f.vat.slice(5)) } : { vatIncluded: null, vatRate: null };
      const body = {
        ...(f.kind === 'product' ? vat : {}),
        line: f.line.trim() || null,
        formFactor: f.kind === 'product' && f.formFactor ? f.formFactor : null,
        ...(f.kind === 'product'
          ? { brand: f.brand.trim() || null, model: f.model.trim() || null, technologyLevel: f.technologyLevel.trim() || null, availability: f.availability }
          : {}),
        name: f.name,
        kind: f.kind,
        category: f.category,
        unit: f.unit || 'pz',
        code: f.code || null,
        description: f.description || null,
        salePriceCents: f.kind === 'product' ? euroInputToCents(f.price) : null,
        reorderLevel: f.reorderLevel ? Number(f.reorderLevel) : null,
      };
      const saved = item
        ? await patch<{ id: string }>(`/api/items/${item.id}`, { ...body, lockVersion: item.lockVersion })
        : await post<{ id: string }>('/api/items', { ...body, initialStock: f.initialStock || undefined });
      if (photo === 'remove') await api(`/api/items/${saved.id}/image`, { method: 'DELETE' });
      else if (photo) {
        const form = new FormData();
        form.append('file', photo.blob, photo.blob.type === 'image/webp' ? 'foto.webp' : 'foto.jpg');
        await api(`/api/items/${saved.id}/image`, { method: 'PUT', form });
      }
      return saved;
    },
    onSuccess: () => {
      toast.success(item ? t('catalogue.saved') : t('catalogue.created', { name: f.name }));
      onSaved();
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        setErrors(e.fields ?? {});
        toast.error(e.message);
      }
    },
  });
  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={item ? t('catalogue.editTitle', { name: item.name }) : t('catalogue.new')}
      description={item ? `${item.code}` : t('catalogue.newBody')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={save.isPending} disabled={f.name.trim().length < 2} onClick={() => save.mutate()}>
            {item ? t('common.save') : t('catalogue.create')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={t('catalogue.photo.label')}>
          {() => <PhotoField current={item?.imageUrl ?? null} photo={photo} onPick={pickPhoto} onRemove={() => setPhoto('remove')} />}
        </Field>
        <Field label={t('catalogue.f.kind')}>
          {() => (
            <div className="grid grid-cols-2 gap-2">
              {(['supply', 'product'] as const).map((k) => (
                <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={f.kind === k} className={cn('flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors', f.kind === k ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2')}>
                  <ItemIcon kind={k} />
                  <span className="grid">
                    <span className="font-medium">{t(`itemKind.${k}`)}</span>
                    <span className="text-xs text-muted">{t(`itemKind.hint.${k}`)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </Field>
        <Field label={t('catalogue.f.name')} required error={errors.name}>{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus placeholder={f.kind !== 'product' ? t('catalogue.ph.supply') : f.category === 'hearing_aids' ? t('catalogue.ph.hearingAid') : t('catalogue.ph.product')} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('catalogue.f.category')}>
            {(id) => (
              <Select id={id} value={f.category} onChange={(e) => setCategory(e.target.value)}>
                {ITEM_CATEGORIES.map((c) => <option key={c} value={c}>{t(`itemCategory.${c}`)}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t('catalogue.f.unit')} hint={t('catalogue.f.unitHint')}>
            {(id, h) => (
              <>
                <Input id={id} aria-describedby={h} list="oto-units" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} />
                <datalist id="oto-units">{ITEM_UNITS.map((u) => <option key={u} value={u} />)}</datalist>
              </>
            )}
          </Field>
        </div>
        {f.kind === 'product' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('catalogue.f.price')} hint={t('catalogue.f.priceHint')} error={errors.salePriceCents}>
              {(id, h) => <MoneyInput id={id} aria-describedby={h} value={f.price} onChange={(v) => setF({ ...f, price: v })} />}
            </Field>
            <Field label={t('catalogue.f.vat')} hint={f.category === 'hearing_aids' ? t('catalogue.f.vatHintAids') : undefined} error={errors.vatRate}>
              {(id, h) => (
                <Select
                  id={id}
                  aria-describedby={h}
                  value={f.vat}
                  onChange={(e) => {
                    setPicked((p) => ({ ...p, vat: true }));
                    setF({ ...f, vat: e.target.value });
                  }}
                >
                  <option value="included">{t('vat.included')}</option>
                  {VAT_RATES.map((r) => (
                    <option key={r} value={`plus_${r}`}>
                      {t('vat.plus', { rate: r })}
                    </option>
                  ))}
                  <option value="unknown">{t('vat.unknown')}</option>
                </Select>
              )}
            </Field>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('catalogue.f.line')} hint={t('catalogue.f.lineHint')} error={errors.line}>
            {(id, h) => (
              <>
                <Input id={id} aria-describedby={h} list="oto-lines" value={f.line} onChange={(e) => setF({ ...f, line: e.target.value })} placeholder={f.kind === 'product' ? 'DIVA 2' : ''} />
                <datalist id="oto-lines">{lines.map((l) => <option key={l} value={l} />)}</datalist>
              </>
            )}
          </Field>
          {f.kind === 'product' && (
            <Field label={t('catalogue.f.formFactor')} hint={t('catalogue.f.formFactorHint')}>
              {(id, h) => (
                <Select id={id} aria-describedby={h} value={f.formFactor} onChange={(e) => setF({ ...f, formFactor: e.target.value })}>
                  <option value="">{t('catalogue.f.formFactorNone')}</option>
                  {FORM_FACTORS.map((ff) => (
                    <option key={ff} value={ff}>
                      {t(`formFactor.${ff}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
        </div>
        {f.kind === 'product' && (
          <fieldset className="grid gap-4 rounded-2xl border border-line bg-surface-2/40 p-4">
            <legend className="px-1 text-[13px] font-semibold">{t('catalogue.f.reservationGroup')}</legend>
            <p className="-mt-2 text-xs text-muted">{t('catalogue.f.reservationHint')}</p>
            {f.category === 'hearing_aids' && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label={t('catalogue.f.brand')}>{(id) => <Input id={id} value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })} placeholder="Otofarma" maxLength={60} />}</Field>
                <Field label={t('catalogue.f.model')}>{(id) => <Input id={id} value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} placeholder="DIVA 2 RIC" maxLength={80} />}</Field>
                <Field label={t('catalogue.f.technologyLevel')}>{(id) => <Input id={id} value={f.technologyLevel} onChange={(e) => setF({ ...f, technologyLevel: e.target.value })} placeholder="Premium" maxLength={40} />}</Field>
              </div>
            )}
            <Field label={t('catalogue.f.availability')}>
              {(id) => (
                <Select id={id} value={f.availability} onChange={(e) => setF({ ...f, availability: e.target.value as typeof f.availability })}>
                  {(['available', 'on_order', 'unavailable'] as const).map((a) => (
                    <option key={a} value={a}>
                      {t(`res.availability.${a}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </fieldset>
        )}
        {item && f.kind === 'product' && <ItemCommissionRules itemId={item.id} canManage={!!session?.permissions?.includes('commission.manage')} />}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('catalogue.f.code')} hint={item ? undefined : t('catalogue.f.codeHint')} error={errors.code}>{(id, h) => <Input id={id} aria-describedby={h} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />}</Field>
          <Field label={t('catalogue.f.reorder')} hint={t('catalogue.f.reorderHint')}>{(id, h) => <Input id={id} aria-describedby={h} inputMode="numeric" value={f.reorderLevel} onChange={(e) => setF({ ...f, reorderLevel: e.target.value.replace(/\D/g, '') })} />}</Field>
        </div>
        {!item && (
          <Field label={t('catalogue.f.initialStock')} hint={t('catalogue.f.initialStockHint')}>
            {() => <QtyStepper value={f.initialStock} max={999999} onChange={(v) => setF({ ...f, initialStock: v })} />}
          </Field>
        )}
        <Field label={t('catalogue.f.description')}>{(id) => <Textarea id={id} rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />}</Field>
      </div>
    </Sheet>
  );
}

function StockDialog({ item, onClose, onSaved }: { item: ListResponse['items'][number]; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<'add' | 'remove' | 'set'>('add');
  const [qty, setQty] = useState(0);
  const [reason, setReason] = useState('');
  const [key] = useState(newIdempotencyKey);
  const after = mode === 'add' ? item.warehouseStock + qty : mode === 'remove' ? item.warehouseStock - qty : qty;
  const save = useMutation({
    mutationFn: () => post(`/api/items/${item.id}/stock`, { mode, quantity: qty, reason: reason || null }, key),
    onSuccess: () => {
      toast.success(t('catalogue.stockSaved', { name: item.name, count: after }));
      onSaved();
      onClose();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('errors.generic')),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('catalogue.stockTitle', { name: item.name })}
      description={t('catalogue.stockNow', { count: item.warehouseStock, unit: item.unit })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={save.isPending} disabled={(mode !== 'set' && qty === 0) || after < 0} onClick={() => save.mutate()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-surface-2 p-1">
          {(['add', 'remove', 'set'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m} className={cn('rounded-lg px-2 py-2 text-[13px] font-medium transition-colors', mode === m ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg')}>
              {t(`catalogue.mode.${m}`)}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted">{t(`catalogue.modeHint.${mode}`)}</p>
        <div className="flex items-center gap-4">
          <QtyStepper value={qty} max={999999} onChange={setQty} />
          <span className={cn('text-sm', after < 0 ? 'font-semibold text-danger' : 'text-muted')}>{t('catalogue.afterN', { count: after })}</span>
        </div>
        <Field label={t('catalogue.stockReason')}>{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t(`catalogue.reasonPh.${mode}`)} />}</Field>
      </div>
    </Dialog>
  );
}

interface Movement {
  id: string;
  kind: string;
  quantity: number;
  balanceAfter: number;
  reason: string | null;
  createdAt: string;
  locationId: string | null;
  locationName: string | null;
  locationCode: string | null;
  actorName: string | null;
}

function MovementsSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { data, isLoading } = useQuery({ queryKey: ['item-movements', id], queryFn: () => get<{ item: ListResponse['items'][number]; movements: Movement[] }>(`/api/items/${id}/movements`) });
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={data ? data.item.name : t('catalogue.movements')} description={data ? t('catalogue.movementsBody', { stock: data.item.warehouseStock, available: data.item.available }) : undefined}>
      {isLoading ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : !data?.movements.length ? (
        <EmptyState icon={<History className="size-5" />} title={t('catalogue.noMovements')} />
      ) : (
        <ol className="grid gap-1">
          {data.movements.map((m) => (
            <li key={m.id} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-surface-2">
              <span className={cn('w-14 shrink-0 text-right text-sm font-semibold tabular', m.quantity > 0 ? 'text-success' : 'text-danger')}>{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</span>
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-sm font-medium">
                  {t(`movement.${m.kind}`)} · {m.locationName ? `${m.locationName}` : t('movement.warehouse')}
                </span>
                <span className="truncate text-xs text-muted">
                  {dateTime(m.createdAt)}
                  {m.actorName && ` · ${m.actorName}`}
                  {m.reason && ` · ${m.reason}`}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted tabular">= {m.balanceAfter}</span>
            </li>
          ))}
        </ol>
      )}
    </Sheet>
  );
}

function StarterDialog({ initial, onClose, onDone }: { initial: Kind[]; onClose: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const [kinds, setKinds] = useState<Kind[]>(initial);
  const run = useMutation({
    mutationFn: () => post<{ added: number }>('/api/items/starter', { kinds, locale: i18n.language?.startsWith('en') ? 'en' : 'it' }),
    onSuccess: (r) => {
      toast.success(t('catalogue.starterDone', { count: r.added }));
      onDone();
      onClose();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('errors.generic')),
  });
  const toggle = (k: Kind) => setKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k]);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('catalogue.starterTitle')}
      description={t('catalogue.starterBody')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={run.isPending} disabled={!kinds.length} onClick={() => run.mutate()}>
            <Sparkles />
            {t('catalogue.starterGo')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Checkbox checked={kinds.includes('supply')} onCheckedChange={() => toggle('supply')} label={t('catalogue.starterSupply')} />
        <Checkbox checked={kinds.includes('product')} onCheckedChange={() => toggle('product')} label={t('catalogue.starterProduct')} />
        <p className="text-xs text-subtle">{t('catalogue.starterNote')}</p>
      </div>
    </Dialog>
  );
}
