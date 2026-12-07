import { BUSINESS_TYPES, INTAKE_SPACE, INTAKE_SPACE_TYPES } from '@oto/shared';
import { CalendarCheck, ListChecks, Save } from 'lucide-react';
import { IntakeCard } from '../IntakeCard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { DefinitionList, Section } from '@/components/ui/misc';
import { ApiError, patch, post } from '@/lib/api';
import { date, dateTime, fromDateTimeInput, toDateTimeInput } from '@/lib/format';
import { useMeta } from '@/lib/session';
import type { DealDetail } from '../types';
import { useDealMutation } from '../useDealMutation';

const MODELS = ['share_purchase', 'asset_purchase', 'franchise', 'hosted'];
const TYPES = BUSINESS_TYPES;

export function OverviewTab({ data }: { data: DealDetail }) {
  const { t } = useTranslation();
  const { data: meta } = useMeta();
  const d = data.deal;
  const initial = useMemo(
    () => ({
      name: d.name,
      businessType: d.businessType ?? '',
      dealModel: d.dealModel ?? '',
      town: d.town,
      province: d.province ?? '',
      regionId: d.regionId ?? '',
      brandId: d.brandId ?? '',
      leadSource: d.leadSource ?? '',
      referrer: d.referrer ?? '',
      vatNumber: d.vatNumber ?? '',
      rationale: d.rationale ?? '',
      siteVisitOn: d.siteVisitOn ?? '',
      nextMeetingAt: toDateTimeInput(d.nextMeetingAt),
      nextActionText: d.nextActionText ?? '',
      nextActionDue: toDateTimeInput(d.nextActionDue),
      nextActionOwnerId: d.nextActionOwnerId ?? d.ownerId ?? '',
      spaceAvailability: d.spaceAvailability ?? '',
      spaceType: d.spaceType ?? '',
      spaceAreaM2: d.spaceAreaM2 ? String(d.spaceAreaM2) : '',
    }),
    [d],
  );
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // When the deal reloads (another change, a refetch), take the new values but keep anything the
  // person is still editing. After their own save, take the saved values as they are.
  const previous = useRef(initial);
  const acceptAll = useRef(false);
  useEffect(() => {
    const before = previous.current;
    previous.current = initial;
    if (acceptAll.current) {
      acceptAll.current = false;
      setF(initial);
      return;
    }
    setF((cur) => {
      const next = { ...initial };
      for (const k of Object.keys(initial) as (keyof typeof initial)[]) if (cur[k] !== before[k]) next[k] = cur[k];
      return next;
    });
  }, [initial]);
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const can = data.permissions.edit;

  const save = useDealMutation(
    d.id,
    async () => {
      const body: Record<string, unknown> = { lockVersion: d.lockVersion };
      const toBody = (v: typeof f): Record<string, unknown> => ({
        name: v.name,
        businessType: v.businessType || null,
        dealModel: v.dealModel || null,
        town: v.town,
        province: v.province || null,
        regionId: v.regionId || null,
        brandId: v.brandId || null,
        leadSource: v.leadSource || null,
        referrer: v.referrer || null,
        vatNumber: v.vatNumber || null,
        rationale: v.rationale || null,
        siteVisitOn: v.siteVisitOn || null,
        nextMeetingAt: fromDateTimeInput(v.nextMeetingAt),
        nextActionText: v.nextActionText,
        nextActionDue: fromDateTimeInput(v.nextActionDue),
        nextActionOwnerId: v.nextActionOwnerId || null,
        spaceAvailability: v.spaceAvailability || null,
        spaceType: v.spaceAvailability === 'dedicated' ? v.spaceType || null : null,
        spaceAreaM2: (v.spaceAvailability === 'dedicated' || v.spaceAvailability === 'entire') && Number(v.spaceAreaM2) > 0 ? Number(v.spaceAreaM2) : null,
      });
      // Send only what changed, so a save never overwrites someone else's edit to another field.
      const now = toBody(f);
      const was = toBody(initial);
      for (const k of Object.keys(now)) if (JSON.stringify(now[k] ?? null) !== JSON.stringify(was[k] ?? null)) body[k] = now[k];
      if (!f.nextActionDue) delete body.nextActionDue;
      try {
        setErrors({});
        const res = await patch(`/api/deals/${d.id}`, body);
        acceptAll.current = true;
        return res;
      } catch (e) {
        if (e instanceof ApiError && e.fields) setErrors(e.fields);
        throw e;
      }
    },
    { success: t('common.saved') },
  );

  const templates = meta?.checklistTemplates.filter((x) => x.dealModel === d.dealModel) ?? [];
  const [templateId, setTemplateId] = useState('');
  const selectChecklist = useDealMutation(d.id, () => post(`/api/deals/${d.id}/checklist`, { lockVersion: d.lockVersion, templateId: templateId || templates[0]?.id }), { success: t('deal.checklistSelected') });

  return (
    <div className="grid gap-5">
      <IntakeCard dealId={d.id} />
      <Section
        title={t('deal.qualification')}
        description={t('deal.qualificationBody')}
        actions={
          can && (
            <Button variant="primary" size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
              <Save />
              {t('common.save')}
            </Button>
          )
        }
      >
        <fieldset disabled={!can} className="grid gap-4 sm:grid-cols-2">
          <Field label={t('deals.name')} error={errors.name}>{(id) => <Input id={id} value={f.name} onChange={set('name')} />}</Field>
          <Field label={t('deals.businessType')}>
            {(id) => (
              <Select id={id} value={f.businessType} onChange={set('businessType')}>
                {!f.businessType && <option value="">{t('common.notSet')}</option>}
                {TYPES.map((x) => <option key={x} value={x}>{t(`businessType.${x}`)}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t('deal.route')} hint={d.checklistTemplateId ? t('deal.routeLocked') : t('deal.routeHint')}>
            {(id, h) => (
              <Select id={id} aria-describedby={h} value={f.dealModel} onChange={set('dealModel')} disabled={!!d.checklistTemplateId}>
                <option value="">{t('common.notSet')}</option>
                {MODELS.map((x) => <option key={x} value={x}>{t(`dealModel.${x}`)}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t('deals.vatNumber')} error={errors.vatNumber}>{(id) => <Input id={id} value={f.vatNumber} onChange={set('vatNumber')} aria-invalid={!!errors.vatNumber || undefined} />}</Field>
          <Field label={t('deals.town')}>{(id) => <Input id={id} value={f.town} onChange={set('town')} />}</Field>
          <Field label={t('deals.province')}>{(id) => <Input id={id} value={f.province} onChange={set('province')} maxLength={4} />}</Field>
          <Field label={t('deals.region')} error={errors.regionId}>
            {(id) => (
              <Select id={id} value={f.regionId} onChange={set('regionId')}>
                <option value="">{t('common.notSet')}</option>
                {meta?.regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t('deals.brand')}>
            {(id) => (
              <Select id={id} value={f.brandId} onChange={set('brandId')}>
                <option value="">{t('common.notSet')}</option>
                {meta?.brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t('deal.spaceAvailability')} error={errors.spaceAvailability}>
            {(id) => (
              <Select id={id} value={f.spaceAvailability} onChange={set('spaceAvailability')}>
                <option value="">{t('common.notSet')}</option>
                {INTAKE_SPACE.map((x) => (
                  <option key={x} value={x}>
                    {t(`spaceShort.${x}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {f.spaceAvailability === 'dedicated' || f.spaceAvailability === 'entire' ? (
            <div className="grid grid-cols-[1fr_120px] gap-3">
              {f.spaceAvailability === 'dedicated' ? (
                <Field label={t('form.f.spaceType')}>
                  {(id) => (
                    <Select id={id} value={f.spaceType} onChange={set('spaceType')}>
                      <option value="">{t('common.notSet')}</option>
                      {INTAKE_SPACE_TYPES.map((x) => (
                        <option key={x} value={x}>
                          {t(`form.spaceType.${x}`)}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              ) : (
                <span />
              )}
              <Field label="m²" error={errors.spaceAreaM2}>
                {(id) => <Input id={id} inputMode="numeric" value={f.spaceAreaM2} onChange={(e) => setF((p) => ({ ...p, spaceAreaM2: e.target.value.replace(/\D/g, '').slice(0, 6) }))} />}
              </Field>
            </div>
          ) : (
            <span className="hidden sm:block" />
          )}
          <Field label={t('deals.leadSource')}>{(id) => <Input id={id} value={f.leadSource} onChange={set('leadSource')} />}</Field>
          <Field label={t('deals.referrer')}>{(id) => <Input id={id} value={f.referrer} onChange={set('referrer')} />}</Field>
          <Field label={t('deal.rationale')} className="sm:col-span-2">{(id) => <Textarea id={id} rows={4} value={f.rationale} onChange={set('rationale')} placeholder={t('deal.rationalePlaceholder')} />}</Field>
          <Field label={t('deal.siteVisit')}>{(id) => <Input id={id} type="date" value={f.siteVisitOn} onChange={set('siteVisitOn')} />}</Field>
          <Field label={t('deal.nextMeeting')}>{(id) => <Input id={id} type="datetime-local" value={f.nextMeetingAt} onChange={set('nextMeetingAt')} />}</Field>
        </fieldset>
      </Section>

      <Section title={t('deal.nextAction')} description={t('deal.nextActionBody')}>
        <fieldset disabled={!can} className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
          <Field label={t('deals.nextActionText')}>{(id) => <Input id={id} value={f.nextActionText} onChange={set('nextActionText')} />}</Field>
          <Field label={t('deals.due')}>{(id) => <Input id={id} type="datetime-local" value={f.nextActionDue} onChange={set('nextActionDue')} />}</Field>
          <Field label={t('deal.who')}>
            {(id) => (
              <Select id={id} value={f.nextActionOwnerId} onChange={set('nextActionOwnerId')}>
                {meta?.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            )}
          </Field>
        </fieldset>
        {can && dirty && (
          <div className="mt-4 flex justify-end">
            <Button variant="primary" size="sm" loading={save.isPending} onClick={() => save.mutate()}>
              <CalendarCheck />
              {t('common.save')}
            </Button>
          </div>
        )}
      </Section>

      <Section title={t('deal.checklist')} description={d.checklistName ? t('deal.checklistInUse', { name: d.checklistName }) : t('deal.checklistBody')}>
        {d.checklistTemplateId ? (
          <div className="flex items-center gap-3 text-sm">
            <ListChecks className="size-5 text-accent-text" />
            <span>{t('deal.checklistItems', { count: data.diligence.length })}</span>
          </div>
        ) : !d.dealModel ? (
          <p className="text-sm text-muted">{t('deal.chooseRouteFirst')}</p>
        ) : data.permissions.manageDiligence ? (
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t('deal.checklistTemplate')} className="min-w-[260px]">
              {(id) => (
                <Select id={id} value={templateId || templates[0]?.id || ''} onChange={(e) => setTemplateId(e.target.value)}>
                  {templates.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </Select>
              )}
            </Field>
            <Button variant="primary" loading={selectChecklist.isPending} disabled={!templates.length} onClick={() => selectChecklist.mutate()}>
              <ListChecks />
              {t('deal.selectChecklist')}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted">{t('deal.noChecklistYet')}</p>
        )}
      </Section>

      <Section title={t('deal.record')}>
        <DefinitionList
          columns={3}
          items={[
            { label: t('deal.number'), value: <span className="tabular">{d.number}</span> },
            { label: t('deal.created'), value: dateTime(d.createdAt) },
            { label: t('deal.lastActivity'), value: dateTime(d.lastActivityAt) },
            { label: t('deal.signedOn'), value: date(d.signedOn) },
            { label: t('deal.duplicateStatus'), value: t(`duplicate.${d.duplicateReview}`) },
            { label: t('deal.version'), value: <span className="tabular">{d.lockVersion}</span> },
          ]}
        />
      </Section>
    </div>
  );
}
