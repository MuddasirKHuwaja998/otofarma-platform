import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CalendarPlus, CheckCircle2, ChevronDown, Copy, ExternalLink, Info, Mail, MailCheck, MailWarning, MessageCircle, MoreHorizontal, PenLine, RefreshCw, Search, Send, Store, UserPlus } from 'lucide-react';
import { m as motion } from 'motion/react';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Badge, type Tone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Avatar, EmptyState, Skeleton } from '@/components/ui/misc';
import { Dialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, Sheet, useConfirm } from '@/components/ui/overlay';
import { ApiError, get, post, qs } from '@/lib/api';
import { date, relative } from '@/lib/format';
import { useMeta, useSession } from '@/lib/session';
import { cn } from '@/lib/utils';

export interface Invite {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  company: string | null;
  message: string | null;
  locale: 'it' | 'en';
  status: 'completed' | 'revoked' | 'expired' | 'opened' | 'sent' | 'failed' | 'waiting';
  url: string;
  emailStatus: string;
  emailError: string | null;
  emailSentAt: string | null;
  sendCount: number;
  openedAt: string | null;
  completedAt: string | null;
  revokedAt: string | null;
  expiresAt: string;
  createdAt: string;
  ownerName: string | null;
  createdByName: string | null;
  deal: { id: string; number: string; name: string } | null;
  /** 'shop' when sent from Negozi: the completed form also adds the shop. */
  target: InviteTarget;
  shop: { id: string; code: string; name: string; status: string } | null;
}
export type InviteTarget = 'deal' | 'shop';
interface MailInfo {
  status: 'sent' | 'not_configured' | 'failed';
  error: string | null;
  configured: boolean;
}

const TONE: Record<Invite['status'], Tone> = { completed: 'success', opened: 'accent', sent: 'accent', waiting: 'warning', failed: 'danger', expired: 'neutral', revoked: 'neutral' };

export function InviteStatusBadge({ status }: { status: Invite['status'] }) {
  const { t } = useTranslation();
  return (
    <Badge tone={TONE[status]} dot>
      {t(`invites.status.${status}`)}
    </Badge>
  );
}

/** The message that goes with the link when it is shared by hand (WhatsApp, one's own email). */
function shareText(t: TFunction, inv: Pick<Invite, 'firstName' | 'url' | 'locale'>, sender: string) {
  return t(inv.locale === 'en' ? 'invites.shareTextEn' : 'invites.shareText', { name: inv.firstName, url: inv.url, sender });
}
const digits = (p: string | null) => (p ?? '').replace(/[^\d+]/g, '').replace(/^\+/, '').replace(/^(?=3\d{8,9}$)/, '39');

function useShare() {
  const { t } = useTranslation();
  const { data: session } = useSession();
  const sender = session?.user?.name ?? 'Otofarma';
  return {
    copy: async (inv: Invite) => {
      try {
        await navigator.clipboard.writeText(inv.url);
        toast.success(t('invites.linkCopied'));
      } catch {
        window.prompt(t('invites.copyThis'), inv.url);
      }
    },
    whatsapp: (inv: Invite) => window.open(`https://wa.me/${digits(inv.phone)}?text=${encodeURIComponent(shareText(t, inv, sender))}`, '_blank', 'noopener'),
    mailto: (inv: Invite) =>
      (window.location.href = `mailto:${encodeURIComponent(inv.email)}?subject=${encodeURIComponent(t(inv.locale === 'en' ? 'invites.mailSubjectEn' : 'invites.mailSubject', { name: inv.firstName }))}&body=${encodeURIComponent(shareText(t, inv, sender))}`),
  };
}

export function useInvites(status: 'open' | 'completed' | 'closed' | 'all' = 'all', q = '', enabled = true, target?: InviteTarget) {
  return useQuery({
    queryKey: ['intake-invites', status, q, target ?? 'any'],
    queryFn: () =>
      get<{ invites: Invite[]; counts: { open: number; completed: number; all: number }; mail: { configured: boolean; from: string | null } }>(`/api/intake-invites${qs({ status, q: q || undefined, target })}`),
    enabled,
    placeholderData: (p) => p,
  });
}

// ------------------------------------------------------------------------------------------------
// New invitation

const empty = { firstName: '', lastName: '', email: '', phone: '', company: '', message: '', locale: 'it' as 'it' | 'en', ownerId: '', sendEmail: true };

/**
 * Invite someone to fill in the client form on their own: name, surname and email are enough.
 * From Negozi (target "shop") the completed form also adds the shop; `onManual` offers typing it in by hand instead.
 */
export function InviteDialog({ open, onClose, target = 'deal', onManual }: { open: boolean; onClose: () => void; target?: InviteTarget; onManual?: () => void }) {
  const { t } = useTranslation();
  const shop = target === 'shop';
  const qc = useQueryClient();
  const { data: session } = useSession();
  const { data: meta } = useMeta();
  const { data: mail } = useQuery({ queryKey: ['mail-status'], queryFn: () => get<{ configured: boolean; from: string | null }>('/api/mail/status'), enabled: open, staleTime: 60_000 });
  const canAssign = session?.permissions?.includes('deal.assign_owner');
  const [f, setF] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [existing, setExisting] = useState<string | null>(null);
  const [result, setResult] = useState<{ invite: Invite; mail: MailInfo } | null>(null);
  const [more, setMore] = useState(false);
  const share = useShare();
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: '' }));
    if (k === 'email') setExisting(null);
  };
  const emailOn = !!mail?.configured && f.sendEmail;
  const create = useMutation({
    mutationFn: (force: boolean) =>
      post<{ invite: Invite; mail: MailInfo }>('/api/intake-invites', {
        firstName: f.firstName,
        lastName: f.lastName,
        email: f.email,
        phone: f.phone || undefined,
        company: f.company || undefined,
        message: f.message || undefined,
        locale: f.locale,
        ownerId: f.ownerId || undefined,
        sendEmail: emailOn,
        force,
        target,
      }),
    onSuccess: (r) => {
      setResult(r);
      void qc.invalidateQueries({ queryKey: ['intake-invites'] });
      if (r.mail.status === 'sent') toast.success(t('invites.sentTo', { email: r.invite.email }));
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409 && e.details?.existingId) {
        setExisting(String(e.details.existingId));
        return;
      }
      if (e instanceof ApiError) {
        setErrors(e.fields ?? {});
        // A problem in an optional field: show it.
        if (e.fields && Object.keys(e.fields).some((k) => !['firstName', 'lastName', 'email'].includes(k))) setMore(true);
        if (!e.fields) toast.error(e.message);
      }
    },
  });
  const resend = useMutation({
    mutationFn: (id: string) => post<{ invite: Invite; mail: MailInfo }>(`/api/intake-invites/${id}/resend`),
    onSuccess: (r) => {
      setResult(r);
      setExisting(null);
      void qc.invalidateQueries({ queryKey: ['intake-invites'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('errors.generic')),
  });
  const reset = () => {
    setF(empty);
    setErrors({});
    setExisting(null);
    setResult(null);
    setMore(false);
  };
  const close = () => {
    reset();
    onClose();
  };
  const valid = f.firstName.trim() && f.lastName.trim() && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim());
  const defaultMessage = t(f.locale === 'en' ? 'invites.defaultMessageEn' : 'invites.defaultMessage', { company: f.company.trim() || t(f.locale === 'en' ? 'invites.yourBusinessEn' : 'invites.yourBusiness') });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && close()}
      size="lg"
      title={result ? (result.mail.status === 'sent' ? t('invites.doneSentTitle') : t('invites.doneLinkTitle')) : shop ? t('invites.shopTitle') : t('invites.title')}
      description={result ? undefined : shop ? t('invites.shopSubtitle') : t('invites.subtitle')}
      footer={
        result ? (
          <>
            <Button variant="ghost" onClick={reset}>
              {shop ? <Store /> : <UserPlus />}
              {shop ? t('invites.anotherShop') : t('invites.another')}
            </Button>
            <Button variant="primary" onClick={close}>
              {t('common.done')}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={close}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" loading={create.isPending} disabled={!valid || !!existing} onClick={() => create.mutate(false)}>
              {emailOn ? <Send /> : <ExternalLink />}
              {emailOn ? t('invites.send') : t('invites.createLink')}
            </Button>
          </>
        )
      }
    >
      {result ? (
        <InviteResult result={result} share={share} shop={shop} />
      ) : (
        <div className="grid gap-4">
          {shop && <ShopSteps />}
          {mail && !mail.configured && (
            <div className="flex gap-3 rounded-xl border border-line bg-surface-2 p-3 text-sm">
              <Info className="mt-0.5 size-4 shrink-0 text-accent-text" />
              <p className="text-muted">{t('invites.noMailYet')}</p>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('invites.f.firstName')} required error={errors.firstName}>
              {(id) => <Input id={id} value={f.firstName} onChange={(e) => set('firstName', e.target.value)} autoFocus autoComplete="off" />}
            </Field>
            <Field label={t('invites.f.lastName')} required error={errors.lastName}>
              {(id) => <Input id={id} value={f.lastName} onChange={(e) => set('lastName', e.target.value)} autoComplete="off" />}
            </Field>
          </div>
          <Field label={t('invites.f.email')} required error={errors.email}>
            {(id) => <Input id={id} type="email" inputMode="email" value={f.email} onChange={(e) => set('email', e.target.value)} placeholder="nome@esempio.it" autoComplete="off" />}
          </Field>
          {existing && (
            <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="grid gap-3 rounded-xl border border-[color-mix(in_oklch,var(--warning)_40%,transparent)] bg-warning-soft p-3 text-sm">
              <p className="font-medium">{t('invites.existing')}</p>
              <div className="flex flex-wrap gap-2">
                {mail?.configured && (
                  <Button size="sm" variant="primary" loading={resend.isPending} onClick={() => resend.mutate(existing)}>
                    <RefreshCw />
                    {t('invites.resendExisting')}
                  </Button>
                )}
                <Button size="sm" variant="secondary" loading={create.isPending} onClick={() => create.mutate(true)}>
                  {t('invites.createAnyway')}
                </Button>
              </div>
            </motion.div>
          )}
          <button
            type="button"
            onClick={() => setMore((o) => !o)}
            aria-expanded={more}
            className="flex w-fit items-center gap-1.5 text-sm font-medium text-accent-text hover:underline"
          >
            <ChevronDown className={cn('size-4 transition-transform', more && 'rotate-180')} />
            {more ? t('invites.lessOptions') : t('invites.moreOptions')}
          </button>
          {more && (
            <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('invites.f.phone')} hint={t('invites.f.phoneHint')} error={errors.phone}>
                  {(id, h) => <Input id={id} aria-describedby={h} type="tel" inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="+39 333 123 4567" autoComplete="off" />}
                </Field>
                <Field label={t('invites.f.company')} hint={t('invites.f.companyHint')}>
                  {(id, h) => <Input id={id} aria-describedby={h} value={f.company} onChange={(e) => set('company', e.target.value)} autoComplete="off" />}
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label={t('invites.f.language')}>
                  {() => (
                    <div className="flex rounded-[10px] border border-line bg-surface p-0.5" role="radiogroup">
                      {(['it', 'en'] as const).map((l) => (
                        <button key={l} type="button" role="radio" aria-checked={f.locale === l} onClick={() => set('locale', l)} className={cn('h-8 flex-1 rounded-lg text-[13px] font-medium transition-colors', f.locale === l ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg')}>
                          {t(`invites.lang.${l}`)}
                        </button>
                      ))}
                    </div>
                  )}
                </Field>
                {canAssign && (
                  <Field label={t('invites.f.owner')} hint={t('invites.f.ownerHint')}>
                    {(id, h) => (
                      <Select id={id} aria-describedby={h} value={f.ownerId} onChange={(e) => set('ownerId', e.target.value)}>
                        <option value="">{t('invites.f.ownerMe')}</option>
                        {meta?.people
                          .filter((p) => p.id !== session?.user?.id && (p.roles.includes('deal_manager') || p.roles.includes('hq_admin') || p.roles.includes('owner')))
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                      </Select>
                    )}
                  </Field>
                )}
              </div>
              <Field label={t('invites.f.message')} hint={t('invites.f.messageHint')} error={errors.message}>
                {(id, h) => <Textarea id={id} aria-describedby={h} rows={3} value={f.message} onChange={(e) => set('message', e.target.value)} placeholder={defaultMessage} />}
              </Field>
              {mail?.configured && (
                <label className="flex items-center gap-2.5 text-sm">
                  <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={f.sendEmail} onChange={(e) => set('sendEmail', e.target.checked)} />
                  <span>{t('invites.f.sendEmail')}</span>
                </label>
              )}
              <EmailPreview locale={f.locale} firstName={f.firstName} lastName={f.lastName} message={f.message.trim() || defaultMessage} sender={session?.user?.name ?? ''} />
            </motion.div>
          )}
          {emailOn && mail?.from && (
            <p className="flex items-center gap-2 text-xs text-muted">
              <Mail className="size-3.5 shrink-0" />
              {t('invites.from', { from: mail.from })}
            </p>
          )}
          {shop && onManual && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-sm">
              <span className="text-muted">{t('invites.manualQuestion')}</span>
              <Button size="sm" variant="ghost" onClick={() => (reset(), onManual())}>
                <PenLine />
                {t('invites.manual')}
              </Button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

/** Three steps, so it is clear what happens after pressing Send. */
function ShopSteps() {
  const { t } = useTranslation();
  const steps = [
    [Send, t('invites.shopStep1')],
    [PenLine, t('invites.shopStep2')],
    [Store, t('invites.shopStep3')],
  ] as const;
  return (
    <ol className="grid gap-2 rounded-xl border border-line bg-surface-2 p-3 sm:grid-cols-3">
      {steps.map(([Icon, text], i) => (
        <li key={i} className="flex items-start gap-2.5 text-[13px] leading-snug">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-text">
            <Icon className="size-3.5" />
          </span>
          <span className="pt-1 text-muted">
            <span className="font-semibold text-fg">{i + 1}.</span> {text}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A faithful small preview of the email, so the sender knows exactly what the shop will read. */
function EmailPreview({ locale, firstName, lastName, message, sender }: { locale: 'it' | 'en'; firstName: string; lastName: string; message: string; sender: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const en = locale === 'en';
  const full = `${firstName || t('invites.f.firstName')} ${lastName || t('invites.f.lastName')}`;
  return (
    <div className="rounded-xl border border-line">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between px-3 py-2.5 text-sm font-medium" aria-expanded={open}>
        <span className="flex items-center gap-2">
          <Mail className="size-4 text-muted" />
          {t('invites.preview')}
        </span>
        <span className="text-xs text-muted">{open ? t('common.hide') : t('common.show')}</span>
      </button>
      {open && (
        <div className="border-t border-line bg-[#f2f5f3] p-3">
          <div className="overflow-hidden rounded-xl bg-white text-[13px] leading-relaxed text-[#27302b] shadow-sm">
            <div className="bg-[#0f3b24] px-5 py-3.5 text-white">
              <img src="/brand/otofarma-logo-white.png" alt="OTOFARMA HOLDING" className="h-5 w-auto" />
              <div className="mt-1.5 text-[10px] uppercase tracking-[0.15em] text-[#a9d5b8]">Holding · Business Development &amp; {en ? 'Acquisition' : 'Acquisizioni'}</div>
            </div>
            <div className="grid gap-2.5 px-5 py-4">
              <p>{en ? `Dear ${full},` : `Gentile ${full},`}</p>
              <p className="whitespace-pre-line">{message}</p>
              <p>{en ? 'It takes about 3 minutes, and your contact details are already filled in.' : 'Bastano circa 3 minuti e i Suoi dati di contatto sono già inseriti.'}</p>
              <span className="w-fit rounded-lg bg-[#1d7a45] px-4 py-2 font-semibold text-white">{en ? 'Fill in the form' : 'Compila il modulo'} →</span>
              <p className="text-xs text-[#5d6862]">{en ? 'This link is personal and stays open for 30 days.' : 'Il link è personale ed è valido 30 giorni.'}</p>
              <p>
                {en ? 'Kind regards,' : 'Cordiali saluti,'}
                <br />
                <strong>{sender}</strong>
                <br />
                Otofarma Holding
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function InviteResult({ result, share, shop }: { result: { invite: Invite; mail: MailInfo }; share: ReturnType<typeof useShare>; shop: boolean }) {
  const { t } = useTranslation();
  const { invite, mail } = result;
  const sent = mail.status === 'sent';
  return (
    <div className="grid gap-5">
      <div className="flex items-start gap-4">
        <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }} className={cn('grid size-14 shrink-0 place-items-center rounded-2xl', sent ? 'bg-success-soft text-success' : mail.status === 'failed' ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent-text')}>
          {sent ? <MailCheck className="size-7" /> : mail.status === 'failed' ? <MailWarning className="size-7" /> : <CheckCircle2 className="size-7" />}
        </motion.div>
        <div className="grid gap-1">
          <p className="font-semibold">
            {invite.firstName} {invite.lastName}
          </p>
          <p className="text-sm text-muted">
            {sent ? t('invites.doneSentBody', { email: invite.email }) : mail.status === 'failed' ? t('invites.doneFailedBody') : t('invites.doneLinkBody')}
          </p>
          {mail.status === 'failed' && mail.error && <p className="text-xs text-danger">{mail.error}</p>}
        </div>
      </div>
      <div className="grid gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-subtle">{t('invites.personalLink')}</span>
        <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-2 p-1.5 pl-3">
          <code className="min-w-0 flex-1 truncate text-[13px]">{invite.url}</code>
          <Button size="sm" variant="secondary" onClick={() => share.copy(invite)}>
            <Copy />
            {t('invites.copy')}
          </Button>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant={sent ? 'secondary' : 'primary'} onClick={() => share.whatsapp(invite)}>
          <MessageCircle />
          {invite.phone ? t('invites.whatsappTo', { name: invite.firstName }) : t('invites.whatsapp')}
        </Button>
        <Button variant="secondary" onClick={() => share.mailto(invite)}>
          <Mail />
          {t('invites.ownEmail')}
        </Button>
      </div>
      <p className="text-xs text-muted">{shop ? t('invites.whatHappensNextShop') : t('invites.whatHappensNext')}</p>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------
// Sent invitations

export function InvitesSheet({ open, onClose, onNew, target }: { open: boolean; onClose: () => void; onNew: () => void; target?: InviteTarget }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const share = useShare();
  const [status, setStatus] = useState<'open' | 'completed' | 'all'>('open');
  const [q, setQ] = useState('');
  const { data, isLoading } = useInvites(status, q.trim(), open, target);
  const shopList = target === 'shop';
  const refresh = () => void qc.invalidateQueries({ queryKey: ['intake-invites'] });
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
      refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t('errors.generic'));
    }
  };
  const tabs = useMemo(
    () =>
      [
        ['open', data?.counts.open],
        ['completed', data?.counts.completed],
        ['all', data?.counts.all],
      ] as const,
    [data],
  );

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => !o && onClose()}
      width={680}
      title={shopList ? t('invites.shopListTitle') : t('invites.listTitle')}
      description={shopList ? t('invites.shopListSubtitle') : t('invites.listSubtitle')}
      footer={
        <Button variant="primary" onClick={onNew}>
          {shopList ? <Store /> : <Send />}
          {shopList ? t('invites.newShop') : t('invites.new')}
        </Button>
      }
    >
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-[10px] border border-line bg-surface p-0.5">
            {tabs.map(([k, n]) => (
              <button key={k} type="button" onClick={() => setStatus(k)} aria-pressed={status === k} className={cn('flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors', status === k ? 'bg-surface-3 text-fg' : 'text-muted hover:text-fg')}>
                {t(`invites.tab.${k}`)}
                {n !== undefined && <span className="tabular text-xs opacity-60">{n}</span>}
              </button>
            ))}
          </div>
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('invites.search')} className="h-9 pl-9" aria-label={t('invites.search')} />
          </div>
        </div>
        {data && !data.mail.configured && (
          <div className="flex gap-3 rounded-xl border border-line bg-surface-2 p-3 text-xs text-muted">
            <Info className="size-4 shrink-0 text-accent-text" />
            {t('invites.noMailYetShort')}
          </div>
        )}
        {isLoading ? (
          <Skeleton className="h-60 rounded-2xl" />
        ) : !data?.invites.length ? (
          <EmptyState icon={<Send className="size-5" />} title={q ? t('invites.noneFound') : t(`invites.empty.${status}`)} body={q ? undefined : t('invites.emptyBody')} />
        ) : (
          <ul className="grid gap-2.5">
            {data.invites.map((inv, n) => (
              <motion.li key={inv.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(n * 0.02, 0.2) }} className="card flex items-start gap-3 p-3.5">
                <Avatar name={`${inv.firstName} ${inv.lastName}`} size={38} src={null} />
                <div className="grid min-w-0 flex-1 gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">
                      {inv.firstName} {inv.lastName}
                    </span>
                    <InviteStatusBadge status={inv.status} />
                  </div>
                  <span className="truncate text-xs text-muted">
                    {[inv.email, inv.company, inv.phone].filter(Boolean).join(' · ')}
                  </span>
                  <Timeline inv={inv} />
                  {inv.status === 'failed' && inv.emailError && <span className="text-xs text-danger">{inv.emailError}</span>}
                  {(inv.deal || inv.shop) && (
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {inv.shop && (
                        <Link to={`/hq/locations/${inv.shop.id}`} onClick={onClose} className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-success-soft px-2.5 py-1 text-xs font-semibold text-success hover:underline">
                          <Store className="size-3.5" />
                          {inv.shop.code} · {inv.shop.name}
                        </Link>
                      )}
                      {inv.deal && (
                        <Link to={`/hq/deals/${inv.deal.id}`} onClick={onClose} className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-success-soft px-2.5 py-1 text-xs font-semibold text-success hover:underline">
                          <CheckCircle2 className="size-3.5" />
                          {inv.deal.number} · {inv.deal.name}
                        </Link>
                      )}
                    </div>
                  )}
                  {!inv.shop && inv.target === 'shop' && inv.status !== 'completed' && (
                    <span className="inline-flex w-fit items-center gap-1 text-[11px] font-medium text-subtle">
                      <Store className="size-3" />
                      {t('invites.newShopTag')}
                    </span>
                  )}
                </div>
                {!['completed', 'revoked'].includes(inv.status) && (
                  <Menu>
                    <MenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={t('common.moreActions')}>
                        <MoreHorizontal />
                      </Button>
                    </MenuTrigger>
                    <MenuContent>
                      <MenuItem onSelect={() => share.copy(inv)}>
                        <Copy />
                        {t('invites.copyLink')}
                      </MenuItem>
                      <MenuItem onSelect={() => share.whatsapp(inv)}>
                        <MessageCircle />
                        {t('invites.whatsapp')}
                      </MenuItem>
                      <MenuItem onSelect={() => share.mailto(inv)}>
                        <Mail />
                        {t('invites.ownEmail')}
                      </MenuItem>
                      {data.mail.configured && (
                        <MenuItem onSelect={() => act(() => post(`/api/intake-invites/${inv.id}/resend`), t('invites.resent', { email: inv.email }))}>
                          <RefreshCw />
                          {inv.emailStatus === 'sent' ? t('invites.resend') : t('invites.sendEmailNow')}
                        </MenuItem>
                      )}
                      <MenuItem onSelect={() => act(() => post(`/api/intake-invites/${inv.id}/extend`), t('invites.extended'))}>
                        <CalendarPlus />
                        {t('invites.extend')}
                      </MenuItem>
                      <MenuSeparator />
                      <MenuItem
                        danger
                        onSelect={async () => {
                          const ok = await confirm({ title: t('invites.revokeTitle', { name: inv.firstName }), body: t('invites.revokeBody'), confirmLabel: t('invites.revoke'), danger: true });
                          if (ok) await act(() => post(`/api/intake-invites/${inv.id}/revoke`), t('invites.revoked'));
                        }}
                      >
                        <Ban />
                        {t('invites.revoke')}
                      </MenuItem>
                    </MenuContent>
                  </Menu>
                )}
              </motion.li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}

function Timeline({ inv }: { inv: Invite }) {
  const { t } = useTranslation();
  const steps: ReactNode[] = [t('invites.tl.created', { when: relative(inv.createdAt), by: inv.createdByName ?? '—' })];
  if (inv.emailSentAt) steps.push(t('invites.tl.emailed', { when: relative(inv.emailSentAt) }));
  if (inv.openedAt) steps.push(t('invites.tl.opened', { when: relative(inv.openedAt) }));
  if (inv.completedAt) steps.push(t('invites.tl.completed', { when: relative(inv.completedAt) }));
  else if (inv.revokedAt) steps.push(t('invites.tl.revoked', { when: relative(inv.revokedAt) }));
  else steps.push(new Date(inv.expiresAt) < new Date() ? t('invites.tl.expired', { when: date(inv.expiresAt) }) : t('invites.tl.until', { when: date(inv.expiresAt) }));
  return (
    <span className="text-xs text-subtle">
      {steps.map((s, i) => (
        <span key={i}>
          {i > 0 && ' · '}
          {s}
        </span>
      ))}
    </span>
  );
}
