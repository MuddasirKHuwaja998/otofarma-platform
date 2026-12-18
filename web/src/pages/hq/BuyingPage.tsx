import { BUSINESS_TYPES, BUY_STEPS, completedStatusFor, type BuyStep } from '@oto/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  ChevronLeft,
  Clock,
  ExternalLink,
  Mail,
  MessageSquarePlus,
  MoreHorizontal,
  PartyPopper,
  PauseCircle,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Store,
  XCircle,
} from 'lucide-react';
import { m as motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { StatusBadge, STATUS_HUE, useStatusChange, type StatusDeal } from '@/components/deals/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState, PageHeader, Skeleton } from '@/components/ui/misc';
import { Dialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/overlay';
import { ApiError, get, patch, post } from '@/lib/api';
import { date, relative } from '@/lib/format';
import { cn } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Data

type Step = BuyStep | 'outside';
interface BuyItem {
  id: string;
  number: string;
  name: string;
  businessType: string | null;
  dealModel: string | null;
  town: string;
  province: string | null;
  owner: { id: string; name: string | null } | null;
  stage: string;
  status: string;
  priorStatus: string | null;
  step: Step;
  statusChangedAt: string;
  daysInStep: number;
  nextActionText: string | null;
  nextActionDue: string | null;
  contact: { name: string; phone: string | null; email: string | null } | null;
  lastNote: { kind: string; body: string; at: string } | null;
  closedAt: string | null;
  createdAt: string;
  lockVersion: number;
  open: boolean;
  paused: boolean;
  flags: { overdue: boolean; stale: boolean; duplicate: boolean };
  next: string | null;
  previous: string | null;
  can: { move: boolean; complete: boolean; pause: boolean; close: boolean; resume: boolean; note: boolean };
}
interface BuyData {
  counts: { active: number; attention: number; agreement: number; paused: number; done: number; doneThisYear: number; closed: number; byStep: Record<string, number>; all: number };
  items: BuyItem[];
  canCreate: boolean;
}
const VIEWS = ['active', 'attention', 'paused', 'done', 'closed'] as const;
type View = (typeof VIEWS)[number];

/** The most common kinds of shop first; the rest follow alphabetically in the form. */
const COMMON_TYPES = ['pharmacy', 'optical', 'hearing_care', 'parapharmacy', 'pharmacy_point'];

const isoIn = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString('sv-SE');
const todayIso = () => new Date().toLocaleDateString('sv-SE');
const STEP_HUE: Record<BuyStep, string> = {
  registration: STATUS_HUE.new!,
  evaluation: STATUS_HUE.contacted!,
  mandate: STATUS_HUE.mandate_sent!,
  financial: STATUS_HUE.financial_review!,
  agreement: STATUS_HUE.agreement_approved!,
  welcome: STATUS_HUE.acquisition_completed!,
};

function useRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['buying'] });
    void qc.invalidateQueries({ queryKey: ['deals'] });
    void qc.invalidateQueries({ queryKey: ['home'] });
  };
}

function apiMessage(e: unknown, fallback: string) {
  if (e instanceof ApiError) return e.status === 409 ? fallback : e.message;
  return fallback;
}

// ---------------------------------------------------------------------------
// Page

/**
 * "Shops I'm buying": Miko's day-to-day view of the acquisitions. One list, each shop with where it stands on the
 * six-step path, the next thing to do and one button to move on. The full deal file is one click away.
 */
export function BuyingPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const view = (VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'active';
  const stepFilter = params.get('step') as BuyStep | null;
  const [q, setQ] = useState(params.get('q') ?? '');
  const [query, setQuery] = useState(q);
  useEffect(() => {
    const id = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);
  const { data, isLoading } = useQuery({ queryKey: ['buying', view, query], queryFn: () => get<BuyData>(`/api/buying?view=${view}${query ? `&q=${encodeURIComponent(query)}` : ''}`), placeholderData: (p) => p });
  const [adding, setAdding] = useState(params.get('add') === '1');
  useEffect(() => {
    if (params.get('add') === '1') {
      const next = new URLSearchParams(params);
      next.delete('add');
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [moving, setMoving] = useState<{ item: BuyItem; target: string } | null>(null);
  const [noting, setNoting] = useState<BuyItem | null>(null);
  const [completing, setCompleting] = useState<BuyItem | null>(null);
  const status = useStatusChange();
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const items = useMemo(() => (data?.items ?? []).filter((i) => !stepFilter || i.step === stepFilter), [data, stepFilter]);
  const asDeal = (i: BuyItem): StatusDeal => ({ id: i.id, name: i.name, lockVersion: i.lockVersion, ownerId: i.owner?.id ?? null, status: i.status, stage: i.stage, priorStatus: i.priorStatus, dealModel: i.dealModel, duplicateReview: i.flags.duplicate ? 'pending' : 'none' });

  return (
    <div className="grid grid-cols-[minmax(0,1fr)]">
      <PageHeader
        eyebrow={t('buy.eyebrow')}
        title={t('buy.title')}
        subtitle={t('buy.subtitle')}
        actions={
          data?.canCreate ? (
            <Button variant="primary" size="lg" onClick={() => setAdding(true)}>
              <Plus />
              {t('buy.add')}
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        <Journey counts={data?.counts} active={stepFilter} onPick={(s) => set(stepFilter === s ? { step: null, view: null } : { step: s, view: s === 'welcome' ? 'done' : null })} />

        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:flex sm:flex-wrap sm:items-center">
          <div className="scroll-thin -mx-1 flex gap-1 overflow-x-auto px-1" role="tablist" aria-label={t('buy.views')}>
            {VIEWS.map((v) => {
              const n = data ? (v === 'active' ? data.counts.active : v === 'attention' ? data.counts.attention : v === 'paused' ? data.counts.paused : v === 'done' ? data.counts.done : data.counts.closed) : undefined;
              return (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => set({ view: v === 'active' ? null : v, step: null })}
                  className={cn(
                    'flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors',
                    view === v ? 'border-accent bg-accent-soft text-fg' : 'border-line bg-surface text-muted hover:bg-surface-2 hover:text-fg',
                    v === 'attention' && !!n && view !== v && 'border-warning/50 text-fg',
                  )}
                >
                  {v === 'attention' && !!n && <AlertTriangle className="size-3.5 text-warning" />}
                  {t(`buy.view.${v}`)}
                  {n !== undefined && <span className="rounded-full bg-surface-3 px-1.5 text-[11px] font-semibold tabular-nums">{n}</span>}
                </button>
              );
            })}
          </div>
          <div className="relative sm:ml-auto sm:w-[280px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('buy.search')} className="pl-9" aria-label={t('buy.search')} />
          </div>
        </div>

        {stepFilter && stepFilter !== 'welcome' && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-accent/40 bg-accent-soft px-4 py-2.5 text-[13.5px]">
            <span className="min-w-0 flex-1 font-medium">{t('buy.onlyStep', { step: t(`buy.step.${stepFilter}`) })}</span>
            <Button variant="ghost" size="sm" onClick={() => set({ step: null })}>
              {t('buy.allSteps')}
            </Button>
          </div>
        )}

        {isLoading ? (
          <div className="grid gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-[var(--radius)]" />)}</div>
        ) : !items.length ? (
          <EmptyState
            icon={<Store className="size-5" />}
            title={query || stepFilter ? t('buy.noMatch') : t(`buy.empty.${view}`)}
            body={!query && !stepFilter && view === 'active' ? t('buy.emptyBody') : undefined}
            action={!query && !stepFilter && view === 'active' && data?.canCreate ? <Button variant="primary" onClick={() => setAdding(true)}><Plus />{t('buy.add')}</Button> : undefined}
            className="card py-14"
          />
        ) : (
          <ul className="grid gap-3">
            {items.map((i, n) => (
              <ShopCard
                key={i.id}
                item={i}
                index={n}
                onNext={() => (i.next === 'complete' ? setCompleting(i) : i.next && setMoving({ item: i, target: i.next }))}
                onBack={() => i.previous && setMoving({ item: i, target: i.previous })}
                onNote={() => setNoting(i)}
                onPause={() => status.request(asDeal(i), 'suspended')}
                onClose={() => status.request(asDeal(i), 'closed')}
                onComplete={() => setCompleting(i)}
                onResume={() => status.request(asDeal(i), i.priorStatus && !['suspended', 'closed', 'acquisition_completed', 'affiliation_completed'].includes(i.priorStatus) ? i.priorStatus : 'evaluation')}
              />
            ))}
          </ul>
        )}
      </div>

      <AddShopDialog open={adding} onClose={() => setAdding(false)} />
      <MoveDialog pending={moving} onClose={() => setMoving(null)} />
      <NoteDialog item={noting} onClose={() => setNoting(null)} />
      <CompleteDialog item={completing} onClose={() => setCompleting(null)} />
      {status.dialog}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The six steps, with how many shops are at each

function Journey({ counts, active, onPick }: { counts?: BuyData['counts']; active: BuyStep | null; onPick: (s: BuyStep) => void }) {
  const { t } = useTranslation();
  return (
    <section className="card overflow-hidden" aria-label={t('buy.journey')}>
      <ol className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        {BUY_STEPS.map((s, i) => {
          const n = counts ? (s === 'welcome' ? counts.doneThisYear : (counts.byStep[s] ?? 0)) : undefined;
          return (
            <li key={s} className={cn('border-line', i > 0 && 'lg:border-l', i % 2 === 1 && 'border-l sm:border-l-0', i >= 2 && 'border-t sm:border-t-0', i >= 3 && 'sm:border-t lg:border-t-0', i % 3 !== 0 && 'sm:border-l')}>
              <button type="button" onClick={() => onPick(s)} aria-pressed={active === s} className={cn('group relative grid h-full w-full gap-1 px-4 py-4 text-left transition-colors hover:bg-surface-2', active === s && 'bg-accent-soft hover:bg-accent-soft')}>
                <span className="absolute inset-x-0 top-0 h-1" style={{ background: STEP_HUE[s] }} />
                <span className="flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-wide text-subtle">
                  <span className="grid size-5 place-items-center rounded-full text-[11px] text-white" style={{ background: STEP_HUE[s] }}>
                    {s === 'welcome' ? <Check className="size-3" /> : i + 1}
                  </span>
                  {t(`buy.step.${s}`)}
                </span>
                <span className="text-[28px] font-semibold leading-none tracking-tight tabular-nums">{n ?? '—'}</span>
                <span className="text-xs text-muted">{s === 'welcome' ? t('buy.doneThisYear') : t(`buy.stepHint.${s}`)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Six dots: done, current, still to come (a paused or closed shop shows none as current). */
function Progress({ step, done }: { step: Step; done: boolean }) {
  const { t } = useTranslation();
  const at = done ? BUY_STEPS.length : BUY_STEPS.indexOf(step as BuyStep);
  return (
    <ol className="flex items-center gap-1" aria-label={t('buy.progressOf', { step: t(`buy.step.${step}`) })}>
      {BUY_STEPS.map((s, i) => {
        const state = i < at ? 'done' : i === at ? 'current' : 'todo';
        return (
          <li key={s} className="flex items-center gap-1" title={t(`buy.step.${s}`)}>
            <span
              className={cn('grid size-5 place-items-center rounded-full text-[10px] font-semibold', state === 'todo' ? 'border border-line text-subtle' : 'text-white')}
              style={state === 'todo' ? undefined : { background: STEP_HUE[s], boxShadow: state === 'current' ? `0 0 0 2px var(--surface), 0 0 0 4px color-mix(in oklch, ${STEP_HUE[s]} 45%, transparent)` : undefined }}
            >
              {state === 'done' ? <Check className="size-3" /> : i + 1}
            </span>
            {i < BUY_STEPS.length - 1 && <span className={cn('h-0.5 w-3 rounded-full sm:w-5', i < at ? 'bg-[var(--subtle)]' : 'bg-line')} />}
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// One shop

function ShopCard({ item: i, index, onNext, onBack, onNote, onPause, onClose, onComplete, onResume }: { item: BuyItem; index: number; onNext: () => void; onBack: () => void; onNote: () => void; onPause: () => void; onClose: () => void; onComplete: () => void; onResume: () => void }) {
  const { t } = useTranslation();
  const done = i.status === 'acquisition_completed' || i.status === 'affiliation_completed';
  const due = i.nextActionDue ? new Date(i.nextActionDue) : null;
  const attention = i.flags.overdue || i.flags.stale || i.flags.duplicate;
  return (
    <motion.li initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index, 8) * 0.03, duration: 0.25 }} className={cn('card grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_auto] lg:items-center', attention && i.open && 'ring-1 ring-warning/40')}>
      {/* Who and where */}
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl text-[15px] font-semibold text-white" style={{ background: done ? STEP_HUE.welcome : i.step === 'outside' ? 'oklch(0.6 0.02 262)' : STEP_HUE[i.step] }}>
          {i.name.replace(/^(farmacia|ottica|parafarmacia|centro)\s+/i, '').charAt(0).toUpperCase()}
        </span>
        <div className="grid min-w-0 gap-1">
          <Link to={`/hq/deals/${i.id}`} className="truncate text-[16px] font-semibold leading-tight hover:underline">
            {i.name}
          </Link>
          <span className="truncate text-[13px] text-muted">
            {i.town}
            {i.province && ` (${i.province})`}
            {i.businessType && ` · ${t(`businessType.${i.businessType}`)}`}
          </span>
          {i.contact && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
              <span className="font-medium">{i.contact.name}</span>
              {i.contact.phone && (
                <a href={`tel:${i.contact.phone.replace(/\s+/g, '')}`} className="inline-flex items-center gap-1 text-accent-text hover:underline">
                  <Phone className="size-3.5" />
                  {i.contact.phone}
                </a>
              )}
              {i.contact.email && (
                <a href={`mailto:${i.contact.email}`} className="inline-flex min-w-0 items-center gap-1 text-accent-text hover:underline">
                  <Mail className="size-3.5 shrink-0" />
                  <span className="truncate">{i.contact.email}</span>
                </a>
              )}
            </span>
          )}
        </div>
      </div>

      {/* Where it stands and what to do */}
      <div className="grid min-w-0 gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Progress step={i.step} done={done} />
          <StatusBadge status={i.status} />
        </div>
        <p className="flex items-center gap-1.5 text-xs text-subtle">
          <Clock className="size-3.5" />
          {done ? t('buy.completedOn', { date: date(i.closedAt) }) : i.daysInStep === 0 ? t('buy.inStepToday') : t('buy.inStep', { count: i.daysInStep })}
          {i.owner?.name && <span>· {t('buy.followedBy', { name: i.owner.name })}</span>}
        </p>
        {i.open && !i.paused && i.nextActionText && (
          <p className={cn('flex items-start gap-1.5 text-[13.5px]', i.flags.overdue && 'text-danger')}>
            <CalendarClock className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0">
              <span className="font-medium">{i.nextActionText}</span>
              {due && <span className={cn('ml-1.5 text-xs', i.flags.overdue ? 'font-semibold' : 'text-muted')}>{i.flags.overdue ? t('buy.overdueSince', { date: date(due) }) : t('buy.dueOn', { date: date(due) })}</span>}
            </span>
          </p>
        )}
        {i.lastNote && (
          <p className="line-clamp-2 text-[13px] text-muted">
            <span className="font-medium text-fg">{t(`activityKind.${i.lastNote.kind}`, { defaultValue: '' }) || t('buy.note')}</span> · {i.lastNote.body} <span className="text-subtle">({relative(i.lastNote.at)})</span>
          </p>
        )}
        {(i.flags.stale || i.flags.duplicate) && (
          <div className="flex flex-wrap gap-1.5">
            {i.flags.stale && <Badge tone="warning">{t('buy.stale')}</Badge>}
            {i.flags.duplicate && <Badge tone="warning">{t('buy.duplicate')}</Badge>}
          </div>
        )}
      </div>

      {/* The one big move, and the rest in a menu */}
      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
        {i.open && !i.paused && i.next && (i.next === 'complete' ? i.can.complete : i.can.move) && (
          <Button variant="primary" onClick={onNext} className="min-w-0">
            {i.next === 'complete' ? <PartyPopper /> : <ArrowRight />}
            <span className="truncate">{t(`buy.move.${i.next}`)}</span>
          </Button>
        )}
        {(i.paused || (!i.open && !done)) && i.can.resume && (
          <Button variant="secondary" onClick={onResume}>
            <RotateCcw />
            {t('buy.resume')}
          </Button>
        )}
        {i.can.note && (
          <Button variant="secondary" onClick={onNote} aria-label={t('buy.addNote')}>
            <MessageSquarePlus />
            <span className="hidden xl:inline">{t('buy.noteShort')}</span>
          </Button>
        )}
        <Menu>
          <MenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={t('buy.more', { name: i.name })}>
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={() => window.location.assign(`/hq/deals/${i.id}`)}>
              <ExternalLink />
              {t('buy.openFile')}
            </MenuItem>
            {i.previous && i.can.move && (
              <MenuItem onSelect={onBack}>
                <ChevronLeft />
                {t('buy.back', { status: t(`dealStatusShort.${i.previous}`) })}
              </MenuItem>
            )}
            {i.open && i.can.complete && i.next !== 'complete' && (
              <MenuItem onSelect={onComplete}>
                <PartyPopper />
                {t('buy.completeNow')}
              </MenuItem>
            )}
            {(i.can.pause || i.can.close) && <MenuSeparator />}
            {i.can.pause && (
              <MenuItem onSelect={onPause}>
                <PauseCircle />
                {t('buy.pause')}
              </MenuItem>
            )}
            {i.can.close && (
              <MenuItem danger onSelect={onClose}>
                <XCircle />
                {t('buy.notBuying')}
              </MenuItem>
            )}
          </MenuContent>
        </Menu>
      </div>
    </motion.li>
  );
}

// ---------------------------------------------------------------------------
// Dialogs

function AddShopDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const blank = { name: '', businessType: 'pharmacy', town: '', province: '', contactName: '', phone: '', email: '', todo: '', due: isoIn(3) };
  const [f, setF] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open) {
      setF({ ...blank, todo: t('buy.todo.evaluation') });
      setErrors({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const up = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const types = [...COMMON_TYPES, ...[...BUSINESS_TYPES].filter((b) => !COMMON_TYPES.includes(b)).sort((a, b) => t(`businessType.${a}`).localeCompare(t(`businessType.${b}`)))];
  const save = useMutation({
    meta: { silent: true },
    mutationFn: () =>
      post<{ deal: { id: string; number: string }; duplicates: { number: string }[] }>('/api/deals', {
        name: f.name.trim(),
        businessType: f.businessType,
        town: f.town.trim(),
        province: f.province.trim() || null,
        ownerContact: { name: f.contactName.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null },
        nextActionText: f.todo.trim() || t('buy.todo.evaluation'),
        nextActionDue: new Date(`${f.due || isoIn(3)}T09:00:00`).toISOString(),
        sites: [],
      }),
    onSuccess: (r) => {
      toast.success(t('buy.added', { name: f.name.trim(), number: r.deal.number }));
      if (r.duplicates.length) toast.warning(t('buy.addedDuplicate', { numbers: r.duplicates.map((d) => d.number).join(', ') }));
      refresh();
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      toast.error(apiMessage(e, t('errors.generic')));
    },
  });
  const submit = () => {
    const errs: Record<string, string> = {};
    if (f.name.trim().length < 2) errs.name = t('buy.form.nameRequired');
    if (f.town.trim().length < 2) errs.town = t('buy.form.townRequired');
    if (f.contactName.trim().length < 2) errs.contactName = t('buy.form.contactRequired');
    if (f.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) errs.email = t('buy.form.emailInvalid');
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t('buy.addTitle')}
      description={t('buy.addBody')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            <Plus />
            {t('buy.addConfirm')}
          </Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={(e) => (e.preventDefault(), submit())}>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
          <Field label={t('buy.form.name')} required error={errors.name}>
            {(id) => <Input id={id} value={f.name} onChange={(e) => up({ name: e.target.value })} placeholder={t('buy.form.namePlaceholder')} autoFocus maxLength={160} />}
          </Field>
          <Field label={t('buy.form.type')}>
            {(id) => (
              <Select id={id} value={f.businessType} onChange={(e) => up({ businessType: e.target.value })}>
                {types.map((b, n) => (
                  <option key={b} value={b} disabled={false} data-sep={n === COMMON_TYPES.length - 1 || undefined}>
                    {t(`businessType.${b}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_110px]">
          <Field label={t('buy.form.town')} required error={errors.town}>
            {(id) => <Input id={id} value={f.town} onChange={(e) => up({ town: e.target.value })} maxLength={80} />}
          </Field>
          <Field label={t('buy.form.province')} error={errors.province}>
            {(id) => <Input id={id} value={f.province} onChange={(e) => up({ province: e.target.value.toUpperCase().slice(0, 2) })} placeholder="NA" className="uppercase" />}
          </Field>
        </div>
        <fieldset className="grid gap-4 rounded-xl border border-line p-4">
          <legend className="px-1 text-[13px] font-semibold">{t('buy.form.contact')}</legend>
          <Field label={t('buy.form.contactName')} required error={errors.contactName}>
            {(id) => <Input id={id} value={f.contactName} onChange={(e) => up({ contactName: e.target.value })} placeholder={t('buy.form.contactPlaceholder')} maxLength={120} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('buy.form.phone')}>{(id) => <Input id={id} type="tel" value={f.phone} onChange={(e) => up({ phone: e.target.value })} maxLength={40} />}</Field>
            <Field label={t('buy.form.email')} error={errors.email}>
              {(id) => <Input id={id} type="email" value={f.email} onChange={(e) => up({ email: e.target.value })} maxLength={200} />}
            </Field>
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_170px]">
          <Field label={t('buy.form.todo')} hint={t('buy.form.todoHint')}>
            {(id) => <Input id={id} value={f.todo} onChange={(e) => up({ todo: e.target.value })} maxLength={300} />}
          </Field>
          <Field label={t('buy.form.due')}>{(id) => <Input id={id} type="date" min={todayIso()} value={f.due} onChange={(e) => up({ due: e.target.value })} />}</Field>
        </div>
      </form>
    </Dialog>
  );
}

/** Moving a shop one step on (or back), with the next thing to do already filled in. */
function MoveDialog({ pending, onClose }: { pending: { item: BuyItem; target: string } | null; onClose: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [note, setNote] = useState('');
  const [todo, setTodo] = useState('');
  const [due, setDue] = useState(isoIn(7));
  useEffect(() => {
    if (!pending) return;
    setNote('');
    setTodo(t(`buy.todo.${pending.target}`, { defaultValue: '' }));
    setDue(isoIn(7));
  }, [pending, t]);
  const run = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      const { item, target } = pending!;
      const moved = await post<{ lockVersion: number }>(`/api/deals/${item.id}/status`, { lockVersion: item.lockVersion, status: target, ...(note.trim().length >= 3 ? { note: note.trim() } : {}) });
      if (todo.trim().length >= 2) await patch(`/api/deals/${item.id}`, { lockVersion: moved.lockVersion, nextActionText: todo.trim(), nextActionDue: new Date(`${due || isoIn(7)}T09:00:00`).toISOString() });
    },
    onSuccess: () => {
      toast.success(t('buy.moved', { name: pending!.item.name, status: t(`dealStatusShort.${pending!.target}`) }));
      refresh();
      onClose();
    },
    onError: (e) => {
      toast.error(apiMessage(e, t('errors.conflict')));
      refresh();
    },
  });
  if (!pending) return null;
  const { item, target } = pending;
  const back = item.previous === target;
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !run.isPending && onClose()}
      title={back ? t('buy.backTitle', { name: item.name }) : t('buy.moveTitle', { name: item.name })}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={run.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={run.isPending} onClick={() => run.mutate()}>
            {back ? <ChevronLeft /> : <Check />}
            {back ? t('buy.backConfirm') : t(`buy.move.${target}`)}
          </Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={(e) => (e.preventDefault(), run.mutate())}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={item.status} full />
          <ArrowRight className="size-4 text-subtle" />
          <StatusBadge status={target} full />
        </div>
        <Field label={t('buy.form.noteOptional')} hint={t('buy.form.noteHint')}>
          {(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />}
        </Field>
        <div className="grid gap-3 rounded-xl bg-surface-2 p-3">
          <Field label={t('buy.form.nextTodo')}>{(id) => <Input id={id} value={todo} onChange={(e) => setTodo(e.target.value)} maxLength={300} />}</Field>
          <Field label={t('buy.form.due')}>{(id) => <Input id={id} type="date" min={todayIso()} value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
        </div>
      </form>
    </Dialog>
  );
}

const NOTE_KINDS = ['call', 'meeting', 'email', 'note'] as const;

/** What happened (a call, a meeting…) and what comes next. */
function NoteDialog({ item, onClose }: { item: BuyItem | null; onClose: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [kind, setKind] = useState<(typeof NOTE_KINDS)[number]>('call');
  const [body, setBody] = useState('');
  const [todo, setTodo] = useState('');
  const [due, setDue] = useState(isoIn(7));
  useEffect(() => {
    if (!item) return;
    setKind('call');
    setBody('');
    setTodo(item.nextActionText ?? '');
    setDue(item.nextActionDue ? new Date(item.nextActionDue).toLocaleDateString('sv-SE') : isoIn(7));
  }, [item]);
  const run = useMutation({
    meta: { silent: true },
    mutationFn: async () => {
      if (body.trim().length >= 2) await post(`/api/deals/${item!.id}/activities`, { kind, body: body.trim() });
      const changed = todo.trim() !== (item!.nextActionText ?? '') || due !== (item!.nextActionDue ? new Date(item!.nextActionDue).toLocaleDateString('sv-SE') : '');
      if (changed && todo.trim().length >= 2) {
        const fresh = await get<{ deal: { lockVersion: number } }>(`/api/deals/${item!.id}`);
        await patch(`/api/deals/${item!.id}`, { lockVersion: fresh.deal.lockVersion, nextActionText: todo.trim(), nextActionDue: new Date(`${due}T09:00:00`).toISOString() });
      }
    },
    onSuccess: () => {
      toast.success(t('buy.noteSaved'));
      refresh();
      onClose();
    },
    onError: (e) => toast.error(apiMessage(e, t('errors.generic'))),
  });
  const ready = body.trim().length >= 2 || (todo.trim().length >= 2 && (todo.trim() !== (item?.nextActionText ?? '') || due !== (item?.nextActionDue ? new Date(item.nextActionDue).toLocaleDateString('sv-SE') : '')));
  return (
    <Dialog
      open={!!item}
      onOpenChange={(o) => !o && !run.isPending && onClose()}
      title={t('buy.noteTitle', { name: item?.name })}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={run.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!ready} loading={run.isPending} onClick={() => run.mutate()}>
            <Check />
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form className="grid gap-4" onSubmit={(e) => (e.preventDefault(), ready && run.mutate())}>
        <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={t('buy.form.what')}>
          {NOTE_KINDS.map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cn('rounded-lg border px-2 py-2 text-[12.5px] font-medium transition-colors', kind === k ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2')}>
              {t(`activityKind.${k}`)}
            </button>
          ))}
        </div>
        <Field label={t('buy.form.whatHappened')}>
          {(id) => <Textarea id={id} rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder={t('buy.form.whatPlaceholder')} autoFocus maxLength={4000} />}
        </Field>
        <div className="grid gap-3 rounded-xl bg-surface-2 p-3">
          <Field label={t('buy.form.nextTodo')}>{(id) => <Input id={id} value={todo} onChange={(e) => setTodo(e.target.value)} maxLength={300} />}</Field>
          <Field label={t('buy.form.due')}>{(id) => <Input id={id} type="date" value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
        </div>
      </form>
    </Dialog>
  );
}

/** The end of the path: bought (acquisition) or affiliated, on a date. */
function CompleteDialog({ item, onClose }: { item: BuyItem | null; onClose: () => void }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const [kind, setKind] = useState<'acquisition_completed' | 'affiliation_completed'>('acquisition_completed');
  const [on, setOn] = useState(todayIso());
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!item) return;
    setKind(completedStatusFor(item.dealModel ?? 'share_purchase') as 'acquisition_completed' | 'affiliation_completed');
    setOn(todayIso());
    setNote('');
  }, [item]);
  const run = useMutation({
    meta: { silent: true },
    mutationFn: () => post(`/api/deals/${item!.id}/status`, { lockVersion: item!.lockVersion, status: kind, decidedOn: on, ...(note.trim().length >= 3 ? { note: note.trim() } : {}) }),
    onSuccess: () => {
      toast.success(t('buy.completed', { name: item!.name }));
      refresh();
      onClose();
    },
    onError: (e) => {
      toast.error(apiMessage(e, t('errors.conflict')));
      refresh();
    },
  });
  return (
    <Dialog
      open={!!item}
      onOpenChange={(o) => !o && !run.isPending && onClose()}
      title={t('buy.completeTitle', { name: item?.name })}
      description={t('buy.completeBody')}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={run.isPending}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!on} loading={run.isPending} onClick={() => run.mutate()}>
            <PartyPopper />
            {t('buy.completeConfirm')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">
          {(['acquisition_completed', 'affiliation_completed'] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cn('flex items-start gap-2.5 rounded-xl border px-3 py-3 text-left text-[13px] transition-colors', kind === k ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2')}>
              <Building2 className="mt-0.5 size-4 shrink-0 text-accent-text" />
              <span>
                <span className="block font-semibold">{t(`buy.kind.${k}`)}</span>
                <span className="text-xs text-muted">{t(`buy.kindHint.${k}`)}</span>
              </span>
            </button>
          ))}
        </div>
        <Field label={t('statusDialog.completedOn')} required>
          {(id) => <Input id={id} type="date" max={todayIso()} value={on} onChange={(e) => setOn(e.target.value)} className="max-w-[200px]" />}
        </Field>
        <Field label={t('statusDialog.noteOptional')}>{(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />}</Field>
      </div>
    </Dialog>
  );
}
