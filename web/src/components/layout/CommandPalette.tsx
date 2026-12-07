import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Briefcase, ClipboardCheck, FileClock, Home, Inbox, MapPin, Moon, PackagePlus, Plus, Send, Settings, Store, Sun, Tags, UserRound, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { get } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';
import { Kbd, Spinner } from '../ui/misc';

interface SearchResult {
  type: string;
  id: string;
  title: string;
  subtitle: string;
  stage?: string;
  dealStatus?: string;
  role?: string;
  link: string;
}

const TYPE_ICON: Record<string, typeof Briefcase> = { deal: Briefcase, party: UserRound, site: MapPin, user: Users, location: Store, supply: Inbox };

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: s } = useSession();
  const { update, resolvedMode } = useTheme();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebounced(q.trim()), 180);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => {
    if (!open) setQ('');
  }, [open]);
  const { data, isFetching } = useQuery({
    queryKey: ['search', debounced],
    queryFn: ({ signal }) => get<{ results: SearchResult[] }>(`/api/search?q=${encodeURIComponent(debounced)}`, signal),
    enabled: open && debounced.length >= 2,
    placeholderData: (prev) => prev,
  });
  const can = (p: string) => !!s?.permissions?.includes(p);
  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };
  const groupCls = '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.08em] [&_[cmdk-group-heading]]:text-subtle';
  const item = 'flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm aria-selected:bg-accent-soft aria-selected:text-accent-text [&_svg]:size-4 [&_svg]:text-subtle aria-selected:[&_svg]:text-accent-text';
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[oklch(0.15_0.02_262/0.4)] backdrop-blur-[3px] data-[state=open]:animate-fade-in" />
        <DialogPrimitive.Content className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-2xl border border-line bg-surface shadow-lg data-[state=open]:animate-pop">
          <DialogPrimitive.Title className="sr-only">{t('search.title')}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">{t('search.placeholder')}</DialogPrimitive.Description>
          <Command shouldFilter={false} label={t('search.title')}>
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Command.Input value={q} onValueChange={setQ} placeholder={t('search.placeholder')} className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-subtle" autoFocus />
              {isFetching ? <Spinner className="text-subtle" /> : <Kbd>Esc</Kbd>}
            </div>
            <Command.List className="scroll-thin max-h-[420px] overflow-y-auto p-2">
              {debounced.length >= 2 && !isFetching && !data?.results.length && <Command.Empty className="px-4 py-10 text-center text-sm text-muted">{t('search.noResults')}</Command.Empty>}
              {debounced.length >= 2 && !!data?.results.length && (
                <Command.Group heading={t('search.results')} className={groupCls}>
                  {data.results.map((r) => {
                    const Icon = TYPE_ICON[r.type] ?? Briefcase;
                    return (
                      <Command.Item key={`${r.type}-${r.id}`} value={`${r.type}-${r.id}`} onSelect={() => go(r.link)} className={item}>
                        <Icon />
                        <span className="grid min-w-0">
                          <span className="truncate font-medium">{r.title}</span>
                          <span className="truncate text-xs text-muted">{[r.role ? t(`partyRole.${r.role}`) : null, r.type === 'supply' ? t(`supply.status.${r.subtitle}`) : r.subtitle, r.dealStatus ? t(`dealStatusShort.${r.dealStatus}`) : r.stage ? t(`stage.${r.stage}`) : null].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="ml-auto text-[11px] text-subtle">{t(`search.type.${r.type}`)}</span>
                      </Command.Item>
                    );
                  })}
                </Command.Group>
              )}
              {debounced.length < 2 && (
                <Command.Group heading={t('search.jump')} className={groupCls}>
                  <Command.Item value="home" onSelect={() => go('/hq')} className={item}>
                    <Home /> {t('nav.home')}
                  </Command.Item>
                  {can('deal.view') && (
                    <Command.Item value="deals" onSelect={() => go('/hq/deals')} className={item}>
                      <Briefcase /> {t('nav.deals')}
                    </Command.Item>
                  )}
                  {can('deal.create') && (
                    <Command.Item value="new-deal" onSelect={() => go('/hq/deals?new=1')} className={item}>
                      <Plus /> {t('deals.new')}
                    </Command.Item>
                  )}
                  {can('deal.create') && (
                    <Command.Item value="send-form" onSelect={() => go('/hq/deals?invito=1')} className={item}>
                      <Send /> {t('invites.new')}
                    </Command.Item>
                  )}
                  {can('approvals.view') && (
                    <Command.Item value="approvals" onSelect={() => go('/hq/approvals')} className={item}>
                      <ClipboardCheck /> {t('nav.approvals')}
                    </Command.Item>
                  )}
                  {can('location.view') && (
                    <Command.Item value="locations" onSelect={() => go('/hq/locations')} className={item}>
                      <Store /> {t('nav.locations')}
                    </Command.Item>
                  )}
                  {can('location.manage') && (
                    <Command.Item value="new-shop" onSelect={() => go('/hq/locations?new=1')} className={item}>
                      <Store /> {t('location.new')}
                    </Command.Item>
                  )}
                  {(can('request.queue') || can('fulfilment.manage')) && (
                    <Command.Item value="requests" onSelect={() => go('/hq/requests')} className={item}>
                      <Inbox /> {t('nav.requests')}
                    </Command.Item>
                  )}
                  {can('request.queue') && (
                    <Command.Item value="new-request" onSelect={() => go('/hq/requests?new=1')} className={item}>
                      <PackagePlus /> {t('supply.newForShop')}
                    </Command.Item>
                  )}
                  {(can('catalogue.manage') || can('fulfilment.manage')) && (
                    <Command.Item value="catalogue" onSelect={() => go('/hq/catalogues')} className={item}>
                      <Tags /> {t('nav.catalogues')}
                    </Command.Item>
                  )}
                  {can('users.manage') && (
                    <Command.Item value="users" onSelect={() => go('/hq/users')} className={item}>
                      <Users /> {t('nav.users')}
                    </Command.Item>
                  )}
                  {can('settings.manage') && (
                    <Command.Item value="settings" onSelect={() => go('/hq/settings')} className={item}>
                      <Settings /> {t('nav.settings')}
                    </Command.Item>
                  )}
                  {can('audit.view') && (
                    <Command.Item value="audit" onSelect={() => go('/hq/audit')} className={item}>
                      <FileClock /> {t('nav.audit')}
                    </Command.Item>
                  )}
                  <Command.Item
                    value="theme"
                    onSelect={() => {
                      update({ theme: resolvedMode === 'dark' ? 'light' : 'dark' });
                      onOpenChange(false);
                    }}
                    className={item}
                  >
                    {resolvedMode === 'dark' ? <Sun /> : <Moon />} {t('appearance.switchTheme')}
                  </Command.Item>
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
