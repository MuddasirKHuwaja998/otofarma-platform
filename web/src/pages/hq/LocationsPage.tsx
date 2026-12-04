import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Boxes, ChevronDown, Inbox, MapPin, PackagePlus, Pencil, Phone, Search, Send, Store, UserPlus, Users } from 'lucide-react';
import { m as motion } from 'motion/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { InviteDialog, InvitesSheet, useInvites } from '@/components/deals/Invites';
import { LocationDialog, type LocationRecord } from '@/components/supplies/LocationForm';
import { NewRequestDialog } from '@/components/supplies/NewRequest';
import { LocationStatusBadge, type RequestRow } from '@/components/supplies/shared';
import { ShopStock } from '@/components/supplies/ShopStock';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Avatar, DefinitionList, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger, TabPanel, Tabs, useConfirm } from '@/components/ui/overlay';
import { ApiError, get, patch, qs } from '@/lib/api';
import { date, relative } from '@/lib/format';
import { useCan } from '@/lib/session';
import { cn } from '@/lib/utils';
import { RequestCard } from './RequestsPage';

interface LocationRow {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  town: string;
  province: string | null;
  addressLine: string | null;
  managerName: string | null;
  phone: string | null;
  regionName: string | null;
  openRequests: number;
  people: number;
}

const STATUSES = ['onboarding', 'active', 'suspended', 'closed'] as const;

export function LocationsPage() {
  const { id } = useParams();
  if (id) return <LocationDetail id={id} />;
  return <LocationList />;
}

function LocationList() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const [q, setQ] = useState('');
  const can = useCan();
  /** "New shop": 'auto' picks sending the form when the person may (Miko's way), otherwise typing it in by hand. */
  const [creating, setCreating] = useState<null | 'auto' | 'invite' | 'manual'>(params.get('new') === '1' ? 'auto' : null);
  const [invitesOpen, setInvitesOpen] = useState(params.get('inviti') === '1');
  const { data, isLoading } = useQuery({
    queryKey: ['locations', status, q],
    queryFn: () => get<{ items: LocationRow[]; counts: Record<string, number>; canManage: boolean }>(`/api/locations${qs({ status: status || undefined, q: q || undefined })}`),
  });
  const total = Object.values(data?.counts ?? {}).reduce((s, n) => s + n, 0);
  // Sending the form to a new shop also opens a deal for the offer, so it needs both rights.
  const canInvite = !!data?.canManage && can('deal.create');
  const { data: invites } = useInvites('open', '', canInvite, 'shop');
  const mode = creating === 'auto' ? (data ? (canInvite ? 'invite' : 'manual') : null) : creating;
  const newShop = () => setCreating(canInvite ? 'invite' : 'manual');

  return (
    <div className="grid gap-5">
      <PageHeader
        title={t('nav.locations')}
        subtitle={t('location.subtitle')}
        actions={
          data?.canManage && (
            <>
              {canInvite && (
                <Button variant="ghost" onClick={() => setInvitesOpen(true)}>
                  <Send />
                  {t('invites.shopListTitle')}
                  {!!invites?.counts.open && <span className="grid min-w-5 place-items-center rounded-full bg-accent-soft px-1.5 text-[11px] font-bold text-accent-text">{invites.counts.open}</span>}
                </Button>
              )}
              <Button variant="primary" onClick={newShop}>
                <Store />
                {t('location.new')}
              </Button>
            </>
          )
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2">
          {['', ...STATUSES].map((k) => {
            const n = k ? (data?.counts[k] ?? 0) : total;
            return (
              <button
                key={k || 'all'}
                onClick={() => setParams(k ? { status: k } : {}, { replace: true })}
                aria-pressed={status === k}
                className={cn('inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors', status === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}
              >
                {k ? t(`location.status.${k}`) : t('location.all')}
                <span className="rounded-full bg-surface-3 px-1.5 text-[11px] font-semibold tabular text-fg">{n}</span>
              </button>
            );
          })}
        </div>
        <div className="relative ml-auto w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('location.search')} className="pl-9" aria-label={t('location.search')} />
        </div>
      </div>
      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40 rounded-[var(--radius)]" />
          ))}
        </div>
      ) : !data?.items.length ? (
        <EmptyState
          icon={<Store className="size-5" />}
          title={total ? t('location.noneMatch') : t('location.empty')}
          body={total ? undefined : t('location.emptyBody')}
          action={
            !total && data?.canManage ? (
              <Button variant="primary" onClick={newShop}>
                <Store />
                {t('location.new')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.items.map((l, i) => (
            <motion.li key={l.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i * 0.03, 0.3) }}>
              <Link to={`/hq/locations/${l.id}`} className="card hover-lift card-pad grid h-full gap-3">
                <div className="flex items-start justify-between gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-text">
                    <Store className="size-5" />
                  </span>
                  <LocationStatusBadge status={l.status} />
                </div>
                <div className="grid gap-0.5">
                  <span className="text-[15px] font-semibold leading-snug">{l.name}</span>
                  <span className="text-xs text-muted">
                    {l.code} · {t(`businessType.${l.type}`)}
                  </span>
                </div>
                <span className="flex items-start gap-1.5 text-sm text-muted">
                  <MapPin className="mt-0.5 size-3.5 shrink-0" />
                  <span className="truncate">{[l.addressLine, [l.town, l.province && `(${l.province})`].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</span>
                </span>
                <div className="mt-auto flex flex-wrap gap-2 border-t border-line pt-3 text-xs text-muted">
                  <span className="inline-flex items-center gap-1">
                    <Inbox className="size-3.5" />
                    {t('location.openRequestsN', { count: l.openRequests })}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="size-3.5" />
                    {t('location.peopleN', { count: l.people })}
                  </span>
                  {l.managerName && <span className="truncate">· {l.managerName}</span>}
                </div>
              </Link>
            </motion.li>
          ))}
        </ul>
      )}
      <LocationDialog
        open={mode === 'manual'}
        onOpenChange={(o) => !o && setCreating(null)}
        onSaved={(l) => navigate(`/hq/locations/${l.id}`)}
        onInvite={canInvite ? () => setCreating('invite') : undefined}
      />
      {canInvite && (
        <>
          <InviteDialog open={mode === 'invite'} target="shop" onClose={() => setCreating(null)} onManual={() => setCreating('manual')} />
          <InvitesSheet open={invitesOpen} target="shop" onClose={() => setInvitesOpen(false)} onNew={() => (setInvitesOpen(false), setCreating('invite'))} />
        </>
      )}
    </div>
  );
}

interface LocationDetailData extends LocationRecord {
  regionName: string | null;
  deal: { id: string; number: string; name: string } | null;
  people: { assignmentId: string; userId: string; name: string; email: string; role: string; status: string; lastLoginAt: string | null; avatarUrl: string | null }[];
  openRequests: number;
  canManage: boolean;
  canRequest: boolean;
  createdAt: string;
  statusChangedAt: string | null;
}

function LocationDetail({ id }: { id: string }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const can = useCan();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  const [editOpen, setEditOpen] = useState(false);
  const [reqOpen, setReqOpen] = useState(false);
  const { data: loc, isLoading, error } = useQuery({ queryKey: ['location', id], queryFn: () => get<LocationDetailData>(`/api/locations/${id}`) });
  const requests = useQuery({
    queryKey: ['supply-requests', 'location', id],
    queryFn: () => get<{ items: RequestRow[] }>(`/api/supply-requests?status=all&locationId=${id}`).then((r) => r.items),
    enabled: tab === 'requests' && (can('request.queue') || can('fulfilment.manage')),
  });
  const setStatus = useMutation({
    mutationFn: ({ status, reason }: { status: string; reason?: string }) => patch(`/api/locations/${id}`, { status, statusReason: reason ?? null, lockVersion: loc!.lockVersion }),
    onSuccess: () => {
      toast.success(t('location.statusChanged'));
      void qc.invalidateQueries({ queryKey: ['location', id] });
      void qc.invalidateQueries({ queryKey: ['locations'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('errors.generic')),
  });

  if (isLoading) return <Skeleton className="h-96 rounded-[var(--radius)]" />;
  if (error || !loc) return <EmptyState title={t('location.notFound')} action={<Button asChild variant="secondary"><Link to="/hq/locations">{t('common.back')}</Link></Button>} />;

  const changeStatus = async (s: string) => {
    const needsReason = s === 'suspended' || s === 'closed';
    const r = await confirm({
      title: t('location.statusTitle', { status: t(`location.status.${s}`) }),
      body: t(`location.statusBody.${s}`),
      danger: needsReason,
      confirmLabel: t('location.statusConfirm'),
      reason: needsReason ? { label: t('location.statusReason') } : undefined,
    });
    if (r) setStatus.mutate({ status: s, reason: typeof r === 'string' ? r : undefined });
  };

  return (
    <div className="grid gap-5">
      <Link to="/hq/locations" className="inline-flex w-fit items-center gap-1.5 text-sm text-muted transition-colors hover:text-fg">
        <ArrowLeft className="size-4" />
        {t('nav.locations')}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent-text">
            <Store className="size-7" />
          </span>
          <div className="grid gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{loc.name}</h1>
              <LocationStatusBadge status={loc.status} />
            </div>
            <p className="text-sm text-muted">
              {loc.code} · {t(`businessType.${loc.type}`)} · {loc.town}
              {loc.regionName && ` · ${loc.regionName}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {loc.canManage && (
            <>
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="secondary">
                    {t('location.changeStatus')}
                    <ChevronDown />
                  </Button>
                </MenuTrigger>
                <MenuContent>
                  <MenuLabel>{t('location.status.label')}</MenuLabel>
                  {STATUSES.filter((s) => s !== loc.status).map((s) => (
                    <MenuItem key={s} danger={s === 'suspended' || s === 'closed'} onSelect={() => changeStatus(s)}>
                      {t(`location.status.${s}`)}
                    </MenuItem>
                  ))}
                </MenuContent>
              </Menu>
              <Button variant="secondary" onClick={() => setEditOpen(true)}>
                <Pencil />
                {t('common.edit')}
              </Button>
            </>
          )}
          {loc.canRequest && loc.status !== 'suspended' && loc.status !== 'closed' && (
            <Button variant="primary" onClick={() => setReqOpen(true)}>
              <PackagePlus />
              {t('supply.orderForShop')}
            </Button>
          )}
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => setParams({ tab: v }, { replace: true })}
        tabs={[
          { value: 'overview', label: t('location.tab.overview') },
          { value: 'stock', label: t('location.tab.stock') },
          ...(can('request.queue') || can('fulfilment.manage') ? [{ value: 'requests', label: t('location.tab.requests'), count: loc.openRequests }] : []),
          { value: 'people', label: t('location.tab.people'), count: loc.people.length },
        ]}
      >
        <TabPanel value="overview">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <section className="card card-pad">
              <DefinitionList
                items={[
                  { label: t('location.f.addressLine'), value: [loc.addressLine, [loc.postcode, loc.town, loc.province && `(${loc.province})`].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '—', full: true },
                  { label: t('location.f.managerName'), value: loc.managerName || '—' },
                  { label: t('location.f.phone'), value: loc.phone ? <a className="text-accent-text hover:underline" href={`tel:${loc.phone}`}>{loc.phone}</a> : '—' },
                  { label: t('location.f.email'), value: loc.email ? <a className="text-accent-text hover:underline" href={`mailto:${loc.email}`}>{loc.email}</a> : '—' },
                  { label: t('location.registered'), value: date(loc.createdAt) },
                  { label: t('location.statusSince'), value: loc.statusChangedAt ? relative(loc.statusChangedAt) : '—' },
                  ...(loc.deal ? [{ label: t('location.fromDeal'), value: <Link className="text-accent-text hover:underline" to={`/hq/deals/${loc.deal.id}`}>{loc.deal.number} {loc.deal.name}</Link> }] : []),
                  ...(loc.notes ? [{ label: t('location.f.notes'), value: <span className="whitespace-pre-wrap">{loc.notes}</span>, full: true }] : []),
                ]}
              />
            </section>
            <aside className="grid content-start gap-3">
              <button type="button" onClick={() => setParams({ tab: 'stock' }, { replace: true })} className="card hover-lift card-pad flex items-center gap-3 text-left">
                <span className="grid size-10 place-items-center rounded-xl bg-surface-2"><Boxes className="size-5 text-accent-text" /></span>
                <span className="grid">
                  <span className="font-semibold">{t('location.tab.stock')}</span>
                  <span className="text-xs text-muted">{t('location.stockHint')}</span>
                </span>
              </button>
              {(can('request.queue') || can('fulfilment.manage')) && (
                <button type="button" onClick={() => setParams({ tab: 'requests' }, { replace: true })} className="card hover-lift card-pad flex items-center gap-3 text-left">
                  <span className="grid size-10 place-items-center rounded-xl bg-surface-2"><Inbox className="size-5 text-accent-text" /></span>
                  <span className="grid">
                    <span className="font-semibold">{t('location.openRequestsN', { count: loc.openRequests })}</span>
                    <span className="text-xs text-muted">{t('location.requestsHint')}</span>
                  </span>
                </button>
              )}
              {loc.phone && (
                <a href={`tel:${loc.phone}`} className="card hover-lift card-pad flex items-center gap-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-surface-2"><Phone className="size-5 text-accent-text" /></span>
                  <span className="grid">
                    <span className="font-semibold">{loc.phone}</span>
                    <span className="text-xs text-muted">{t('location.callShop')}</span>
                  </span>
                </a>
              )}
            </aside>
          </div>
        </TabPanel>
        <TabPanel value="stock">
          <ShopStock source={`/api/locations/${id}/stock`} countUrl={(itemId) => `/api/locations/${id}/stock/${itemId}`} queryKey={['location-stock', id]} />
        </TabPanel>
        <TabPanel value="requests">
          {requests.isLoading ? (
            <Skeleton className="h-40 rounded-[var(--radius)]" />
          ) : !requests.data?.length ? (
            <EmptyState icon={<Inbox className="size-5" />} title={t('location.noRequests')} />
          ) : (
            <ul className="grid gap-2">
              {requests.data.map((r) => (
                <li key={r.id}>
                  <RequestCard r={r} to={`/hq/requests/${r.id}`} />
                </li>
              ))}
            </ul>
          )}
        </TabPanel>
        <TabPanel value="people">
          <div className="grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">{t('location.peopleBody')}</p>
              {can('users.manage') && (
                <Button variant="primary" asChild>
                  <Link to={`/hq/users?new=1&location=${id}`}>
                    <UserPlus />
                    {t('location.addPerson')}
                  </Link>
                </Button>
              )}
            </div>
            {!loc.people.length ? (
              <EmptyState icon={<Users className="size-5" />} title={t('location.noPeople')} body={t('location.noPeopleBody')} />
            ) : (
              <ul className="card divide-y divide-line">
                {loc.people.map((p) => (
                  <li key={p.assignmentId} className="flex items-center gap-3 px-4 py-3">
                    <Avatar name={p.name} src={p.avatarUrl} size={36} />
                    <span className="grid min-w-0 flex-1">
                      <span className="truncate font-medium">{p.name}</span>
                      <span className="truncate text-xs text-muted">{p.email} · {p.lastLoginAt ? t('users.lastSeen', { when: relative(p.lastLoginAt) }) : t('users.neverSignedIn')}</span>
                    </span>
                    <Badge tone={p.role === 'centre_manager' ? 'accent' : 'neutral'}>{t(`role.${p.role}`)}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </TabPanel>
      </Tabs>

      <LocationDialog open={editOpen} onOpenChange={setEditOpen} existing={loc} />
      <NewRequestDialog open={reqOpen} onOpenChange={setReqOpen} mode="hq" locationId={id} />
    </div>
  );
}
