import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Dialog } from '@/components/ui/overlay';
import { patch, post } from '@/lib/api';
import { useMeta } from '@/lib/session';
import type { DealDetail } from './types';
import { useDealMutation } from './useDealMutation';

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  data: DealDetail;
}

const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

export function HoldDialog({ open, onOpenChange, data }: Props) {
  const { t } = useTranslation();
  const { data: meta } = useMeta();
  const [reason, setReason] = useState('');
  const [reviewOn, setReviewOn] = useState(inDays(14));
  const [reviewOwnerId, setOwner] = useState(data.deal.ownerId ?? '');
  useEffect(() => {
    if (open) {
      setReason('');
      setReviewOn(inDays(14));
      setOwner(data.deal.ownerId ?? '');
    }
  }, [open, data.deal.ownerId]);
  const m = useDealMutation(data.deal.id, () => post(`/api/deals/${data.deal.id}/hold`, { lockVersion: data.deal.lockVersion, reason, reviewOwnerId, reviewOn }), { success: t('deal.heldToast'), onSuccess: () => onOpenChange(false) });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('deal.putOnHold')}
      description={t('deal.holdBody')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={m.isPending} disabled={reason.trim().length < 3 || !reviewOwnerId} onClick={() => m.mutate()}>{t('deal.putOnHold')}</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={t('deal.reason')} required>{(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('deal.reviewOwner')} required>
            {(id) => (
              <Select id={id} value={reviewOwnerId} onChange={(e) => setOwner(e.target.value)}>
                <option value="">{t('common.choose')}</option>
                {meta?.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t('deal.reviewOn')} required>{(id) => <Input id={id} type="date" min={today()} value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} />}</Field>
        </div>
      </div>
    </Dialog>
  );
}

export function LoseDialog({ open, onOpenChange, data }: Props) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [decidedOn, setDecidedOn] = useState(today());
  useEffect(() => {
    if (open) {
      setReason('');
      setDecidedOn(today());
    }
  }, [open]);
  const m = useDealMutation(data.deal.id, () => post(`/api/deals/${data.deal.id}/lose`, { lockVersion: data.deal.lockVersion, reason, decidedOn }), { success: t('deal.lostToast'), onSuccess: () => onOpenChange(false) });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('deal.closeLost')}
      description={t('deal.loseBody')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button variant="danger" loading={m.isPending} disabled={reason.trim().length < 3} onClick={() => m.mutate()}>{t('deal.closeLost')}</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label={t('deal.reason')} required>{(id) => <Textarea id={id} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />}</Field>
        <Field label={t('deal.decidedOn')} required>{(id) => <Input id={id} type="date" max={today()} value={decidedOn} onChange={(e) => setDecidedOn(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

export function ReopenDialog({ open, onOpenChange, data }: Props) {
  const { t } = useTranslation();
  const [note, setNote] = useState('');
  useEffect(() => {
    if (open) setNote('');
  }, [open]);
  const m = useDealMutation(data.deal.id, () => post(`/api/deals/${data.deal.id}/reopen`, { lockVersion: data.deal.lockVersion, note }), { success: t('deal.reopenedToast'), onSuccess: () => onOpenChange(false) });
  const to = data.deal.priorStage ?? 'prospect';
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={data.deal.stage === 'on_hold' ? t('deal.resume') : t('deal.reopen')}
      description={t('deal.reopenBody', { stage: t(`stage.${to}`) })}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={m.isPending} disabled={note.trim().length < 3} onClick={() => m.mutate()}>{t('deal.reopenTo', { stage: t(`stage.${to}`) })}</Button>
        </>
      }
    >
      <Field label={t('deal.note')} required>{(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} autoFocus />}</Field>
    </Dialog>
  );
}

export function DuplicateReviewDialog({ open, onOpenChange, data }: Props) {
  const { t } = useTranslation();
  const [note, setNote] = useState('');
  const [decision, setDecision] = useState<'cleared' | 'confirmed'>('cleared');
  useEffect(() => {
    if (open) setNote('');
  }, [open]);
  const m = useDealMutation(data.deal.id, () => post(`/api/deals/${data.deal.id}/duplicate-review`, { lockVersion: data.deal.lockVersion, decision, note }), { success: t('deal.duplicateReviewed'), onSuccess: () => onOpenChange(false) });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('deal.reviewDuplicate')}
      description={data.duplicateOf ? t('deal.duplicateCompare', { number: data.duplicateOf.number, name: data.duplicateOf.name }) : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button variant={decision === 'confirmed' ? 'danger' : 'primary'} loading={m.isPending} disabled={note.trim().length < 3} onClick={() => m.mutate()}>
            {decision === 'confirmed' ? t('deal.confirmDuplicate') : t('deal.notDuplicate')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-2 sm:grid-cols-2">
          {(['cleared', 'confirmed'] as const).map((d) => (
            <button key={d} onClick={() => setDecision(d)} className={`rounded-xl border p-3 text-left text-sm transition-colors ${decision === d ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2'}`} aria-pressed={decision === d}>
              <span className="font-semibold">{d === 'cleared' ? t('deal.notDuplicate') : t('deal.confirmDuplicate')}</span>
              <span className="mt-0.5 block text-xs text-muted">{d === 'cleared' ? t('deal.notDuplicateBody') : t('deal.confirmDuplicateBody')}</span>
            </button>
          ))}
        </div>
        <Field label={t('deal.note')} required>{(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}

export function AssignOwnerDialog({ open, onOpenChange, data }: Props) {
  const { t } = useTranslation();
  const { data: meta } = useMeta();
  const [ownerId, setOwnerId] = useState(data.deal.ownerId ?? '');
  useEffect(() => {
    if (open) setOwnerId(data.deal.ownerId ?? '');
  }, [open, data.deal.ownerId]);
  const m = useDealMutation(data.deal.id, () => patch(`/api/deals/${data.deal.id}`, { lockVersion: data.deal.lockVersion, ownerId }), { success: t('deal.ownerAssigned'), onSuccess: () => onOpenChange(false) });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={t('deal.assignOwner')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={m.isPending} disabled={!ownerId || ownerId === data.deal.ownerId} onClick={() => m.mutate()}>{t('common.save')}</Button>
        </>
      }
    >
      <Field label={t('deals.owner')}>
        {(id) => (
          <Select id={id} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            {meta?.people.filter((p) => p.roles.includes('deal_manager')).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        )}
      </Field>
    </Dialog>
  );
}
