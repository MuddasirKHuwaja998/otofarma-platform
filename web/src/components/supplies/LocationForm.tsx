import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Send, Store } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { PROVINCES_BY_REGION } from '@oto/shared';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Dialog } from '@/components/ui/overlay';
import { ApiError, patch, post } from '@/lib/api';

export interface LocationRecord {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  addressLine: string | null;
  town: string;
  postcode: string | null;
  province: string | null;
  phone: string | null;
  email: string | null;
  managerName: string | null;
  notes: string | null;
  lockVersion: number;
}

const TYPES = ['hearing_care', 'optical', 'pharmacy_point', 'other_retail'];

/** Add or edit a shop by hand. For a new shop, `onInvite` offers sending the form instead, so the shop types its own details. */
export function LocationDialog({
  open,
  onOpenChange,
  existing,
  onSaved,
  onInvite,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  existing?: LocationRecord | null;
  onSaved?: (l: { id: string }) => void;
  onInvite?: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const init = () => ({
    name: existing?.name ?? '',
    type: existing?.type ?? 'hearing_care',
    addressLine: existing?.addressLine ?? '',
    town: existing?.town ?? '',
    postcode: existing?.postcode ?? '',
    province: existing?.province ?? '',
    phone: existing?.phone ?? '',
    email: existing?.email ?? '',
    managerName: existing?.managerName ?? '',
    notes: existing?.notes ?? '',
  });
  const [f, setF] = useState(init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lastOpen, setLastOpen] = useState(open);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setF(init());
      setErrors({});
    }
  }
  const save = useMutation({
    mutationFn: () => (existing ? patch<{ id: string }>(`/api/locations/${existing.id}`, { ...f, lockVersion: existing.lockVersion }) : post<{ id: string; code: string }>('/api/locations', f)),
    onSuccess: (r) => {
      toast.success(existing ? t('location.saved') : t('location.created'));
      void qc.invalidateQueries({ queryKey: ['locations'] });
      void qc.invalidateQueries({ queryKey: ['location'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      onOpenChange(false);
      onSaved?.(r);
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        setErrors(e.fields ?? {});
        toast.error(e.message);
      }
    },
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={existing ? t('location.editTitle', { name: existing.name }) : t('location.newTitle')}
      description={existing ? undefined : t('location.newBody')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={save.isPending} disabled={f.name.trim().length < 2 || f.town.trim().length < 2} onClick={() => save.mutate()}>
            <Store />
            {existing ? t('common.save') : t('location.create')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!existing && onInvite && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-accent-soft/60 px-3.5 py-3 text-sm sm:col-span-2">
            <span className="font-medium text-accent-text">{t('location.inviteInstead')}</span>
            <Button size="sm" variant="secondary" onClick={onInvite}>
              <Send />
              {t('location.inviteInsteadAction')}
            </Button>
          </div>
        )}
        <Field label={t('location.f.name')} required error={errors.name} className="sm:col-span-2">
          {(id) => <Input id={id} value={f.name} onChange={set('name')} placeholder={t('location.ph.name')} autoFocus />}
        </Field>
        <Field label={t('location.f.type')}>
          {(id) => (
            <Select id={id} value={f.type} onChange={set('type')}>
              {TYPES.map((x) => <option key={x} value={x}>{t(`businessType.${x}`)}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t('location.f.managerName')} error={errors.managerName}>{(id) => <Input id={id} value={f.managerName} onChange={set('managerName')} />}</Field>
        <Field label={t('location.f.addressLine')} error={errors.addressLine} className="sm:col-span-2">{(id) => <Input id={id} value={f.addressLine} onChange={set('addressLine')} placeholder={t('form.ph.address')} />}</Field>
        <Field label={t('location.f.town')} required error={errors.town}>{(id) => <Input id={id} value={f.town} onChange={set('town')} />}</Field>
        <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3">
          <Field label={t('location.f.postcode')} error={errors.postcode}>{(id) => <Input id={id} inputMode="numeric" maxLength={5} value={f.postcode} onChange={set('postcode')} />}</Field>
          <Field label={t('location.f.province')} error={errors.province}>
            {(id) => (
              <Select id={id} value={f.province} onChange={set('province')}>
                <option value="">{t('common.choose')}</option>
                {PROVINCES_BY_REGION.map((g) => (
                  <optgroup key={g.region} label={g.region}>
                    {g.provinces.map((p) => (
                      <option key={p.code} value={p.code}>{p.name} ({p.code})</option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <Field label={t('location.f.phone')} error={errors.phone}>{(id) => <Input id={id} type="tel" value={f.phone} onChange={set('phone')} />}</Field>
        <Field label={t('location.f.email')} error={errors.email}>{(id) => <Input id={id} type="email" value={f.email} onChange={set('email')} />}</Field>
        <Field label={t('location.f.notes')} className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={f.notes} onChange={set('notes')} />}</Field>
      </div>
    </Dialog>
  );
}
