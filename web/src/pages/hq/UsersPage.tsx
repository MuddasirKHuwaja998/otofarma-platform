import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Crown, Eye, EyeOff, ImageOff, KeyRound, Link2, MoreHorizontal, Plus, RefreshCw, Search, ShieldCheck, ShieldOff, Trash2, UserCog, UserPlus, UserX } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Avatar, EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { Dialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, useConfirm } from '@/components/ui/overlay';
import { ApiError, del, get, patch, post } from '@/lib/api';
import { date, relative } from '@/lib/format';
import { useMeta, useRefreshPeople, useRefreshSession, useSession } from '@/lib/session';
import { cn, firstName } from '@/lib/utils';

const ROLES = ['owner', 'hq_admin', 'deal_manager', 'hq_approver', 'hq_reviewer', 'network_ops', 'warehouse', 'hq_clinical', 'hq_contracts', 'hq_finance', 'centre_manager', 'centre_staff'];

interface UserRow {
  id: string;
  email: string;
  name: string;
  status: string;
  mfaEnabled: boolean;
  lastLoginAt: string | null;
  avatarUrl: string | null;
  assignments: { id: string; role: string; scopeKind: string; scopeId: string | null; reviewerFocus: string | null; validFrom: string; validTo: string | null; revokedAt: string | null }[];
}

interface ScopeOptions {
  locations: { id: string; code: string; name: string; town: string; status: string }[];
  deals: { id: string; number: string; name: string }[];
}

interface AssignmentForm {
  role: string;
  scopeKind: string;
  scopeId: string;
  reviewerFocus: string;
  validTo: string;
}

const blank: AssignmentForm = { role: 'deal_manager', scopeKind: 'all', scopeId: '', reviewerFocus: 'finance', validTo: '' };

function useScopeOptions() {
  return useQuery({ queryKey: ['scope-options'], queryFn: () => get<ScopeOptions>('/api/admin/scope-options'), staleTime: 30_000 });
}

/** A password people can read out or type on a phone: two words, digits and a symbol. */
function generatePassword(): string {
  const words = ['Vesuvio', 'Posillipo', 'Toledo', 'Chiaia', 'Mergellina', 'Partenope', 'Capri', 'Ischia', 'Procida', 'Sorrento', 'Amalfi', 'Positano', 'Marechiaro', 'Vomero', 'Caserta', 'Salerno'];
  const pick = () => words[crypto.getRandomValues(new Uint32Array(1))[0]! % words.length];
  const n = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 9000 + 1000);
  return `${pick()}-${pick()}-${n}`;
}

function AssignmentFields({ f, setF, errors }: { f: AssignmentForm; setF: (f: AssignmentForm) => void; errors: Record<string, string> }) {
  const { t } = useTranslation();
  const { data: meta } = useMeta();
  const { data: opts } = useScopeOptions();
  const centre = f.role.startsWith('centre_');
  const kinds = f.role === 'hq_admin' || f.role === 'owner' ? ['all'] : centre ? ['location'] : ['all', 'region', 'deal'];
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t('users.role')} error={errors.role}>
        {(id) => (
          <Select id={id} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value, scopeId: '', scopeKind: e.target.value === 'hq_admin' || e.target.value === 'owner' ? 'all' : e.target.value.startsWith('centre_') ? 'location' : f.scopeKind === 'location' ? 'all' : f.scopeKind })}>
            {ROLES.map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
          </Select>
        )}
      </Field>
      <Field label={t('users.scope')} error={errors.scopeKind}>
        {(id) => (
          <Select id={id} value={f.scopeKind} onChange={(e) => setF({ ...f, scopeKind: e.target.value, scopeId: '' })} disabled={kinds.length === 1}>
            {kinds.map((k) => <option key={k} value={k}>{t(`scope.${k}`)}</option>)}
          </Select>
        )}
      </Field>
      {f.scopeKind === 'region' && (
        <Field label={t('deals.region')} error={errors.scopeId}>
          {(id) => (
            <Select id={id} value={f.scopeId} onChange={(e) => setF({ ...f, scopeId: e.target.value })}>
              <option value="">{t('common.choose')}</option>
              {meta?.regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          )}
        </Field>
      )}
      {f.scopeKind === 'location' && (
        <Field label={t('users.whichShop')} error={errors.scopeId} hint={!opts?.locations.length ? t('users.noShopsYet') : undefined}>
          {(id, h) => (
            <Select id={id} aria-describedby={h} value={f.scopeId} onChange={(e) => setF({ ...f, scopeId: e.target.value })}>
              <option value="">{t('common.choose')}</option>
              {opts?.locations.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.town} ({l.code})</option>)}
            </Select>
          )}
        </Field>
      )}
      {f.scopeKind === 'deal' && (
        <Field label={t('users.whichDeal')} error={errors.scopeId}>
          {(id) => (
            <Select id={id} value={f.scopeId} onChange={(e) => setF({ ...f, scopeId: e.target.value })}>
              <option value="">{t('common.choose')}</option>
              {opts?.deals.map((d) => <option key={d.id} value={d.id}>{d.number} {d.name}</option>)}
            </Select>
          )}
        </Field>
      )}
      {f.role === 'hq_reviewer' && (
        <Field label={t('users.focus')} error={errors.reviewerFocus}>
          {(id) => (
            <Select id={id} value={f.reviewerFocus} onChange={(e) => setF({ ...f, reviewerFocus: e.target.value })}>
              <option value="finance">{t('focus.finance')}</option>
              <option value="legal">{t('focus.legal')}</option>
            </Select>
          )}
        </Field>
      )}
      <Field label={t('users.validTo')} hint={t('users.validToHint')} error={errors.validTo}>
        {(id, h) => <Input id={id} aria-describedby={h} type="date" value={f.validTo} onChange={(e) => setF({ ...f, validTo: e.target.value })} />}
      </Field>
      <p className="text-xs text-muted sm:col-span-2">{t(`roleHint.${f.role}`)}</p>
    </div>
  );
}

const assignmentBody = (f: AssignmentForm) => ({
  role: f.role,
  scopeKind: f.scopeKind,
  scopeId: f.scopeKind === 'all' ? null : f.scopeId || null,
  reviewerFocus: f.role === 'hq_reviewer' ? f.reviewerFocus : null,
  validTo: f.validTo || null,
});

function PasswordInput({ id, value, onChange, describedBy }: { id: string; value: string; onChange: (v: string) => void; describedBy?: string }) {
  const { t } = useTranslation();
  const [show, setShow] = useState(true);
  return (
    <div className="flex gap-2">
      <div className="relative flex-1">
        <Input id={id} aria-describedby={describedBy} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="new-password" className="pr-10 font-mono tracking-wide" />
        <button type="button" className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-subtle hover:text-fg" onClick={() => setShow(!show)} aria-label={show ? t('users.hidePassword') : t('users.showPassword')}>
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      <Button type="button" variant="secondary" onClick={() => onChange(generatePassword())}>
        <RefreshCw />
        {t('users.generate')}
      </Button>
    </div>
  );
}

const pwOk = (p: string) => p.length >= 10 && /[A-Za-z]/.test(p) && /\d/.test(p);

/** What to send the person: the address, their email and password, ready to paste into WhatsApp or an email. */
function CredentialsCard({ name, email, password, signInUrl }: { name: string; email: string; password: string; signInUrl: string }) {
  const { t } = useTranslation();
  const text = t('users.credentialsMessage', { name: firstName(name), url: signInUrl, email, password });
  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2 rounded-xl bg-success-soft px-3 py-2.5 text-sm font-medium text-success">
        <Check className="size-4" />
        {t('users.accountReady', { name })}
      </div>
      <dl className="grid gap-2 rounded-xl border border-line p-3 text-sm">
        <div className="grid grid-cols-[90px_1fr] gap-2"><dt className="text-muted">{t('users.address')}</dt><dd className="break-all font-medium">{signInUrl}</dd></div>
        <div className="grid grid-cols-[90px_1fr] gap-2"><dt className="text-muted">{t('common.email')}</dt><dd className="break-all font-medium">{email}</dd></div>
        <div className="grid grid-cols-[90px_1fr] gap-2"><dt className="text-muted">{t('users.password')}</dt><dd className="font-mono font-semibold tracking-wide">{password}</dd></div>
      </dl>
      <div className="grid gap-1.5">
        <span className="text-[13px] font-medium">{t('users.messageToSend')}</span>
        <pre className="whitespace-pre-wrap rounded-xl bg-surface-2 p-3 font-sans text-sm text-muted">{text}</pre>
      </div>
      <Button
        variant="primary"
        className="justify-self-start"
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          toast.success(t('common.copied'));
        }}
      >
        <Copy />
        {t('users.copyMessage')}
      </Button>
      <p className="text-xs text-subtle">{t('users.passwordOnce')}</p>
    </div>
  );
}

export function UsersPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: s } = useSession();
  const qcSession = useRefreshSession();
  const { data: meta } = useMeta();
  const { data: opts } = useScopeOptions();
  const { data, isLoading } = useQuery({ queryKey: ['admin-users'], queryFn: () => get<UserRow[]>('/api/admin/users') });
  const mfaOffered = s?.mfa?.offered !== false;
  const [q, setQ] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [grantFor, setGrantFor] = useState<UserRow | null>(null);
  const [pwFor, setPwFor] = useState<UserRow | null>(null);
  const [newPw, setNewPw] = useState('');
  const [pwDone, setPwDone] = useState(false);
  const [how, setHow] = useState<'password' | 'link'>('password');
  const [access, setAccess] = useState<'full' | 'role'>('role');
  const [inv, setInv] = useState({ name: '', email: '', password: '' });
  const [af, setAf] = useState<AssignmentForm>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [link, setLink] = useState<string | null>(null);
  const [created, setCreated] = useState<{ name: string; email: string; password: string; signInUrl: string } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-users'] });
  const refreshPeople = useRefreshPeople();
  const [params, setParams] = useSearchParams();
  const focusId = params.get('user');
  useEffect(() => {
    const u = focusId ? data?.find((x) => x.id === focusId) : undefined;
    if (u) setQ(u.email);
  }, [focusId, data]);

  const openAdd = (preset?: Partial<AssignmentForm>) => {
    setInv({ name: '', email: '', password: generatePassword() });
    setAf({ ...blank, ...preset });
    setAccess('role');
    setHow('password');
    setLink(null);
    setCreated(null);
    setErrors({});
    setAddOpen(true);
  };
  // Opened from a shop page: "add a person to this shop".
  useEffect(() => {
    if (params.get('new') === '1') {
      const loc = params.get('location');
      openAdd(loc ? { role: 'centre_manager', scopeKind: 'location', scopeId: loc } : undefined);
      params.delete('new');
      params.delete('location');
      setParams(params, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scopeLabel = (a: UserRow['assignments'][number]) => {
    if (a.scopeKind === 'all') return t('scope.all');
    if (a.scopeKind === 'region') return meta?.regions.find((r) => r.id === a.scopeId)?.name ?? t('scope.region');
    if (a.scopeKind === 'location') {
      const l = opts?.locations.find((x) => x.id === a.scopeId);
      return l ? l.name : t('scope.location');
    }
    const d = opts?.deals.find((x) => x.id === a.scopeId);
    return d ? `${d.number} ${d.name}` : t('scope.deal');
  };

  const accessBody = () => (access === 'full' ? { preset: 'full' } : { assignment: assignmentBody(af) });
  const add = useMutation({
    mutationFn: () =>
      how === 'password'
        ? post<{ signInUrl?: string; link?: string }>('/api/admin/users', { name: inv.name, email: inv.email, password: inv.password, ...accessBody() })
        : post<{ signInUrl?: string; link?: string }>('/api/admin/invitations', { name: inv.name, email: inv.email, ...accessBody() }),
    onSuccess: (r) => {
      setErrors({});
      if (how === 'password') {
        setCreated({ name: inv.name, email: inv.email.toLowerCase(), password: inv.password, signInUrl: r.signInUrl ?? `${window.location.origin}/signin` });
        void refresh();
        void refreshPeople();
      } else setLink(r.link ?? null);
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        const f = Object.fromEntries(Object.entries(e.fields ?? {}).map(([k, v]) => [k.replace(/^assignment\./, ''), v]));
        setErrors(f);
        toast.error(e.message);
      }
    },
  });
  const grant = useMutation({
    mutationFn: () => post(`/api/admin/users/${grantFor!.id}/assignments`, assignmentBody(af)),
    onSuccess: () => {
      toast.success(t('users.granted'));
      setGrantFor(null);
      void refresh();
    },
    onError: (e) => e instanceof ApiError && e.fields && setErrors(e.fields),
  });
  const setPassword = useMutation({
    mutationFn: () => post(`/api/admin/users/${pwFor!.id}/password`, { password: newPw }),
    onSuccess: () => setPwDone(true),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('errors.generic')),
  });

  const rows = useMemo(() => (data ?? []).filter((u) => !q || `${u.name} ${u.email}`.toLowerCase().includes(q.toLowerCase())), [data, q]);
  const ready = inv.name.trim().length >= 2 && inv.email.includes('@') && (how === 'link' || pwOk(inv.password)) && (access === 'full' || af.scopeKind === 'all' || !!af.scopeId);

  return (
    <div className="grid gap-5">
      <PageHeader
        title={t('nav.users')}
        subtitle={t('users.subtitle')}
        actions={
          <Button variant="primary" onClick={() => openAdd()}>
            <UserPlus />
            {t('users.add')}
          </Button>
        }
      />
      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('users.search')} className="pl-9" aria-label={t('users.search')} />
      </div>
      {isLoading ? (
        <Skeleton className="h-96 rounded-[var(--radius)]" />
      ) : !rows.length ? (
        <EmptyState title={t('users.empty')} />
      ) : (
        <div className="card overflow-hidden">
          <ul>
            {rows.map((u) => {
              const active = u.assignments.filter((a) => !a.revokedAt);
              const isOwner = active.some((a) => a.role === 'owner');
              const shopOnly = active.length > 0 && active.every((a) => a.role.startsWith('centre_'));
              const others = [...new Set(active.map((a) => t(`role.${a.role}`)))];
              return (
                <li key={u.id} className="flex flex-wrap items-start gap-4 border-b border-line px-4 py-4 last:border-0">
                  <Avatar name={u.name} src={u.avatarUrl} size={40} />
                  <div className="grid min-w-[200px] flex-1 gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{u.name}</span>
                      {u.id === s?.user?.id && <Badge tone="accent">{t('users.you')}</Badge>}
                      {u.status === 'disabled' && <Badge tone="danger">{t('users.disabled')}</Badge>}
                      {mfaOffered &&
                        (u.mfaEnabled ? (
                          <Badge tone="success"><ShieldCheck className="size-3" />{t('users.mfaOn')}</Badge>
                        ) : (
                          <Badge tone="neutral"><ShieldOff className="size-3" />{t('users.mfaOff')}</Badge>
                        ))}
                    </div>
                    <span className="text-xs text-muted">
                      {u.email} · {u.lastLoginAt ? t('users.lastSeen', { when: relative(u.lastLoginAt) }) : t('users.neverSignedIn')}
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {active.map((a) => (
                        <span key={a.id} className={cn('group inline-flex items-center gap-1.5 rounded-full border py-0.5 pl-2.5 pr-1 text-xs', a.role === 'owner' ? 'border-accent/50 bg-accent-soft' : 'border-line bg-surface-2')}>
                          {a.role === 'owner' && <Crown className="size-3 text-accent-text" />}
                          <span className="font-semibold">{t(`role.${a.role}`)}</span>
                          <span className="text-muted">
                            · {scopeLabel(a)}
                            {a.reviewerFocus ? ` · ${t(`focus.${a.reviewerFocus}`)}` : ''}
                            {a.validTo ? ` · ${t('users.until', { date: date(a.validTo) })}` : ''}
                          </span>
                          <button
                            className="grid size-5 place-items-center rounded-full text-subtle hover:bg-danger-soft hover:text-danger"
                            aria-label={t('users.revoke')}
                            onClick={async () => {
                              if (await confirm({ title: t('users.revokeTitle', { role: t(`role.${a.role}`), name: u.name }), body: t('users.revokeBody'), danger: true, confirmLabel: t('users.revoke') })) {
                                try {
                                  await del(`/api/admin/assignments/${a.id}`);
                                  toast.success(t('users.revoked'));
                                  void refresh();
                                } catch (e) {
                                  toast.error(e instanceof ApiError ? e.message : t('errors.generic'));
                                }
                              }
                            }}
                          >
                            <Trash2 className="size-3" />
                          </button>
                        </span>
                      ))}
                      {!active.length && <span className="text-xs text-subtle">{t('users.noAccess')}</span>}
                    </div>
                    {isOwner && <span className="text-xs text-muted">{t('users.ownerIncludes')}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    {!isOwner && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setAf(blank);
                          setErrors({});
                          setGrantFor(u);
                        }}
                      >
                        <Plus />
                        {t('users.addAccess')}
                      </Button>
                    )}
                    <Menu>
                      <MenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={t('common.moreActions')}>
                          <MoreHorizontal />
                        </Button>
                      </MenuTrigger>
                      <MenuContent>
                        {!isOwner && !shopOnly && u.status !== 'disabled' && (
                          <MenuItem
                            onSelect={async () => {
                          const body = others.length ? `${t('users.makeOwnerBody')} ${t('users.makeOwnerReplaces', { roles: others.join(', ') })}` : t('users.makeOwnerBody');
                          if (await confirm({ title: t('users.makeOwnerTitle', { name: u.name }), body, confirmLabel: t('users.makeOwner') })) {
                            try {
                              await post(`/api/admin/users/${u.id}/assignments`, { role: 'owner', scopeKind: 'all', scopeId: null, reviewerFocus: null, validTo: null });
                              toast.success(t('users.madeOwner', { name: u.name }));
                              // Your own access changed: the menu updates at once.
                              if (u.id === s?.user?.id) void qcSession();
                              void refresh();
                              void refreshPeople();
                            } catch (e) {
                              toast.error(e instanceof ApiError ? e.message : t('errors.generic'));
                            }
                          }
                            }}
                          >
                            <Crown />
                            {t('users.makeOwner')}
                          </MenuItem>
                        )}
                        <MenuItem
                          onSelect={() => {
                            setNewPw(generatePassword());
                            setPwDone(false);
                            setPwFor(u);
                          }}
                        >
                          <KeyRound />
                          {t('users.setPassword')}
                        </MenuItem>
                        {u.avatarUrl && (
                          <MenuItem
                            onSelect={async () => {
                              if (await confirm({ title: t('users.removePhotoTitle', { name: u.name }), body: t('users.removePhotoBody'), confirmLabel: t('users.removePhoto') })) {
                                await del(`/api/admin/users/${u.id}/avatar`);
                                toast.success(t('users.photoRemoved'));
                                void refreshPeople();
                              }
                            }}
                          >
                            <ImageOff />
                            {t('users.removePhoto')}
                          </MenuItem>
                        )}
                        {mfaOffered && u.mfaEnabled && (
                          <MenuItem
                            onSelect={async () => {
                              if (await confirm({ title: t('users.resetMfaTitle'), body: t('users.resetMfaBody'), confirmLabel: t('users.resetMfa') })) {
                                await post(`/api/admin/users/${u.id}/reset-mfa`);
                                toast.success(t('users.mfaReset'));
                                void refresh();
                              }
                            }}
                          >
                            <ShieldOff />
                            {t('users.resetMfa')}
                          </MenuItem>
                        )}
                        <MenuSeparator />
                        <MenuItem
                          danger={u.status === 'active'}
                          disabled={u.id === s?.user?.id}
                          onSelect={async () => {
                            const disable = u.status === 'active';
                            if (await confirm({ title: disable ? t('users.disableTitle', { name: u.name }) : t('users.enableTitle', { name: u.name }), body: disable ? t('users.disableBody') : undefined, danger: disable, confirmLabel: disable ? t('users.disable') : t('users.enable') })) {
                              await patch(`/api/admin/users/${u.id}`, { status: disable ? 'disabled' : 'active' });
                              toast.success(disable ? t('users.disabledToast') : t('users.enabledToast'));
                              void refresh();
                            }
                          }}
                        >
                          <UserX />
                          {u.status === 'active' ? t('users.disable') : t('users.enable')}
                        </MenuItem>
                      </MenuContent>
                    </Menu>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <Dialog
        open={addOpen}
        onOpenChange={setAddOpen}
        size="lg"
        title={t('users.add')}
        description={created || link ? undefined : t('users.addBody')}
        footer={
          created || link ? (
            <Button variant="primary" onClick={() => setAddOpen(false)}>{t('common.done')}</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setAddOpen(false)}>{t('common.cancel')}</Button>
              <Button variant="primary" loading={add.isPending} disabled={!ready} onClick={() => add.mutate()}>
                {how === 'password' ? <UserPlus /> : <Link2 />}
                {how === 'password' ? t('users.createAccount') : t('users.createInvite')}
              </Button>
            </>
          )
        }
      >
        {created ? (
          <CredentialsCard {...created} />
        ) : link ? (
          <div className="grid gap-3">
            <p className="text-sm text-muted">{t('users.linkReady')}</p>
            <div className="flex gap-2">
              <Input readOnly value={link} onFocus={(e) => e.target.select()} aria-label={t('users.inviteLink')} />
              <Button
                variant="secondary"
                onClick={async () => {
                  await navigator.clipboard.writeText(link);
                  toast.success(t('common.copied'));
                }}
              >
                <Copy />
                {t('common.copy')}
              </Button>
            </div>
            <p className="text-xs text-subtle">{t('users.linkExpiry')}</p>
          </div>
        ) : (
          <div className="grid gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('common.name')} error={errors.name}>{(id) => <Input id={id} value={inv.name} onChange={(e) => setInv({ ...inv, name: e.target.value })} autoFocus />}</Field>
              <Field label={t('common.email')} hint={t('users.emailHint')} error={errors.email}>{(id, h) => <Input id={id} aria-describedby={h} type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} />}</Field>
            </div>

            <div className="grid gap-2">
              <span className="text-[13px] font-medium">{t('users.howTheyEnter')}</span>
              <div className="grid gap-2 sm:grid-cols-2">
                <Choice active={how === 'password'} onClick={() => setHow('password')} icon={<KeyRound className="size-4" />} title={t('users.how.password')} body={t('users.how.passwordBody')} />
                <Choice active={how === 'link'} onClick={() => setHow('link')} icon={<Link2 className="size-4" />} title={t('users.how.link')} body={t('users.how.linkBody')} />
              </div>
            </div>
            {how === 'password' && (
              <Field label={t('users.password')} hint={pwOk(inv.password) ? t('users.passwordHint') : t('invite.passwordHint')} error={errors.password}>
                {(id, h) => <PasswordInput id={id} describedBy={h} value={inv.password} onChange={(v) => setInv({ ...inv, password: v })} />}
              </Field>
            )}

            <div className="grid gap-2">
              <span className="text-[13px] font-medium">{t('users.access')}</span>
              <div className="grid gap-2 sm:grid-cols-2">
                <Choice active={access === 'full'} onClick={() => setAccess('full')} icon={<Crown className="size-4" />} title={t('users.accessFull')} body={t('users.accessFullBody')} />
                <Choice active={access === 'role'} onClick={() => setAccess('role')} icon={<UserCog className="size-4" />} title={t('users.accessRole')} body={t('users.accessRoleBody')} />
              </div>
            </div>
            {access === 'role' && <AssignmentFields f={af} setF={setAf} errors={errors} />}
          </div>
        )}
      </Dialog>

      <Dialog
        open={!!grantFor}
        onOpenChange={(o) => !o && setGrantFor(null)}
        title={t('users.addAccessFor', { name: grantFor?.name })}
        description={t('users.addAccessBody')}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setGrantFor(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={grant.isPending} disabled={af.scopeKind !== 'all' && !af.scopeId} onClick={() => grant.mutate()}>{t('users.grant')}</Button>
          </>
        }
      >
        <AssignmentFields f={af} setF={setAf} errors={errors} />
      </Dialog>

      <Dialog
        open={!!pwFor}
        onOpenChange={(o) => !o && setPwFor(null)}
        title={t('users.setPasswordFor', { name: pwFor?.name })}
        description={pwDone ? undefined : t('users.setPasswordBody')}
        footer={
          pwDone ? (
            <Button variant="primary" onClick={() => setPwFor(null)}>{t('common.done')}</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setPwFor(null)}>{t('common.cancel')}</Button>
              <Button variant="primary" loading={setPassword.isPending} disabled={!pwOk(newPw)} onClick={() => setPassword.mutate()}>
                <KeyRound />
                {t('users.setPassword')}
              </Button>
            </>
          )
        }
      >
        {pwFor && (pwDone ? (
          <CredentialsCard name={pwFor.name} email={pwFor.email} password={newPw} signInUrl={`${window.location.origin}/signin`} />
        ) : (
          <Field label={t('users.newPassword')} hint={t('invite.passwordHint')}>
            {(id, h) => <PasswordInput id={id} describedBy={h} value={newPw} onChange={setNewPw} />}
          </Field>
        ))}
      </Dialog>
    </div>
  );
}

function Choice({ active, onClick, icon, title, body }: { active: boolean; onClick: () => void; icon: ReactNode; title: string; body: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={cn('flex items-start gap-3 rounded-xl border px-3 py-3 text-left transition-colors', active ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2')}>
      <span className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg', active ? 'bg-accent text-accent-fg' : 'bg-surface-2 text-muted')}>{icon}</span>
      <span className="grid gap-0.5">
        <span className="text-sm font-semibold">{title}</span>
        <span className="text-xs text-muted">{body}</span>
      </span>
    </button>
  );
}
