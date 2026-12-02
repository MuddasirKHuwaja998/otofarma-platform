import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ImageOff, KeyRound, Link2, MoreHorizontal, Plus, Search, ShieldCheck, ShieldOff, Trash2, UserPlus, UserX } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
import { useMeta, useRefreshPeople, useSession } from '@/lib/session';

const ROLES = ['hq_admin', 'deal_manager', 'hq_approver', 'hq_reviewer', 'network_ops', 'warehouse', 'centre_manager', 'centre_staff'];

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

interface AssignmentForm {
  role: string;
  scopeKind: string;
  scopeId: string;
  reviewerFocus: string;
  validTo: string;
}

const blank: AssignmentForm = { role: 'deal_manager', scopeKind: 'all', scopeId: '', reviewerFocus: 'finance', validTo: '' };

function AssignmentFields({ f, setF, errors }: { f: AssignmentForm; setF: (f: AssignmentForm) => void; errors: Record<string, string> }) {
  const { t } = useTranslation();
  const { data: meta } = useMeta();
  const centre = f.role.startsWith('centre_');
  const kinds = f.role === 'hq_admin' ? ['all'] : centre ? ['location'] : ['all', 'region', 'deal'];
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t('users.role')} error={errors.role}>
        {(id) => (
          <Select id={id} value={f.role} onChange={(e) => setF({ ...f, role: e.target.value, scopeKind: e.target.value === 'hq_admin' ? 'all' : e.target.value.startsWith('centre_') ? 'location' : f.scopeKind === 'location' ? 'all' : f.scopeKind })}>
            {ROLES.map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
          </Select>
        )}
      </Field>
      <Field label={t('users.scope')} error={errors.scopeKind}>
        {(id) => (
          <Select id={id} value={f.scopeKind} onChange={(e) => setF({ ...f, scopeKind: e.target.value, scopeId: '' })}>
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
      {(f.scopeKind === 'deal' || f.scopeKind === 'location') && (
        <Field label={t(`users.scopeId.${f.scopeKind}`)} hint={t('users.scopeIdHint')} error={errors.scopeId}>
          {(id, h) => <Input id={id} aria-describedby={h} value={f.scopeId} onChange={(e) => setF({ ...f, scopeId: e.target.value })} placeholder="00000000-0000-…" />}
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

export function UsersPage() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { data: s } = useSession();
  const { data: meta } = useMeta();
  const { data, isLoading } = useQuery({ queryKey: ['admin-users'], queryFn: () => get<UserRow[]>('/api/admin/users') });
  const [q, setQ] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [grantFor, setGrantFor] = useState<UserRow | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [inv, setInv] = useState({ name: '', email: '' });
  const [af, setAf] = useState<AssignmentForm>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-users'] });
  const refreshPeople = useRefreshPeople();
  // Opened from search (?user=…): narrow the list to that person.
  const [params] = useSearchParams();
  const focusId = params.get('user');
  useEffect(() => {
    const u = focusId ? data?.find((x) => x.id === focusId) : undefined;
    if (u) setQ(u.email);
  }, [focusId, data]);
  const scopeLabel = (a: UserRow['assignments'][number]) =>
    a.scopeKind === 'all' ? t('scope.all') : a.scopeKind === 'region' ? (meta?.regions.find((r) => r.id === a.scopeId)?.name ?? t('scope.region')) : `${t(`scope.${a.scopeKind}`)} ${a.scopeId?.slice(0, 8)}`;

  const invite = useMutation({
    mutationFn: () => post<{ link: string }>('/api/admin/invitations', { ...inv, ...assignmentBody(af) }),
    onSuccess: (r) => {
      setLink(r.link);
      setErrors({});
    },
    onError: (e) => e instanceof ApiError && e.fields && setErrors(e.fields),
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

  const rows = useMemo(() => (data ?? []).filter((u) => !q || `${u.name} ${u.email}`.toLowerCase().includes(q.toLowerCase())), [data, q]);

  return (
    <div className="grid gap-5">
      <PageHeader
        title={t('nav.users')}
        subtitle={t('users.subtitle')}
        actions={
          <Button
            variant="primary"
            onClick={() => {
              setInv({ name: '', email: '' });
              setAf(blank);
              setLink(null);
              setErrors({});
              setInviteOpen(true);
            }}
          >
            <UserPlus />
            {t('users.invite')}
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
              return (
                <li key={u.id} className="flex flex-wrap items-start gap-4 border-b border-line px-4 py-4 last:border-0">
                  <Avatar name={u.name} src={u.avatarUrl} size={40} />
                  <div className="grid min-w-[200px] flex-1 gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{u.name}</span>
                      {u.status === 'disabled' && <Badge tone="danger">{t('users.disabled')}</Badge>}
                      {u.mfaEnabled ? (
                        <Badge tone="success"><ShieldCheck className="size-3" />{t('users.mfaOn')}</Badge>
                      ) : (
                        <Badge tone="neutral"><ShieldOff className="size-3" />{t('users.mfaOff')}</Badge>
                      )}
                    </div>
                    <span className="text-xs text-muted">
                      {u.email} · {u.lastLoginAt ? t('users.lastSeen', { when: relative(u.lastLoginAt) }) : t('users.neverSignedIn')}
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {active.map((a) => (
                        <span key={a.id} className="group inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 py-0.5 pl-2.5 pr-1 text-xs">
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
                  </div>
                  <div className="flex items-center gap-2">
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
                    <Menu>
                      <MenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={t('common.moreActions')}>
                          <MoreHorizontal />
                        </Button>
                      </MenuTrigger>
                      <MenuContent>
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
                        {u.mfaEnabled && (
                          <MenuItem
                            onSelect={async () => {
                              if (await confirm({ title: t('users.resetMfaTitle'), body: t('users.resetMfaBody'), confirmLabel: t('users.resetMfa') })) {
                                await post(`/api/admin/users/${u.id}/reset-mfa`);
                                toast.success(t('users.mfaReset'));
                                void refresh();
                              }
                            }}
                          >
                            <KeyRound />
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
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        size="lg"
        title={t('users.invite')}
        description={t('users.inviteBody')}
        footer={
          link ? (
            <Button variant="primary" onClick={() => setInviteOpen(false)}>{t('common.done')}</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setInviteOpen(false)}>{t('common.cancel')}</Button>
              <Button variant="primary" loading={invite.isPending} disabled={inv.name.trim().length < 2 || !inv.email.includes('@')} onClick={() => invite.mutate()}>
                <Link2 />
                {t('users.createInvite')}
              </Button>
            </>
          )
        }
      >
        {link ? (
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
              <Field label={t('common.email')} error={errors.email}>{(id) => <Input id={id} type="email" value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} />}</Field>
            </div>
            <AssignmentFields f={af} setF={setAf} errors={errors} />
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
            <Button variant="primary" loading={grant.isPending} onClick={() => grant.mutate()}>{t('users.grant')}</Button>
          </>
        }
      >
        <AssignmentFields f={af} setF={setAf} errors={errors} />
      </Dialog>
    </div>
  );
}
