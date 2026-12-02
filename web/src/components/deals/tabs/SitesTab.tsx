import { Accessibility, Hammer, MapPin, Pencil, Plus, Ruler, Trash2, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/misc';
import { Sheet, useConfirm } from '@/components/ui/overlay';
import { del, patch, post } from '@/lib/api';
import { date } from '@/lib/format';
import type { DealDetail, Site } from '../types';
import { useDealMutation } from '../useDealMutation';

const empty = { label: '', addressLine: '', city: '', province: '', postcode: '', useRights: '', floorAreaM2: '', availableOn: '', accessibility: '', equipment: '', proposedWorks: '' };

export function SitesTab({ data }: { data: DealDetail }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<Site | 'new' | null>(null);
  const locked = ['signed', 'closed_won', 'closed_lost'].includes(data.deal.stage);
  const can = data.permissions.edit && !locked;
  const remove = useDealMutation(data.deal.id, (id: string) => del(`/api/deals/${data.deal.id}/sites/${id}`), { success: t('common.removed') });

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted">{locked ? t('sites.locked') : t('sites.intro')}</p>
        {can && (
          <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
            <Plus />
            {t('deals.addSite')}
          </Button>
        )}
      </div>
      {!data.sites.length && <EmptyState icon={<MapPin className="size-5" />} title={t('sites.empty')} />}
      <div className="grid gap-3 md:grid-cols-2">
        {data.sites.map((s, i) => (
          <article key={s.id} className="card hover-lift overflow-hidden">
            <div className="relative h-20 overflow-hidden bg-gradient-to-br from-accent-soft to-surface-2">
              <svg className="absolute inset-0 h-full w-full opacity-30" aria-hidden>
                <defs>
                  <pattern id={`map-${i}`} width="22" height="22" patternUnits="userSpaceOnUse">
                    <path d="M0 11h22M11 0v22" style={{ stroke: 'var(--accent)' }} strokeWidth="0.6" />
                  </pattern>
                </defs>
                <rect width="100%" height="100%" fill={`url(#map-${i})`} />
              </svg>
              <span className="absolute left-4 top-4 grid size-10 place-items-center rounded-full bg-surface shadow-md">
                <MapPin className="size-5 text-accent-text" />
              </span>
              {can && (
                <div className="absolute right-2 top-2 flex gap-1">
                  <Button variant="secondary" size="icon-sm" aria-label={t('common.edit')} onClick={() => setEditing(s)}>
                    <Pencil />
                  </Button>
                  <Button
                    variant="secondary"
                    size="icon-sm"
                    aria-label={t('common.remove')}
                    onClick={async () => {
                      if (await confirm({ title: t('sites.removeTitle', { name: s.label }), danger: true, confirmLabel: t('common.remove') })) remove.mutate(s.id);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
              )}
            </div>
            <div className="grid gap-2 p-4 text-sm">
              <div>
                <p className="font-semibold">{s.label}</p>
                <p className="text-muted">
                  {s.addressLine}, {s.postcode ? `${s.postcode} ` : ''}
                  {s.city}
                  {s.province ? ` (${s.province})` : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {s.useRights && <Badge tone="accent">{t(`useRights.${s.useRights}`)}</Badge>}
                {s.floorAreaM2 && (
                  <Badge tone="outline">
                    <Ruler className="size-3" />
                    {s.floorAreaM2} m²
                  </Badge>
                )}
                {s.availableOn && <Badge tone="outline">{t('sites.availableFrom', { date: date(s.availableOn) })}</Badge>}
              </div>
              <dl className="grid gap-1.5 text-xs text-muted">
                {s.accessibility && <Detail icon={<Accessibility />} text={s.accessibility} />}
                {s.equipment && <Detail icon={<Wrench />} text={s.equipment} />}
                {s.proposedWorks && <Detail icon={<Hammer />} text={s.proposedWorks} />}
              </dl>
            </div>
          </article>
        ))}
      </div>
      <SiteSheet data={data} editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function Detail({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex items-start gap-2 [&_svg]:mt-0.5 [&_svg]:size-3.5 [&_svg]:shrink-0">
      {icon}
      <span>{text}</span>
    </div>
  );
}

function SiteSheet({ data, editing, onClose }: { data: DealDetail; editing: Site | 'new' | null; onClose: () => void }) {
  const { t } = useTranslation();
  const [f, setF] = useState(empty);
  useEffect(() => {
    if (editing === 'new') setF(empty);
    else if (editing)
      setF({
        label: editing.label,
        addressLine: editing.addressLine,
        city: editing.city,
        province: editing.province ?? '',
        postcode: editing.postcode ?? '',
        useRights: editing.useRights ?? '',
        floorAreaM2: editing.floorAreaM2 ? String(editing.floorAreaM2) : '',
        availableOn: editing.availableOn ?? '',
        accessibility: editing.accessibility ?? '',
        equipment: editing.equipment ?? '',
        proposedWorks: editing.proposedWorks ?? '',
      });
  }, [editing]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const save = useDealMutation(
    data.deal.id,
    () => {
      const body = {
        label: f.label,
        addressLine: f.addressLine,
        city: f.city,
        province: f.province || null,
        postcode: f.postcode || null,
        useRights: f.useRights || null,
        floorAreaM2: f.floorAreaM2 ? Number(f.floorAreaM2) : null,
        availableOn: f.availableOn || null,
        accessibility: f.accessibility || null,
        equipment: f.equipment || null,
        proposedWorks: f.proposedWorks || null,
      };
      return editing === 'new' ? post(`/api/deals/${data.deal.id}/sites`, body) : patch(`/api/deals/${data.deal.id}/sites/${(editing as Site).id}`, body);
    },
    { success: t('common.saved'), onSuccess: onClose },
  );
  const valid = f.label.trim() && f.addressLine.trim().length >= 3 && f.city.trim().length >= 2;
  return (
    <Sheet
      open={!!editing}
      onOpenChange={(o) => !o && onClose()}
      title={editing === 'new' ? t('deals.addSite') : t('sites.edit')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={save.isPending} disabled={!valid} onClick={() => save.mutate()}>{t('common.save')}</Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('deals.siteLabel')} required className="sm:col-span-2">{(id) => <Input id={id} value={f.label} onChange={set('label')} autoFocus />}</Field>
        <Field label={t('deals.address')} required className="sm:col-span-2">{(id) => <Input id={id} value={f.addressLine} onChange={set('addressLine')} />}</Field>
        <Field label={t('deals.city')} required>{(id) => <Input id={id} value={f.city} onChange={set('city')} />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('deals.province')}>{(id) => <Input id={id} value={f.province} onChange={set('province')} maxLength={4} />}</Field>
          <Field label={t('sites.postcode')}>{(id) => <Input id={id} value={f.postcode} onChange={set('postcode')} maxLength={10} />}</Field>
        </div>
        <Field label={t('sites.useRights')}>
          {(id) => (
            <Select id={id} value={f.useRights} onChange={set('useRights')}>
              <option value="">{t('common.notSet')}</option>
              {['owned', 'leased', 'hosted', 'other'].map((u) => <option key={u} value={u}>{t(`useRights.${u}`)}</option>)}
            </Select>
          )}
        </Field>
        <Field label={t('sites.floorArea')}>{(id) => <Input id={id} inputMode="numeric" value={f.floorAreaM2} onChange={set('floorAreaM2')} />}</Field>
        <Field label={t('sites.availableOn')}>{(id) => <Input id={id} type="date" value={f.availableOn} onChange={set('availableOn')} />}</Field>
        <Field label={t('sites.accessibility')} className="sm:col-span-2">{(id) => <Input id={id} value={f.accessibility} onChange={set('accessibility')} />}</Field>
        <Field label={t('sites.equipment')} className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={f.equipment} onChange={set('equipment')} />}</Field>
        <Field label={t('sites.proposedWorks')} className="sm:col-span-2">{(id) => <Textarea id={id} rows={2} value={f.proposedWorks} onChange={set('proposedWorks')} />}</Field>
      </div>
    </Sheet>
  );
}
