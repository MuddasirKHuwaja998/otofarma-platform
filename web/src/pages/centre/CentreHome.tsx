import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, ClipboardCheck, LogOut, PackageCheck, Settings2, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { BrandLogo } from '@/components/layout/brand';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { post } from '@/lib/api';
import { useSession } from '@/lib/session';

/**
 * The centre panel. Location staff sign in here; centre operations (staff, hours, launch tasks,
 * stock requests, commercial reporting) arrive with milestone 3. Until then this page confirms
 * access and keeps centre users completely apart from HQ deal information.
 */
export function CentreHome() {
  const { t } = useTranslation();
  const { data: s } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const items = [
    { icon: <Users className="size-5" />, key: 'staff' },
    { icon: <CalendarClock className="size-5" />, key: 'hours' },
    { icon: <ClipboardCheck className="size-5" />, key: 'launch' },
    { icon: <PackageCheck className="size-5" />, key: 'stock' },
  ];
  return (
    <div className="min-h-dvh bg-bg">
      <header className="flex items-center justify-between border-b border-line bg-surface px-5 py-3">
        <BrandLogo />
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link to="/account"><Settings2 />{t('nav.account')}</Link>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await post('/api/auth/logout').catch(() => undefined);
              qc.clear();
              navigate('/signin');
            }}
          >
            <LogOut />
            {t('nav.signOut')}
          </Button>
        </div>
      </header>
      <main className="mx-auto grid max-w-3xl gap-6 px-5 py-12">
        <div className="grid gap-2">
          <Badge tone="accent" className="justify-self-start">{t('centre.badge')}</Badge>
          <h1 className="text-[28px] font-semibold tracking-[-0.02em]">{t('centre.welcome', { name: s?.user?.name.split(' ')[0] ?? '' })}</h1>
          <p className="text-muted">{t('centre.body')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((i) => (
            <div key={i.key} className="card flex items-start gap-3 p-4 opacity-80">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted">{i.icon}</span>
              <div>
                <p className="font-semibold">{t(`centre.items.${i.key}.title`)}</p>
                <p className="text-sm text-muted">{t(`centre.items.${i.key}.body`)}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs text-subtle">{t('centre.note')}</p>
      </main>
    </div>
  );
}
