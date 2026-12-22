import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, FileSignature, Phone, Search, ShieldCheck, UserPlus, UserRoundCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { Checkbox, Skeleton } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { ApiError, get, patch, post, qs } from '@/lib/api';
import { date } from '@/lib/format';
import { cn } from '@/lib/utils';
import { IdentityFields, PaperActions, SignatureStep, identityComplete, identityFromPatient, identityTaxCode, type IdentityValue, type Strokes } from './identity';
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
  // Nothing goes further until the patient's details are complete and the form is signed.
  const pick = (p: PatientBrief & { ready?: boolean }) => (p.ready === false ? setCompleting(p.id) : onPick(p));
  const [q, setQ] = useState('');
  const [registering, setRegistering] = useState(false);
  const [completing, setCompleting] = useState<string | null>(null);
  const dq = useDebounced(q.trim());
  const { data, isFetching } = useQuery({
    queryKey: ['patients', 'find', dq],
    queryFn: () => get<{ items: PatientRow[] }>(`/api/centre/patients${qs({ q: dq, limit: 8 })}`).then((r) => r.items),
    placeholderData: (prev) => prev,
  });

  if (registering) return <RegisterPatient initialName={q} onCancel={() => setRegistering(false)} onDone={pick} />;
  if (completing) return <CompletePatient id={completing} onCancel={() => setCompleting(null)} onDone={onPick} />;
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
            <button key={p.id} onClick={() => pick(p)} className="group flex items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left transition-colors hover:border-line hover:bg-surface-2 focus-visible:border-accent">
              <PatientInitials p={p} size={36} />
              <span className="grid min-w-0 flex-1">
                <span className="truncate font-medium">{fullName(p)}</span>
                <span className="truncate text-xs text-muted">
                  {p.code} · {t('patients.ageYears', { count: p.age ?? 0 })}
                  {p.phone && ` · ${p.phone}`}
                </span>
              </span>
              {p.ready ? (
                <span className="hidden shrink-0 text-xs text-subtle sm:block">{p.lastScreeningAt ? t('patients.lastTest', { when: date(p.lastScreeningAt) }) : t('patients.noTest')}</span>
              ) : (
                <span className="shrink-0 rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-[oklch(0.5_0.12_70)]">{p.missing.includes('signature') && p.missing.length === 1 ? t('identity.toSign') : t('identity.toComplete')}</span>
              )}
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

/**
 * Registration in three short steps (Miko, December 2026): the person's details with the codice fiscale worked out,
 * the privacy notice and consents, then the patient signs on the screen (or on paper as a backup).
 */
export function RegisterPatient({ initialName = '', onCancel, onDone }: { initialName?: string; onCancel: () => void; onDone: (p: PatientBrief) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const guess = initialName.trim().split(/\s+/);
  const looksLikeName = initialName.trim() && !/\d/.test(initialName);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [who, setWho] = useState<IdentityValue>({ lastName: looksLikeName ? guess.slice(1).join(' ') : '', firstName: looksLikeName ? (guess[0] ?? '') : '', sex: '', birthDate: '', place: null, taxCode: '', manualTaxCode: false });
  const [contact, setContact] = useState({ phone: /\d/.test(initialName) ? initialName.trim() : '', email: '' });
  const [privacy, setPrivacy] = useState(false);
  const [health, setHealth] = useState(false);
  const [signMode, setSignMode] = useState<'screen' | 'paper'>('screen');
  const [strokes, setStrokes] = useState<Strokes | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [forced, setForced] = useState<DuplicateMatch[] | null>(null);
  const [blocking, setBlocking] = useState(false);
  const [paperFor, setPaperFor] = useState<Patient | null>(null);
  const dq = useDebounced({ firstName: who.firstName, lastName: who.lastName, phone: contact.phone }, 400);
  const { data: check } = useQuery({
    queryKey: ['patients', 'check', dq.firstName, dq.lastName, dq.phone],
    queryFn: () => post<{ matches: DuplicateMatch[] }>('/api/centre/patients/check', dq),
    enabled: (dq.firstName.trim().length > 0 && dq.lastName.trim().length > 0) || dq.phone.replace(/\D/g, '').length >= 6,
  });
  const matches = forced ?? check?.matches ?? [];
  const emailOk = !contact.email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim());
  const detailsOk = identityComplete(who) && contact.phone.replace(/\D/g, '').length >= 6 && emailOk;
  const canSave = detailsOk && privacy && health && (signMode === 'paper' || !!strokes);

  const save = useMutation({
    meta: { silent: true },
    mutationFn: (confirmNew: boolean) =>
      post<{ patient: Patient }>('/api/centre/patients', {
        firstName: who.firstName.trim(),
        lastName: who.lastName.trim(),
        sex: who.sex,
        birthDate: who.birthDate,
        birthPlaceCode: who.place?.code ?? '',
        taxCode: identityTaxCode(who) ?? '',
        phone: contact.phone.trim(),
        email: contact.email.trim(),
        consent: { privacy: true, health: true },
        signature: signMode === 'screen' ? { method: 'screen', strokes } : { method: 'paper' },
        confirmNew,
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['patients'] });
      if (r.patient.ready) onDone(r.patient);
      else setPaperFor(r.patient);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'duplicate') {
        setForced((e.details?.matches as DuplicateMatch[]) ?? []);
        setBlocking(!!e.details?.blocking);
        setStep(0);
      } else if (e instanceof ApiError && e.fields) {
        setErrors(e.fields);
        if (['firstName', 'lastName', 'sex', 'birthDate', 'birthPlaceCode', 'taxCode', 'phone', 'email'].some((k) => e.fields?.[k])) setStep(0);
      } else setErrors({ form: e instanceof Error ? e.message : String(e) });
    },
  });

  // Signed on paper: print, sign, upload. The patient can have tests once the scan is in.
  if (paperFor)
    return (
      <div className="grid gap-4">
        <div className="grid gap-1 rounded-xl border border-warning/40 bg-warning-soft p-4">
          <p className="text-sm font-semibold">{t('identity.registeredPaper', { name: fullName(paperFor) })}</p>
          <p className="text-[13px] text-muted">{t('identity.registeredPaperBody')}</p>
        </div>
        <PaperActions id={paperFor.id} onDone={onDone} />
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onCancel}>
            {t('identity.later')}
          </Button>
        </div>
      </div>
    );

  const steps = [t('identity.stepDetails'), t('identity.stepConsent'), t('identity.stepSign')];
  return (
    <div className="grid gap-5">
      <ol className="grid grid-cols-3 gap-2" aria-label={t('identity.steps')}>
        {steps.map((label, i) => (
          <li key={label} className={cn('flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium', i === step ? 'bg-accent-soft text-accent-text' : i < step ? 'text-success' : 'text-subtle')}>
            <span className={cn('grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold', i === step ? 'bg-accent text-accent-fg' : i < step ? 'bg-success-soft' : 'bg-surface-3')}>{i < step ? '✓' : i + 1}</span>
            <span className="truncate">{label}</span>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <>
          <IdentityFields
            value={who}
            onChange={(v) => {
              setWho(v);
              setForced(null);
              setErrors({});
            }}
            errors={errors}
            autoFocus
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('patients.phone')} required error={errors.phone}>
              {(id) => <Input id={id} value={contact.phone} onChange={(e) => setContact((c) => ({ ...c, phone: e.target.value }))} inputMode="tel" autoComplete="off" placeholder="+39 333 123 4567" />}
            </Field>
            <Field label={t('patients.email')} error={errors.email ?? (emailOk ? undefined : t('identity.emailCheck'))}>
              {(id) => <Input id={id} type="email" value={contact.email} onChange={(e) => setContact((c) => ({ ...c, email: e.target.value }))} autoComplete="off" />}
            </Field>
          </div>
          {matches.length > 0 && (
            <div className="grid gap-2 rounded-xl border border-warning/40 bg-warning-soft p-3">
              <p className="text-sm font-semibold text-[oklch(0.45_0.12_70)] dark:text-warning">{blocking ? t('identity.sameTaxCode') : forced ? t('patients.dupBlocked') : t('patients.dupMaybe')}</p>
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
        </>
      )}
      {step === 1 && <ConsentBlock privacy={privacy} health={health} onPrivacy={setPrivacy} onHealth={setHealth} />}
      {step === 2 && <SignatureStep mode={signMode} onMode={setSignMode} onStrokes={setStrokes} />}
      {errors.form && <p className="text-sm text-danger">{errors.form}</p>}
      {step === 2 && Object.keys(errors).some((k) => k.startsWith('signature')) && (
        <p role="alert" className="text-sm text-danger">
          {t('identity.signRetry')}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={() => (step === 0 ? onCancel() : setStep((s) => (s - 1) as 0 | 1))}>
          {t('common.back')}
        </Button>
        {step < 2 ? (
          <Button variant="primary" disabled={step === 0 ? !detailsOk || blocking : !(privacy && health)} onClick={() => setStep((s) => (s + 1) as 1 | 2)}>
            {t('identity.next')}
            <ArrowRight />
          </Button>
        ) : (
          <Button variant="primary" disabled={!canSave} loading={save.isPending} onClick={() => save.mutate(!!forced)}>
            <UserPlus />
            {signMode === 'screen' ? t('identity.registerSigned') : t('identity.registerPaper')}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * A patient registered before these rules, or whose details changed: complete what is missing, then sign.
 * The test or contract continues once the patient is ready.
 */
export function CompletePatient({ id, onCancel, onDone }: { id: string; onCancel: () => void; onDone: (p: PatientBrief) => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['patient', id], queryFn: () => get<{ patient: Patient }>(`/api/centre/patients/${id}`).then((r) => r.patient) });
  const [who, setWho] = useState<IdentityValue | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [signMode, setSignMode] = useState<'screen' | 'paper'>('screen');
  const [strokes, setStrokes] = useState<Strokes | null>(null);
  useEffect(() => {
    if (data && !who) setWho(identityFromPatient(data));
  }, [data, who]);
  const saveIdentity = useMutation({
    meta: { silent: true },
    mutationFn: () =>
      patch<{ patient: Patient }>(`/api/centre/patients/${id}`, {
        lockVersion: data!.lockVersion,
        firstName: who!.firstName.trim(),
        lastName: who!.lastName.trim(),
        sex: who!.sex,
        birthDate: who!.birthDate,
        birthPlaceCode: who!.place?.code,
        taxCode: identityTaxCode(who!) ?? '',
      }),
    onSuccess: (r) => {
      qc.setQueryData(['patient', id], (old: { patient: Patient } | undefined) => old);
      void qc.invalidateQueries({ queryKey: ['patient', id] });
      void qc.invalidateQueries({ queryKey: ['patients'] });
      if (r.patient.ready) onDone(r.patient);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else toast.error(e instanceof ApiError ? e.message : String(e));
    },
  });
  const sign = useMutation({
    meta: { silent: true },
    mutationFn: () => post<{ patient: Patient }>(`/api/centre/patients/${id}/signature`, { strokes }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['patients'] });
      void qc.invalidateQueries({ queryKey: ['patient', id] });
      onDone(r.patient);
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : String(e)),
  });
  if (!data || !who) return <Skeleton className="h-64 rounded-xl" />;
  const identityMissing = data.missing.filter((m) => m !== 'signature');
  return (
    <div className="grid gap-5">
      <div className="grid gap-1 rounded-xl border border-warning/40 bg-warning-soft p-4">
        <p className="text-sm font-semibold">{t('identity.completeTitle', { name: fullName(data) })}</p>
        <p className="text-[13px] text-muted">{identityMissing.length ? t('identity.completeBody') : t('identity.signBodyExisting')}</p>
      </div>
      {identityMissing.length ? (
        <IdentityFields value={who} onChange={(v) => (setWho(v), setErrors({}))} errors={errors} />
      ) : (
        <>
          <SignatureStep mode={signMode} onMode={setSignMode} onStrokes={setStrokes} />
          {signMode === 'paper' && <PaperActions id={id} onDone={onDone} />}
        </>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          {t('common.back')}
        </Button>
        {identityMissing.length ? (
          <Button variant="primary" disabled={!identityComplete(who)} loading={saveIdentity.isPending} onClick={() => saveIdentity.mutate()}>
            {t('identity.saveAndSign')}
            <ArrowRight />
          </Button>
        ) : (
          signMode === 'screen' && (
            <Button variant="primary" disabled={!strokes} loading={sign.isPending} onClick={() => sign.mutate()}>
              <FileSignature />
              {t('identity.confirmSignature')}
            </Button>
          )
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
