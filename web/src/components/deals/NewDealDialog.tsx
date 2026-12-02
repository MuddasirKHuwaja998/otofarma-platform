import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { regionForProvince } from '@oto/shared';
import { Field, Input, Select } from '@/components/ui/input';
import { Dialog } from '@/components/ui/overlay';
import { ApiError, post } from '@/lib/api';
import { fromDateTimeInput } from '@/lib/format';
import { useMeta } from '@/lib/session';

const BUSINESS_TYPES = ['hearing_care', 'optical', 'pharmacy_point', 'other_retail'];

interface SiteDraft {
  label: string;
  addressLine: string;
  city: string;
  province: string;
  postcode: string;
}

const emptySite = (): SiteDraft => ({ label: '', addressLine: '', city: '', province: '', postcode: '' });

function defaultDue() {
  const d = new Date(Date.now() + 2 * 86400_000);
  return `${d.toISOString().slice(0, 10)}T10:00`;
}

export function NewDealDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const { data: meta } = useMeta();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState({
    name: '',
    businessType: 'hearing_care',
    town: '',
    province: '',
    regionId: '',
    brandId: '',
    leadSource: '',
    referrer: '',
    vatNumber: '',
    nextActionText: '',
    nextActionDue: defaultDue(),
    contactName: '',
    contactPhone: '',
    contactEmail: '',
  });
  const [sites, setSites] = useState<SiteDraft[]>([emptySite()]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  const create = useMutation({
    mutationFn: () =>
      post<{ deal: { id: string; number: string }; duplicates: { number: string; name: string }[] }>('/api/deals', {
        name: f.name,
        businessType: f.businessType,
        town: f.town,
        province: f.province || null,
        regionId: f.regionId || null,
        brandId: f.brandId || null,
        leadSource: f.leadSource || null,
        referrer: f.referrer || null,
        vatNumber: f.vatNumber || null,
        nextActionText: f.nextActionText,
        nextActionDue: fromDateTimeInput(f.nextActionDue),
        ownerContact: { name: f.contactName, phone: f.contactPhone || null, email: f.contactEmail || null },
        sites: sites.filter((s) => s.addressLine.trim()).map((s) => ({ ...s, label: s.label || s.city || t('deals.site'), province: s.province || null, postcode: s.postcode || null })),
      }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['deals'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
      onOpenChange(false);
      if (res.duplicates.length) {
        toast.warning(t('deals.duplicateWarning', { list: res.duplicates.map((d) => `${d.number} ${d.name}`).join(', ') }), { duration: 8000 });
      } else {
        toast.success(t('deals.created', { number: res.deal.number }));
      }
      navigate(`/hq/deals/${res.deal.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
    },
  });

  const err = (k: string) => errors[k] ?? errors[`ownerContact.${k}`];
  const valid = f.name.trim().length >= 2 && f.town.trim().length >= 2 && f.nextActionText.trim().length >= 2 && f.contactName.trim().length >= 2;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={t('deals.new')}
      description={t('deals.newBody')}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={create.isPending} disabled={!valid} onClick={() => create.mutate()}>
            {t('deals.create')}
          </Button>
        </>
      }
    >
      <div className="grid gap-6">
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="label-caps mb-3">{t('deals.business')}</legend>
          <Field label={t('deals.name')} required error={err('name')} className="sm:col-span-2">
            {(id) => <Input id={id} value={f.name} onChange={set('name')} placeholder="Centro Udito Rossi" autoFocus />}
          </Field>
          <Field label={t('deals.businessType')} required>
            {(id) => (
              <Select id={id} value={f.businessType} onChange={set('businessType')}>
                {BUSINESS_TYPES.map((b) => (
                  <option key={b} value={b}>
                    {t(`businessType.${b}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('deals.vatNumber')} error={err('vatNumber')} hint={t('deals.vatHint')}>
            {(id, d) => <Input id={id} aria-describedby={d} value={f.vatNumber} onChange={set('vatNumber')} placeholder="IT01234567897" aria-invalid={!!err('vatNumber') || undefined} />}
          </Field>
          <Field label={t('deals.town')} required error={err('town')}>
            {(id) => <Input id={id} value={f.town} onChange={set('town')} placeholder="Napoli" />}
          </Field>
          <Field label={t('deals.province')}>
            {(id) => (
              <Input
                id={id}
                value={f.province}
                onChange={(e) => {
                  const province = e.target.value.toUpperCase();
                  // Suggest the region from the province, unless one was already chosen.
                  const region = meta?.regions.find((r) => r.name === regionForProvince(province));
                  setF((p) => ({ ...p, province, regionId: p.regionId || region?.id || '' }));
                }}
                placeholder="NA"
                maxLength={4}
              />
            )}
          </Field>
          <Field label={t('deals.region')} error={err('regionId')}>
            {(id) => (
              <Select id={id} value={f.regionId} onChange={set('regionId')}>
                <option value="">{t('common.notSet')}</option>
                {meta?.regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('deals.brand')}>
            {(id) => (
              <Select id={id} value={f.brandId} onChange={set('brandId')}>
                <option value="">{t('common.notSet')}</option>
                {meta?.brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('deals.leadSource')}>
            {(id) => <Input id={id} value={f.leadSource} onChange={set('leadSource')} placeholder={t('deals.leadSourcePlaceholder')} />}
          </Field>
          <Field label={t('deals.referrer')}>
            {(id) => <Input id={id} value={f.referrer} onChange={set('referrer')} />}
          </Field>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="label-caps mb-3">{t('deals.ownerContact')}</legend>
          <Field label={t('common.name')} required error={err('name')}>
            {(id) => <Input id={id} value={f.contactName} onChange={set('contactName')} />}
          </Field>
          <Field label={t('common.phone')}>
            {(id) => <Input id={id} type="tel" value={f.contactPhone} onChange={set('contactPhone')} />}
          </Field>
          <Field label={t('common.email')} error={err('email')}>
            {(id) => <Input id={id} type="email" value={f.contactEmail} onChange={set('contactEmail')} />}
          </Field>
        </fieldset>

        <fieldset className="grid gap-3">
          <legend className="label-caps mb-3">{t('deals.candidateSites')}</legend>
          {sites.map((s, i) => (
            <div key={i} className="grid gap-3 rounded-xl border border-line bg-surface-2/50 p-3 sm:grid-cols-[1fr_2fr_1fr_auto]">
              <Input aria-label={t('deals.siteLabel')} placeholder={t('deals.siteLabel')} value={s.label} onChange={(e) => setSites((p) => p.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <Input aria-label={t('deals.address')} placeholder={t('deals.address')} value={s.addressLine} onChange={(e) => setSites((p) => p.map((x, j) => (j === i ? { ...x, addressLine: e.target.value } : x)))} />
              <Input aria-label={t('deals.city')} placeholder={t('deals.city')} value={s.city} onChange={(e) => setSites((p) => p.map((x, j) => (j === i ? { ...x, city: e.target.value } : x)))} />
              <Button variant="ghost" size="icon" aria-label={t('common.remove')} onClick={() => setSites((p) => p.filter((_, j) => j !== i))} disabled={sites.length === 1}>
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setSites((p) => [...p, emptySite()])}>
            <Plus />
            {t('deals.addSite')}
          </Button>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-[2fr_1fr]">
          <legend className="label-caps mb-3">{t('deals.nextAction')}</legend>
          <Field label={t('deals.nextActionText')} required>
            {(id) => <Input id={id} value={f.nextActionText} onChange={set('nextActionText')} placeholder={t('deals.nextActionPlaceholder')} />}
          </Field>
          <Field label={t('deals.due')} required>
            {(id) => <Input id={id} type="datetime-local" value={f.nextActionDue} onChange={set('nextActionDue')} />}
          </Field>
        </fieldset>
      </div>
    </Dialog>
  );
}
