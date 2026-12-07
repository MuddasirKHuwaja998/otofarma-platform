import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Phone, Search, ShieldCheck, UserPlus, UserRoundCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Checkbox, Skeleton } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { ApiError, get, post, qs } from '@/lib/api';
import { date } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { DuplicateMatch, Patient, PatientBrief, PatientRow } from './types';

export const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

export function PatientInitials({ p, size = 40, className }: { p: { firstName: string; lastName: string }; size?: number; className?: string }) {
  return (
    <span
      className={cn('grid shrink-0 place-items-center rounded-full bg-[oklch(0.93_0.04_200)] font-semibold text-[oklch(0.38_0.08_210)] dark:bg-[oklch(0.32_0.05_210)] dark:text-[oklch(0.9_0.05_200)]', className)}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden
    >
      {(p.firstName[0] ?? '').toUpperCase()}
      {(p.lastName[0] ?? '').toUpperCase()}
    </span>
  );
}

function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/**
 * Find a patient of this facility, or register a new one (with consent).
 * Used before a screening and before a teleaudiology request.
 */
export function PatientFinder({ onPick, autoFocus = true }: { onPick: (p: PatientBrief) => void; autoFocus?: boolean }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [registering, setRegistering] = useState(false);
  const dq = useDebounced(q.trim());
  const { data, isFetching } = useQuery({
    queryKey: ['patients', 'find', dq],
    queryFn: () => get<{ items: PatientRow[] }>(`/api/centre/patients${qs({ q: dq, limit: 8 })}`).then((r) => r.items),
    placeholderData: (prev) => prev,
  });

  if (registering) return <RegisterPatient initialName={q} onCancel={() => setRegistering(false)} onDone={onPick} />;
  return (
    <div className="grid gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('patients.searchPh')} className="h-11 pl-9 text-[15px]" autoFocus={autoFocus} aria-label={t('patients.search')} />
      </div>
      <div className="grid max-h-[320px] gap-1 overflow-y-auto" aria-busy={isFetching}>
        {!data ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)
        ) : !data.length ? (
          <p className="px-1 py-4 text-center text-sm text-muted">{dq ? t('patients.noneFound', { q: dq }) : t('patients.noneYet')}</p>
        ) : (
          data.map((p) => (
            <button key={p.id} onClick={() => onPick(p)} className="group flex items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left transition-colors hover:border-line hover:bg-surface-2 focus-visible:border-accent">
              <PatientInitials p={p} size={36} />
              <span className="grid min-w-0 flex-1">
                <span className="truncate font-medium">{fullName(p)}</span>
                <span className="truncate text-xs text-muted">
                  {p.code} · {t('patients.ageYears', { count: p.age ?? 0 })}
                  {p.phone && ` · ${p.phone}`}
                </span>
              </span>
              <span className="hidden shrink-0 text-xs text-subtle sm:block">{p.lastScreeningAt ? t('patients.lastTest', { when: date(p.lastScreeningAt) }) : t('patients.noTest')}</span>
              <ArrowRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
            </button>
          ))
        )}
      </div>
      <Button variant="secondary" className="h-11 justify-center" onClick={() => setRegistering(true)}>
        <UserPlus />
        {t('patients.registerNew')}
      </Button>
    </div>
  );
}

/** The simplified registration (name, surname, phone, age) with the privacy notice and consent. */
export function RegisterPatient({ initialName = '', onCancel, onDone }: { initialName?: string; onCancel: () => void; onDone: (p: PatientBrief) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const guess = initialName.trim().split(/\s+/);
  const looksLikeName = initialName.trim() && !/\d/.test(initialName);
  const [f, setF] = useState({ firstName: looksLikeName ? (guess[0] ?? '') : '', lastName: looksLikeName ? guess.slice(1).join(' ') : '', phone: /\d/.test(initialName) ? initialName.trim() : '', age: '' });
  const [privacy, setPrivacy] = useState(false);
  const [health, setHealth] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [forced, setForced] = useState<DuplicateMatch[] | null>(null);
  const df = useDebounced(f, 400);
  const { data: check } = useQuery({
    queryKey: ['patients', 'check', df.firstName, df.lastName, df.phone],
    queryFn: () => post<{ matches: DuplicateMatch[] }>('/api/centre/patients/check', { firstName: df.firstName, lastName: df.lastName, phone: df.phone }),
    enabled: (df.firstName.trim().length > 0 && df.lastName.trim().length > 0) || df.phone.replace(/\D/g, '').length >= 6,
  });
  const matches = forced ?? check?.matches ?? [];
  const age = Number(f.age);
  const valid = f.firstName.trim() && f.lastName.trim() && f.phone.replace(/\D/g, '').length >= 6 && f.age !== '' && Number.isInteger(age) && age >= 0 && age <= 120 && privacy && health;

  const save = useMutation({
    meta: { silent: true },
    mutationFn: (confirmNew: boolean) =>
      post<{ patient: Patient }>('/api/centre/patients', { firstName: f.firstName.trim(), lastName: f.lastName.trim(), phone: f.phone.trim(), age, consent: { privacy: true, health: true }, confirmNew }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['patients'] });
      onDone(r.patient);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'duplicate') setForced((e.details?.matches as DuplicateMatch[]) ?? []);
      else if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else setErrors({ form: e instanceof Error ? e.message : String(e) });
    },
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setF((p) => ({ ...p, [k]: e.target.value }));
    setForced(null);
  };

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('patients.firstName')} required error={errors.firstName}>
          {(id) => <Input id={id} value={f.firstName} onChange={set('firstName')} autoComplete="off" autoFocus />}
        </Field>
        <Field label={t('patients.lastName')} required error={errors.lastName}>
          {(id) => <Input id={id} value={f.lastName} onChange={set('lastName')} autoComplete="off" />}
        </Field>
        <Field label={t('patients.phone')} required error={errors.phone}>
          {(id) => <Input id={id} value={f.phone} onChange={set('phone')} inputMode="tel" autoComplete="off" placeholder="+39 333 123 4567" />}
        </Field>
        <Field label={t('patients.age')} required error={errors.age}>
          {(id) => <Input id={id} value={f.age} onChange={(e) => set('age')({ target: { value: e.target.value.replace(/\D/g, '').slice(0, 3) } })} inputMode="numeric" autoComplete="off" placeholder="65" />}
        </Field>
      </div>

      {matches.length > 0 && (
        <div className="grid gap-2 rounded-xl border border-warning/40 bg-warning-soft p-3">
          <p className="text-sm font-semibold text-[oklch(0.45_0.12_70)] dark:text-warning">{forced ? t('patients.dupBlocked') : t('patients.dupMaybe')}</p>
          {matches.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-3 rounded-lg bg-surface px-3 py-2">
              <PatientInitials p={m} size={32} />
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-sm font-medium">{fullName(m)}</span>
                <span className="flex items-center gap-1.5 truncate text-xs text-muted">
                  {m.code} · {t('patients.ageYears', { count: m.age ?? 0 })}
                  {m.phone && (
                    <>
                      · <Phone className="size-3" /> {m.phone}
                    </>
                  )}
                  {m.samePhone && <span className="font-semibold text-[oklch(0.5_0.12_70)]">· {t('patients.samePhone')}</span>}
                </span>
              </span>
              <Button size="sm" variant="secondary" onClick={() => onDone(m)}>
                <UserRoundCheck />
                {t('patients.useThis')}
              </Button>
            </div>
          ))}
        </div>
      )}

      <ConsentBlock privacy={privacy} health={health} onPrivacy={setPrivacy} onHealth={setHealth} />
      {errors.form && <p className="text-sm text-danger">{errors.form}</p>}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          {t('common.back')}
        </Button>
        {forced ? (
          <Button variant="primary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate(true)}>
            {t('patients.registerAnyway')}
          </Button>
        ) : (
          <Button variant="primary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate(false)}>
            <UserPlus />
            {t('patients.register')}
          </Button>
        )}
      </div>
    </div>
  );
}

/** The privacy notice shown to the patient and the two consents the operator records. */
export function ConsentBlock({ privacy, health, onPrivacy, onHealth }: { privacy: boolean; health: boolean; onPrivacy: (v: boolean) => void; onHealth: (v: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3 rounded-xl border border-line bg-surface-2 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="size-4 text-accent-text" />
        {t('patients.consentTitle')}
      </p>
      <p className="text-[13px] leading-relaxed text-muted">{t('patients.consentNotice')}</p>
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <Checkbox checked={privacy} onCheckedChange={onPrivacy} className="mt-0.5" />
        <span>{t('patients.consentPrivacy')}</span>
      </label>
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <Checkbox checked={health} onCheckedChange={onHealth} className="mt-0.5" />
        <span>{t('patients.consentHealth')}</span>
      </label>
    </div>
  );
}

/** Dialog wrapper: pick or register a patient. */
export function PatientDialog({ open, onOpenChange, title, description, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; onPick: (p: PatientBrief) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} description={description} size="lg">
      {open && <PatientFinder onPick={onPick} />}
    </Dialog>
  );
}

export function useAgeLabel() {
  const { t } = useTranslation();
  return useMemo(() => (p: { age: number | null }) => (p.age === null ? '—' : t('patients.ageYears', { count: p.age })), [t]);
}
