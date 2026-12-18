import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Copy, Download, GripVertical, Lock, MailWarning, Pencil, Plus, Save, Send, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, Input, MoneyInput, Select, Textarea } from '@/components/ui/input';
import { Avatar, PageHeader, Section, Skeleton, Switch } from '@/components/ui/misc';
import { Dialog, TabPanel, Tabs } from '@/components/ui/overlay';
import { ApiError, get, patch, post, put } from '@/lib/api';
import { dateTime, money } from '@/lib/format';
import { useMeta } from '@/lib/session';
import { centsToInput, euroInputToCents } from '@/lib/utils';

export function SettingsPage() {
  const { t } = useTranslation();
  const [tab, setTab] = useState('form');
  return (
    <div>
      <PageHeader title={t('nav.settings')} subtitle={t('settings.subtitle')} />
      <Tabs
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: 'form', label: t('settings.tab.form') },
          { value: 'rules', label: t('settings.tab.rules') },
          { value: 'checklists', label: t('settings.tab.checklists') },
          { value: 'templates', label: t('settings.tab.templates') },
          { value: 'reference', label: t('settings.tab.reference') },
        ]}
      >
        <TabPanel value="form">
          <div className="grid gap-5">
            <MailSettings />
            <RegistrationRecipients />
            <ClientFormLinks />
          </div>
        </TabPanel>
        <TabPanel value="rules"><ApprovalRules /></TabPanel>
        <TabPanel value="checklists"><Checklists /></TabPanel>
        <TabPanel value="templates"><Templates /></TabPanel>
        <TabPanel value="reference"><Reference /></TabPanel>
      </Tabs>
    </div>
  );
}

// ---------------------------------------------------------------------------

interface Rule {
  id: string;
  name: string;
  appliesTo: string;
  minAmountCents: number;
  maxAmountCents: number | null;
  approverId: string;
  approverName: string | null;
  mandate: string | null;
  active: boolean;
}

function ApprovalRules() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: meta } = useMeta();
  const { data, isLoading } = useQuery({ queryKey: ['rules'], queryFn: () => get<Rule[]>('/api/admin/approval-rules') });
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);
  const [f, setF] = useState({ name: '', appliesTo: 'any', min: '0', max: '', approverId: '', mandate: '', active: true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    setErrors({});
    if (editing === 'new') setF({ name: '', appliesTo: 'any', min: '0', max: '', approverId: '', mandate: '', active: true });
    else if (editing) setF({ name: editing.name, appliesTo: editing.appliesTo, min: centsToInput(editing.minAmountCents), max: centsToInput(editing.maxAmountCents), approverId: editing.approverId, mandate: editing.mandate ?? '', active: editing.active });
  }, [editing]);
  const save = useMutation({
    mutationFn: () => {
      const body = { name: f.name, appliesTo: f.appliesTo, minAmountCents: euroInputToCents(f.min) ?? 0, maxAmountCents: f.max ? euroInputToCents(f.max) : null, approverId: f.approverId, mandate: f.mandate || null, active: f.active };
      return editing === 'new' ? post('/api/admin/approval-rules', body) : patch(`/api/admin/approval-rules/${(editing as Rule).id}`, body);
    },
    onSuccess: () => {
      toast.success(t('common.saved'));
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['rules'] });
    },
    onError: (e) => e instanceof ApiError && e.fields && setErrors(e.fields),
  });
  const approvers = meta?.people.filter((p) => p.roles.includes('hq_approver') || p.roles.includes('owner')) ?? [];
  return (
    <Section
      title={t('settings.rulesTitle')}
      description={t('settings.rulesBody')}
      actions={<Button variant="primary" size="sm" onClick={() => setEditing('new')}><Plus />{t('settings.addRule')}</Button>}
    >
      {isLoading ? (
        <Skeleton className="h-32" />
      ) : (
        <div className="grid gap-3">
          {data?.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-line p-4">
              <div className="grid min-w-0 flex-1 gap-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{r.name}</span>
                  {!r.active && <Badge tone="neutral">{t('settings.inactive')}</Badge>}
                  <Badge tone="outline">{r.appliesTo === 'any' ? t('settings.anyDocument') : t(`offerKind.${r.appliesTo}`)}</Badge>
                </div>
                <span className="text-sm text-muted tabular">
                  {money(r.minAmountCents)} – {r.maxAmountCents ? money(r.maxAmountCents) : t('settings.noLimit')} · {t('settings.approver')}: <span className="font-medium text-fg">{r.approverName}</span>
                </span>
                {r.mandate && <span className="text-xs text-subtle">{r.mandate}</span>}
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={t('common.edit')} onClick={() => setEditing(r)}><Pencil /></Button>
            </div>
          ))}
        </div>
      )}
      <Dialog
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing === 'new' ? t('settings.addRule') : t('settings.editRule')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={save.isPending} disabled={f.name.trim().length < 2 || !f.approverId} onClick={() => save.mutate()}>{t('common.save')}</Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('common.name')} className="sm:col-span-2" error={errors.name}>{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
          <Field label={t('settings.from')}>{(id) => <MoneyInput id={id} value={f.min} onChange={(v) => setF({ ...f, min: v })} />}</Field>
          <Field label={t('settings.upTo')} hint={t('settings.upToHint')} error={errors.maxAmountCents}>{(id) => <MoneyInput id={id} value={f.max} onChange={(v) => setF({ ...f, max: v })} placeholder="—" />}</Field>
          <Field label={t('settings.appliesTo')}>
            {(id) => (
              <Select id={id} value={f.appliesTo} onChange={(e) => setF({ ...f, appliesTo: e.target.value })}>
                <option value="any">{t('settings.anyDocument')}</option>
                {['offer', 'loi', 'final_agreement'].map((k) => <option key={k} value={k}>{t(`offerKind.${k}`)}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t('settings.approver')} error={errors.approverId}>
            {(id) => (
              <Select id={id} value={f.approverId} onChange={(e) => setF({ ...f, approverId: e.target.value })}>
                <option value="">{t('common.choose')}</option>
                {approvers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t('settings.mandate')} className="sm:col-span-2">{(id) => <Input id={id} value={f.mandate} onChange={(e) => setF({ ...f, mandate: e.target.value })} />}</Field>
          <label className="flex items-center gap-3 text-sm sm:col-span-2">
            <Switch checked={f.active} onCheckedChange={(v) => setF({ ...f, active: v })} label={t('settings.active')} />
            {t('settings.active')}
          </label>
        </div>
      </Dialog>
    </Section>
  );
}

// ---------------------------------------------------------------------------

interface TemplateItem {
  title: string;
  category: string;
  requiredFor: string;
  waivable: boolean;
  docClass: string;
  perSite: boolean;
}
interface ChecklistTemplate {
  id: string;
  name: string;
  dealModel: string;
  active: boolean;
  items: TemplateItem[];
}

function Checklists() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['checklists'], queryFn: () => get<ChecklistTemplate[]>('/api/admin/checklist-templates') });
  const [editing, setEditing] = useState<ChecklistTemplate | null>(null);
  const [items, setItems] = useState<TemplateItem[]>([]);
  const [name, setName] = useState('');
  useEffect(() => {
    if (editing) {
      setItems(editing.items.map(({ title, category, requiredFor, waivable, docClass, perSite }) => ({ title, category, requiredFor, waivable, docClass, perSite })));
      setName(editing.name);
    }
  }, [editing]);
  const save = useMutation({
    mutationFn: () => put(`/api/admin/checklist-templates/${editing!.id}`, { name, dealModel: editing!.dealModel, active: editing!.active, items }),
    onSuccess: () => {
      toast.success(t('common.saved'));
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['checklists'] });
      void qc.invalidateQueries({ queryKey: ['meta'] });
    },
  });
  const upd = (i: number, p: Partial<TemplateItem>) => setItems((x) => x.map((it, j) => (j === i ? { ...it, ...p } : it)));
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted">{t('settings.checklistsBody')}</p>
      {isLoading ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data?.map((c) => (
            <article key={c.id} className="card hover-lift grid gap-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-xs text-muted">{t(`dealModel.${c.dealModel}`)} · {t('settings.itemsCount', { count: c.items.length })}</p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setEditing(c)}><Pencil />{t('common.edit')}</Button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone="accent">{t('settings.offerItems', { count: c.items.filter((i) => i.requiredFor === 'offer').length })}</Badge>
                <Badge tone="warning">{t('settings.closingItems', { count: c.items.filter((i) => i.requiredFor === 'closing').length })}</Badge>
                <Badge tone="outline">{t('settings.waivableItems', { count: c.items.filter((i) => i.waivable).length })}</Badge>
              </div>
            </article>
          ))}
        </div>
      )}
      <Dialog
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        size="xl"
        title={t('settings.editChecklist')}
        description={t('settings.editChecklistBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={save.isPending} disabled={!items.length || items.some((i) => i.title.trim().length < 2 || i.category.trim().length < 2)} onClick={() => save.mutate()}><Save />{t('common.save')}</Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label={t('common.name')}>{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <div className="grid gap-2">
            {items.map((it, i) => (
              <div key={i} className="grid items-center gap-2 rounded-xl border border-line p-2.5 sm:grid-cols-[auto_2fr_1fr_1fr_1fr_auto_auto_auto]">
                <GripVertical className="hidden size-4 text-subtle sm:block" />
                <Input aria-label={t('diligence.itemTitle')} value={it.title} onChange={(e) => upd(i, { title: e.target.value })} />
                <Input aria-label={t('diligence.category')} value={it.category} onChange={(e) => upd(i, { category: e.target.value })} />
                <Select aria-label={t('diligence.blocks')} value={it.requiredFor} onChange={(e) => upd(i, { requiredFor: e.target.value })}>
                  <option value="offer">{t('diligence.for.offer')}</option>
                  <option value="closing">{t('diligence.for.closing')}</option>
                </Select>
                <Select aria-label={t('diligence.section')} value={it.docClass} onChange={(e) => upd(i, { docClass: e.target.value })}>
                  {['general', 'finance', 'payroll', 'identity', 'legal'].map((c) => <option key={c} value={c}>{t(`docClass.${c}`)}</option>)}
                </Select>
                <label className="flex items-center gap-1.5 text-xs whitespace-nowrap"><Switch checked={it.waivable} onCheckedChange={(v) => upd(i, { waivable: v })} label={t('diligence.waivableLabel')} />{t('settings.waivable')}</label>
                <label className="flex items-center gap-1.5 text-xs whitespace-nowrap"><Switch checked={it.perSite} onCheckedChange={(v) => upd(i, { perSite: v })} label={t('settings.perSite')} />{t('settings.perSite')}</label>
                <Button variant="ghost" size="icon-sm" aria-label={t('common.remove')} onClick={() => setItems((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
              </div>
            ))}
          </div>
          <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setItems((x) => [...x, { title: '', category: '', requiredFor: 'offer', waivable: false, docClass: 'general', perSite: false }])}><Plus />{t('diligence.addItem')}</Button>
          <p className="flex items-center gap-2 text-xs text-subtle"><Lock className="size-3.5" />{t('settings.checklistNote')}</p>
        </div>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------

interface DocTemplate {
  id: string;
  kind: string;
  name: string;
  body: string;
  version: number;
  updatedAt: string;
}

function Templates() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['doc-templates'], queryFn: () => get<DocTemplate[]>('/api/admin/doc-templates') });
  const [kind, setKind] = useState('offer');
  const current = data?.find((d) => d.kind === kind);
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  useEffect(() => {
    if (current) {
      setName(current.name);
      setBody(current.body);
    }
  }, [current]);
  const save = useMutation({
    mutationFn: () => put(`/api/admin/doc-templates/${kind}`, { name, body }),
    onSuccess: () => {
      toast.success(t('settings.templateSaved'));
      void qc.invalidateQueries({ queryKey: ['doc-templates'] });
    },
  });
  const placeholders = ['deal_name', 'deal_number', 'counterparty', 'town', 'date', 'version', 'valid_until', 'agreed_price', 'sites'];
  return (
    <Section
      title={t('settings.templatesTitle')}
      description={t('settings.templatesBody')}
      actions={<Button variant="primary" size="sm" loading={save.isPending} disabled={!current || (name === current.name && body === current.body)} onClick={() => save.mutate()}><Save />{t('settings.saveVersion')}</Button>}
    >
      {isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {['offer', 'loi', 'final_agreement', 'privacy_form'].map((k) => (
              <button key={k} onClick={() => setKind(k)} className={`rounded-full border px-3 py-1 text-[13px] font-medium ${kind === k ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg'}`} aria-pressed={kind === k}>
                {k === 'privacy_form' ? t('settings.privacyTemplate') : t(`offerKind.${k}`)}
              </button>
            ))}
            {current && <span className="ml-auto text-xs text-subtle">{t('settings.templateVersion', { v: current.version, when: dateTime(current.updatedAt) })}</span>}
          </div>
          <Field label={t('common.name')}>{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label={t('settings.templateBody')} hint={t('settings.templateHint')}>{(id, h) => <Textarea id={id} aria-describedby={h} rows={16} value={body} onChange={(e) => setBody(e.target.value)} className="font-mono text-[13px]" />}</Field>
          {kind === 'privacy_form' ? (
            <p className="text-xs text-subtle">{t('settings.privacyHint')}</p>
          ) : (
          <div className="flex flex-wrap gap-1.5">
            {placeholders.map((p) => (
              <button key={p} onClick={() => setBody((b) => `${b}{{${p}}}`)} className="rounded-md border border-line bg-surface-2 px-2 py-0.5 font-mono text-xs text-muted hover:text-fg">{`{{${p}}}`}</button>
            ))}
          </div>
          )}
        </div>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------------------

function Reference() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: meta } = useMeta();
  const [form, setForm] = useState<{ type: 'regions' | 'brands'; id?: string; code: string; name: string } | null>(null);
  const save = useMutation({
    mutationFn: () => (form!.id ? patch(`/api/admin/${form!.type}/${form!.id}`, { code: form!.code, name: form!.name }) : post(`/api/admin/${form!.type}`, { code: form!.code, name: form!.name })),
    onSuccess: () => {
      toast.success(t('common.saved'));
      setForm(null);
      void qc.invalidateQueries({ queryKey: ['meta'] });
    },
  });
  const List = ({ type, items }: { type: 'regions' | 'brands'; items: { id: string; code: string; name: string }[] }) => (
    <Section title={t(`settings.${type}`)} actions={<Button variant="ghost" size="sm" onClick={() => setForm({ type, code: '', name: '' })}><Plus />{t('common.add')}</Button>}>
      <ul className="grid gap-1.5">
        {items.map((x) => (
          <li key={x.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2">
            <Badge tone="outline">{x.code}</Badge>
            <span className="flex-1 text-sm">{x.name}</span>
            <Button variant="ghost" size="icon-sm" aria-label={t('common.edit')} onClick={() => setForm({ type, id: x.id, code: x.code, name: x.name })}><Pencil /></Button>
          </li>
        ))}
      </ul>
    </Section>
  );
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <List type="regions" items={meta?.regions ?? []} />
      <List type="brands" items={meta?.brands ?? []} />
      <Dialog
        open={!!form}
        onOpenChange={(o) => !o && setForm(null)}
        size="sm"
        title={form?.id ? t('common.edit') : t('common.add')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setForm(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={save.isPending} disabled={!form || form.code.length < 2 || form.name.length < 2} onClick={() => save.mutate()}>{t('common.save')}</Button>
          </>
        }
      >
        {form && (
          <div className="grid gap-4">
            <Field label={t('settings.code')}>{(id) => <Input id={id} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} maxLength={20} />}</Field>
            <Field label={t('common.name')}>{(id) => <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------

interface FormLink {
  id: string;
  slug: string;
  label: string;
  ownerId: string | null;
  ownerName: string | null;
  isDefault: boolean;
  active: boolean;
  url: string;
  qr: string;
  submissions: number;
}

/** Links to the public client form: the general one and personal ones that route requests to a person. */
/** Whether the platform can send emails (Brevo), with a test message to check the setup end to end. */
function MailSettings() {
  const { t } = useTranslation();
  const { data } = useQuery({ queryKey: ['mail-status'], queryFn: () => get<{ configured: boolean; from: string | null; fromName: string | null }>('/api/mail/status') });
  const test = useMutation({
    mutationFn: () => post<{ to: string }>('/api/admin/mail/test'),
    onSuccess: (r) => toast.success(t('settings.mail.testSent', { email: r.to })),
    onError: (e) => toast.error(e instanceof ApiError ? e.message : t('errors.generic')),
  });
  if (!data) return <Skeleton className="h-28 rounded-[var(--radius)]" />;
  return (
    <Section
      title={t('settings.mail.title')}
      description={t('settings.mail.body')}
      actions={
        data.configured ? (
          <Button variant="secondary" size="sm" loading={test.isPending} onClick={() => test.mutate()}>
            <Send />
            {t('settings.mail.test')}
          </Button>
        ) : undefined
      }
    >
      <div className="flex items-start gap-3">
        <span className={data.configured ? 'grid size-9 shrink-0 place-items-center rounded-xl bg-success-soft text-success' : 'grid size-9 shrink-0 place-items-center rounded-xl bg-warning-soft text-[color-mix(in_oklch,var(--warning)_75%,var(--fg))]'}>
          {data.configured ? <CheckCircle2 className="size-5" /> : <MailWarning className="size-5" />}
        </span>
        <div className="grid gap-0.5 text-sm">
          <span className="font-semibold">{data.configured ? t('settings.mail.configured') : t('settings.mail.notConfigured')}</span>
          <span className="text-muted">{data.configured ? t('settings.mail.from', { from: data.fromName ? `${data.fromName} <${data.from}>` : data.from }) : t('settings.mail.notConfiguredBody')}</span>
        </div>
      </div>
    </Section>
  );
}

interface Recipient {
  id: string;
  name: string;
  email: string;
  on: boolean;
  avatarUrl: string | null;
}

/** People told about every registration from the form (in the platform and by email), on top of the link's owner. */
function RegistrationRecipients() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['registration-recipients'], queryFn: () => get<{ people: Recipient[] }>('/api/admin/registration-recipients') });
  const save = useMutation({
    mutationFn: (userIds: string[]) => put<{ people: Recipient[] }>('/api/admin/registration-recipients', { userIds }),
    onMutate: (userIds) => qc.setQueryData<{ people: Recipient[] }>(['registration-recipients'], (d) => d && { people: d.people.map((p) => ({ ...p, on: userIds.includes(p.id) })) }),
    onSuccess: (d) => {
      qc.setQueryData(['registration-recipients'], d);
      toast.success(t('settings.recipients.saved'));
    },
    onError: (e) => {
      toast.error(e instanceof ApiError ? e.message : t('errors.generic'));
      void qc.invalidateQueries({ queryKey: ['registration-recipients'] });
    },
  });
  if (!data) return <Skeleton className="h-40 rounded-[var(--radius)]" />;
  const chosen = data.people.filter((p) => p.on).map((p) => p.id);
  const toggle = (id: string, on: boolean) => save.mutate(on ? [...chosen, id] : chosen.filter((x) => x !== id));
  return (
    <Section title={t('settings.recipients.title')} description={t('settings.recipients.body')}>
      <ul className="grid gap-1 sm:grid-cols-2">
        {data.people.map((p) => (
          <li key={p.id}>
            <label className="flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-surface-2/70">
              <Avatar name={p.name} src={p.avatarUrl} size={32} />
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-sm font-medium">{p.name}</span>
                <span className="truncate text-xs text-muted">{p.email}</span>
              </span>
              <Switch checked={p.on} onCheckedChange={(on) => toggle(p.id, on)} aria-label={p.name} />
            </label>
          </li>
        ))}
      </ul>
      {!chosen.length && <p className="mt-3 rounded-xl bg-warning-soft px-3.5 py-2.5 text-xs text-[color-mix(in_oklch,var(--warning)_70%,var(--fg))]">{t('settings.recipients.none')}</p>}
    </Section>
  );
}

function ClientFormLinks() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: meta } = useMeta();
  const { data, isLoading } = useQuery({ queryKey: ['intake-links'], queryFn: () => get<FormLink[]>('/api/admin/intake-links') });
  const [creating, setCreating] = useState(false);
  const [f, setF] = useState({ label: '', ownerId: '' });
  const [qr, setQr] = useState<FormLink | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['intake-links'] });
  const create = useMutation({
    mutationFn: () => post('/api/admin/intake-links', { label: f.label, ownerId: f.ownerId || null }),
    onSuccess: () => {
      toast.success(t('formLinks.created'));
      setCreating(false);
      setF({ label: '', ownerId: '' });
      void refresh();
    },
  });
  const toggle = async (l: FormLink) => {
    await patch(`/api/admin/intake-links/${l.id}`, { active: !l.active });
    toast.success(l.active ? t('formLinks.paused') : t('formLinks.resumed'));
    void refresh();
  };
  const copy = async (url: string) => {
    await navigator.clipboard.writeText(url);
    toast.success(t('common.copied'));
  };
  return (
    <Section
      title={t('formLinks.title')}
      description={t('formLinks.body')}
      actions={<Button variant="primary" size="sm" onClick={() => setCreating(true)}><Plus />{t('formLinks.add')}</Button>}
    >
      {isLoading ? (
        <Skeleton className="h-32" />
      ) : (
        <ul className="grid gap-3">
          {data?.map((l) => (
            <li key={l.id} className={`flex flex-wrap items-center gap-4 rounded-xl border border-line p-4 ${l.active ? '' : 'opacity-60'}`}>
              <button type="button" onClick={() => setQr(l)} className="shrink-0 rounded-lg border border-line bg-white p-1" aria-label={t('formLinks.showQr')}>
                <img src={l.qr} alt="" className="size-14" />
              </button>
              <div className="grid min-w-0 flex-1 gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{l.isDefault ? t('formLinks.general') : l.label}</span>
                  {l.isDefault && <Badge tone="accent">{t('formLinks.default')}</Badge>}
                  {!l.active && <Badge tone="neutral">{t('formLinks.inactive')}</Badge>}
                </div>
                <a href={l.url} target="_blank" rel="noreferrer" className="truncate font-mono text-xs text-accent-text hover:underline">{l.url}</a>
                <span className="text-xs text-muted">
                  {l.ownerName ? t('formLinks.goesTo', { name: l.ownerName }) : t('formLinks.goesToTeam')} · {t('formLinks.received', { count: l.submissions })}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button variant="secondary" size="sm" onClick={() => copy(l.url)}><Copy />{t('common.copy')}</Button>
                {!l.isDefault && (
                  <Button variant="ghost" size="sm" onClick={() => toggle(l)}>{l.active ? t('formLinks.pause') : t('formLinks.resume')}</Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={creating}
        onOpenChange={setCreating}
        title={t('formLinks.add')}
        description={t('formLinks.addBody')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>{t('common.cancel')}</Button>
            <Button variant="primary" loading={create.isPending} disabled={f.label.trim().length < 2} onClick={() => create.mutate()}>{t('formLinks.create')}</Button>
          </>
        }
      >
        <div className="grid gap-4">
          <Field label={t('formLinks.person')} hint={t('formLinks.personHint')}>
            {(id, h) => (
              <Select
                id={id}
                aria-describedby={h}
                value={f.ownerId}
                onChange={(e) => {
                  const person = meta?.people.find((p) => p.id === e.target.value);
                  setF({ ownerId: e.target.value, label: person && (!f.label || meta?.people.some((p) => p.name === f.label)) ? person.name : f.label });
                }}
              >
                <option value="">{t('formLinks.nobody')}</option>
                {meta?.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            )}
          </Field>
          <Field label={t('formLinks.label')} hint={t('formLinks.labelHint')}>{(id, h) => <Input id={id} aria-describedby={h} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder={t('formLinks.labelPh')} />}</Field>
        </div>
      </Dialog>
      <Dialog open={!!qr} onOpenChange={(o) => !o && setQr(null)} size="sm" title={qr ? (qr.isDefault ? t('formLinks.general') : qr.label) : ''} description={t('formLinks.qrBody')}>
        {qr && (
          <div className="grid justify-items-center gap-4">
            <img src={qr.qr} alt={qr.url} className="size-64 rounded-xl border border-line bg-white p-2" />
            <p className="break-all text-center font-mono text-xs text-muted">{qr.url}</p>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => copy(qr.url)}><Copy />{t('common.copy')}</Button>
              <Button asChild variant="primary"><a href={qr.qr} download={`modulo-${qr.slug}.png`}><Download />{t('formLinks.downloadQr')}</a></Button>
            </div>
          </div>
        )}
      </Dialog>
    </Section>
  );
}
