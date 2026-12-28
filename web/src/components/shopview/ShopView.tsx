import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Ear, Eye, FilePenLine, Info, Repeat, Store, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ApiError, del, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Button } from '../ui/button';

/**
 * Shop view (Miko, December 2026): the Owner opens any shop and uses it exactly as its staff do, with a clear note
 * on every shop screen saying what the staff do there and that the Owner is looking at it as Owner.
 */

/** The shop screens, longest path first, with the key of their explanation. */
const PAGE_HINTS: [string, string][] = [
  ['/centre/audiotest', 'audiotest'],
  ['/centre/vista', 'vista'],
  ['/centre/screening112', 'checkup'],
  ['/centre/agenda', 'agenda'],
  ['/centre/incassi', 'incassi'],
  ['/centre/patients', 'patients'],
  ['/centre/tele', 'tele'],
  ['/centre/reservations', 'reservations'],
  ['/centre/sales', 'sales'],
  ['/centre/deliveries', 'deliveries'],
  ['/centre/commissions', 'commissions'],
  ['/centre/requests', 'requests'],
  ['/centre/stock', 'stock'],
  ['/centre/listino', 'listino'],
  ['/centre', 'home'],
];

export function shopPageHint(pathname: string): string | null {
  return PAGE_HINTS.find(([p]) => pathname === p || pathname.startsWith(`${p}/`))?.[1] ?? null;
}

/** Open a shop (then go to `next`, the shop home by default) or close shop view (back to head office). */
export function useShopView() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  // Every list was loaded for the previous shop (or for head office only): start clean, keep the session.
  const refresh = async () => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
    await qc.invalidateQueries({ queryKey: ['session'] });
  };
  const open = async (locationId: string, next = '/centre') => {
    setBusy(true);
    try {
      await post('/api/shop-view', { locationId });
      await refresh();
      navigate(next.startsWith('/centre') ? next : '/centre');
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const close = async () => {
    setBusy(true);
    try {
      await del('/api/shop-view');
      await refresh();
      navigate('/hq');
    } finally {
      setBusy(false);
    }
  };
  return { open, close, busy };
}

/** On every shop screen while the Owner is in shop view: which shop, what the staff do here, and the way back. */
export function ShopViewBanner() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { data: s } = useSession();
  const { close, busy } = useShopView();
  const shop = s?.shopView;
  if (!shop || !pathname.startsWith('/centre')) return null;
  const hint = shopPageHint(pathname);
  return (
    <section aria-label={t('shopView.title')} className="mb-6 overflow-hidden rounded-[var(--radius)] border border-accent/40 bg-accent-soft/60 print:hidden">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-fg">
          <Eye className="size-4" aria-hidden />
        </span>
        <div className="grid min-w-0 flex-1 leading-tight">
          <span className="text-[13.5px] font-semibold">
            {t('shopView.bannerTitle', { name: shop.name })}
          </span>
          <span className="text-[12.5px] text-muted">{t('shopView.bannerBody')}</span>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="secondary" size="sm" asChild>
            <Link to="/hq/shop-view">
              <Repeat />
              {t('shopView.change')}
            </Link>
          </Button>
          <Button variant="primary" size="sm" onClick={() => void close()} disabled={busy}>
            <ArrowLeft />
            {t('shopView.back')}
          </Button>
        </div>
      </div>
      {hint && (
        <p className="flex items-start gap-2 border-t border-accent/25 bg-surface/60 px-4 py-2.5 text-[13px] leading-snug">
          <Info className="mt-0.5 size-4 shrink-0 text-accent-text" aria-hidden />
          <span>
            <span className="font-semibold">{t('shopView.hereLabel')} </span>
            {t(`shopView.hint.${hint}`)}
          </span>
        </p>
      )}
    </section>
  );
}

/** Owner's home: one card to see the network as a shop sees it. */
export function ShopViewHomeCard() {
  const { t } = useTranslation();
  const { data: s } = useSession();
  if (!s?.owner) return null;
  const shop = s.shopView;
  const tasks = [
    { key: 'patients', icon: UsersRound, to: '/centre/patients' },
    { key: 'audiotest', icon: Ear, to: '/centre/audiotest' },
    { key: 'vista', icon: Eye, to: '/centre/vista' },
    { key: 'reservations', icon: FilePenLine, to: '/centre/reservations' },
  ];
  const target = (to: string) => (shop ? to : `/hq/shop-view?next=${encodeURIComponent(to)}`);
  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-center gap-2.5 border-b border-line px-[var(--pad-card)] py-3.5">
        <Store className="size-4 text-accent-text" />
        <h2 className="text-[15px] font-semibold">{t('shopView.title')}</h2>
        <span className="text-[13px] text-muted">{shop ? t('shopView.homeOpen', { name: shop.name }) : t('shopView.homeBody')}</span>
        <Button variant="secondary" size="sm" asChild className="ml-auto">
          <Link to={shop ? '/centre' : '/hq/shop-view'}>
            {shop ? t('shopView.continue') : t('shopView.choose')}
            <ArrowRight />
          </Link>
        </Button>
      </header>
      <ul className="grid grid-cols-2 gap-px bg-line lg:grid-cols-4">
        {tasks.map(({ key, icon: Icon, to }) => (
          <li key={key} className="bg-surface">
            <Link to={target(to)} className="flex h-full items-start gap-3 px-4 py-3.5 transition-colors hover:bg-surface-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-text">
                <Icon className="size-4" />
              </span>
              <span className="grid gap-0.5">
                <span className="text-[13.5px] font-semibold">{t(`shopView.task.${key}`)}</span>
                <span className="text-[12px] leading-snug text-muted">{t(`shopView.taskBody.${key}`)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
