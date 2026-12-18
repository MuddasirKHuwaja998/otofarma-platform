import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Field, Select, Textarea } from '@/components/ui/input';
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
            {meta?.people.filter((p) => p.roles.includes('deal_manager') || p.roles.includes('owner')).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        )}
      </Field>
    </Dialog>
  );
}
