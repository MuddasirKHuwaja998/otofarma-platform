import { BUY_STEPS, COMPLETED_STATUSES, WORKING_STATUSES } from '@oto/shared';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Briefcase, Handshake, CalendarClock, CheckCircle2, CircleDollarSign, ClipboardCheck, Copy, Ear, FilePenLine, FileSearch, Inbox, Landmark, PackageCheck, PauseCircle, Scale, Settings, ShieldCheck, ShoppingBag, SlidersHorizontal, Store, Tags, Truck, Users, Video } from 'lucide-react';
import { m as motion } from 'motion/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { STATUS_HUE } from '@/components/deals/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CountUp, EmptyState, Skeleton } from '@/components/ui/misc';
import { get } from '@/lib/api';
import { date, due, isPast, money, relative } from '@/lib/format';
import { useSession } from '@/lib/session';
import { cn, firstName } from '@/lib/utils';
import { ClinicalHomeCard, ContractsHomeCard } from './ClinicalPages';
import { ShopViewHomeCard } from '@/components/shopview/ShopView';

interface Home {
  myActions: { id: string; number: string; name: string; stage: string; status: string; nextActionText: string | null; nextActionDue: string | null }[];
  overdue: { id: string; number: string; name: string; stage: string; status: string; nextActionText: string | null; nextActionDue: string | null; ownerName: string | null }[];
  expiring: { id: string; number: string; name: string; versionNo: number; validUntil: string; status: string }[];
  awaiting: { id: string; dealId: string; number: string; name: string; versionId: string; versionNo: number; amountCents: number | null; createdAt: string }[];
  duplicates: { id: string; number: string; name: string; town: string }[];
  myReviews: { id: string; title: string; status: string; dueOn: string | null; dealId: string; dealName: string; number: string }[];
  counts: Record<string, number>;
  statusCounts: Record<string, number>;
  totals: { open: number; onHold: number; signed: number; won: number; working: number; newRegistrations: number; suspended: number; completed: number };
  isAdmin: boolean;
  supplies: { toDecide: number; toShip: number; issues: number } | null;
  shops: Record<string, number> | null;
  contracts: { toReview: number; docsRequired: number; inProgress: number; readyToShip: number; delayed: number } | null;
  commissions: { toApprove: number; toApproveCents: number; readyToPay: number; readyCents: number; awaitingCents: number } | null;
  care: { teleWaiting: number; teleScheduled: number; teleInProgress: number; screeningsMonth: number; referMonth: number } | null;
}

/** Miko's statuses from the first registration to the welcome, for the pipeline bar. */
const PIPE = [...WORKING_STATUSES, ...COMPLETED_STATUSES];

function Stat({ label, value, icon, tone, to, delay = 0 }: { label: string; value: number; icon: ReactNode; tone: string; to?: string; delay?: number }) {
  const body = (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.35 }} className="card hover-lift card-pad group relative overflow-hidden">
      <div className="pointer-events-none absolute -right-6 -top-6 size-24 rounded-full opacity-[0.12] blur-xl transition-opacity group-hover:opacity-25" style={{ background: tone }} />
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-medium leading-snug text-muted">{label}</span>
        <span className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in oklch, ${tone} 16%, transparent)`, color: tone }}>
          {icon}
        </span>
      </div>
      <div className="mt-3 text-[32px] font-semibold leading-none tracking-[-0.03em]">
        <CountUp value={value} />
      </div>
    </motion.div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

function Panel({ title, icon, count, children, action }: { title: string; icon: ReactNode; count?: number; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="card flex flex-col">
      <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
        <span className="text-accent-text [&_svg]:size-4">{icon}</span>
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {count !== undefined && <Badge tone={count ? 'accent' : 'neutral'}>{count}</Badge>}
        <div className="ml-auto">{action}</div>
      </header>
      <div className="flex-1 p-2">{children}</div>
    </section>
  );
}

function Row({ to, title, meta, right, alert }: { to: string; title: ReactNode; meta?: ReactNode; right?: ReactNode; alert?: boolean }) {
  return (
    <Link to={to} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
      <span className={cn('size-2 shrink-0 rounded-full', alert ? 'bg-danger' : 'bg-accent/60')} aria-hidden />
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-sm font-medium">{title}</span>
        {meta && <span className="truncate text-xs text-muted">{meta}</span>}
      </span>
      {right && <span className="shrink-0 text-xs text-muted">{right}</span>}
      <ArrowRight className="size-4 shrink-0 text-subtle opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
    </Link>
  );
}

export function HqHome() {
  const { t } = useTranslation();
  const { data: s } = useSession();
  const { data, isLoading } = useQuery({ queryKey: ['home'], queryFn: () => get<Home>('/api/home') });
  const can = (p: string) => !!s?.permissions?.includes(p);
  const hour = new Date().getHours();
  const greet = hour < 12 ? t('home.morning') : hour < 18 ? t('home.afternoon') : t('home.evening');
  const first = firstName(s?.user?.name);

  if (isLoading || !data) {
    return (
      <div className="grid gap-6">
        <Skeleton className="h-9 w-72" />
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[112px] rounded-[var(--radius)]" />
          ))}
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-64 rounded-[var(--radius)]" />
          <Skeleton className="h-64 rounded-[var(--radius)]" />
        </div>
      </div>
    );
  }

  const decisions = data.awaiting.length + data.duplicates.length + data.myReviews.length;
  const pipeTotal = PIPE.reduce((sum, k) => sum + (data.statusCounts[k] ?? 0), 0) || 1;

  if (!can('deal.view')) {
    return (
      <div className="grid gap-6">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.025em]">
            {greet}, {first}
          </h1>
          <p className="mt-1 text-sm text-muted">{data.commissions && !data.contracts && !data.care && !data.supplies ? t('home.financeSubtitle') : data.contracts && !data.care && !data.supplies ? t('home.contractsSubtitle') : data.care && !data.supplies ? t('home.clinicalSubtitle') : data.supplies ? t('home.suppliesSubtitle') : t('home.adminSubtitle')}</p>
        </div>
        {data.commissions && <CommissionsHomeCard c={data.commissions} />}
        {data.contracts && <ContractsHomeCard contracts={data.contracts} />}
        {data.care && <ClinicalHomeCard care={data.care} />}
        {(data.supplies || data.shops) && <SupplyStrip data={data} />}
        <div className="grid gap-4 sm:grid-cols-3">
          {can('reservation.review') && <QuickLink to="/hq/reservations" icon={<FilePenLine />} title={t('nav.contracts')} body={t('home.contractsBody')} />}
          {can('commission.manage') && <QuickLink to="/hq/commissions" icon={<CircleDollarSign />} title={t('nav.commissions')} body={t('home.commissionsBody')} />}
          {can('commission.manage') && <QuickLink to="/hq/commissions/payments" icon={<Landmark />} title={t('commission.hq.tabs.payments')} body={t('home.commissionPaymentsBody')} />}
          {can('commission.manage') && <QuickLink to="/hq/commissions/rules" icon={<Scale />} title={t('commission.hq.tabs.rules')} body={t('home.commissionRulesBody')} />}
          {(can('reservation.review') || can('commission.manage')) && <QuickLink to="/hq/sales" icon={<ShoppingBag />} title={t('nav.sales')} body={t('home.salesBody')} />}
          {can('reservation.review') && <QuickLink to="/hq/deliveries" icon={<PackageCheck />} title={t('nav.deliveries')} body={t('home.deliveriesBody')} />}
          {can('tele.manage') && <QuickLink to="/hq/tele" icon={<Video />} title={t('nav.teleDesk')} body={t('home.teleBody')} />}
          {can('clinical.view') && <QuickLink to="/hq/screenings" icon={<Ear />} title={t('nav.screenings')} body={t('home.screeningsBody')} />}
          {can('clinical.manage') && <QuickLink to="/hq/clinical" icon={<SlidersHorizontal />} title={t('nav.clinicalSettings')} body={t('home.clinicalSettingsBody')} />}
          {can('location.view') && <QuickLink to="/hq/locations" icon={<Store />} title={t('nav.locations')} body={t('home.shopsBody')} />}
          {(can('catalogue.manage') || can('fulfilment.manage')) && <QuickLink to="/hq/catalogues" icon={<Tags />} title={t('nav.catalogues')} body={t('home.catalogueBody')} />}
          {can('users.manage') && <QuickLink to="/hq/users" icon={<Users />} title={t('nav.users')} body={t('home.usersBody')} />}
          {can('settings.manage') && <QuickLink to="/hq/settings" icon={<Settings />} title={t('nav.settings')} body={t('home.settingsBody')} />}
          {can('audit.view') && <QuickLink to="/hq/audit" icon={<FileSearch />} title={t('nav.audit')} body={t('home.auditBody')} />}
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4 animate-fade-in">
        <div>
          <h1 className="text-[28px] font-semibold tracking-[-0.025em]">
            {greet}, {first}
          </h1>
          <p className="mt-1 text-sm text-muted">{decisions ? t('home.decisionsWaiting', { count: decisions }) : t('home.allClear')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {can('deal.create') && (
            <Button variant="primary" asChild>
              <Link to="/hq/buying?add=1">
                <Handshake />
                {t('buy.add')}
              </Link>
            </Button>
          )}
        </div>
      </div>

      <BuyingHomeCard />
      <ShopViewHomeCard />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat label={t('home.working')} value={data.totals.working} icon={<Briefcase className="size-4" />} tone="var(--accent)" to="/hq/deals" />
        <Stat label={t('home.waitingForYou')} value={data.awaiting.length} icon={<ShieldCheck className="size-4" />} tone="oklch(0.66 0.15 70)" to="/hq/approvals" delay={0.05} />
        <Stat label={t('home.newRegistrations')} value={data.totals.newRegistrations} icon={<Inbox className="size-4" />} tone={STATUS_HUE.new!} to="/hq/deals?status=new" delay={0.1} />
        <Stat label={t('home.suspended')} value={data.totals.suspended} icon={<PauseCircle className="size-4" />} tone={STATUS_HUE.suspended!} to="/hq/deals?status=suspended" delay={0.15} />
      </div>

      {(data.supplies || data.shops) && <SupplyStrip data={data} />}
      {data.contracts && <ContractsHomeCard contracts={data.contracts} />}
      {data.commissions && <CommissionsHomeCard c={data.commissions} />}
      {data.care && <ClinicalHomeCard care={data.care} />}

      <section className="card card-pad">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">{t('home.pipeline')}</h2>
          <Link to="/hq/deals" className="text-sm font-medium text-accent-text hover:underline">
            {t('home.openBoard')}
          </Link>
        </div>
        <div className="flex h-3 overflow-hidden rounded-full bg-surface-3">
          {PIPE.map((k, i) =>
            data.statusCounts[k] ? (
              <motion.div key={k} initial={{ width: 0 }} animate={{ width: `${((data.statusCounts[k] ?? 0) / pipeTotal) * 100}%` }} transition={{ delay: 0.1 + i * 0.05, duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }} style={{ background: STATUS_HUE[k] }} title={`${t(`dealStatusShort.${k}`)}: ${data.statusCounts[k]}`} />
            ) : null,
          )}
        </div>
        <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-3 lg:grid-cols-5">
          {PIPE.map((k) => (
            <Link key={k} to={`/hq/deals?status=${k}`} className="rounded-xl px-2 py-1.5 transition-colors hover:bg-surface-2">
              <span className="flex items-center gap-2 text-xs text-muted">
                <span className="size-2 shrink-0 rounded-full" style={{ background: STATUS_HUE[k] }} />
                <span className="truncate">{t(`dealStatusShort.${k}`)}</span>
              </span>
              <span className="mt-0.5 block text-lg font-semibold tabular">{data.statusCounts[k] ?? 0}</span>
            </Link>
          ))}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={t('home.needsDecision')} icon={<ClipboardCheck />} count={decisions}>
          {!decisions && <EmptyState className="m-2 border-0 py-8" icon={<CheckCircle2 className="size-5" />} title={t('home.nothingToDecide')} />}
          {data.awaiting.map((a) => (
            <Row key={a.id} to={`/hq/approvals?version=${a.versionId}`} title={`${a.name} · v${a.versionNo}`} meta={`${a.number} · ${t('home.approvalRequested')} ${relative(a.createdAt)}`} right={<span className="font-semibold text-fg tabular">{money(a.amountCents)}</span>} />
          ))}
          {data.duplicates.map((d) => (
            <Row key={d.id} to={`/hq/deals/${d.id}`} title={d.name} meta={`${d.number} · ${d.town}`} right={<Badge tone="danger"><Copy className="size-3" />{t('health.duplicate')}</Badge>} />
          ))}
          {data.myReviews.map((r) => (
            <Row key={r.id} to={`/hq/deals/${r.dealId}?tab=diligence`} title={r.title} meta={`${r.number} ${r.dealName}`} right={r.dueOn ? date(r.dueOn) : undefined} alert={isPast(r.dueOn)} />
          ))}
        </Panel>

        <Panel title={t('home.myActions')} icon={<CalendarClock />} count={data.myActions.length} action={<Link to="/hq/deals?mine=1" className="text-xs font-medium text-accent-text hover:underline">{t('common.viewAll')}</Link>}>
          {!data.myActions.length && <EmptyState className="m-2 border-0 py-8" title={t('home.noActions')} />}
          {data.myActions.map((d) => (
            <Row key={d.id} to={`/hq/deals/${d.id}`} title={d.nextActionText ?? '—'} meta={`${d.name} · ${t(`dealStatusShort.${d.status}`)}`} right={<span className={cn(isPast(d.nextActionDue) && 'font-semibold text-danger')}>{due(d.nextActionDue)}</span>} alert={isPast(d.nextActionDue)} />
          ))}
        </Panel>

        <Panel title={t('home.overdue')} icon={<CalendarClock />} count={data.overdue.length}>
          {!data.overdue.length && <EmptyState className="m-2 border-0 py-8" icon={<CheckCircle2 className="size-5" />} title={t('home.noOverdue')} />}
          {data.overdue.map((d) => (
            <Row key={d.id} to={`/hq/deals/${d.id}`} title={d.name} meta={`${d.nextActionText ?? ''} · ${d.ownerName ?? ''}`} right={<span className="font-semibold text-danger">{relative(d.nextActionDue)}</span>} alert />
          ))}
        </Panel>

        <Panel title={t('home.expiring')} icon={<CalendarClock />} count={data.expiring.length}>
          {!data.expiring.length && <EmptyState className="m-2 border-0 py-8" title={t('home.noExpiring')} />}
          {data.expiring.map((o) => (
            <Row key={o.id + o.versionNo} to={`/hq/deals/${o.id}?tab=offers`} title={`${o.name} · v${o.versionNo}`} meta={`${o.number} · ${t(`offer.status.${o.status}`)}`} right={t('home.expiresOn', { date: date(o.validUntil) })} alert />
          ))}
        </Panel>
      </div>
    </div>
  );
}

function QuickLink({ to, icon, title, body }: { to: string; icon: ReactNode; title: string; body: string }) {
  return (
    <Link to={to} className="card hover-lift card-pad grid gap-3">
      <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent-text [&_svg]:size-5">{icon}</span>
      <span className="font-semibold">{title}</span>
      <span className="text-sm text-muted">{body}</span>
    </Link>
  );
}

/** Shops and their materials requests at a glance: each figure opens the records behind it. */
function SupplyStrip({ data }: { data: Home }) {
  const { t } = useTranslation();
  const shops = data.shops ?? {};
  const live = shops.active ?? 0;
  const onboarding = shops.onboarding ?? 0;
  const tiles = [
    data.supplies && { to: '/hq/requests?tab=todo', icon: <Inbox className="size-4" />, value: data.supplies.toDecide, label: t('home.supplyToDecide'), tone: 'oklch(0.66 0.15 70)' },
    data.supplies && { to: '/hq/requests?tab=todo', icon: <Truck className="size-4" />, value: data.supplies.toShip, label: t('home.supplyToShip'), tone: 'var(--accent)' },
    data.supplies && { to: '/hq/requests?tab=issues', icon: <AlertTriangle className="size-4" />, value: data.supplies.issues, label: t('home.supplyIssues'), tone: 'oklch(0.6 0.2 25)' },
    data.shops && { to: '/hq/locations', icon: <Store className="size-4" />, value: live, label: t('home.shopsLive', { count: onboarding }), tone: 'oklch(0.62 0.14 152)' },
  ].filter(Boolean) as { to: string; icon: ReactNode; value: number; label: string; tone: string }[];
  return (
    <section className="card card-pad">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">{t('home.suppliesTitle')}</h2>
        <Link to="/hq/requests" className="text-sm font-medium text-accent-text hover:underline">{t('home.openQueue')}</Link>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {tiles.map((x, i) => (
          <Link key={i} to={x.to} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in oklch, ${x.tone} 16%, transparent)`, color: x.tone }}>{x.icon}</span>
            <span className="grid min-w-0">
              <span className="text-xl font-semibold leading-tight tabular">{x.value}</span>
              <span className="truncate text-xs text-muted">{x.label}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** Head office's finance office: what waits for approval and payment (module 06). */
function CommissionsHomeCard({ c }: { c: NonNullable<Home['commissions']> }) {
  const { t } = useTranslation();
  const cell = (to: string, label: string, value: string, sub: string, accent?: boolean) => (
    <Link to={to} className="grid gap-1 bg-surface px-[var(--pad-card)] py-4 transition-colors hover:bg-surface-2">
      <span className="text-[12.5px] text-muted">{label}</span>
      <span className={cn('text-[24px] font-semibold leading-none tracking-tight tabular-nums', accent && 'text-accent-text')}>{value}</span>
      <span className="text-xs text-subtle">{sub}</span>
    </Link>
  );
  return (
    <section className="card">
      <header className="flex items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
        <CircleDollarSign className="size-4 text-accent-text" />
        <h2 className="text-[15px] font-semibold">{t('nav.commissions')}</h2>
      </header>
      <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-3">
        {cell('/hq/commissions?status=accrued', t('commission.hq.homeToApprove'), String(c.toApprove), money(c.toApproveCents), c.toApprove > 0)}
        {cell('/hq/commissions/payments', t('commission.hq.homeReady'), money(c.readyCents), t('commission.hq.homeReadySub', { count: c.readyToPay }))}
        {cell('/hq/commissions/payments', t('commission.hq.homeAwaiting'), money(c.awaitingCents), t('commission.hq.homeAwaitingSub'))}
      </div>
    </section>
  );
}

/** The acquisitions at a glance: how many shops at each step, what needs attention, and the way in. */
function BuyingHomeCard() {
  const { t } = useTranslation();
  const { data } = useQuery({ queryKey: ['buying', 'home'], queryFn: () => get<{ counts: { active: number; attention: number; doneThisYear: number; byStep: Record<string, number> } }>('/api/buying?view=attention') });
  const hue: Record<string, string> = { registration: STATUS_HUE.new!, evaluation: STATUS_HUE.contacted!, mandate: STATUS_HUE.mandate_sent!, financial: STATUS_HUE.financial_review!, agreement: STATUS_HUE.agreement_approved!, welcome: STATUS_HUE.acquisition_completed! };
  const c = data?.counts;
  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
        <Handshake className="size-4 text-accent-text" />
        <h2 className="text-[15px] font-semibold">{t('buy.title')}</h2>
        {c && <span className="text-[13px] text-muted">{t('buy.homeSummary', { count: c.active })}</span>}
        {!!c?.attention && (
          <Link to="/hq/buying?view=attention" className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2.5 py-0.5 text-[12px] font-semibold text-warning">
            <AlertTriangle className="size-3.5" />
            {t('buy.homeAttention', { count: c.attention })}
          </Link>
        )}
        <Button variant="secondary" size="sm" asChild className="ml-auto">
          <Link to="/hq/buying">
            {t('buy.open')}
            <ArrowRight />
          </Link>
        </Button>
      </header>
      <ol className="grid grid-cols-3 gap-px bg-line lg:grid-cols-6">
        {BUY_STEPS.map((s, i) => (
          <li key={s} className="bg-surface">
            <Link to={`/hq/buying?step=${s}${s === 'welcome' ? '&view=done' : ''}`} className="relative grid gap-0.5 px-4 py-3.5 transition-colors hover:bg-surface-2">
              <span className="absolute inset-x-0 top-0 h-0.5" style={{ background: hue[s] }} />
              <span className="text-[11.5px] font-semibold uppercase tracking-wide text-subtle">
                {s === 'welcome' ? '✓' : i + 1} · {t(`buy.step.${s}`)}
              </span>
              <span className="text-[24px] font-semibold leading-none tabular-nums">{c ? (s === 'welcome' ? c.doneThisYear : (c.byStep[s] ?? 0)) : '—'}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
