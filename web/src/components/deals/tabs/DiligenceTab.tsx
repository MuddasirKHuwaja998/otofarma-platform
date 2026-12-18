import { CheckCircle2, ChevronDown, Download, FileText, Lock, MoreHorizontal, Plus, ShieldOff, Upload, UserCog, XCircle } from 'lucide-react';
import { AnimatePresence, m as motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Avatar, EmptyState, Tooltip } from '@/components/ui/misc';
import { Dialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, useConfirm } from '@/components/ui/overlay';
import { ApiError, patch, post } from '@/lib/api';
import { date, isPast } from '@/lib/format';
import { useMeta, useSession } from '@/lib/session';
import { bytes, cn } from '@/lib/utils';
import { DiligenceBadge } from '../chips';
import type { DealDetail, DiligenceItem } from '../types';
import { MAX_MB, documentUrl, pickFile, uploadDocument } from '../upload';
import { useDealMutation } from '../useDealMutation';

function Progress({ label, done, total }: { label: string; done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="card p-4">
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] font-medium text-muted">{label}</span>
        <span className="text-sm font-semibold tabular">
          {done}/{total}
        </span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-3">
        <motion.div className="h-full rounded-full" style={{ background: pct === 100 ? 'var(--success)' : 'var(--accent)' }} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }} />
      </div>
    </div>
  );
}

export function DiligenceTab({ data }: { data: DealDetail }) {
  const { t } = useTranslation();
  const { data: s } = useSession();
  const confirm = useConfirm();
  const p = data.permissions;
  const [milestone, setMilestone] = useState<'all' | 'offer' | 'closing'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<DiligenceItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);

  const items = data.diligence.filter((i) => milestone === 'all' || i.requiredFor === milestone);
  const groups = useMemo(() => {
    const m = new Map<string, DiligenceItem[]>();
    for (const i of items) m.set(i.category, [...(m.get(i.category) ?? []), i]);
    return [...m.entries()];
  }, [items]);
  const done = (r: string) => data.diligence.filter((i) => i.requiredFor === r && ['accepted', 'waived'].includes(i.status)).length;
  const total = (r: string) => data.diligence.filter((i) => i.requiredFor === r).length;

  const setStatus = useDealMutation(data.deal.id, (v: { item: DiligenceItem; status: string; decision?: string }) => patch(`/api/deals/${data.deal.id}/diligence/${v.item.id}`, { lockVersion: v.item.lockVersion, status: v.status, ...(v.decision ? { decision: v.decision } : {}) }), { success: t('common.saved') });
  const waive = useDealMutation(data.deal.id, (v: { item: DiligenceItem; reason: string }) => post(`/api/deals/${data.deal.id}/diligence/${v.item.id}/waive`, { lockVersion: v.item.lockVersion, reason: v.reason }), { success: t('diligence.waived') });
  const upload = useDealMutation(data.deal.id, async (item: DiligenceItem) => {
    const file = await pickFile();
    if (!file) return null;
    if (file.size > MAX_MB * 1024 * 1024) {
      toast.error(t('documents.tooLarge', { mb: MAX_MB }));
      return null;
    }
    setUploading(item.id);
    try {
      const res = await uploadDocument(data.deal.id, file, { diligenceItemId: item.id, kind: 'diligence' });
      toast.success(t('documents.uploaded', { name: file.name }));
      return res;
    } finally {
      setUploading(null);
    }
  });

  if (!data.diligence.length) {
    return <EmptyState icon={<FileText className="size-5" />} title={t('diligence.emptyTitle')} body={data.deal.checklistTemplateId ? t('diligence.emptyAfterChecklist') : t('diligence.emptyBody')} />;
  }

  const canDecide = (i: DiligenceItem) => (p.reviewDiligence && i.reviewerId === s?.user?.id) || p.waiveDiligence;

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Progress label={t('diligence.blockingOffer')} done={done('offer')} total={total('offer')} />
        <Progress label={t('diligence.blockingClosing')} done={done('closing')} total={total('closing')} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {(['all', 'offer', 'closing'] as const).map((m) => (
          <button key={m} onClick={() => setMilestone(m)} className={cn('rounded-full border px-3 py-1 text-[13px] font-medium transition-colors', milestone === m ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')} aria-pressed={milestone === m}>
            {t(`diligence.filter.${m}`)}
          </button>
        ))}
        {p.manageDiligence && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setAdding(true)}>
            <Plus />
            {t('diligence.addItem')}
          </Button>
        )}
      </div>

      {groups.map(([category, list]) => (
        <section key={category} className="card overflow-hidden">
          <h3 className="border-b border-line bg-surface-2/50 px-4 py-2.5 text-[13px] font-semibold">{category}</h3>
          <ul>
            {list.map((i) => {
              const expanded = open === i.id;
              const late = isPast(i.dueOn) && !['accepted', 'waived'].includes(i.status);
              return (
                <li key={i.id} className="border-b border-line last:border-0">
                  <div className="flex flex-wrap items-center gap-3 px-4 py-[var(--row-y)]">
                    <button onClick={() => setOpen(expanded ? null : i.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={expanded}>
                      <ChevronDown className={cn('size-4 shrink-0 text-subtle transition-transform', expanded && 'rotate-180')} />
                      <span className="grid min-w-0">
                        <span className="truncate text-sm font-medium">{i.title}</span>
                        <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
                          <span>{t(`diligence.for.${i.requiredFor}`)}</span>
                          {i.docClass !== 'general' && (
                            <span className="inline-flex items-center gap-1">
                              <Lock className="size-3" />
                              {t(`docClass.${i.docClass}`)}
                            </span>
                          )}
                          {i.dueOn && <span className={cn(late && 'font-semibold text-danger')}>{t('diligence.dueOn', { date: date(i.dueOn) })}</span>}
                          {i.documents.length > 0 && <span>{t('diligence.files', { count: i.documents.length })}</span>}
                        </span>
                      </span>
                    </button>
                    <div className="flex items-center gap-2">
                      {i.reviewerName && (
                        <Tooltip content={t('diligence.reviewer', { name: i.reviewerName })}>
                          <span>
                            <Avatar name={i.reviewerName} size={22} />
                          </span>
                        </Tooltip>
                      )}
                      <DiligenceBadge status={i.status} />
                      {(p.upload || p.manageDiligence || canDecide(i)) && i.visible && (
                        <Menu>
                          <MenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={t('common.moreActions')} loading={uploading === i.id}>
                              {uploading !== i.id && <MoreHorizontal />}
                            </Button>
                          </MenuTrigger>
                          <MenuContent>
                            {p.upload && (
                              <MenuItem onSelect={() => upload.mutate(i)}>
                                <Upload />
                                {t('documents.upload')}
                              </MenuItem>
                            )}
                            {p.manageDiligence && i.status !== 'under_review' && !['accepted', 'waived'].includes(i.status) && (
                              <MenuItem onSelect={() => setStatus.mutate({ item: i, status: 'under_review' })}>
                                <FileText />
                                {t('diligence.markUnderReview')}
                              </MenuItem>
                            )}
                            {canDecide(i) && i.status !== 'accepted' && (
                              <MenuItem onSelect={() => setStatus.mutate({ item: i, status: 'accepted' })}>
                                <CheckCircle2 />
                                {t('diligence.accept')}
                              </MenuItem>
                            )}
                            {canDecide(i) && !['rejected', 'waived'].includes(i.status) && (
                              <MenuItem
                                onSelect={async () => {
                                  const reason = await confirm({ title: t('diligence.rejectTitle'), reason: { label: t('diligence.rejectReason') }, danger: true, confirmLabel: t('diligence.reject') });
                                  if (typeof reason === 'string') setStatus.mutate({ item: i, status: 'rejected', decision: reason });
                                }}
                              >
                                <XCircle />
                                {t('diligence.reject')}
                              </MenuItem>
                            )}
                            {p.manageDiligence && i.status === 'rejected' && (
                              <MenuItem onSelect={() => setStatus.mutate({ item: i, status: 'requested' })}>
                                <Upload />
                                {t('diligence.requestAgain')}
                              </MenuItem>
                            )}
                            {p.waiveDiligence && i.waivable && !['accepted', 'waived'].includes(i.status) && (
                              <MenuItem
                                onSelect={async () => {
                                  const reason = await confirm({ title: t('diligence.waiveTitle'), body: t('diligence.waiveBody'), reason: { label: t('diligence.waiveReason'), minLength: 5 }, confirmLabel: t('diligence.waive') });
                                  if (typeof reason === 'string') waive.mutate({ item: i, reason });
                                }}
                              >
                                <ShieldOff />
                                {t('diligence.waive')}
                              </MenuItem>
                            )}
                            {p.manageDiligence && (
                              <>
                                <MenuSeparator />
                                <MenuItem onSelect={() => setAssigning(i)}>
                                  <UserCog />
                                  {t('diligence.assign')}
                                </MenuItem>
                              </>
                            )}
                          </MenuContent>
                        </Menu>
                      )}
                    </div>
                  </div>
                  <AnimatePresence initial={false}>
                    {expanded && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                        <div className="grid gap-3 bg-surface-2/40 px-11 py-3 text-[13px]">
                          {!i.visible ? (
                            <p className="flex items-center gap-2 text-muted">
                              <Lock className="size-3.5" />
                              {t('diligence.restricted')}
                            </p>
                          ) : (
                            <>
                              <div className="flex flex-wrap gap-x-6 gap-y-1 text-muted">
                                <span>{t('diligence.owner')}: <span className="text-fg">{i.ownerName ?? '—'}</span></span>
                                <span>{t('diligence.reviewerLabel')}: <span className="text-fg">{i.reviewerName ?? '—'}</span></span>
                                <span>{t('diligence.waivableLabel')}: <span className="text-fg">{i.waivable ? t('common.yes') : t('common.no')}</span></span>
                              </div>
                              {i.decision && <p className="rounded-lg border border-line bg-surface px-3 py-2"><span className="font-semibold">{t('diligence.decision')}:</span> {i.decision}</p>}
                              {i.waiverReason && <p className="rounded-lg border border-line bg-surface px-3 py-2"><span className="font-semibold">{t('diligence.waiverReason')}:</span> {i.waiverReason}</p>}
                              {i.documents.length ? (
                                <ul className="grid gap-1.5">
                                  {i.documents.map((d) => (
                                    <li key={d.id} className="flex items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2">
                                      <FileText className="size-4 text-subtle" />
                                      <span className="min-w-0 flex-1 truncate">{d.filename}</span>
                                      <Badge tone="neutral">v{d.version}</Badge>
                                      <span className="text-xs text-subtle">{bytes(d.sizeBytes)} · {date(d.uploadedAt)}</span>
                                      <a href={documentUrl(d.id)} className="text-accent-text hover:underline" aria-label={t('documents.download')}>
                                        <Download className="size-4" />
                                      </a>
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-muted">{t('diligence.noFiles')}</p>
                              )}
                              {p.upload && !['accepted', 'waived'].includes(i.status) && (
                                <Button variant="secondary" size="sm" className="justify-self-start" loading={uploading === i.id} onClick={() => upload.mutate(i)}>
                                  <Upload />
                                  {i.documents.length ? t('diligence.requestAgain') : t('documents.upload')}
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <AssignDialog data={data} item={assigning} onClose={() => setAssigning(null)} />
      <AddItemDialog data={data} open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function AssignDialog({ data, item, onClose }: { data: DealDetail; item: DiligenceItem | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { data: meta } = useMeta();
  const [ownerId, setOwner] = useState('');
  const [reviewerId, setReviewer] = useState('');
  const [dueOn, setDue] = useState('');
  const [key, setKey] = useState<string | null>(null);
  if (item && key !== item.id) {
    setKey(item.id);
    setOwner(item.ownerId ?? '');
    setReviewer(item.reviewerId ?? '');
    setDue(item.dueOn ?? '');
  }
  const m = useDealMutation(data.deal.id, () => patch(`/api/deals/${data.deal.id}/diligence/${item!.id}`, { lockVersion: item!.lockVersion, ownerId: ownerId || null, reviewerId: reviewerId || null, dueOn: dueOn || null }), { success: t('common.saved'), onSuccess: onClose });
  const reviewers = meta?.people.filter((p) => p.roles.some((r) => ['hq_reviewer', 'hq_approver', 'owner'].includes(r))) ?? [];
  return (
    <Dialog
      open={!!item}
      onOpenChange={(o) => !o && onClose()}
      title={t('diligence.assign')}
      description={item?.title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={m.isPending} onClick={() => m.mutate()}>{t('common.save')}</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={t('diligence.owner')}>
          {(id) => (
            <Select id={id} value={ownerId} onChange={(e) => setOwner(e.target.value)}>
              <option value="">{t('common.notSet')}</option>
              {meta?.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t('diligence.reviewerLabel')} hint={t('diligence.reviewerHint')}>
          {(id, h) => (
            <Select id={id} aria-describedby={h} value={reviewerId} onChange={(e) => setReviewer(e.target.value)}>
              <option value="">{t('common.notSet')}</option>
              {reviewers.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.roles.map((r) => t(`role.${r}`)).join(', ')}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t('diligence.deadline')}>{(id) => <Input id={id} type="date" value={dueOn} onChange={(e) => setDue(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

function AddItemDialog({ data, open, onClose }: { data: DealDetail; open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const [f, setF] = useState({ title: '', category: '', requiredFor: 'offer', docClass: 'general', waivable: 'no', siteId: '' });
  const m = useDealMutation(
    data.deal.id,
    async () => {
      try {
        return await post(`/api/deals/${data.deal.id}/diligence`, { ...f, waivable: f.waivable === 'yes', siteId: f.siteId || null });
      } catch (e) {
        if (e instanceof ApiError) throw e;
        throw e;
      }
    },
    {
      success: t('common.saved'),
      onSuccess: () => {
        setF({ title: '', category: '', requiredFor: 'offer', docClass: 'general', waivable: 'no', siteId: '' });
        onClose();
      },
    },
  );
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t('diligence.addItem')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={m.isPending} disabled={f.title.trim().length < 2 || f.category.trim().length < 2} onClick={() => m.mutate()}>{t('common.save')}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('diligence.itemTitle')} required className="sm:col-span-2">{(id) => <Input id={id} value={f.title} onChange={set('title')} autoFocus />}</Field>
        <Field label={t('diligence.category')} required>{(id) => <Input id={id} value={f.category} onChange={set('category')} placeholder="Financial" />}</Field>
        <Field label={t('diligence.blocks')}>
          {(id) => (
            <Select id={id} value={f.requiredFor} onChange={set('requiredFor')}>
              <option value="offer">{t('diligence.for.offer')}</option>
              <option value="closing">{t('diligence.for.closing')}</option>
            </Select>
          )}
        </Field>
        <Field label={t('diligence.section')}>
          {(id) => (
            <Select id={id} value={f.docClass} onChange={set('docClass')}>
              {['general', 'finance', 'payroll', 'identity', 'legal'].map((c) => <option key={c} value={c}>{t(`docClass.${c}`)}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t('diligence.waivableLabel')}>
          {(id) => (
            <Select id={id} value={f.waivable} onChange={set('waivable')}>
              <option value="no">{t('common.no')}</option>
              <option value="yes">{t('common.yes')}</option>
            </Select>
          )}
        </Field>
        <Field label={t('diligence.site')} className="sm:col-span-2">
          {(id) => (
            <Select id={id} value={f.siteId} onChange={set('siteId')}>
              <option value="">{t('diligence.wholeDeal')}</option>
              {data.sites.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </Select>
          )}
        </Field>
      </div>
    </Dialog>
  );
}
