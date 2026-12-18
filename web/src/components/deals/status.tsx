import { COMPLETED_STATUSES, DEAL_STATUSES, STATUS_PHASES, TERMINAL_STATUSES, WORKING_STATUSES } from '@oto/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, PartyPopper, PauseCircle, RotateCcw, XCircle } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Dialog, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/overlay';
import { ApiError, post } from '@/lib/api';
import i18n from '@/lib/i18n';
import { useMeta, useSession } from '@/lib/session';
import { cn } from '@/lib/utils';

/** One colour per status, light enough for a column and readable as text. Phases share a family of hues. */
export const STATUS_HUE: Record<string, string> = {
  new: 'oklch(0.62 0.15 255)',
  evaluation: 'oklch(0.64 0.12 228)',
  contacted: 'oklch(0.64 0.11 205)',
  negotiation: 'oklch(0.62 0.12 182)',
  mandate_sent: 'oklch(0.7 0.14 82)',
  mandate_completed: 'oklch(0.67 0.15 62)',
  financial_review: 'oklch(0.6 0.16 300)',
  agreement_approved: 'oklch(0.58 0.17 330)',
  affiliation_completed: 'oklch(0.6 0.15 152)',
  acquisition_completed: 'oklch(0.54 0.13 165)',
  suspended: 'oklch(0.62 0.02 262)',
  closed: 'oklch(0.6 0.17 25)',
};

export type DealStatusCode = (typeof DEAL_STATUSES)[number];

/** A status pill: tinted background and a dot in the status colour. */
export function StatusBadge({ status, full, className }: { status: string; full?: boolean; className?: string }) {
  const { t } = useTranslation();
  const hue = STATUS_HUE[status] ?? 'var(--muted)';
  return (
    <span
      className={cn('inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold', className)}
      style={{ background: `color-mix(in oklch, ${hue} 14%, transparent)`, color: `color-mix(in oklch, ${hue} 72%, var(--fg))` }}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: hue }} />
      <span className="truncate">{full ? t(`dealStatus.${status}`) : t(`dealStatusShort.${status}`)}</span>
    </span>
  );
}

/** What a deal needs for a status change (as the list and the deal page both know it). */
export interface StatusDeal {
  id: string;
  name: string;
  lockVersion: number;
  ownerId: string | null;
  status: string;
  stage: string;
  priorStatus?: string | null;
  dealModel?: string | null;
  duplicateReview?: string;
}

type DialogKind = 'suspend' | 'close' | 'complete' | 'reopen';

/** Suspending, closing, completing and reopening ask for their reasons; moving between working statuses does not. */
export function dialogFor(deal: StatusDeal, target: string): DialogKind | null {
  if (target === 'suspended') return 'suspend';
  if (target === 'closed') return 'close';
  if ((COMPLETED_STATUSES as readonly string[]).includes(target)) return 'complete';
  if ((TERMINAL_STATUSES as readonly string[]).includes(deal.status)) return 'reopen';
  return null;
}

/** Which statuses the signed-in person may move a deal to (the server checks again, with the deal's scope). */
export function useStatusRights() {
  const { data: session } = useSession();
  const has = (p: string) => !!session?.permissions?.includes(p as never);
  const edit = has('deal.edit') || has('deal.advance');
  return {
    any: edit || has('deal.hold') || has('deal.close'),
    can(deal: StatusDeal, target: string): boolean {
      if (deal.status === target) return false;
      const kind = dialogFor(deal, target);
      if (kind === 'suspend') return has('deal.hold') && !(TERMINAL_STATUSES as readonly string[]).includes(deal.status);
      if (kind === 'close') return has('deal.hold') && deal.status !== 'closed' && !(COMPLETED_STATUSES as readonly string[]).includes(deal.status);
      if (kind === 'complete') return has('deal.close') && !(TERMINAL_STATUSES as readonly string[]).includes(deal.status) && deal.duplicateReview !== 'pending';
      if (kind === 'reopen') return deal.status === 'suspended' ? has('deal.hold') || has('deal.reopen') : has('deal.reopen');
      return edit;
    },
    /** Why the welcome statuses can't be picked, when they can't. */
    completeBlock(deal: StatusDeal): 'role' | 'duplicate' | null {
      if ((TERMINAL_STATUSES as readonly string[]).includes(deal.status)) return null;
      if (!has('deal.close')) return 'role';
      if (deal.duplicateReview === 'pending') return 'duplicate';
      return null;
    },
  };
}

interface Pending {
  deal: StatusDeal;
  target: string;
  kind: DialogKind;
}

function explain(e: unknown) {
  if (!(e instanceof ApiError)) return toast.error(i18n.t('errors.generic'));
  if (e.code === 'conflict') return toast.error(i18n.t('errors.conflict'), { description: i18n.t('errors.conflictBody') });
  if (e.status === 403) return toast.error(i18n.t('errors.forbidden'));
  if (e.code === 'invalid' && e.fields) return; // shown in the dialog
  toast.error(e.message);
}

/**
 * Changing a deal's status from anywhere (board drag, the deal page's menu or its progress track).
 * Simple moves happen at once, with the card moving before the server answers; the others open a short dialog.
 */
export function useStatusChange() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [pending, setPending] = useState<Pending | null>(null);
  const run = useMutation({
    meta: { silent: true },
    mutationFn: (v: { deal: StatusDeal; target: string; extra?: Record<string, unknown> }) =>
      post<{ status: string; lockVersion: number }>(`/api/deals/${v.deal.id}/status`, { lockVersion: v.deal.lockVersion, status: v.target, ...v.extra }),
    onMutate: ({ deal, target, extra }) => {
      if (extra) return;
      // Move the card straight away; the list refreshes from the server afterwards.
      qc.setQueriesData<unknown>({ queryKey: ['deals'] }, (old: unknown) => (Array.isArray(old) ? old.map((d: { id: string }) => (d.id === deal.id ? { ...d, status: target } : d)) : old));
    },
    onSuccess: (_r, { deal, target }) => {
      toast.success(t('deals.movedToStatus', { name: deal.name, status: t(`dealStatusShort.${target}`) }));
      setPending(null);
    },
    onError: explain,
    onSettled: (_r, _e, { deal }) => {
      void qc.invalidateQueries({ queryKey: ['deals'] });
      void qc.invalidateQueries({ queryKey: ['deal', deal.id] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['buying'] });
    },
  });
  const request = (deal: StatusDeal, target: string) => {
    if (deal.status === target) return;
    const kind = dialogFor(deal, target);
    if (kind) setPending({ deal, target, kind });
    else run.mutate({ deal, target });
  };
  const dialog = <StatusDialog pending={pending} busy={run.isPending} onClose={() => setPending(null)} onSubmit={(extra) => pending && run.mutate({ deal: pending.deal, target: pending.target, extra })} error={run.error} />;
  return { request, dialog, busy: run.isPending };
}

const today = () => new Date().toLocaleDateString('sv-SE');
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('sv-SE');

function StatusDialog({ pending, busy, onClose, onSubmit, error }: { pending: Pending | null; busy: boolean; onClose: () => void; onSubmit: (extra: Record<string, unknown>) => void; error: unknown }) {
  const { t } = useTranslation();
  const { data: meta } = useMeta();
  const { data: session } = useSession();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [reviewOwnerId, setReviewOwnerId] = useState('');
  const [reviewOn, setReviewOn] = useState(inDays(14));
  const [decidedOn, setDecidedOn] = useState(today());
  useEffect(() => {
    if (!pending) return;
    setReason('');
    setNote('');
    // Whoever owns the deal reviews the pause; when nobody does yet, the person pausing it.
    setReviewOwnerId(pending.deal.ownerId ?? session?.user?.id ?? '');
    setReviewOn(inDays(14));
    setDecidedOn(today());
  }, [pending, session?.user?.id]);
  const fields = error instanceof ApiError && error.fields ? error.fields : {};
  if (!pending) return null;
  const { deal, target, kind } = pending;
  const statusName = t(`dealStatus.${target}`);
  const icon = { suspend: <PauseCircle />, close: <XCircle />, complete: <PartyPopper />, reopen: <RotateCcw /> }[kind];
  const ready = kind === 'suspend' ? reason.trim().length >= 3 && !!reviewOwnerId && !!reviewOn : kind === 'close' ? reason.trim().length >= 3 && !!decidedOn : kind === 'complete' ? !!decidedOn : note.trim().length >= 3;
  const submit = () => {
    if (!ready) return;
    if (kind === 'suspend') onSubmit({ reason: reason.trim(), reviewOwnerId, reviewOn });
    else if (kind === 'close') onSubmit({ reason: reason.trim(), decidedOn });
    else if (kind === 'complete') onSubmit({ decidedOn, ...(note.trim().length >= 3 ? { note: note.trim() } : {}) });
    else onSubmit({ note: note.trim() });
  };
  const body: Record<DialogKind, string> = {
    suspend: t('statusDialog.suspendBody'),
    close: t('statusDialog.closeBody'),
    complete: t('statusDialog.completeBody'),
    reopen: t('statusDialog.reopenBody', { status: statusName }),
  };
  const confirm: Record<DialogKind, string> = { suspend: t('statusDialog.suspend'), close: t('statusDialog.close'), complete: t('statusDialog.complete'), reopen: t('statusDialog.reopen') };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={kind === 'reopen' ? t('statusDialog.reopenTitle') : t('statusDialog.title', { name: deal.name, status: statusName })}
      description={body[kind]}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant={kind === 'close' ? 'danger' : 'primary'} loading={busy} disabled={!ready} onClick={submit}>
            {icon}
            {confirm[kind]}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex items-center gap-2 text-sm">
          <StatusBadge status={deal.status} />
          <span className="text-subtle">→</span>
          <StatusBadge status={target} />
        </div>
        {(kind === 'suspend' || kind === 'close') && (
          <Field label={t('deal.reason')} required error={fields.reason}>
            {(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />}
          </Field>
        )}
        {kind === 'suspend' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('deal.reviewOwner')} required error={fields.reviewOwnerId}>
              {(id) => (
                <Select id={id} value={reviewOwnerId} onChange={(e) => setReviewOwnerId(e.target.value)}>
                  <option value="">{t('common.choose')}</option>
                  {meta?.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('deal.reviewOn')} required error={fields.reviewOn}>
              {(id) => <Input id={id} type="date" min={today()} value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} />}
            </Field>
          </div>
        )}
        {kind === 'close' && (
          <Field label={t('deal.decidedOn')} required error={fields.decidedOn}>
            {(id) => <Input id={id} type="date" max={today()} value={decidedOn} onChange={(e) => setDecidedOn(e.target.value)} />}
          </Field>
        )}
        {kind === 'complete' && (
          <>
            <Field label={t('statusDialog.completedOn')} required error={fields.decidedOn}>
              {(id) => <Input id={id} type="date" max={today()} value={decidedOn} onChange={(e) => setDecidedOn(e.target.value)} className="max-w-[200px]" />}
            </Field>
            <Field label={t('statusDialog.noteOptional')}>{(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          </>
        )}
        {kind === 'reopen' && (
          <Field label={t('deal.note')} required error={fields.note}>
            {(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />}
          </Field>
        )}
      </form>
    </Dialog>
  );
}

/** The deal page's status control: the current status, and every status grouped by Miko's phases. */
export function StatusMenu({ deal, onPick, disabled }: { deal: StatusDeal; onPick: (status: string) => void; disabled?: boolean }) {
  const { t } = useTranslation();
  const rights = useStatusRights();
  const block = rights.completeBlock(deal);
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled}>
          {t('deals.changeStatus')}
          <ChevronDown />
        </Button>
      </MenuTrigger>
      <MenuContent align="end" className="scroll-thin max-h-[min(85vh,var(--radix-dropdown-menu-content-available-height))] w-[320px] overflow-y-auto">
        {STATUS_PHASES.map((phase, i) => (
          <PhaseGroup key={phase.id} first={i === 0} label={t(`statusPhase.${phase.id}`)}>
            {phase.id === 'welcome' && block && <p className="px-2.5 pb-1 text-xs leading-snug text-subtle">{block === 'role' ? t('statusDialog.completeNeedsApprover') : t('statusDialog.completeBlockedDuplicate')}</p>}
            {phase.statuses.map((s) => {
              const current = deal.status === s;
              return (
                <MenuItem key={s} onSelect={() => onPick(s)} disabled={current || !rights.can(deal, s)}>
                  <span className="size-2 shrink-0 rounded-full" style={{ background: STATUS_HUE[s] }} />
                  <span className={cn('flex-1', current && 'font-semibold')}>{t(`dealStatus.${s}`)}</span>
                  {current && <Check className="text-accent-text" />}
                </MenuItem>
              );
            })}
          </PhaseGroup>
        ))}
      </MenuContent>
    </Menu>
  );
}

function PhaseGroup({ label, first, children }: { label: string; first: boolean; children: ReactNode }) {
  return (
    <>
      {!first && <MenuSeparator />}
      <MenuLabel>{label}</MenuLabel>
      {children}
    </>
  );
}

/**
 * Where the negotiation stands, as a track of Miko's working statuses ending in the welcome. Steps the person
 * may move to are buttons. A suspended or closed deal shows where it stopped.
 */
export function StatusTrack({ deal, onPick }: { deal: StatusDeal; onPick: (status: string) => void }) {
  const { t } = useTranslation();
  const rights = useStatusRights();
  const completed = (COMPLETED_STATUSES as readonly string[]).includes(deal.status);
  const stopped = deal.status === 'suspended' || deal.status === 'closed';
  const reached = stopped ? (deal.priorStatus ?? 'new') : completed ? 'agreement_approved' : deal.status;
  const idx = WORKING_STATUSES.indexOf(reached as never);
  const steps = [...WORKING_STATUSES, completed ? deal.status : (deal.dealModel === 'share_purchase' || deal.dealModel === 'asset_purchase' ? 'acquisition_completed' : 'affiliation_completed')];
  return (
    <ol className="scroll-thin flex items-stretch gap-1 overflow-x-auto pb-1" aria-label={t('deal.progress')}>
      {steps.map((s, i) => {
        const isFinal = i === steps.length - 1;
        const done = completed ? true : i < idx;
        const current = completed ? isFinal : i === idx;
        const clickable = !current && rights.can(deal, s);
        const hue = STATUS_HUE[s]!;
        return (
          <li key={s} className="min-w-[112px] flex-1">
            <button
              type="button"
              disabled={!clickable}
              onClick={() => onPick(s)}
              aria-current={current ? 'step' : undefined}
              title={t(`dealStatus.${s}`)}
              className={cn(
                'group grid h-full w-full gap-1.5 rounded-xl px-2.5 pb-2 pt-2.5 text-left transition-colors',
                clickable && 'hover:bg-surface-2',
                current && !stopped && 'bg-surface-2',
                !clickable && 'cursor-default',
              )}
            >
              <span className="h-1.5 w-full overflow-hidden rounded-full bg-surface-3">
                <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: done || current ? '100%' : '0%', background: stopped ? 'var(--line-strong)' : hue }} />
              </span>
              <span className={cn('flex items-center gap-1 text-[11.5px] leading-tight', current ? 'font-semibold text-fg' : done ? 'text-muted' : 'text-subtle')}>
                {done && !current && <Check className="size-3 shrink-0 text-success" strokeWidth={3} />}
                <span className="line-clamp-2">{t(`dealStatusShort.${s}`)}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
