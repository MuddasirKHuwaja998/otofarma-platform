import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Check, ChevronRight, Circle, CircleSlash, Copy, MapPin, MoreHorizontal, PartyPopper, PauseCircle, Store, UserCog, XCircle } from 'lucide-react';
import { m as motion } from 'motion/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { HealthChips, StageBadge } from '@/components/deals/chips';
import { StatusBadge, StatusMenu, StatusTrack, useStatusChange, useStatusRights, type StatusDeal } from '@/components/deals/status';
import { ActivityTab } from '@/components/deals/tabs/ActivityTab';
import { DiligenceTab } from '@/components/deals/tabs/DiligenceTab';
import { DocumentsTab } from '@/components/deals/tabs/DocumentsTab';
import { OffersTab } from '@/components/deals/tabs/OffersTab';
import { OverviewTab } from '@/components/deals/tabs/OverviewTab';
import { PartiesTab } from '@/components/deals/tabs/PartiesTab';
import { SitesTab } from '@/components/deals/tabs/SitesTab';
import { AssignOwnerDialog, DuplicateReviewDialog } from '@/components/deals/StageDialogs';
import type { DealDetail } from '@/components/deals/types';
import { useDealMutation } from '@/components/deals/useDealMutation';
import { Button } from '@/components/ui/button';
import { Avatar, EmptyState, Skeleton, Tooltip } from '@/components/ui/misc';
import { Menu, MenuContent, MenuItem, MenuTrigger, TabPanel, Tabs } from '@/components/ui/overlay';
import { ApiError, get, newIdempotencyKey, post } from '@/lib/api';
import { date, due, isPast, relative } from '@/lib/format';
import { cn } from '@/lib/utils';

function Blockers({ data, onAdvance, advancing }: { data: DealDetail; onAdvance: () => void; advancing: boolean }) {
  const { t } = useTranslation();
  const { target, unmet } = data.gates;
  if (!target || ['on_hold', 'closed_lost', 'closed_won'].includes(data.deal.stage)) return null;
  const actionable = !['final_agreement', 'signed'].includes(data.deal.stage);
  const ready = unmet.length === 0;
  return (
    <section className={cn('card overflow-hidden', ready && 'accent-glow')}>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div>
          <p className="label-caps">{t('deal.formalStage')}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 font-semibold">
            <StageBadge stage={data.deal.stage} />
            <ArrowRight className="size-3.5 text-subtle" />
            <span className="text-[13px]">{t(`stage.${target}`)}</span>
          </p>
        </div>
        {ready ? <span className="grid size-8 place-items-center rounded-full bg-success-soft text-success"><Check className="size-4" strokeWidth={3} /></span> : <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-[color-mix(in_oklch,var(--warning)_75%,var(--fg))]">{t('deal.toDo', { count: unmet.length })}</span>}
      </div>
      <ul className="grid gap-0.5 p-2">
        {unmet.map((u, i) => (
          <motion.li key={u.code} initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.03 }} className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-[13px]">
            <CircleSlash className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            <span>{t(`gate.${u.code}`, { defaultValue: u.message, count: u.count })}</span>
          </motion.li>
        ))}
        {ready && <li className="px-2 py-1.5 text-[13px] text-muted">{t('deal.readyToAdvance')}</li>}
      </ul>
      {actionable && data.permissions.advance && (
        <div className="border-t border-line p-3">
          <Button variant={ready ? 'primary' : 'secondary'} className="w-full" disabled={!ready} loading={advancing} onClick={onAdvance}>
            {t('deal.moveTo', { stage: t(`stage.${target}`) })}
            <ArrowRight />
          </Button>
        </div>
      )}
    </section>
  );
}

export function DealPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  const [dialog, setDialog] = useState<null | 'duplicate' | 'owner'>(null);
  const { data, isLoading, error } = useQuery({ queryKey: ['deal', id], queryFn: () => get<DealDetail>(`/api/deals/${id}`) });
  const advance = useDealMutation(id, () => post(`/api/deals/${id}/advance`, { lockVersion: data!.deal.lockVersion }, newIdempotencyKey()), { success: t('deal.advanced') });
  const statusChange = useStatusChange();
  const rights = useStatusRights();

  if (error instanceof ApiError && error.status === 404) return <EmptyState icon={<AlertTriangle className="size-5" />} title={t('deal.notFound')} body={t('deal.notFoundBody')} action={<Button asChild><Link to="/hq/deals">{t('deal.backToDeals')}</Link></Button>} />;
  if (isLoading || !data) {
    return (
      <div className="grid gap-5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-9 w-96" />
        <Skeleton className="h-8 w-full" />
        <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
          <Skeleton className="h-96 rounded-[var(--radius)]" />
          <Skeleton className="h-64 rounded-[var(--radius)]" />
        </div>
      </div>
    );
  }

  const { deal, permissions: p } = data;
  const statusDeal: StatusDeal = { id: deal.id, name: deal.name, lockVersion: deal.lockVersion, ownerId: deal.ownerId, status: deal.status, stage: deal.stage, priorStatus: deal.priorStatus, dealModel: deal.dealModel, duplicateReview: deal.duplicateReview };
  const pickStatus = (s: string) => statusChange.request(statusDeal, s);
  const completed = deal.status === 'affiliation_completed' || deal.status === 'acquisition_completed';
  const setTab = (v: string) => {
    const next = new URLSearchParams(params);
    next.set('tab', v);
    setParams(next, { replace: true });
  };
  const openItems = data.diligence.filter((i) => !['accepted', 'waived'].includes(i.status)).length;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <nav className="flex items-center gap-1.5 text-[13px] text-muted" aria-label={t('common.breadcrumb')}>
        <Link to="/hq/deals" className="hover:text-fg">
          {t('nav.deals')}
        </Link>
        <ChevronRight className="size-3.5" />
        <span className="tabular text-fg">{deal.number}</span>
      </nav>

      <header className="flex flex-wrap items-start justify-between gap-4 animate-fade-in">
        <div className="grid min-w-0 gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em]">{deal.name}</h1>
            <StatusBadge status={deal.status} full className="text-[12.5px]" />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted">
            {(deal.town || deal.province) && (
              <span className="flex items-center gap-1.5">
                <MapPin className="size-3.5" />
                {deal.town}
                {deal.province ? ` (${deal.province})` : ''}
              </span>
            )}
            {deal.businessType && <span>{t(`businessType.${deal.businessType}`)}</span>}
            {deal.dealModel && <span>{t(`dealModel.${deal.dealModel}`)}</span>}
            {deal.regionName && <span>{deal.regionName}</span>}
            <span>{t('deal.updated', { when: relative(deal.updatedAt) })}</span>
            {data.shops?.map((s) => (
              <Link key={s.id} to={`/hq/locations/${s.id}`} className="inline-flex items-center gap-1.5 font-medium text-accent-text hover:underline">
                <Store className="size-3.5" />
                {t('deal.shopLink', { code: s.code, status: t(`location.status.${s.status}`) })}
              </Link>
            ))}
          </div>
          <HealthChips flags={data.health} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {rights.any && <StatusMenu deal={statusDeal} onPick={pickStatus} disabled={statusChange.busy} />}
          {deal.ownerName && (
            <Tooltip content={t('deal.ownerTip')}>
              <span className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-[13px] font-medium">
                <Avatar name={deal.ownerName} size={26} />
                {deal.ownerName}
              </span>
            </Tooltip>
          )}
          {(p.duplicateReview || p.assignOwner) && (
            <Menu>
              <MenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label={t('common.moreActions')}>
                  <MoreHorizontal />
                </Button>
              </MenuTrigger>
              <MenuContent>
                {p.duplicateReview && (
                  <MenuItem onSelect={() => setDialog('duplicate')}>
                    <Copy />
                    {t('deal.reviewDuplicate')}
                  </MenuItem>
                )}
                {p.assignOwner && (
                  <MenuItem onSelect={() => setDialog('owner')} disabled={deal.duplicateReview === 'pending'}>
                    <UserCog />
                    {t('deal.assignOwner')}
                  </MenuItem>
                )}
              </MenuContent>
            </Menu>
          )}
        </div>
      </header>

      <div className="card min-w-0 px-2 py-1.5">
        <StatusTrack deal={statusDeal} onPick={pickStatus} />
      </div>

      {deal.stage === 'on_hold' && (
        <Banner tone="neutral" icon={<PauseCircle />} title={t('deal.onHoldTitle', { date: date(deal.holdReviewOn) })} body={`${deal.holdReason ?? ''}${deal.holdReviewOwnerName ? ` · ${t('deal.reviewBy', { name: deal.holdReviewOwnerName })}` : ''}`} />
      )}
      {deal.stage === 'closed_lost' && <Banner tone="danger" icon={<XCircle />} title={t('deal.lostTitle', { date: date(deal.lostDecidedOn) })} body={deal.lostReason ?? ''} />}
      {completed && <Banner tone="success" icon={<PartyPopper />} title={t(`dealStatus.${deal.status}`)} body={t('deal.completedOn', { date: date(deal.closedAt) })} />}
      {deal.duplicateReview === 'pending' && data.duplicateOf && (
        <Banner
          tone="danger"
          icon={<Copy />}
          title={t('deal.duplicateTitle')}
          body={
            <>
              {t('deal.duplicateBody')}{' '}
              <Link to={`/hq/deals/${data.duplicateOf.id}`} className="font-semibold underline">
                {data.duplicateOf.number} {data.duplicateOf.name}
              </Link>
            </>
          }
          action={p.duplicateReview ? <Button size="sm" variant="danger" onClick={() => setDialog('duplicate')}>{t('deal.reviewDuplicate')}</Button> : undefined}
        />
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <Tabs
            value={tab}
            onValueChange={setTab}
            tabs={[
              { value: 'overview', label: t('deal.tab.overview') },
              { value: 'parties', label: t('deal.tab.parties'), count: data.parties.length },
              { value: 'sites', label: t('deal.tab.sites'), count: data.sites.length },
              { value: 'diligence', label: t('deal.tab.diligence'), count: data.diligence.length ? openItems : undefined, alert: openItems > 0 && ['due_diligence', 'signed'].includes(deal.stage) },
              { value: 'offers', label: t('deal.tab.offers'), count: data.offers.length || undefined },
              { value: 'documents', label: t('deal.tab.documents'), count: data.documents.length || undefined },
              { value: 'activity', label: t('deal.tab.activity') },
            ]}
          >
            <TabPanel value="overview">
              <OverviewTab data={data} />
            </TabPanel>
            <TabPanel value="parties">
              <PartiesTab data={data} />
            </TabPanel>
            <TabPanel value="sites">
              <SitesTab data={data} />
            </TabPanel>
            <TabPanel value="diligence">
              <DiligenceTab data={data} />
            </TabPanel>
            <TabPanel value="offers">
              <OffersTab data={data} />
            </TabPanel>
            <TabPanel value="documents">
              <DocumentsTab data={data} />
            </TabPanel>
            <TabPanel value="activity">
              <ActivityTab data={data} />
            </TabPanel>
          </Tabs>
        </div>
        <aside className="grid gap-4 lg:sticky lg:top-24">
          <Blockers data={data} onAdvance={() => advance.mutate()} advancing={advance.isPending} />
          <section className="card p-4">
            <p className="label-caps">{t('deal.nextAction')}</p>
            <p className="mt-1.5 text-sm font-medium">{deal.nextActionText ?? '—'}</p>
            <p className={cn('mt-1 text-xs', isPast(deal.nextActionDue) ? 'font-semibold text-danger' : 'text-muted')}>
              {due(deal.nextActionDue)} · {deal.nextActionOwnerName ?? deal.ownerName ?? '—'}
            </p>
            {p.edit && (
              <Button variant="link" size="sm" className="mt-2" onClick={() => setTab('overview')}>
                {t('deal.changeNextAction')}
              </Button>
            )}
          </section>
          {data.conditions.length > 0 && (
            <section className="card p-4">
              <p className="label-caps mb-2">{t('deal.conditions')}</p>
              <ul className="grid gap-2">
                {data.conditions.map((c) => (
                  <li key={c.id} className="flex items-start gap-2 text-[13px]">
                    {c.status === 'open' ? <Circle className="mt-0.5 size-3.5 shrink-0 text-warning" /> : <Check className="mt-0.5 size-3.5 shrink-0 text-success" />}
                    <span>
                      {c.description}
                      <span className="block text-xs text-muted">
                        {c.ownerName} · {date(c.dueOn)} {c.mandatory ? `· ${t('deal.mandatory')}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>

      <DuplicateReviewDialog open={dialog === 'duplicate'} onOpenChange={(o) => setDialog(o ? 'duplicate' : null)} data={data} />
      <AssignOwnerDialog open={dialog === 'owner'} onOpenChange={(o) => setDialog(o ? 'owner' : null)} data={data} />
      {statusChange.dialog}
    </div>
  );
}

function Banner({ tone, icon, title, body, action }: { tone: 'neutral' | 'danger' | 'success'; icon: React.ReactNode; title: string; body: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-3 rounded-[var(--radius)] border px-4 py-3 animate-fade-in [&_svg]:size-5', tone === 'danger' ? 'border-danger/25 bg-danger-soft' : tone === 'success' ? 'border-success/25 bg-success-soft' : 'border-line bg-surface-2')}>
      <span className={tone === 'danger' ? 'text-danger' : tone === 'success' ? 'text-success' : 'text-muted'}>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-[13px] text-muted">{body}</p>
      </div>
      {action}
    </div>
  );
}
