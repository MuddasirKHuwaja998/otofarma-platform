import { DndContext, DragOverlay, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownUp, Bookmark, Briefcase, Columns3, Inbox, List, MapPin, Plus, Search, Send, X } from 'lucide-react';
import { m as motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { HealthChips, STAGE_HUE, StageBadge } from '@/components/deals/chips';
import { InviteDialog, InvitesSheet, useInvites } from '@/components/deals/Invites';
import { NewDealDialog } from '@/components/deals/NewDealDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Avatar, EmptyState, PageHeader, Skeleton, Tooltip } from '@/components/ui/misc';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, useConfirm } from '@/components/ui/overlay';
import { ApiError, get, newIdempotencyKey, post, qs } from '@/lib/api';
import { due, isPast } from '@/lib/format';
import { useMeta, useSession } from '@/lib/session';
import { cn } from '@/lib/utils';

const CLOSED = ['closed_lost', 'closed_won'];

export interface DealRow {
  id: string;
  number: string;
  name: string;
  stage: string;
  priorStage: string | null;
  businessType: string | null;
  dealModel: string | null;
  town: string;
  regionName: string | null;
  brandName: string | null;
  ownerId: string | null;
  ownerName: string | null;
  nextActionText: string | null;
  nextActionDue: string | null;
  lastActivityAt: string;
  lockVersion: number;
  siteCount: number;
  health: string[];
}

const BOARD = ['prospect', 'qualified', 'due_diligence', 'offer', 'final_agreement', 'signed', 'closed_won'];
const NEXT: Record<string, string> = { prospect: 'qualified', qualified: 'due_diligence', due_diligence: 'offer', offer: 'final_agreement', final_agreement: 'signed', signed: 'closed_won' };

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
    localStorage.setItem('oto-deal-views', JSON.stringify(v));
  };
  return { views, add: (v: SavedView) => save([...views.filter((x) => x.name !== v.name), v]), remove: (name: string) => save(views.filter((x) => x.name !== name)) };
}

function DealCard({ deal, dragging }: { deal: DealRow; dragging?: boolean }) {
  const { t } = useTranslation();
  const overdue = isPast(deal.nextActionDue);
  return (
    <div className={cn('card group grid gap-2.5 p-3.5 transition-shadow', dragging ? 'rotate-[1.5deg] shadow-lg ring-2 ring-accent/40' : 'hover:shadow-md hover:border-line-strong')}>
      <div className="flex items-start justify-between gap-2">
        <div className="grid min-w-0 gap-0.5">
          <Link to={`/hq/deals/${deal.id}`} className="truncate text-[13.5px] font-semibold leading-snug hover:text-accent-text" onPointerDown={(e) => e.stopPropagation()}>
            {deal.name}
          </Link>
          <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-subtle">
            <span className="shrink-0 whitespace-nowrap tabular">{deal.number}</span>
            {deal.town && (
              <>
                <span aria-hidden>·</span>
                <MapPin className="size-3 shrink-0" aria-hidden />
                <span className="min-w-0 truncate">{deal.town}</span>
              </>
            )}
          </span>
        </div>
        {deal.ownerName && <Avatar name={deal.ownerName} size={24} />}
      </div>
      {deal.nextActionText && (
        <div className={cn('rounded-lg px-2.5 py-1.5 text-xs leading-snug', overdue ? 'bg-danger-soft text-danger' : 'bg-surface-2 text-muted')}>
          <span className="font-semibold">{due(deal.nextActionDue)}</span> · {deal.nextActionText}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] text-subtle">
          {deal.dealModel && <span>{t(`dealModel.${deal.dealModel}`)}</span>}
          {deal.siteCount > 1 && <Badge tone="neutral">{t('deals.sitesCount', { count: deal.siteCount })}</Badge>}
        </div>
        <HealthChips flags={deal.health} compact />
      </div>
    </div>
  );
}

function DraggableCard({ deal }: { deal: DealRow }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: deal.id, data: deal, disabled: !NEXT[deal.stage] });
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} className={cn('touch-none outline-none', isDragging && 'opacity-30', NEXT[deal.stage] && 'cursor-grab active:cursor-grabbing')}>
      <DealCard deal={deal} />
    </div>
  );
}

function Column({ stage, deals, activeStage }: { stage: string; deals: DealRow[]; activeStage: string | null }) {
  const { t } = useTranslation();
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const isTarget = activeStage ? NEXT[activeStage] === stage : false;
  return (
    <div className="flex w-[280px] shrink-0 flex-col">
      <div className="mb-3 flex items-center gap-2 px-1">
        <span className="size-2.5 rounded-full" style={{ background: STAGE_HUE[stage] }} />
        <h3 className="text-[13px] font-semibold">{t(`stage.${stage}`)}</h3>
        <span className="rounded-full bg-surface-3 px-1.5 text-[11px] font-semibold text-muted tabular">{deals.length}</span>
      </div>
      <div
        ref={setNodeRef}
        className={cn(
          'scroll-thin flex min-h-[200px] flex-1 flex-col gap-2.5 overflow-y-auto rounded-2xl border border-transparent bg-surface-2/60 p-2 transition-colors',
          isTarget && 'border-dashed border-accent/50 bg-accent-soft/40',
          isOver && isTarget && 'border-accent bg-accent-soft',
          activeStage && !isTarget && activeStage !== stage && 'opacity-60',
        )}
      >
        {deals.map((d) => (
          <DraggableCard key={d.id} deal={d} />
        ))}
        {!deals.length && <p className="px-2 py-8 text-center text-xs text-subtle">{t('deals.emptyColumn')}</p>}
      </div>
    </div>
  );
}

export function DealsPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data: session } = useSession();
  const { data: meta } = useMeta();
  const saved = useSavedViews();
  const confirm = useConfirm();
  const view = (params.get('view') as 'board' | 'list') || (localStorage.getItem('oto-deals-view') as 'board' | 'list') || 'board';
  const [q, setQ] = useState(params.get('q') ?? '');
  const [newOpen, setNewOpen] = useState(params.get('new') === '1');
  const [inviteOpen, setInviteOpen] = useState(params.get('invito') === '1');
  const [invitesOpen, setInvitesOpen] = useState(params.get('inviti') === '1');
  const canCreate = !!session?.permissions?.includes('deal.create');
  const { data: invites } = useInvites('open', '', canCreate);
  const [active, setActive] = useState<DealRow | null>(null);
  const [sort, setSort] = useState<{ key: keyof DealRow; dir: 1 | -1 }>({ key: 'nextActionDue', dir: 1 });
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  useEffect(() => {
    const id = setTimeout(() => setParam('q', q || null), 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    next.delete('new');
    setParams(next, { replace: true });
  };

  const filters = {
    q: params.get('q') ?? undefined,
    stage: params.get('stage') ?? undefined,
    ownerId: params.get('mine') ? session?.user?.id : (params.get('ownerId') ?? undefined),
    regionId: params.get('regionId') ?? undefined,
    brandId: params.get('brandId') ?? undefined,
    dealModel: params.get('dealModel') ?? undefined,
    businessType: params.get('businessType') ?? undefined,
  };
  const { data, isLoading } = useQuery({ queryKey: ['deals', filters], queryFn: () => get<DealRow[]>(`/api/deals${qs(filters)}`), placeholderData: (p) => p });
  const deals = data ?? [];
  const byStage = useMemo(() => Object.fromEntries(BOARD.map((s) => [s, deals.filter((d) => d.stage === s)])), [deals]);
  const parked = deals.filter((d) => d.stage === 'on_hold' || d.stage === 'closed_lost');
  const activeFilters = Object.entries(filters).filter(([k, v]) => v && k !== 'q').length;

  const sorted = useMemo(() => {
    return [...deals].sort((a, b) => {
      const av = a[sort.key] ?? '';
      const bv = b[sort.key] ?? '';
      return (av < bv ? -1 : av > bv ? 1 : 0) * sort.dir;
    });
  }, [deals, sort]);

  const onDragStart = (e: DragStartEvent) => setActive((e.active.data.current as DealRow) ?? null);
  const onDragEnd = async (e: DragEndEvent) => {
    const deal = e.active.data.current as DealRow | undefined;
    setActive(null);
    const target = e.over?.id as string | undefined;
    if (!deal || !target || target === deal.stage) return;
    if (NEXT[deal.stage] !== target) {
      toast.error(t('deals.onlyNextStage'));
      return;
    }
    if (target === 'signed') {
      toast.info(t('deals.useSigning'));
      navigate(`/hq/deals/${deal.id}?tab=offers`);
      return;
    }
    try {
      await post(`/api/deals/${deal.id}/advance`, { lockVersion: deal.lockVersion, target }, newIdempotencyKey());
      toast.success(t('deals.movedTo', { name: deal.name, stage: t(`stage.${target}`) }));
    } catch (err) {
      const unmet = err instanceof ApiError ? err.details?.unmet : undefined;
      if (unmet?.length) {
        toast.error(t('deals.cannotMove'), {
          description: (
            <ul className="mt-1 list-disc pl-4">
              {unmet.map((u) => (
                <li key={u.code}>{t(`gate.${u.code}`, { defaultValue: u.message, count: u.count })}</li>
              ))}
            </ul>
          ),
          action: { label: t('deals.open'), onClick: () => navigate(`/hq/deals/${deal.id}`) },
          duration: 9000,
        });
      } else if (err instanceof ApiError) {
        toast.error(err.message);
      }
    } finally {
      void qc.invalidateQueries({ queryKey: ['deals'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
    }
  };

  const setView = (v: 'board' | 'list') => {
    localStorage.setItem('oto-deals-view', v);
    setParam('view', v);
  };

  const SortHead = ({ k, children, className }: { k: keyof DealRow; children: React.ReactNode; className?: string }) => (
    <th className={cn('px-4 py-3 text-left text-xs font-semibold text-subtle', className)}>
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

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('deals.searchPlaceholder')} className="pl-9" aria-label={t('deals.searchPlaceholder')} />
        </div>
        <Select value={params.get('stage') ?? ''} onChange={(e) => setParam('stage', e.target.value || null)} aria-label={t('deals.stage')} className="w-auto min-w-[150px]">
          <option value="">{t('deals.allStages')}</option>
          {[...BOARD, 'on_hold', 'closed_lost'].map((s) => (
            <option key={s} value={s}>
              {t(`stage.${s}`)}
            </option>
          ))}
        </Select>
        <Select value={params.get('mine') ? '__me' : (params.get('ownerId') ?? '')} onChange={(e) => (e.target.value === '__me' ? setParam('mine', '1') : (setParam('mine', null), setParam('ownerId', e.target.value || null)))} aria-label={t('deals.owner')} className="w-auto min-w-[150px]">
          <option value="">{t('deals.anyOwner')}</option>
          <option value="__me">{t('deals.mine')}</option>
          {meta?.people
            .filter((p) => p.roles.includes('deal_manager'))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </Select>
        <Select value={params.get('regionId') ?? ''} onChange={(e) => setParam('regionId', e.target.value || null)} aria-label={t('deals.region')} className="w-auto min-w-[140px]">
          <option value="">{t('deals.anyRegion')}</option>
          {meta?.regions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
        <Select value={params.get('dealModel') ?? ''} onChange={(e) => setParam('dealModel', e.target.value || null)} aria-label={t('deals.route')} className="w-auto min-w-[150px]">
          <option value="">{t('deals.anyRoute')}</option>
          {['share_purchase', 'asset_purchase', 'franchise', 'hosted'].map((m) => (
            <option key={m} value={m}>
              {t(`dealModel.${m}`)}
            </option>
          ))}
        </Select>
        <Select value={params.get('brandId') ?? ''} onChange={(e) => setParam('brandId', e.target.value || null)} aria-label={t('deals.brand')} className="w-auto min-w-[130px]">
          <option value="">{t('deals.anyBrand')}</option>
          {meta?.brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
        {activeFilters > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQ('');
              setParams(new URLSearchParams(view ? { view } : {}), { replace: true });
            }}
          >
            <X />
            {t('deals.clearFilters')}
          </Button>
        )}
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="sm" className="ml-auto">
              <Bookmark />
              {t('deals.savedViews')}
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuLabel>{t('deals.savedViews')}</MenuLabel>
            {!saved.views.length && <p className="px-2.5 py-2 text-xs text-subtle">{t('deals.noSavedViews')}</p>}
            {saved.views.map((v) => (
              <MenuItem key={v.name} onSelect={() => setParams(new URLSearchParams(v.query))}>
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
      </div>

      {isLoading ? (
        <div className="flex gap-4 overflow-hidden">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="grid w-[280px] shrink-0 gap-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-28 rounded-[var(--radius)]" />
              <Skeleton className="h-28 rounded-[var(--radius)]" />
            </div>
          ))}
        </div>
      ) : !deals.length ? (
        <EmptyState icon={<Briefcase className="size-5" />} title={t('deals.emptyTitle')} body={t('deals.emptyBody')} action={session?.permissions?.includes('deal.create') ? <Button variant="primary" onClick={() => setNewOpen(true)}><Plus />{t('deals.new')}</Button> : undefined} />
      ) : view === 'board' ? (
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActive(null)}>
          <div className="scroll-thin -mx-4 flex gap-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8" style={{ minHeight: 'calc(100vh - 300px)' }}>
            {BOARD.map((s) => (
              <Column key={s} stage={s} deals={byStage[s] ?? []} activeStage={active?.stage ?? null} />
            ))}
            {parked.length > 0 && (
              <div className="flex w-[280px] shrink-0 flex-col">
                <div className="mb-3 flex items-center gap-2 px-1">
                  <span className="size-2.5 rounded-full" style={{ background: STAGE_HUE.on_hold }} />
                  <h3 className="text-[13px] font-semibold">{t('deals.parked')}</h3>
                  <span className="rounded-full bg-surface-3 px-1.5 text-[11px] font-semibold text-muted tabular">{parked.length}</span>
                </div>
                <div className="flex flex-col gap-2.5 rounded-2xl bg-surface-2/40 p-2">
                  {parked.map((d) => (
                    <div key={d.id} className="opacity-80">
                      <div className="mb-1 px-1">
                        <StageBadge stage={d.stage} />
                      </div>
                      <DealCard deal={d} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2,0.8,0.2,1)' }}>{active ? <div className="w-[264px]"><DealCard deal={active} dragging /></div> : null}</DragOverlay>
        </DndContext>
      ) : (
        <div className="card overflow-hidden">
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="border-b border-line bg-surface-2/60">
                <tr>
                  <SortHead k="name">{t('deals.deal')}</SortHead>
                  <SortHead k="stage">{t('deals.stage')}</SortHead>
                  <SortHead k="ownerName">{t('deals.owner')}</SortHead>
                  <SortHead k="regionName">{t('deals.region')}</SortHead>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-subtle">{t('deals.nextAction')}</th>
                  <SortHead k="nextActionDue">{t('deals.due')}</SortHead>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-subtle">{t('deals.health')}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((d) => (
                  <tr key={d.id} className="group cursor-pointer border-b border-line last:border-0 transition-colors hover:bg-surface-2/60" onClick={() => navigate(`/hq/deals/${d.id}`)}>
                    <td className="px-4 py-[var(--row-y)]">
                      <Link to={`/hq/deals/${d.id}`} className="font-semibold group-hover:text-accent-text" onClick={(e) => e.stopPropagation()}>
                        {d.name}
                      </Link>
                      <div className="text-xs text-subtle">
                        <span className="tabular">{d.number}</span>
                        {d.town && ` · ${d.town}`}
                      </div>
                    </td>
                    <td className="px-4 py-[var(--row-y)]">
                      <StageBadge stage={d.stage} />
                    </td>
                    <td className="px-4 py-[var(--row-y)]">
                      {d.ownerName ? (
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <Avatar name={d.ownerName} size={22} />
                          {d.ownerName}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-[var(--row-y)] text-muted">{d.regionName ?? '—'}</td>
                    <td className="max-w-[260px] truncate px-4 py-[var(--row-y)] text-muted">
                      {CLOSED.includes(d.stage) || !d.nextActionText ? (
                        '—'
                      ) : (
                        <Tooltip content={d.nextActionText}>
                          <span>{d.nextActionText}</span>
                        </Tooltip>
                      )}
                    </td>
                    <td className={cn('px-4 py-[var(--row-y)] whitespace-nowrap', !CLOSED.includes(d.stage) && isPast(d.nextActionDue) && 'font-semibold text-danger')}>
                      {CLOSED.includes(d.stage) ? '—' : due(d.nextActionDue)}
                    </td>
                    <td className="px-4 py-[var(--row-y)]">
                      <HealthChips flags={d.health} compact />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <NewDealDialog open={newOpen} onOpenChange={setNewOpen} />
      <InviteDialog open={inviteOpen} onClose={() => setInviteOpen(false)} />
      <InvitesSheet open={invitesOpen} onClose={() => setInvitesOpen(false)} onNew={() => (setInvitesOpen(false), setInviteOpen(true))} />
    </div>
  );
}
