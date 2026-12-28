import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MessageCircleQuestion,
  CalendarDays,
  Euro,
  ArrowLeft,
  Bell,
  Boxes,
  Briefcase,
  CheckCheck,
  ChevronsLeft,
  CircleDollarSign,
  ClipboardCheck,
  Ear,
  Eye,
  FileClock,
  FilePenLine,
  Handshake,
  Home,
  Inbox,
  LayoutGrid,
  LogOut,
  Menu as MenuIcon,
  Monitor,
  Moon,
  PackageCheck,
  Search,
  Settings,
  ShoppingBag,
  SlidersHorizontal,
  Stethoscope,
  Store,
  Sun,
  Tags,
  UserRound,
  Users,
  UsersRound,
  Video,
  Mic,
} from 'lucide-react';
import { AnimatePresence, m as motion } from 'motion/react';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { get, post } from '@/lib/api';
import { relative } from '@/lib/format';
import { message } from '@/lib/messages';
import { greetName } from '@oto/shared';
import { introReady } from '@/lib/intro';
import { canListen } from '@/components/assistant/speech';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Avatar, Kbd, Skeleton, Tooltip } from '../ui/misc';
import { Dialog, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Popover, PopoverContent, PopoverTrigger } from '../ui/overlay';
import { BrandLogo, BrandMark } from './brand';
import { CommandPalette } from './CommandPalette';
import { LocationSwitcher } from '../supplies/LocationSwitcher';
import { ShopViewBanner, useShopView } from '../shopview/ShopView';
import { ErrorBoundary } from '../ErrorBoundary';
import { Assistant } from '../assistant/Assistant';

interface NavItem {
  to: string;
  label: string;
  icon: typeof Home;
  /** Shown when the person holds any of these permissions. */
  permission?: string | string[];
  soon?: string;
  badge?: number;
  badgeTone?: 'danger' | 'accent';
  end?: boolean;
  /** Runs instead of plain navigation (for example: leave the shop view, then go to head office). */
  onSelect?: () => void;
}

interface HomeSummary {
  overdue: unknown[];
  awaiting: unknown[];
  supplies: { toDecide: number; toShip: number; issues: number } | null;
  care?: { teleWaiting: number } | null;
  contracts?: { toReview: number; delayed?: number } | null;
  commissions?: { toApprove: number; readyToPay: number } | null;
}

interface NavSection {
  label: string;
  items: NavItem[];
  /** Shown as a highlighted block (Telemedicina in the shop menu). */
  highlight?: boolean;
}

function useNavItems(): { main: NavItem[]; sections: NavSection[]; admin: NavItem[] } {
  const { t } = useTranslation();
  const { data: s } = useSession();
  const { pathname } = useLocation();
  const { close } = useShopView();
  const can = (p?: string | string[]) => !p || (Array.isArray(p) ? p : [p]).some((x) => !!s?.permissions?.includes(x));
  const { data: home } = useQuery({ queryKey: ['home'], queryFn: () => get<HomeSummary>('/api/home'), refetchInterval: 60_000, enabled: !!s?.panels?.hq });

  // The shop's own menu, exactly as its staff see it (also for the Owner in shop view). Telemedicina first and
  // highlighted (Miko, December 2026), then contracts and sales, then materials.
  const shop = ([
    { to: '/centre', label: t('centre.nav.home'), icon: Home, end: true },
    { to: '/centre/agenda', label: t('centre.nav.agenda'), icon: CalendarDays, permission: 'patient.manage' },
    { to: '/centre/patients', label: t('centre.nav.patients'), icon: UsersRound, permission: 'patient.manage' },
  ] satisfies NavItem[] as NavItem[]).filter((i) => can(i.permission));
  const telemedicine: NavSection = {
    label: t('centre.nav.telemedicine'),
    highlight: true,
    items: ([
      { to: '/centre/audiotest', label: t('centre.nav.audiotest'), icon: Ear, permission: 'screening.run' },
      { to: '/centre/vista', label: t('centre.nav.vision'), icon: Eye, permission: 'screening.run' },
      { to: '/centre/screening112', label: t('centre.nav.checkup'), icon: LayoutGrid, permission: 'screening.run' },
      { to: '/centre/tele', label: t('centre.nav.tele'), icon: Video, permission: 'tele.request' },
      { to: '/centre/incassi', label: t('centre.nav.charges'), icon: Euro, permission: 'screening.run' },
    ] satisfies NavItem[] as NavItem[]).filter((i) => can(i.permission)),
  };
  const selling: NavSection = {
    label: t('centre.nav.selling'),
    items: ([
      { to: '/centre/reservations', label: t('centre.nav.reservations'), icon: FilePenLine, permission: 'reservation.manage' },
      { to: '/centre/sales', label: t('centre.nav.sales'), icon: ShoppingBag, permission: 'reservation.manage' },
      { to: '/centre/deliveries', label: t('centre.nav.deliveries'), icon: PackageCheck, permission: 'reservation.manage' },
      { to: '/centre/commissions', label: t('centre.nav.commissions'), icon: CircleDollarSign, permission: 'commission.view' },
    ] satisfies NavItem[] as NavItem[]).filter((i) => can(i.permission)),
  };
  const materials: NavSection = {
    label: t('centre.nav.materials'),
    items: [
      { to: '/centre/requests', label: t('centre.nav.requests'), icon: Inbox },
      { to: '/centre/stock', label: t('centre.nav.stock'), icon: Boxes },
      { to: '/centre/listino', label: t('centre.nav.sellingList'), icon: Tags },
    ],
  };
  const inShop = !!s?.panels?.centre && (pathname.startsWith('/centre') || !s?.panels?.hq);
  if (inShop) {
    // Head-office people see the way back on top: for the Owner it also closes the shop view.
    const back: NavItem[] = s?.panels?.hq ? [{ to: '/hq', label: t('nav.headOffice'), icon: ArrowLeft, end: true, onSelect: s.shopView ? () => void close() : undefined }] : [];
    return { main: [...back, ...shop], sections: [telemedicine, selling, materials].filter((x) => x.items.length), admin: [] };
  }
  if (!s?.panels?.hq) return { main: [{ to: '/account', label: t('nav.account'), icon: UserRound, end: true }], sections: [], admin: [] };

  const main = ([
    { to: '/hq', label: t('nav.home'), icon: Home, end: true },
    // The simple view first: Miko runs the acquisitions from here; the full board stays one line below.
    { to: '/hq/buying', label: t('nav.buying'), icon: Handshake, permission: 'deal.view' },
    { to: '/hq/deals', label: t('nav.deals'), icon: Briefcase, permission: 'deal.view', badge: home?.overdue.length, badgeTone: 'danger' },
    { to: '/hq/approvals', label: t('nav.approvals'), icon: ClipboardCheck, permission: 'approvals.view', badge: home?.awaiting.length, badgeTone: 'accent' },
    { to: '/hq/locations', label: t('nav.locations'), icon: Store, permission: 'location.view' },
    {
      to: '/hq/requests',
      label: t('nav.requests'),
      icon: Inbox,
      permission: ['request.queue', 'fulfilment.manage'],
      badge: home?.supplies ? home.supplies.toDecide + home.supplies.toShip + home.supplies.issues : undefined,
      badgeTone: home?.supplies?.issues ? 'danger' : 'accent',
    },
    { to: '/hq/catalogues', label: t('nav.catalogues'), icon: LayoutGrid, permission: ['catalogue.manage', 'fulfilment.manage'] },
  ] satisfies NavItem[] as NavItem[]).filter((i) => can(i.permission));
  const sections: NavSection[] = [];
  const clinical = ([
    { to: '/hq/tele', label: t('nav.teleDesk'), icon: Video, permission: 'tele.manage', badge: home?.care?.teleWaiting, badgeTone: 'accent' },
    { to: '/hq/screenings', label: t('nav.screenings'), icon: Ear, permission: 'clinical.view' },
    { to: '/hq/vision', label: t('nav.vision'), icon: Eye, permission: 'clinical.view' },
    { to: '/hq/screening112', label: t('nav.checkup'), icon: LayoutGrid, permission: 'clinical.view' },
    { to: '/hq/clinical', label: t('nav.clinicalSettings'), icon: SlidersHorizontal, permission: 'clinical.manage' },
  ] satisfies NavItem[] as NavItem[]).filter((i) => can(i.permission));
  if (clinical.length) sections.push({ label: t('nav.clinicalArea'), items: clinical });
  const contracts = ([
    { to: '/hq/reservations', label: t('nav.contracts'), icon: FilePenLine, permission: 'reservation.review', badge: home?.contracts?.toReview, badgeTone: 'accent' },
    { to: '/hq/sales', label: t('nav.sales'), icon: ShoppingBag, permission: ['reservation.review', 'commission.manage'] },
    { to: '/hq/deliveries', label: t('nav.deliveries'), icon: PackageCheck, permission: 'reservation.review', badge: home?.contracts?.delayed, badgeTone: 'danger' },
  ] satisfies NavItem[] as NavItem[]).filter((i) => can(i.permission));
  if (contracts.length) sections.push({ label: t('nav.contractsArea'), items: contracts });
  // Head office's finance office: module 06.
  const finance = ([
    { to: '/hq/commissions', label: t('nav.commissions'), icon: CircleDollarSign, permission: 'commission.manage', badge: home?.commissions?.toApprove, badgeTone: 'accent' },
    { to: '/hq/telemedicina', label: t('nav.telemedMoney'), icon: Euro, permission: 'commission.manage' },
  ] satisfies NavItem[] as NavItem[]).filter((i) => can(i.permission));
  if (finance.length) sections.push({ label: t('nav.financeArea'), items: finance });
  // The shop side in one line: the Owner opens any shop; someone who also works in a shop goes to theirs.
  if (s.owner)
    sections.push({
      label: t('nav.shopViewArea'),
      items: [s.shopView ? { to: '/centre', label: s.shopView.name, icon: Store } : { to: '/hq/shop-view', label: t('nav.openShop'), icon: Store }],
    });
  else if (s.panels.centre) sections.push({ label: t('nav.yourShop'), items: [{ to: '/centre', label: t('nav.yourShopOpen'), icon: Store }] });
  const admin = ([
    { to: '/hq/users', label: t('nav.users'), icon: Users, permission: 'users.manage' },
    { to: '/hq/settings', label: t('nav.settings'), icon: Settings, permission: 'settings.manage' },
    { to: '/hq/audit', label: t('nav.audit'), icon: FileClock, permission: 'audit.view' },
    { to: '/hq/assistant', label: t('nav.assistant'), icon: MessageCircleQuestion, permission: 'settings.manage' },
  ] satisfies NavItem[] as NavItem[]).filter((i) => can(i.permission));
  return { main, sections, admin };
}

function NavList({ items, collapsed, onNavigate }: { items: NavItem[]; collapsed: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation();
  return (
    <ul className="grid gap-0.5">
      {items.map((item) => {
        const Icon = item.icon;
        const content = (
          <NavLink
            to={item.soon ? '#' : item.to}
            end={item.end}
            onClick={(e) => {
              if (item.soon) e.preventDefault();
              else if (item.onSelect) {
                e.preventDefault();
                onNavigate?.();
                item.onSelect();
              } else onNavigate?.();
            }}
            aria-disabled={item.soon ? true : undefined}
            className={({ isActive }) =>
              cn(
                'group relative flex h-9 items-center gap-3 rounded-[10px] px-2.5 text-[13.5px] font-medium transition-colors',
                isActive && !item.soon ? 'bg-accent-soft text-accent-text' : 'text-muted hover:bg-surface-2 hover:text-fg',
                item.soon && 'cursor-not-allowed opacity-55 hover:bg-transparent hover:text-muted',
                collapsed && 'justify-center px-0',
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && !item.soon && <motion.span layoutId="nav-active" className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-accent" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                <Icon className="size-[18px] shrink-0" aria-hidden />
                {!collapsed && <span className="truncate">{item.label}</span>}
                {!collapsed && item.soon && <span className="ml-auto rounded-md bg-surface-3 px-1.5 py-px text-[10px] font-semibold text-subtle">{item.soon}</span>}
                {!item.soon && !!item.badge && (
                  <span
                    className={cn(
                      'grid min-w-5 place-items-center rounded-full px-1.5 text-[10.5px] font-bold leading-5 tabular',
                      collapsed ? 'absolute right-0.5 top-0.5 min-w-4 px-1 leading-4' : 'ml-auto',
                      item.badgeTone === 'danger' ? 'bg-danger text-white' : 'bg-accent text-accent-fg',
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </>
            )}
          </NavLink>
        );
        return (
          <li key={item.to}>
            {collapsed || item.soon ? (
              <Tooltip side="right" content={item.soon ? `${item.label} · ${t('nav.soon', { m: item.soon })}` : item.label}>
                {content}
              </Tooltip>
            ) : (
              content
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Sidebar({ collapsed, onToggle, onNavigate, mobile }: { collapsed: boolean; onToggle?: () => void; onNavigate?: () => void; mobile?: boolean }) {
  const { t } = useTranslation();
  const { main, sections, admin } = useNavItems();
  const { data: s } = useSession();
  const { pathname } = useLocation();
  const homeLink = s?.panels?.centre && (pathname.startsWith('/centre') || !s?.panels?.hq) ? '/centre' : s?.panels?.hq ? '/hq' : '/account';
  return (
    <aside className={cn('flex h-full flex-col border-r border-line bg-surface transition-[width] duration-200', collapsed ? 'w-[68px]' : 'w-[248px]', mobile && 'w-[272px]')}>
      <div className={cn('flex h-16 items-center px-4', collapsed && 'justify-center px-0')}>
        <Link to={homeLink} onClick={onNavigate} aria-label="Otofarma — Home">
          {collapsed ? <BrandMark size={30} /> : <BrandLogo />}
        </Link>
      </div>
      <nav className="scroll-thin flex-1 overflow-y-auto px-3 pb-4" aria-label={t('nav.main')}>
        <NavList items={main} collapsed={collapsed} onNavigate={onNavigate} />
        {sections.map((sec) =>
          sec.highlight ? (
            <div key={sec.label} className={cn('mt-5 rounded-xl border border-accent/35 bg-accent-soft/45', collapsed ? 'p-1' : 'p-1.5')}>
              {!collapsed && (
                <div className="mb-1 flex items-center gap-1.5 px-2 pt-1 text-[11px] font-bold uppercase tracking-[0.12em] text-accent-text">
                  <Stethoscope className="size-3.5" aria-hidden />
                  {sec.label}
                </div>
              )}
              <NavList items={sec.items} collapsed={collapsed} onNavigate={onNavigate} />
            </div>
          ) : (
            <div key={sec.label}>
              {!collapsed && <div className="label-caps mb-1.5 mt-6 px-2.5">{sec.label}</div>}
              {collapsed && <div className="mx-3 my-4 h-px bg-line" />}
              <NavList items={sec.items} collapsed={collapsed} onNavigate={onNavigate} />
            </div>
          ),
        )}
        {admin.length > 0 && (
          <>
            {!collapsed && <div className="label-caps mb-1.5 mt-6 px-2.5">{t('nav.administration')}</div>}
            {collapsed && <div className="mx-3 my-4 h-px bg-line" />}
            <NavList items={admin} collapsed={collapsed} onNavigate={onNavigate} />
          </>
        )}
      </nav>
      {onToggle && (
        <div className={cn('border-t border-line p-3', collapsed && 'flex justify-center')}>
          <Button variant="ghost" size={collapsed ? 'icon-sm' : 'sm'} onClick={onToggle} className={cn(!collapsed && 'w-full justify-start')} aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}>
            <ChevronsLeft className={cn('transition-transform', collapsed && 'rotate-180')} />
            {!collapsed && t('nav.collapse')}
          </Button>
        </div>
      )}
    </aside>
  );
}

interface NotificationItem {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
  kind: string;
  params: Record<string, string | number> | null;
}

/** Kinds whose stored body is an English sentence already covered by the translated title. */
const BODY_IN_TITLE = new Set(['duplicate', 'hold_review', 'approval_requested']);

function Notifications() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({ queryKey: ['notifications'], queryFn: () => get<{ items: NotificationItem[]; unread: number }>('/api/notifications'), refetchInterval: 45_000 });
  const markAll = async () => {
    await post('/api/notifications/read', {});
    void qc.invalidateQueries({ queryKey: ['notifications'] });
  };
  const openItem = async (n: NotificationItem) => {
    if (!n.readAt) await post('/api/notifications/read', { ids: [n.id] });
    void qc.invalidateQueries({ queryKey: ['notifications'] });
    setOpen(false);
    if (n.link) navigate(n.link);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('notifications.title')} className="relative">
          <Bell />
          {!!data?.unread && <span className="absolute right-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold leading-4 text-white tabular">{data.unread > 9 ? '9+' : data.unread}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[380px] p-0">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <p className="font-semibold">{t('notifications.title')}</p>
          <Button variant="ghost" size="sm" onClick={markAll} disabled={!data?.unread}>
            <CheckCheck />
            {t('notifications.markAll')}
          </Button>
        </div>
        <div className="scroll-thin max-h-[420px] overflow-y-auto p-1.5">
          {!data?.items.length && <p className="px-4 py-10 text-center text-sm text-muted">{t('notifications.empty')}</p>}
          {data?.items.map((n) => (
            <button key={n.id} onClick={() => openItem(n)} className="flex w-full gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-surface-2">
              <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-accent')} aria-hidden />
              <span className="grid min-w-0 gap-0.5">
                <span className={cn('text-sm', !n.readAt && 'font-semibold')}>{message('notif', n.kind, n.params, n.title)}</span>
                {n.body && !(n.params && BODY_IN_TITLE.has(n.kind)) && <span className="truncate text-xs text-muted">{n.body}</span>}
                <span className="text-[11px] text-subtle">{relative(n.createdAt)}</span>
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ThemeToggle() {
  const { t } = useTranslation();
  const { appearance, update } = useTheme();
  const order = ['light', 'dark', 'system'] as const;
  const next = order[(order.indexOf(appearance.theme) + 1) % order.length]!;
  const Icon = appearance.theme === 'light' ? Sun : appearance.theme === 'dark' ? Moon : Monitor;
  return (
    <Tooltip content={t(`appearance.theme.${appearance.theme}`)}>
      <Button variant="ghost" size="icon" onClick={() => update({ theme: next })} aria-label={t('appearance.switchTheme')}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={appearance.theme} initial={{ rotate: -90, opacity: 0, scale: 0.6 }} animate={{ rotate: 0, opacity: 1, scale: 1 }} exit={{ rotate: 90, opacity: 0, scale: 0.6 }} transition={{ duration: 0.18 }} className="grid">
            <Icon className="size-[18px]" />
          </motion.span>
        </AnimatePresence>
      </Button>
    </Tooltip>
  );
}

function UserMenu() {
  const { t } = useTranslation();
  const { data: s } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  if (!s?.user) return null;
  const signOut = async () => {
    await post('/api/auth/logout');
    qc.clear();
    navigate('/signin');
  };
  return (
    <Menu>
      <MenuTrigger asChild>
        <button className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-1 transition-colors hover:bg-surface-2 sm:pr-3" aria-label={t('nav.account')}>
          <Avatar name={s.user.name} size={30} />
          <span className="hidden text-left leading-tight sm:grid">
            <span className="text-[13px] font-semibold">{s.user.name}</span>
            <span className="text-[11px] text-subtle">{s.roles?.map((r) => t(`role.${r}`)).join(' · ')}</span>
          </span>
        </button>
      </MenuTrigger>
      <MenuContent className="w-60">
        <MenuLabel>{s.user.email}</MenuLabel>
        <MenuItem onSelect={() => navigate('/account')}>
          <UserRound />
          {t('nav.account')}
        </MenuItem>
        <MenuItem onSelect={() => navigate('/account?tab=appearance')}>
          <Sun />
          {t('appearance.title')}
        </MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={signOut}>
          <LogOut />
          {t('auth.signOut')}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** Shown for the moment a screen's code is loading. */
function PageFallback() {
  return (
    // data-page-loading: the opening screen waits for the real page before lifting (see /intro.js).
    <div className="grid gap-5" aria-busy="true" data-page-loading="">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28 rounded-[var(--radius)]" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-[var(--radius)]" />
    </div>
  );
}

/**
 * Phones: the four places people use most, always one tap away at the bottom of the screen, like an app; "Altro"
 * opens the full menu. In a shop: Dashboard, Agenda, Pazienti, Test (AUDIOTEST, VISTATEST, teleaudiology, prices).
 * At head office: Home and the first sections this person works in. Hidden on a page with its own bottom bar.
 */
/** Tab labels short enough for a fifth of a phone's width. */
const SHORT: Record<string, string> = {
  '/hq': 'nav.short.home',
  '/hq/buying': 'nav.short.buying',
  '/hq/reservations': 'nav.short.contracts',
  '/hq/tele': 'nav.short.tele',
  '/hq/locations': 'nav.short.shops',
  '/hq/requests': 'nav.short.requests',
  '/hq/commissions': 'nav.short.commissions',
  '/hq/deals': 'nav.short.deals',
  '/hq/users': 'nav.short.users',
};

function MobileTabBar({ onMore }: { onMore: () => void }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { main, sections, admin } = useNavItems();
  const [tests, setTests] = useState(false);
  const all = [...main, ...sections.flatMap((x) => x.items), ...admin].filter((i) => !i.onSelect && !i.soon);
  const byPath = (to: string) => all.find((i) => i.to === to);
  const telemedicine = sections.find((x) => x.highlight)?.items ?? [];
  const inShop = all.some((i) => i.to === '/centre');
  const picks: NavItem[] = inShop
    ? (['/centre', '/centre/agenda', '/centre/patients'].map(byPath).filter(Boolean) as NavItem[])
    : ([
        byPath('/hq'),
        ...['/hq/buying', '/hq/reservations', '/hq/tele', '/hq/locations', '/hq/requests', '/hq/commissions', '/hq/deals', '/hq/users'].map(byPath).filter(Boolean),
      ].filter(Boolean).slice(0, 4) as NavItem[]);
  if (!picks.length) return null;
  const active = (i: NavItem) => (i.end ? pathname === i.to : pathname === i.to || pathname.startsWith(`${i.to}/`));
  const testsActive = telemedicine.some(active);
  const Tab = ({ icon: Icon, label, on, badge, onClick }: { icon: typeof Home; label: string; on: boolean; badge?: number; onClick: () => void }) => (
    <button type="button" onClick={onClick} aria-current={on ? 'page' : undefined} className={cn('relative grid min-w-0 flex-1 place-items-center gap-0.5 pt-2 pb-1.5 text-[11px] font-medium transition-colors', on ? 'text-accent-text' : 'text-muted')}>
      <span className={cn('grid h-7 w-12 place-items-center rounded-full transition-colors', on && 'bg-accent-soft')}>
        <Icon className="size-[21px]" />
      </span>
      <span className="max-w-full truncate px-1">{label}</span>
      {!!badge && <span className="absolute right-[calc(50%-22px)] top-1 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white">{badge > 99 ? '99+' : badge}</span>}
    </button>
  );
  return (
    <>
      <nav aria-label={t('nav.mobileTabs')} className="oto-tabbar fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_20px_-12px_rgba(16,33,63,0.25)] print:hidden lg:hidden">
        {picks.map((i) => (
          <Tab key={i.to} icon={i.icon} label={SHORT[i.to] ? t(SHORT[i.to]!) : i.label} on={active(i)} badge={i.badge} onClick={() => navigate(i.to)} />
        ))}
        {inShop && telemedicine.length > 0 && <Tab icon={Stethoscope} label={t('nav.tests')} on={testsActive} onClick={() => setTests(true)} />}
        <Tab icon={MenuIcon} label={t('nav.more')} on={false} onClick={onMore} />
      </nav>
      <Dialog open={tests} onOpenChange={setTests} title={t('centre.nav.telemedicine')}>
        <div className="grid gap-2">
          {telemedicine.map((i) => (
            <button
              key={i.to}
              type="button"
              onClick={() => {
                setTests(false);
                navigate(i.to);
              }}
              className={cn('flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-left text-[15px] font-medium', active(i) ? 'border-accent bg-accent-soft text-accent-text' : 'border-line bg-surface')}
            >
              <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent-text">
                <i.icon className="size-5" />
              </span>
              {i.label}
            </button>
          ))}
        </div>
      </Dialog>
    </>
  );
}

export function AppShell({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('oto-nav') === 'collapsed');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { data: session } = useSession();
  // Shop screens show the shop in the header, for staff and for head office people looking at a shop alike.
  const isCentre = !!session?.panels?.centre && (location.pathname.startsWith('/centre') || !session?.panels?.hq);

  useEffect(() => {
    localStorage.setItem('oto-nav', collapsed ? 'collapsed' : 'open');
  }, [collapsed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && !isCentre) {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isCentre]);

  useEffect(() => setMobileOpen(false), [location.pathname]);

  // The shell is on screen: the opening screen can finish (it also waits for the page itself and its fonts).
  const signedIn = !!session?.user;
  const firstName = greetName(session?.user?.name);
  useEffect(() => {
    if (signedIn) introReady({ signedIn: true, name: firstName });
  }, [signedIn, firstName]);

  return (
    <div className="flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-lg">
        {t('nav.skip')}
      </a>
      <div className="hidden lg:block print:!hidden">
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      </div>
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div className="absolute inset-0 bg-[oklch(0.15_0.02_262/0.45)]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.div className="absolute inset-y-0 left-0" initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} transition={{ type: 'spring', stiffness: 380, damping: 38 }}>
              <Sidebar collapsed={false} mobile onNavigate={() => setMobileOpen(false)} />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-30 flex h-16 print:hidden items-center gap-2 border-b border-line px-3 sm:px-6">
          {/* Phones open the menu from the tab bar's "Altro"; tablets keep this button. */}
          <Button variant="ghost" size="icon" className="max-sm:hidden lg:hidden" onClick={() => setMobileOpen(true)} aria-label={t('nav.openMenu')}>
            <MenuIcon />
          </Button>
          {isCentre ? (
            <LocationSwitcher />
          ) : (
          <button
            onClick={() => setPaletteOpen(true)}
            className="group flex h-9 min-w-0 max-w-md flex-1 items-center gap-2.5 rounded-[10px] border border-line bg-surface-2/70 px-3 text-sm text-subtle transition-colors hover:border-line-strong hover:bg-surface-2"
          >
            <Search className="size-4" aria-hidden />
            <span className="flex-1 truncate text-left">{t('search.placeholder')}</span>
            <span className="hidden items-center gap-1 sm:flex">
              <Kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'}</Kbd>
              <Kbd>K</Kbd>
            </span>
          </button>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <div className="max-sm:hidden">
              <ThemeToggle />
            </div>
            {session?.owner && canListen() && (
              <Tooltip content={t('assistant.talk')}>
                <Button variant="ghost" size="icon" onClick={() => window.dispatchEvent(new Event('oto:talk'))} aria-label={t('assistant.talk')}>
                  <Mic />
                </Button>
              </Tooltip>
            )}
            <Notifications />
            <div className="mx-1 hidden h-6 w-px bg-line sm:block" />
            <UserMenu />
          </div>
        </header>
        <main id="main" className="scroll-thin flex-1 overflow-y-auto print:overflow-visible">
          <motion.div key={location.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }} className="oto-page mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            <ShopViewBanner />
            <ErrorBoundary resetKey={location.pathname}>
              <Suspense fallback={<PageFallback />}>{children ?? <Outlet />}</Suspense>
            </ErrorBoundary>
          </motion.div>
        </main>
      </div>
      <MobileTabBar onMore={() => setMobileOpen(true)} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <Assistant />
    </div>
  );
}
