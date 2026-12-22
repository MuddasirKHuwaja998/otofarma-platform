import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { HEALTHCARE_BUSINESS_TYPES, INTAKE_BUSINESS_TYPES, PROVINCES_BY_REGION, STATUS_PHASES } from '@oto/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownUp, Bookmark, Briefcase, CalendarRange, Columns3, Download, FileSpreadsheet, FileText, Inbox, List, MapPin, Plus, Ruler, Search, Send, SlidersHorizontal, X } from 'lucide-react';
import { m as motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { HealthChips } from '@/components/deals/chips';
import { InviteDialog, InvitesSheet, useInvites } from '@/components/deals/Invites';
import { NewDealDialog } from '@/components/deals/NewDealDialog';
import { STATUS_HUE, StatusBadge, useStatusChange, useStatusRights, type StatusDeal } from '@/components/deals/status';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Avatar, EmptyState, PageHeader, Skeleton, Tooltip } from '@/components/ui/misc';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Popover, PopoverContent, PopoverTrigger, useConfirm } from '@/components/ui/overlay';
import { get, qs } from '@/lib/api';
import { date, due, isPast } from '@/lib/format';
import { useMeta, useSession } from '@/lib/session';
import { cn } from '@/lib/utils';

const CLOSED_STAGES = ['closed_lost', 'closed_won'];

export interface DealRow {
  id: string;
  number: string;
  name: string;
  stage: string;
  priorStage: string | null;
  status: string;
  priorStatus: string | null;
  statusChangedAt: string;
  businessType: string | null;
  dealModel: string | null;
  town: string;
  province: string | null;
  regionName: string | null;
  brandName: string | null;
  ownerId: string | null;
  ownerName: string | null;
  spaceAvailability: string | null;
  spaceType: string | null;
  spaceAreaM2: number | null;
  nextActionText: string | null;
  nextActionDue: string | null;
  lastActivityAt: string;
  duplicateReview: string;
  lockVersion: number;
  createdAt: string;
  siteCount: number;
  health: string[];
}

/** URL parameters that filter the deals (kept in the address so a view can be saved and shared). */
const FILTER_KEYS = ['q', 'status', 'stage', 'businessType', 'province', 'space', 'ownerId', 'mine', 'town', 'regionId', 'dealModel', 'brandId', 'createdFrom', 'createdTo'] as const;
const MORE_KEYS = ['town', 'regionId', 'dealModel', 'brandId', 'createdFrom', 'createdTo'] as const;
const HEALTH_TYPES = INTAKE_BUSINESS_TYPES.filter((b) => HEALTHCARE_BUSINESS_TYPES.includes(b));
const OTHER_TYPES = [...INTAKE_BUSINESS_TYPES.filter((b) => !HEALTHCARE_BUSINESS_TYPES.includes(b)), 'pharmacy_point'];

interface SavedView {
  name: string;
  query: string;
}

function useSavedViews() {
  const [views, setViews] = useState<SavedView[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('oto-deal-views') || '[]');
    } catch {
      return [];
    }
  });
  const save = (v: SavedView[]) => {
    setViews(v);
    try {
      localStorage.setItem('oto-deal-views', JSON.stringify(v));
    } catch {
      /* private mode: the view lasts for this visit */
    }
  };
  return { views, add: (v: SavedView) => save([...views.filter((x) => x.name !== v.name), v]), remove: (name: string) => save(views.filter((x) => x.name !== name)) };
}

/** "Spazio dedicato · 14 m²" — the space a business offers, when it offers one. */
function SpaceChip({ deal }: { deal: Pick<DealRow, 'spaceAvailability' | 'spaceAreaM2'> }) {
  const { t } = useTranslation();
  if (deal.spaceAvailability !== 'dedicated' && deal.spaceAvailability !== 'entire') return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-accent-soft/70 px-1.5 py-0.5 text-[10.5px] font-semibold text-accent-text">
      <Ruler className="size-3" />
      {t(`spaceShort.${deal.spaceAvailability}`)}
      {deal.spaceAreaM2 ? ` · ${deal.spaceAreaM2} m²` : ''}
    </span>
  );
}

function DealCard({ deal, dragging }: { deal: DealRow; dragging?: boolean }) {
  const { t } = useTranslation();
  const open = !CLOSED_STAGES.includes(deal.stage);
  const overdue = open && isPast(deal.nextActionDue);
  const place = [deal.town, deal.province ? `(${deal.province})` : null].filter(Boolean).join(' ');
  return (
    <div className={cn('card group grid gap-2.5 p-3.5 transition-shadow', dragging ? 'rotate-[1.5deg] shadow-lg ring-2 ring-accent/40' : 'hover:border-line-strong hover:shadow-md')}>
      <div className="flex items-start justify-between gap-2">
        <div className="grid min-w-0 gap-0.5">
          <Link to={`/hq/deals/${deal.id}`} className="line-clamp-2 text-[13.5px] font-semibold leading-snug hover:text-accent-text" onPointerDown={(e) => e.stopPropagation()}>
            {deal.name}
          </Link>
          <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-subtle">
            <span className="shrink-0 whitespace-nowrap tabular">{deal.number}</span>
            {place && (
              <>
                <span aria-hidden>·</span>
                <MapPin className="size-3 shrink-0" aria-hidden />
                <span className="min-w-0 truncate">{place}</span>
              </>
            )}
          </span>
        </div>
        {deal.ownerName && (
          <Tooltip content={deal.ownerName}>
            <span>
              <Avatar name={deal.ownerName} size={24} />
            </span>
          </Tooltip>
        )}
      </div>
      {(deal.businessType || deal.spaceAvailability === 'dedicated' || deal.spaceAvailability === 'entire') && (
        <div className="flex flex-wrap items-center gap-1.5">
          {deal.businessType && <span className="truncate text-[11.5px] text-muted">{t(`businessType.${deal.businessType}`)}</span>}
          <SpaceChip deal={deal} />
        </div>
      )}
      {open && deal.nextActionText && (
        <div className={cn('rounded-lg px-2.5 py-1.5 text-xs leading-snug', overdue ? 'bg-danger-soft text-danger' : 'bg-surface-2 text-muted')}>
          <span className="font-semibold">{due(deal.nextActionDue)}</span> · {deal.nextActionText}
        </div>
      )}
      {(deal.health.length > 0 || deal.dealModel) && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-subtle">{deal.dealModel ? t(`dealModel.${deal.dealModel}`) : ''}</span>
          <HealthChips flags={deal.health} compact />
        </div>
      )}
    </div>
  );
}

function DraggableCard({ deal, enabled }: { deal: DealRow; enabled: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: deal.id, data: deal, disabled: !enabled });
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} className={cn('touch-none outline-none', isDragging && 'opacity-30', enabled && 'cursor-grab active:cursor-grabbing')}>
      <DealCard deal={deal} />
    </div>
  );
}

function Column({ status, deals, dragging, allowed, canDrag }: { status: string; deals: DealRow[]; dragging: DealRow | null; allowed: boolean; canDrag: boolean }) {
  const { t } = useTranslation();
  // Every column is a drop target; a move the person may not make is refused when dropped, with a message.
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const isSource = dragging?.status === status;
  return (
    <div className="flex w-[272px] shrink-0 flex-col">
      <div className="mb-2.5 flex min-h-9 items-start gap-2 px-1">
        <span className="mt-[5px] size-2.5 shrink-0 rounded-full" style={{ background: STATUS_HUE[status] }} />
        <Tooltip content={t(`dealStatus.${status}`)}>
          <h3 className="line-clamp-2 flex-1 text-[13px] font-semibold leading-snug">{t(`dealStatusShort.${status}`)}</h3>
        </Tooltip>
        <span className="mt-px rounded-full bg-surface-3 px-1.5 text-[11px] font-semibold text-muted tabular">{deals.length}</span>
      </div>
      <div
        ref={setNodeRef}
        className={cn(
          'scroll-thin flex min-h-[180px] flex-1 flex-col gap-2.5 overflow-y-auto rounded-2xl border border-transparent bg-surface-2/60 p-2 transition-[background-color,border-color,opacity]',
          dragging && allowed && !isSource && 'border-dashed border-accent/40 bg-accent-soft/30',
          dragging && allowed && isOver && !isSource && 'border-solid border-accent bg-accent-soft',
          dragging && !allowed && !isSource && 'opacity-45',
        )}
        style={{ maxHeight: 'calc(100vh - 250px)' }}
      >
        {deals.map((d) => (
          <DraggableCard key={d.id} deal={d} enabled={canDrag} />
        ))}
        {!deals.length && <p className="px-2 py-8 text-center text-xs text-subtle">{t('deals.emptyColumn')}</p>}
      </div>
    </div>
  );
}

export function DealsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data: session } = useSession();
  const { data: meta } = useMeta();
  const saved = useSavedViews();
  const confirm = useConfirm();
  const rights = useStatusRights();
  const statusChange = useStatusChange();
  const storedView = (() => {
    try {
      return localStorage.getItem('oto-deals-view');
    } catch {
      return null;
    }
  })();
  const view = (params.get('view') as 'board' | 'list') || (storedView as 'board' | 'list') || (typeof window !== 'undefined' && window.innerWidth < 640 ? 'list' : 'board');
  const [q, setQ] = useState(params.get('q') ?? '');
  const [newOpen, setNewOpen] = useState(params.get('new') === '1');
  const [inviteOpen, setInviteOpen] = useState(params.get('invito') === '1');
  const [invitesOpen, setInvitesOpen] = useState(params.get('inviti') === '1');
  const canCreate = !!session?.permissions?.includes('deal.create');
  const { data: invites } = useInvites('open', '', canCreate);
  const [active, setActive] = useState<DealRow | null>(null);
  const [sort, setSort] = useState<{ key: keyof DealRow; dir: 1 | -1 }>({ key: 'createdAt', dir: -1 });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  useEffect(() => {
    const id = setTimeout(() => setParam('q', q.trim() || null), 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    next.delete('new');
    next.delete('invito');
    next.delete('inviti');
    setParams(next, { replace: true });
  };

  const filters = {
    q: params.get('q') ?? undefined,
    status: params.get('status') ?? undefined,
    stage: params.get('stage') ?? undefined,
    businessType: params.get('businessType') ?? undefined,
    province: params.get('province') ?? undefined,
    space: params.get('space') ?? undefined,
    ownerId: params.get('mine') ? session?.user?.id : (params.get('ownerId') ?? undefined),
    town: params.get('town') ?? undefined,
    regionId: params.get('regionId') ?? undefined,
    dealModel: params.get('dealModel') ?? undefined,
    brandId: params.get('brandId') ?? undefined,
    createdFrom: params.get('createdFrom') ?? undefined,
    createdTo: params.get('createdTo') ?? undefined,
  };
  const { data, isLoading } = useQuery({ queryKey: ['deals', filters], queryFn: () => get<DealRow[]>(`/api/deals${qs(filters)}`), placeholderData: (p) => p });
  const deals = useMemo(() => data ?? [], [data]);
  const byStatus = useMemo(() => {
    const m: Record<string, DealRow[]> = {};
    for (const d of deals) (m[d.status] ??= []).push(d);
    // Newest registrations first in their column; the rest by the next action that is due.
    for (const [s, list] of Object.entries(m)) list.sort((a, b) => (s === 'new' ? b.createdAt.localeCompare(a.createdAt) : (a.nextActionDue ?? '9').localeCompare(b.nextActionDue ?? '9')));
    return m;
  }, [deals]);
  const activeFilters = FILTER_KEYS.filter((k) => k !== 'q' && params.get(k)).length;
  const moreActive = MORE_KEYS.filter((k) => params.get(k)).length;

  const sorted = useMemo(() => {
    return [...deals].sort((a, b) => {
      const av = a[sort.key] ?? '';
      const bv = b[sort.key] ?? '';
      return (av < bv ? -1 : av > bv ? 1 : 0) * sort.dir;
    });
  }, [deals, sort]);

  const asStatusDeal = (d: DealRow): StatusDeal => ({ id: d.id, name: d.name, lockVersion: d.lockVersion, ownerId: d.ownerId, status: d.status, stage: d.stage, priorStatus: d.priorStatus, dealModel: d.dealModel, duplicateReview: d.duplicateReview });
  const onDragStart = (e: DragStartEvent) => setActive((e.active.data.current as DealRow) ?? null);
  const onDragEnd = (e: DragEndEvent) => {
    const deal = e.active.data.current as DealRow | undefined;
    setActive(null);
    const target = e.over?.id as string | undefined;
    if (!deal || !target || target === deal.status) return;
    if (!rights.can(asStatusDeal(deal), target)) {
      toast.error(t('errors.forbidden'));
      return;
    }
    statusChange.request(asStatusDeal(deal), target);
  };

  const setView = (v: 'board' | 'list') => {
    try {
      localStorage.setItem('oto-deals-view', v);
    } catch {
      /* not remembered */
    }
    setParam('view', v);
  };
  const clearAll = () => {
    setQ('');
    setParams(new URLSearchParams(view ? { view } : {}), { replace: true });
  };
  const exportHref = (format: 'xlsx' | 'csv') => `/api/deals/export${qs({ ...filters, format, lang: i18n.language.startsWith('en') ? 'en' : 'it' })}`;

  const SortHead = ({ k, children, className }: { k: keyof DealRow; children: React.ReactNode; className?: string }) => (
    <th className={cn('whitespace-nowrap px-3 py-3 text-left text-xs font-semibold text-subtle', className)}>
      <button className="inline-flex items-center gap-1 hover:text-fg" onClick={() => setSort((s) => ({ key: k, dir: s.key === k ? ((s.dir * -1) as 1 | -1) : 1 }))}>
        {children}
        <ArrowDownUp className={cn('size-3', sort.key === k ? 'text-accent-text' : 'opacity-40')} />
      </button>
    </th>
  );

  return (
    <div className="flex min-h-0 flex-col">
      <PageHeader
        title={t('nav.deals')}
        subtitle={t('deals.subtitle', { count: deals.length })}
        actions={
          <>
            <div className="flex rounded-[10px] border border-line bg-surface p-0.5">
              {(['board', 'list'] as const).map((v) => (
                <button key={v} onClick={() => setView(v)} className={cn('relative flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors', view === v ? 'text-fg' : 'text-muted hover:text-fg')} aria-pressed={view === v}>
                  {view === v && <motion.span layoutId="view-pill" className="absolute inset-0 rounded-lg bg-surface-3" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                  <span className="relative flex items-center gap-1.5">
                    {v === 'board' ? <Columns3 className="size-4" /> : <List className="size-4" />}
                    {t(`deals.view.${v}`)}
                  </span>
                </button>
              ))}
            </div>
            {canCreate && (
              <>
                <Button variant="ghost" onClick={() => setInvitesOpen(true)}>
                  <Inbox />
                  {t('invites.listShort')}
                  {!!invites?.counts.open && <span className="grid min-w-5 place-items-center rounded-full bg-accent-soft px-1.5 text-[11px] font-bold text-accent-text">{invites.counts.open}</span>}
                </Button>
                <Button variant="secondary" onClick={() => setInviteOpen(true)}>
                  <Send />
                  {t('invites.new')}
                </Button>
                <Button variant="primary" onClick={() => setNewOpen(true)}>
                  <Plus />
                  {t('deals.new')}
                </Button>
              </>
            )}
          </>
        }
      />

      {/* Filters (brief section 11: company name, category, city, province, date — and available space) */}
      <div className="mb-5 grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
        <div className="relative col-span-2 sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('deals.searchPlaceholder')} className="pl-9" aria-label={t('deals.searchPlaceholder')} />
        </div>
        <Select value={params.get('status') ?? ''} onChange={(e) => setParam('status', e.target.value || null)} aria-label={t('deals.statusLabel')} className="sm:w-auto sm:min-w-[170px]">
          <option value="">{t('deals.allStatuses')}</option>
          {STATUS_PHASES.map((p) => (
            <optgroup key={p.id} label={t(`statusPhase.${p.id}`)}>
              {p.statuses.map((s) => (
                <option key={s} value={s}>
                  {t(`dealStatusShort.${s}`)}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <Select value={params.get('businessType') ?? ''} onChange={(e) => setParam('businessType', e.target.value || null)} aria-label={t('deals.type')} className="sm:w-auto sm:min-w-[170px] sm:max-w-[230px]">
          <option value="">{t('deals.anyType')}</option>
          <optgroup label={t('form.group.healthcare')}>
            {HEALTH_TYPES.map((b) => (
              <option key={b} value={b}>
                {t(`businessType.${b}`)}
              </option>
            ))}
          </optgroup>
          <optgroup label={t('form.group.other')}>
            {OTHER_TYPES.map((b) => (
              <option key={b} value={b}>
                {t(`businessType.${b}`)}
              </option>
            ))}
          </optgroup>
        </Select>
        <Select value={params.get('province') ?? ''} onChange={(e) => setParam('province', e.target.value || null)} aria-label={t('deals.province')} className="sm:w-auto sm:min-w-[150px] sm:max-w-[200px]">
          <option value="">{t('deals.anyProvince')}</option>
          {PROVINCES_BY_REGION.map((g) => (
            <optgroup key={g.region} label={g.region}>
              {g.provinces.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.name} ({p.code})
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
        <Select value={params.get('space') ?? ''} onChange={(e) => setParam('space', e.target.value || null)} aria-label={t('deals.space')} className="sm:w-auto sm:min-w-[150px]">
          <option value="">{t('deals.anySpace')}</option>
          <option value="any">{t('deals.spaceAny')}</option>
          <option value="dedicated">{t('spaceShort.dedicated')}</option>
          <option value="entire">{t('spaceShort.entire')}</option>
        </Select>
        <Select value={params.get('mine') ? '__me' : (params.get('ownerId') ?? '')} onChange={(e) => (e.target.value === '__me' ? setParam('mine', '1') : (setParam('mine', null), setParam('ownerId', e.target.value || null)))} aria-label={t('deals.owner')} className="sm:w-auto sm:min-w-[150px]">
          <option value="">{t('deals.anyOwner')}</option>
          <option value="__me">{t('deals.mine')}</option>
          {meta?.people
            .filter((p) => p.roles.includes('deal_manager') || p.roles.includes('owner'))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </Select>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant={moreActive ? 'secondary' : 'ghost'} size="sm" className="justify-self-start">
              <SlidersHorizontal />
              {t('deals.moreFilters')}
              {moreActive > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-bold text-accent-fg">{moreActive}</span>}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[min(360px,calc(100vw-24px))] p-4">
            <p className="mb-3 text-[10.5px] font-bold uppercase tracking-[0.12em] text-subtle">{t('deals.moreFilters')}</p>
            <div className="grid gap-3.5">
              <Field label={t('deals.city')}>{(id) => <Input id={id} defaultValue={params.get('town') ?? ''} onBlur={(e) => setParam('town', e.target.value.trim() || null)} onKeyDown={(e) => e.key === 'Enter' && setParam('town', (e.target as HTMLInputElement).value.trim() || null)} placeholder={t('form.ph.town')} />}</Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('deals.registeredFrom')}>{(id) => <Input id={id} type="date" value={params.get('createdFrom') ?? ''} max={params.get('createdTo') ?? undefined} onChange={(e) => setParam('createdFrom', e.target.value || null)} />}</Field>
                <Field label={t('deals.registeredTo')}>{(id) => <Input id={id} type="date" value={params.get('createdTo') ?? ''} min={params.get('createdFrom') ?? undefined} onChange={(e) => setParam('createdTo', e.target.value || null)} />}</Field>
              </div>
              <Field label={t('deals.region')}>
                {(id) => (
                  <Select id={id} value={params.get('regionId') ?? ''} onChange={(e) => setParam('regionId', e.target.value || null)}>
                    <option value="">{t('deals.anyRegion')}</option>
                    {meta?.regions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t('deals.route')}>
                  {(id) => (
                    <Select id={id} value={params.get('dealModel') ?? ''} onChange={(e) => setParam('dealModel', e.target.value || null)}>
                      <option value="">{t('deals.anyRoute')}</option>
                      {['share_purchase', 'asset_purchase', 'franchise', 'hosted'].map((m) => (
                        <option key={m} value={m}>
                          {t(`dealModel.${m}`)}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label={t('deals.brand')}>
                  {(id) => (
                    <Select id={id} value={params.get('brandId') ?? ''} onChange={(e) => setParam('brandId', e.target.value || null)}>
                      <option value="">{t('deals.anyBrand')}</option>
                      {meta?.brands.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </div>
            </div>
          </PopoverContent>
        </Popover>
        {(activeFilters > 0 || q) && (
          <Button variant="ghost" size="sm" onClick={clearAll}>
            <X />
            {t('deals.clearFilters')}
          </Button>
        )}
        <div className="col-span-2 flex items-center justify-end gap-1 sm:ml-auto">
          <Menu>
            <MenuTrigger asChild>
              <Button variant="ghost" size="sm">
                <Bookmark />
                {t('deals.savedViews')}
              </Button>
            </MenuTrigger>
            <MenuContent>
              <MenuLabel>{t('deals.savedViews')}</MenuLabel>
              {!saved.views.length && <p className="px-2.5 py-2 text-xs text-subtle">{t('deals.noSavedViews')}</p>}
              {saved.views.map((v) => (
                <MenuItem key={v.name} onSelect={() => (setQ(new URLSearchParams(v.query).get('q') ?? ''), setParams(new URLSearchParams(v.query)))}>
                  <Bookmark />
                  <span className="flex-1">{v.name}</span>
                  <span
                    role="button"
                    tabIndex={0}
                    className="text-subtle hover:text-danger"
                    onClick={(e) => {
                      e.stopPropagation();
                      saved.remove(v.name);
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && saved.remove(v.name)}
                    aria-label={t('common.remove')}
                  >
                    <X className="size-3.5" />
                  </span>
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuItem
                onSelect={async () => {
                  const name = await confirm({ title: t('deals.saveView'), reason: { label: t('deals.viewName'), minLength: 1 }, confirmLabel: t('common.save') });
                  if (typeof name === 'string' && name) saved.add({ name, query: params.toString() });
                }}
              >
                <Plus />
                {t('deals.saveView')}
              </MenuItem>
            </MenuContent>
          </Menu>
          <Menu>
            <MenuTrigger asChild>
              <Button variant="outline" size="sm" disabled={!deals.length}>
                <Download />
                {t('deals.export')}
              </Button>
            </MenuTrigger>
            <MenuContent>
              <MenuLabel>{t('deals.exportHint', { count: deals.length })}</MenuLabel>
              <MenuItem onSelect={() => window.location.assign(exportHref('xlsx'))}>
                <FileSpreadsheet />
                {t('deals.exportXlsx')}
              </MenuItem>
              <MenuItem onSelect={() => window.location.assign(exportHref('csv'))}>
                <FileText />
                {t('deals.exportCsv')}
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </div>

      {isLoading ? (
        <div className="flex gap-4 overflow-hidden">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="grid w-[272px] shrink-0 gap-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-28 rounded-[var(--radius)]" />
              <Skeleton className="h-28 rounded-[var(--radius)]" />
            </div>
          ))}
        </div>
      ) : !deals.length ? (
        <EmptyState
          icon={<Briefcase className="size-5" />}
          title={t('deals.emptyTitle')}
          body={t('deals.emptyBody')}
          action={
            activeFilters || q ? (
              <Button variant="secondary" onClick={clearAll}>
                <X />
                {t('deals.clearFilters')}
              </Button>
            ) : canCreate ? (
              <Button variant="primary" onClick={() => setNewOpen(true)}>
                <Plus />
                {t('deals.new')}
              </Button>
            ) : undefined
          }
        />
      ) : view === 'board' ? (
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActive(null)}>
          {/* Miko's statuses, grouped by the phases of his workflow */}
          <div className="scroll-thin -mx-4 flex gap-5 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            {STATUS_PHASES.map((phase) => (
              <section key={phase.id} className="flex shrink-0 flex-col" aria-label={t(`statusPhase.${phase.id}`)}>
                <div className="mb-3 flex items-center gap-2 border-b-2 pb-1.5" style={{ borderColor: `color-mix(in oklch, ${STATUS_HUE[phase.statuses[0]!]} 55%, transparent)` }}>
                  <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-subtle">{t(`statusPhase.${phase.id}`)}</span>
                </div>
                <div className="flex gap-3">
                  {phase.statuses.map((s) => (
                    <Column key={s} status={s} deals={byStatus[s] ?? []} dragging={active} allowed={!!active && rights.can(asStatusDeal(active), s)} canDrag={rights.any} />
                  ))}
                </div>
              </section>
            ))}
          </div>
          <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2,0.8,0.2,1)' }}>
            {active ? (
              <div className="w-[256px]">
                <DealCard deal={active} dragging />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      ) : (
        <div className="card overflow-hidden">
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="border-b border-line bg-surface-2/60">
                <tr className="[&>th:first-child]:pl-5 [&>th:last-child]:pr-5">
                  <SortHead k="name" className="min-w-[220px]">{t('deals.deal')}</SortHead>
                  <SortHead k="status">{t('deals.statusLabel')}</SortHead>
                  <SortHead k="businessType">{t('deals.type')}</SortHead>
                  <SortHead k="spaceAvailability">{t('deals.space')}</SortHead>
                  <SortHead k="ownerName">{t('deals.owner')}</SortHead>
                  <SortHead k="createdAt">{t('deals.registered')}</SortHead>
                  <SortHead k="nextActionDue" className="min-w-[180px]">{t('deals.nextAction')}</SortHead>
                  <th className="min-w-[112px] whitespace-nowrap px-3 py-3 text-left text-xs font-semibold text-subtle">{t('deals.health')}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((d) => {
                  const open = !CLOSED_STAGES.includes(d.stage);
                  return (
                    <tr key={d.id} className="group cursor-pointer border-b border-line transition-colors last:border-0 hover:bg-surface-2/60 [&>td:first-child]:pl-5 [&>td:last-child]:pr-5" onClick={() => navigate(`/hq/deals/${d.id}`)}>
                      <td className="min-w-[220px] max-w-[320px] px-3 py-[var(--row-y)]">
                        <Link to={`/hq/deals/${d.id}`} className="line-clamp-1 font-semibold group-hover:text-accent-text" onClick={(e) => e.stopPropagation()}>
                          {d.name}
                        </Link>
                        <div className="text-xs text-subtle">
                          <span className="tabular">{d.number}</span>
                          {(d.town || d.province) && ` · ${[d.town, d.province && `(${d.province})`].filter(Boolean).join(' ')}`}
                        </div>
                      </td>
                      <td className="px-3 py-[var(--row-y)]">
                        <StatusBadge status={d.status} />
                      </td>
                      <td className="max-w-[200px] truncate px-3 py-[var(--row-y)] text-muted">{d.businessType ? t(`businessType.${d.businessType}`) : '—'}</td>
                      <td className="whitespace-nowrap px-3 py-[var(--row-y)]">{d.spaceAvailability === 'dedicated' || d.spaceAvailability === 'entire' ? <SpaceChip deal={d} /> : <span className="text-muted">{d.spaceAvailability ? t(`spaceShort.${d.spaceAvailability}`) : '—'}</span>}</td>
                      <td className="px-3 py-[var(--row-y)]">
                        {d.ownerName ? (
                          <span className="flex items-center gap-2 whitespace-nowrap">
                            <Avatar name={d.ownerName} size={22} />
                            {d.ownerName}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-[var(--row-y)] text-muted tabular">
                        <span className="flex items-center gap-1.5">
                          <CalendarRange className="size-3.5 opacity-60" />
                          {date(d.createdAt)}
                        </span>
                      </td>
                      <td className="max-w-[260px] px-3 py-[var(--row-y)]">
                        {!open || !d.nextActionText ? (
                          <span className="text-muted">—</span>
                        ) : (
                          <Tooltip content={d.nextActionText}>
                            <span className="grid">
                              <span className="truncate text-muted">{d.nextActionText}</span>
                              <span className={cn('text-xs', isPast(d.nextActionDue) ? 'font-semibold text-danger' : 'text-subtle')}>{due(d.nextActionDue)}</span>
                            </span>
                          </Tooltip>
                        )}
                      </td>
                      <td className="px-3 py-[var(--row-y)]">
                        <HealthChips flags={d.health} compact />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {statusChange.dialog}
      <NewDealDialog open={newOpen} onOpenChange={setNewOpen} />
      <InviteDialog open={inviteOpen} onClose={() => setInviteOpen(false)} />
      <InvitesSheet open={invitesOpen} onClose={() => setInvitesOpen(false)} onNew={() => (setInvitesOpen(false), setInviteOpen(true))} />
    </div>
  );
}
