import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, ExternalLink, KeyRound, Laptop, Moon, Share2, ShieldCheck, Sun, Volume2 } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { PhotoEditor } from '@/components/people/PhotoEditor';
import { DefinitionList, PageHeader, Section, Skeleton } from '@/components/ui/misc';
import { TabPanel, Tabs } from '@/components/ui/overlay';
import { ApiError, get, post } from '@/lib/api';
import { date } from '@/lib/format';
import { introSoundSupported, previewIntroSound } from '@/lib/intro';
import { useMeta, useSession } from '@/lib/session';
import { ACCENTS, FONTS, useTheme, type Appearance } from '@/lib/theme';
import { cn } from '@/lib/utils';

export function AccountPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState(() => (location.hash === '#appearance' ? 'appearance' : location.hash === '#security' ? 'security' : 'profile'));
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t('account.title')} subtitle={t('account.subtitle')} />
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v);
          history.replaceState(null, '', `#${v}`);
        }}
        tabs={[
          { value: 'profile', label: t('account.tab.profile') },
          { value: 'appearance', label: t('account.tab.appearance') },
          { value: 'security', label: t('account.tab.security') },
        ]}
      >
        <TabPanel value="profile"><Profile /></TabPanel>
        <TabPanel value="appearance"><AppearancePanel /></TabPanel>
        <TabPanel value="security"><Security /></TabPanel>
      </Tabs>
    </div>
  );
}

function Profile() {
  const { t } = useTranslation();
  const { data: s } = useSession();
  const { data: meta } = useMeta(!!s?.panels?.hq);
  if (!s?.user) return <Skeleton className="h-40" />;
  const scope = (a: NonNullable<typeof s.assignments>[number]) =>
    a.scopeKind === 'all' ? t('scope.all') : a.scopeKind === 'region' ? (meta?.regions.find((r) => r.id === a.scopeId)?.name ?? t('scope.region')) : t(`scope.${a.scopeKind}`);
  return (
    <div className="grid gap-5">
      <Section title={t('account.profile')}>
        <div className="grid gap-6">
          <div>
            <p className="text-lg font-semibold">{s.user.name}</p>
            <p className="text-sm text-muted">{s.user.email}</p>
            <p className="mt-1 text-xs text-subtle">{t('account.profileNote')}</p>
          </div>
          <div className="border-t border-line pt-5">
            <p className="mb-3 text-sm font-semibold">{t('account.photo')}</p>
            <PhotoEditor name={s.user.name} src={s.user.avatarUrl} />
          </div>
        </div>
      </Section>
      <MyFormLink />
      <Section title={t('account.access')} description={t('account.accessBody')}>
        <ul className="grid gap-2">
          {s.assignments?.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line px-3 py-2.5">
              <span className="font-semibold">{t(`role.${a.role}`)}</span>
              <Badge tone="outline">{scope(a)}</Badge>
              {a.reviewerFocus && <Badge tone="accent">{t(`focus.${a.reviewerFocus}`)}</Badge>}
              {a.validTo && <span className="ml-auto text-xs text-muted">{t('users.until', { date: date(a.validTo) })}</span>}
            </li>
          ))}
          {!s.assignments?.length && <li className="text-sm text-muted">{t('users.noAccess')}</li>}
        </ul>
      </Section>
    </div>
  );
}

// ---------------------------------------------------------------------------

function OptionCard({ selected, onClick, children, label }: { selected: boolean; onClick: () => void; children: ReactNode; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      aria-label={label}
      className={cn(
        'group relative grid gap-2 rounded-2xl border p-2.5 text-left transition-[border-color,box-shadow,transform] duration-150 hover:-translate-y-0.5',
        selected ? 'border-accent shadow-[0_0_0_3px_var(--accent-soft)]' : 'border-line hover:border-line-strong',
      )}
    >
      {children}
      {selected && (
        <span className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-accent text-accent-fg">
          <Check className="size-3" />
        </span>
      )}
    </button>
  );
}

/** A small rendering of the app in a given mode, so the choice is visual. */
function MiniPreview({ mode }: { mode: 'light' | 'dark' }) {
  const dark = mode === 'dark';
  const bg = dark ? '#0b111c' : '#f6f8fb';
  const panel = dark ? '#131b29' : '#ffffff';
  const line = dark ? '#243045' : '#e3e8ef';
  const text = dark ? '#3a4760' : '#d5dce6';
  return (
    <div className="aspect-[16/10] overflow-hidden rounded-xl border" style={{ background: bg, borderColor: line }}>
      <div className="flex h-full">
        <div className="w-[26%] border-r p-1.5" style={{ background: panel, borderColor: line }}>
          <div className="mb-1.5 h-1.5 w-3/4 rounded-full" style={{ background: 'var(--accent)' }} />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="mb-1 h-1 rounded-full" style={{ background: text, width: `${80 - i * 12}%` }} />
          ))}
        </div>
        <div className="flex-1 p-2">
          <div className="mb-2 h-1.5 w-1/2 rounded-full" style={{ background: text }} />
          <div className="grid grid-cols-3 gap-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-6 rounded-md border" style={{ background: panel, borderColor: line }}>
                <div className="m-1 h-1 w-1/2 rounded-full" style={{ background: i === 0 ? 'var(--accent)' : text }} />
              </div>
            ))}
          </div>
          <div className="mt-1.5 h-8 rounded-md border" style={{ background: panel, borderColor: line }} />
        </div>
      </div>
    </div>
  );
}

function AppearancePanel() {
  const { t } = useTranslation();
  const { appearance: a, update } = useTheme();
  const set = (p: Partial<Appearance>) => update(p);
  const modes: { id: Appearance['theme']; icon: ReactNode }[] = [
    { id: 'light', icon: <Sun className="size-4" /> },
    { id: 'dark', icon: <Moon className="size-4" /> },
    { id: 'system', icon: <Laptop className="size-4" /> },
  ];
  return (
    <div className="grid gap-5">
      <Section title={t('appearance.mode')} description={t('appearance.modeBody')}>
        <div className="grid grid-cols-3 gap-3">
          {modes.map((m) => (
            <OptionCard key={m.id} selected={a.theme === m.id} onClick={() => set({ theme: m.id })} label={t(`appearance.modes.${m.id}`)}>
              {m.id === 'system' ? (
                <div className="relative aspect-[16/10] overflow-hidden rounded-xl">
                  <div className="absolute inset-0 [clip-path:polygon(0_0,100%_0,0_100%)]"><MiniPreview mode="light" /></div>
                  <div className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]"><MiniPreview mode="dark" /></div>
                </div>
              ) : (
                <MiniPreview mode={m.id} />
              )}
              <span className="flex items-center gap-2 px-1 text-sm font-medium">{m.icon}{t(`appearance.modes.${m.id}`)}</span>
            </OptionCard>
          ))}
        </div>
      </Section>

      <Section title={t('appearance.accent')} description={t('appearance.accentBody')}>
        <div className="flex flex-wrap gap-3">
          {ACCENTS.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => set({ accent: x.id })}
              aria-pressed={a.accent === x.id}
              className="group grid justify-items-center gap-1.5"
            >
              <span
                className={cn('grid size-11 place-items-center rounded-full transition-transform duration-150 group-hover:scale-105', a.accent === x.id && 'ring-2 ring-offset-2 ring-offset-surface')}
                style={{ background: `linear-gradient(135deg, ${x.swatch}, color-mix(in oklch, ${x.swatch} 70%, white))`, ['--tw-ring-color' as string]: x.swatch }}
              >
                {a.accent === x.id && <Check className="size-4 text-white" />}
              </span>
              <span className={cn('text-xs', a.accent === x.id ? 'font-semibold text-fg' : 'text-muted')}>{t(`appearance.accents.${x.id}`)}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title={t('appearance.font')} description={t('appearance.fontBody')}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {FONTS.map((f) => (
            <OptionCard key={f.id} selected={a.font === f.id} onClick={() => set({ font: f.id })} label={f.label}>
              <div className="grid aspect-[16/10] place-items-center rounded-xl bg-surface-2">
                <span className="text-[34px] font-semibold tracking-[-0.03em]" style={{ fontFamily: f.family }}>Aa</span>
              </div>
              <span className="px-1 text-sm font-medium" style={{ fontFamily: f.family }}>{f.label}</span>
            </OptionCard>
          ))}
        </div>
      </Section>

      <div className="grid gap-5 md:grid-cols-3">
        <Section title={t('appearance.density')}>
          <Segmented value={a.density} onChange={(v) => set({ density: v as Appearance['density'] })} options={[{ value: 'comfortable', label: t('appearance.densities.comfortable') }, { value: 'compact', label: t('appearance.densities.compact') }]} />
        </Section>
        <Section title={t('appearance.motion')}>
          <Segmented value={a.motion} onChange={(v) => set({ motion: v as Appearance['motion'] })} options={[{ value: 'full', label: t('appearance.motions.full') }, { value: 'reduced', label: t('appearance.motions.reduced') }]} />
        </Section>
        <Section title={t('appearance.language')}>
          <Segmented value={a.locale} onChange={(v) => set({ locale: v as Appearance['locale'] })} options={[{ value: 'en', label: 'English' }, { value: 'it', label: 'Italiano' }]} />
        </Section>
      </div>
      <Section title={t('appearance.sound')} description={t('appearance.soundBody')}>
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 sm:w-60 sm:flex-none">
            <Segmented value={a.sound} onChange={(v) => set({ sound: v as Appearance['sound'] })} options={[{ value: 'on', label: t('appearance.sounds.on') }, { value: 'off', label: t('appearance.sounds.off') }]} />
          </div>
          {introSoundSupported() && (
            <Button type="button" variant="secondary" size="sm" onClick={() => previewIntroSound()} aria-label={t('appearance.soundPreviewLabel')}>
              <Volume2 />
              {t('appearance.soundPreview')}
            </Button>
          )}
        </div>
      </Section>
      <p className="text-xs text-subtle">{t('appearance.synced')}</p>
    </div>
  );
}

function Segmented({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-surface-2 p-1" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn('h-8 rounded-lg px-2 text-[13px] font-medium transition-colors', value === o.value ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Security() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: s } = useSession();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string>();
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});

  const start = useMutation({ mutationFn: () => post<{ secret: string; qr: string }>('/api/auth/mfa/setup'), onSuccess: setSetup });
  const confirmMfa = async (e: FormEvent) => {
    e.preventDefault();
    setCodeError(undefined);
    try {
      await post('/api/auth/mfa/confirm', { code });
      toast.success(t('account.mfaOnToast'));
      setSetup(null);
      setCode('');
      void qc.invalidateQueries({ queryKey: ['session'] });
    } catch (err) {
      setCodeError(err instanceof ApiError ? err.message : t('errors.generic'));
    }
  };
  const changePw = useMutation({
    mutationFn: () => post('/api/me/password', { current: pw.current, next: pw.next }),
    onSuccess: () => {
      toast.success(t('account.passwordChanged'));
      setPw({ current: '', next: '', confirm: '' });
      setPwErrors({});
    },
    onError: (e) => e instanceof ApiError && setPwErrors(e.fields ?? {}),
  });
  const pwRuleOk = pw.next.length >= 10 && /[A-Za-z]/.test(pw.next) && /\d/.test(pw.next);
  const mismatch = pw.confirm.length > 0 && pw.confirm !== pw.next;

  return (
    <div className="grid gap-5">
      {s?.mfa?.offered !== false && <Section title={t('account.mfa')} description={t('account.mfaBody')}>
        {s?.mfa?.enabled ? (
          <div className="flex items-center gap-3 rounded-xl bg-success-soft px-4 py-3 text-sm">
            <ShieldCheck className="size-5 text-success" />
            <div>
              <p className="font-semibold">{t('account.mfaIsOn')}</p>
              <p className="text-xs text-muted">{t('account.mfaReset')}</p>
            </div>
          </div>
        ) : setup ? (
          <form onSubmit={confirmMfa} className="grid gap-4">
            <div className="flex flex-wrap items-center gap-5 rounded-2xl border border-line p-4">
              <img src={setup.qr} alt={t('mfa.qrAlt')} className="size-[132px] rounded-lg bg-white p-1.5" />
              <div className="grid min-w-0 flex-1 gap-1.5 text-sm">
                <p className="font-medium">{t('mfa.scan')}</p>
                <p className="text-xs text-muted">{t('mfa.manual')}</p>
                <code className="break-all rounded-lg bg-surface-2 px-2 py-1.5 text-xs tabular">{setup.secret}</code>
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <Field label={t('mfa.code')} error={codeError} className="w-48">
                {(id, d) => <Input id={id} aria-describedby={d} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className="text-center font-semibold tracking-[0.4em] tabular" />}
              </Field>
              <Button type="submit" variant="primary" disabled={code.length !== 6}>{t('mfa.turnOn')}</Button>
              <Button type="button" variant="ghost" onClick={() => setSetup(null)}>{t('common.cancel')}</Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">{t('account.mfaOff')}</p>
            <Button variant="primary" loading={start.isPending} onClick={() => start.mutate()}><ShieldCheck />{t('account.setUpMfa')}</Button>
          </div>
        )}
      </Section>}

      <Section title={t('account.password')} description={t('account.passwordBody')}>
        <form
          className="grid max-w-md gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (pwRuleOk && !mismatch) changePw.mutate();
          }}
        >
          <Field label={t('account.currentPassword')} error={pwErrors.current}>{(id) => <Input id={id} type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />}</Field>
          <Field label={t('account.newPassword')} hint={t('invite.passwordHint')} error={pwErrors.next}>{(id, h) => <Input id={id} aria-describedby={h} type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />}</Field>
          <Field label={t('account.confirmPassword')} error={mismatch ? t('invite.mismatch') : undefined}>{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />}</Field>
          <Button type="submit" variant="primary" className="justify-self-start" loading={changePw.isPending} disabled={!pw.current || !pwRuleOk || mismatch || pw.confirm !== pw.next}>
            <KeyRound />
            {t('account.changePassword')}
          </Button>
          <p className="text-xs text-subtle">{t('account.passwordSignout')}</p>
        </form>
      </Section>

      {s?.demo && (
        <Section title={t('account.demo')}>
          <DefinitionList items={[{ label: t('account.demoMode'), value: t('account.demoModeBody'), full: true }]} columns={1} />
        </Section>
      )}
    </div>
  );
}

/** A person's own client-form link, to send to the shops they meet (shown only when they have one). */
function MyFormLink() {
  const { t } = useTranslation();
  const { data } = useQuery({ queryKey: ['my-intake-link'], queryFn: () => get<{ link: { label: string; url: string; qr: string } | null }>('/api/me/intake-link') });
  const link = data?.link;
  if (!link) return null;
  return (
    <Section title={t('account.formLink')} description={t('account.formLinkBody')}>
      <div className="flex flex-wrap items-center gap-5">
        <img src={link.qr} alt={link.url} className="size-28 rounded-xl border border-line bg-white p-1.5" />
        <div className="grid min-w-0 flex-1 gap-3">
          <code className="break-all rounded-lg bg-surface-2 px-3 py-2 text-xs">{link.url}</code>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={async () => {
                if (navigator.share) await navigator.share({ title: 'Otofarma', text: t('account.formLinkShare'), url: link.url }).catch(() => undefined);
                else {
                  await navigator.clipboard.writeText(link.url);
                  toast.success(t('common.copied'));
                }
              }}
            >
              <Share2 />
              {t('account.formLinkSend')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                await navigator.clipboard.writeText(link.url);
                toast.success(t('common.copied'));
              }}
            >
              <Copy />
              {t('common.copy')}
            </Button>
            <Button asChild variant="ghost" size="sm">
              <a href={link.url} target="_blank" rel="noreferrer">
                <ExternalLink />
                {t('account.formLinkOpen')}
              </a>
            </Button>
          </div>
        </div>
      </div>
    </Section>
  );
}
