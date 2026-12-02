import { isValidCodiceFiscale, isValidPartitaIva } from '@oto/shared';
import { Building2, Mail, Pencil, Phone, Plus, Trash2, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Avatar, EmptyState } from '@/components/ui/misc';
import { Sheet, useConfirm } from '@/components/ui/overlay';
import { ApiError, del, patch, post } from '@/lib/api';
import type { DealDetail, Party } from '../types';
import { useDealMutation } from '../useDealMutation';

const ROLES = ['owner_contact', 'decision_maker', 'selling_entity', 'shareholder', 'premises_owner', 'authorised_signatory'];

const empty = { role: 'owner_contact', kind: 'person', name: '', vatNumber: '', taxCode: '', email: '', phone: '', capacity: '', sharePercent: '', notes: '' };

export function PartiesTab({ data }: { data: DealDetail }) {
  const { t } = useTranslation();
  const confirm = useConfirm();
  const [editing, setEditing] = useState<Party | 'new' | null>(null);
  const can = data.permissions.edit;
  const remove = useDealMutation(data.deal.id, (id: string) => del(`/api/deals/${data.deal.id}/parties/${id}`), { success: t('common.removed') });

  const groups = ROLES.map((r) => ({ role: r, items: data.parties.filter((p) => p.role === r) })).filter((g) => g.items.length);

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted">{t('parties.intro')}</p>
        {can && (
          <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
            <Plus />
            {t('parties.add')}
          </Button>
        )}
      </div>
      {!data.parties.length && <EmptyState icon={<UserRound className="size-5" />} title={t('parties.empty')} />}
      {groups.map((g) => (
        <section key={g.role}>
          <h3 className="label-caps mb-2">{t(`partyRole.${g.role}`)}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {g.items.map((p) => (
              <article key={p.id} className="card hover-lift flex gap-3 p-4">
                {p.kind === 'company' ? (
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-3 text-muted">
                    <Building2 className="size-5" />
                  </span>
                ) : (
                  <Avatar name={p.name} size={40} />
                )}
                <div className="grid min-w-0 flex-1 gap-1 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate font-semibold">{p.name}</p>
                    {can && (
                      <div className="-mr-2 -mt-1 flex">
                        <Button variant="ghost" size="icon-sm" aria-label={t('common.edit')} onClick={() => setEditing(p)}>
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t('common.remove')}
                          onClick={async () => {
                            if (await confirm({ title: t('parties.removeTitle', { name: p.name }), danger: true, confirmLabel: t('common.remove') })) remove.mutate(p.id);
                          }}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    )}
                  </div>
                  {p.capacity && <p className="text-xs text-muted">{p.capacity}</p>}
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                    {p.phone && (
                      <a href={`tel:${p.phone}`} className="flex items-center gap-1 hover:text-fg">
                        <Phone className="size-3" />
                        {p.phone}
                      </a>
                    )}
                    {p.email && (
                      <a href={`mailto:${p.email}`} className="flex items-center gap-1 hover:text-fg">
                        <Mail className="size-3" />
                        {p.email}
                      </a>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {p.vatNumber && <Badge tone="outline">P.IVA {p.vatNumber}</Badge>}
                    {p.taxCode && <Badge tone="outline">CF {p.taxCode}</Badge>}
                    {p.sharePercent != null && <Badge tone="accent">{(p.sharePercent / 100).toLocaleString()}%</Badge>}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      <PartySheet data={data} editing={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function PartySheet({ data, editing, onClose }: { data: DealDetail; editing: Party | 'new' | null; onClose: () => void }) {
  const { t } = useTranslation();
  const [f, setF] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    setErrors({});
    if (editing === 'new') setF(empty);
    else if (editing)
      setF({
        role: editing.role,
        kind: editing.kind,
        name: editing.name,
        vatNumber: editing.vatNumber ?? '',
        taxCode: editing.taxCode ?? '',
        email: editing.email ?? '',
        phone: editing.phone ?? '',
        capacity: editing.capacity ?? '',
        sharePercent: editing.sharePercent != null ? String(editing.sharePercent / 100) : '',
        notes: editing.notes ?? '',
      });
  }, [editing]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const local: Record<string, string> = {};
  if (f.vatNumber && !isValidPartitaIva(f.vatNumber)) local.vatNumber = t('validation.vat');
  if (f.taxCode && !f.taxCode.includes('•') && !isValidCodiceFiscale(f.taxCode)) local.taxCode = t('validation.taxCode');
  const errs = { ...local, ...errors };

  const save = useDealMutation(
    data.deal.id,
    async () => {
      const body = {
        role: f.role,
        kind: f.kind,
        name: f.name,
        vatNumber: f.vatNumber || null,
        taxCode: f.taxCode || null,
        email: f.email || null,
        phone: f.phone || null,
        capacity: f.capacity || null,
        sharePercent: f.sharePercent ? Number(f.sharePercent.replace(',', '.')) : null,
        notes: f.notes || null,
      };
      try {
        return editing === 'new' ? await post(`/api/deals/${data.deal.id}/parties`, body) : await patch(`/api/deals/${data.deal.id}/parties/${(editing as Party).id}`, body);
      } catch (e) {
        if (e instanceof ApiError && e.fields) setErrors(e.fields);
        throw e;
      }
    },
    { success: t('common.saved'), onSuccess: onClose },
  );

  return (
    <Sheet
      open={!!editing}
      onOpenChange={(o) => !o && onClose()}
      title={editing === 'new' ? t('parties.add') : t('parties.edit')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={save.isPending} disabled={f.name.trim().length < 2 || Object.keys(local).length > 0} onClick={() => save.mutate()}>{t('common.save')}</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('parties.role')}>
            {(id) => (
              <Select id={id} value={f.role} onChange={set('role')}>
                {ROLES.map((r) => <option key={r} value={r}>{t(`partyRole.${r}`)}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t('parties.kind')}>
            {(id) => (
              <Select id={id} value={f.kind} onChange={set('kind')}>
                <option value="person">{t('parties.person')}</option>
                <option value="company">{t('parties.company')}</option>
              </Select>
            )}
          </Field>
        </div>
        <Field label={t('common.name')} required error={errs.name}>{(id) => <Input id={id} value={f.name} onChange={set('name')} autoFocus />}</Field>
        <Field label={t('parties.capacity')} hint={t('parties.capacityHint')}>{(id, h) => <Input id={id} aria-describedby={h} value={f.capacity} onChange={set('capacity')} />}</Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('common.phone')}>{(id) => <Input id={id} type="tel" value={f.phone} onChange={set('phone')} />}</Field>
          <Field label={t('common.email')} error={errs.email}>{(id) => <Input id={id} type="email" value={f.email} onChange={set('email')} />}</Field>
          <Field label={t('deals.vatNumber')} error={errs.vatNumber}>{(id) => <Input id={id} value={f.vatNumber} onChange={set('vatNumber')} aria-invalid={!!errs.vatNumber || undefined} />}</Field>
          <Field label={t('parties.taxCode')} error={errs.taxCode} hint={t('parties.taxCodeHint')}>{(id, h) => <Input id={id} aria-describedby={h} value={f.taxCode} onChange={set('taxCode')} aria-invalid={!!errs.taxCode || undefined} />}</Field>
        </div>
        {f.role === 'shareholder' && <Field label={t('parties.share')}>{(id) => <Input id={id} inputMode="decimal" value={f.sharePercent} onChange={set('sharePercent')} placeholder="50" />}</Field>}
        <Field label={t('common.notes')}>{(id) => <Textarea id={id} value={f.notes} onChange={set('notes')} />}</Field>
      </div>
    </Sheet>
  );
}
