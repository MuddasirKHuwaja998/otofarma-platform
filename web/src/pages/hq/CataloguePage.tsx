import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArchiveRestore, Download, History, MoreHorizontal, PackagePlus, Pencil, Search, Sparkles, Tags, Warehouse } from 'lucide-react';
import { m as motion } from 'motion/react';
import { Fragment, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ITEM_CATEGORIES, ITEM_UNITS } from '@oto/shared';
import { ItemIcon, Price, QtyStepper, type CatalogueItem } from '@/components/supplies/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, MoneyInput, Select, Textarea } from '@/components/ui/input';
import { Checkbox, EmptyState, PageHeader, Skeleton, SwitchField } from '@/components/ui/misc';
import { Dialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Sheet } from '@/components/ui/overlay';
import { ApiError, get, newIdempotencyKey, patch, post, qs } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { centsToInput, cn, euroInputToCents } from '@/lib/utils';
import i18n from '@/lib/i18n';

type Kind = 'supply' | 'product';
interface ListResponse {
  items: (CatalogueItem & { active: boolean; warehouseStock: number; reserved: number; available: number; low: boolean; lockVersion: number; description: string | null; reorderLevel: number | null })[];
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
  const { data, isLoading } = useQuery({
    queryKey: ['items', kind, inactive],
    queryFn: () => get<ListResponse>(`/api/items${qs({ kind, inactive: inactive ? 'true' : undefined })}`),
  });
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.items ?? [])
      .filter((i) => !s || `${i.name} ${i.code} ${i.description ?? ''} ${t(`itemCategory.${i.category}`)}`.toLowerCase().includes(s))
      .sort((a, b) => t(`itemCategory.${a.category}`).localeCompare(t(`itemCategory.${b.category}`)) || a.name.localeCompare(b.name));
  }, [data, q, t]);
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

      {isLoading ? (
        <Skeleton className="h-80 rounded-[var(--radius)]" />
      ) : !rows.length ? (
        <EmptyState
          icon={<Tags className="size-5" />}
          title={kindTotal ? t('supply.noItemsFound') : t(`catalogue.empty.${kind}`)}
          body={kindTotal ? undefined : t('catalogue.emptyBody')}
          action={
            data?.canManage && !kindTotal ? (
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
                  {(n === 0 || rows[n - 1]!.category !== i.category) && (
                    <tr className="border-b border-line bg-surface-2/60">
                      <td colSpan={kind === 'product' ? 6 : 5} className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-subtle">
                        {t(`itemCategory.${i.category}`)}
                      </td>
                    </tr>
                  )}
                  <motion.tr initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(n * 0.015, 0.2) }} className={cn('border-b border-line last:border-0', !i.active && 'opacity-55')}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <ItemIcon kind={i.kind} />
                        <div className="grid min-w-0">
                          <span className="truncate font-medium">
                            {i.name}
                            {!i.active && <Badge className="ml-2">{t('catalogue.archivedBadge')}</Badge>}
                          </span>
                          <span className="truncate text-xs text-muted">{i.code} · {i.unit}{i.description ? ` · ${i.description}` : ''}</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-3 text-muted">{t(`itemCategory.${i.category}`)}</td>
                    {kind === 'product' && (
                      <td className="px-2 py-3 text-right">
                        <Price cents={i.salePriceCents} />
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

      {edit && <ItemSheet item={edit === 'new' ? null : edit} defaultKind={kind} onClose={() => setEdit(null)} onSaved={refresh} />}
      {stockFor && <StockDialog item={stockFor} onClose={() => setStockFor(null)} onSaved={refresh} />}
      {historyFor && <MovementsSheet id={historyFor} onClose={() => setHistoryFor(null)} />}
      {starterOpen && <StarterDialog initial={data?.totals.active ? [kind] : ['supply', 'product']} onClose={() => setStarterOpen(false)} onDone={refresh} />}
    </div>
  );
}

function ItemSheet({ item, defaultKind, onClose, onSaved }: { item: ListResponse['items'][number] | null; defaultKind: Kind; onClose: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [f, setF] = useState({
    name: item?.name ?? '',
    kind: (item?.kind ?? defaultKind) as Kind,
    category: item?.category ?? (defaultKind === 'product' ? 'hearing_care' : 'stationery'),
    unit: item?.unit ?? 'pz',
    code: item?.code ?? '',
    description: item?.description ?? '',
    price: centsToInput(item?.salePriceCents ?? null),
    reorderLevel: item?.reorderLevel != null ? String(item.reorderLevel) : '',
    initialStock: 0,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: f.name,
        kind: f.kind,
        category: f.category,
        unit: f.unit || 'pz',
        code: f.code || null,
        description: f.description || null,
        salePriceCents: f.kind === 'product' ? euroInputToCents(f.price) : null,
        reorderLevel: f.reorderLevel ? Number(f.reorderLevel) : null,
      };
      return item ? patch(`/api/items/${item.id}`, { ...body, lockVersion: item.lockVersion }) : post('/api/items', { ...body, initialStock: f.initialStock || undefined });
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
        <Field label={t('catalogue.f.kind')}>
          {() => (
            <div className="grid grid-cols-2 gap-2">
              {(['supply', 'product'] as const).map((k) => (
                <button key={k} type="button" onClick={() => setF({ ...f, kind: k })} aria-pressed={f.kind === k} className={cn('flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors', f.kind === k ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2')}>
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
        <Field label={t('catalogue.f.name')} required error={errors.name}>{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus placeholder={f.kind === 'product' ? t('catalogue.ph.product') : t('catalogue.ph.supply')} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('catalogue.f.category')}>
            {(id) => (
              <Select id={id} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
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
          <Field label={t('catalogue.f.price')} hint={t('catalogue.f.priceHint')} error={errors.salePriceCents}>
            {(id) => <MoneyInput id={id} value={f.price} onChange={(v) => setF({ ...f, price: v })} />}
          </Field>
        )}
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
