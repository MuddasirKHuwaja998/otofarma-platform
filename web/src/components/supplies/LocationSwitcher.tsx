import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronsUpDown, Store } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { post, get } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '../ui/overlay';

export interface CentreContext {
  active: { id: string; code: string; name: string; town: string; status: string };
  locations: { id: string; code: string; name: string; town: string; status: string }[];
  role: string | null;
}

export function useCentreContext() {
  return useQuery({ queryKey: ['centre-context'], queryFn: () => get<CentreContext>('/api/centre/context'), staleTime: 60_000 });
}

/** The shop on every centre screen. A manager of several shops switches here (brief section 1). */
export function LocationSwitcher() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data } = useCentreContext();
  if (!data) return <div className="h-9 flex-1" />;
  const label = (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-text">
        <Store className="size-4" />
      </span>
      <span className="grid min-w-0 text-left leading-tight">
        <span className="truncate text-sm font-semibold">{data.active.name}</span>
        <span className="truncate text-[11px] text-muted">
          {data.active.code} · {data.active.town}
        </span>
      </span>
    </span>
  );
  if (data.locations.length < 2) return <div className="flex min-w-0 flex-1 items-center">{label}</div>;
  const switchTo = async (id: string) => {
    await post('/api/centre/active-location', { locationId: id });
    await qc.invalidateQueries();
  };
  return (
    <div className="flex min-w-0 flex-1 items-center">
      <Menu>
        <MenuTrigger asChild>
          <button className="flex min-w-0 max-w-sm items-center gap-2 rounded-xl px-2 py-1 transition-colors hover:bg-surface-2" aria-label={t('centre.switchShop')}>
            {label}
            <ChevronsUpDown className="size-4 shrink-0 text-subtle" />
          </button>
        </MenuTrigger>
        <MenuContent align="start" className="min-w-64">
          <MenuLabel>{t('centre.yourShops')}</MenuLabel>
          {data.locations.map((l) => (
            <MenuItem key={l.id} onSelect={() => l.id !== data.active.id && void switchTo(l.id)}>
              <Check className={cn('size-4', l.id === data.active.id ? 'opacity-100' : 'opacity-0')} />
              <span className="grid">
                <span className="font-medium">{l.name}</span>
                <span className="text-xs text-muted">{l.code} · {l.town}</span>
              </span>
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    </div>
  );
}
