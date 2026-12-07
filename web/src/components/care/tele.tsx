import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, ShieldCheck, Video, Zap } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input, Textarea } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { ApiError, post } from '@/lib/api';
import { fromDateTimeInput, toDateTimeInput } from '@/lib/format';
import { cn } from '@/lib/utils';
import { fullName } from './patients';
import type { Consult, PatientBrief } from './types';

/** The big call to action at the end of a screening (Miko's "START YOUR TELEAUDIOLOGY CONSULTATION"). */
export function TeleCta({ onClick, label }: { onClick: () => void; label?: string }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-16 w-full items-center justify-center gap-3 rounded-2xl bg-[oklch(0.5_0.1_205)] px-6 text-[16px] font-bold uppercase tracking-[0.04em] text-white shadow-md transition-[background,transform,box-shadow] hover:bg-[oklch(0.46_0.1_205)] hover:shadow-lg active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[oklch(0.5_0.1_205/0.35)] sm:text-[17px]"
    >
      <Video className="size-6 transition-transform group-hover:scale-110" />
      {label ?? t('tele.cta')}
    </button>
  );
}

/** Ask head office for a consultation: now, or at a preferred time, with the patient's consent. */
export function TeleRequestDialog({ open, onOpenChange, patient, screeningId }: { open: boolean; onOpenChange: (o: boolean) => void; patient: PatientBrief | null; screeningId?: string | null }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [kind, setKind] = useState<'immediate' | 'appointment'>('immediate');
  const inAnHour = new Date(Date.now() + 3600_000);
  inAnHour.setMinutes(inAnHour.getMinutes() < 30 ? 30 : 60, 0, 0);
  const [when, setWhen] = useState(toDateTimeInput(inAnHour));
  const [notes, setNotes] = useState('');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const send = useMutation({
    meta: { silent: true },
    mutationFn: () => post<{ consult: Consult }>('/api/centre/tele', { patientId: patient!.id, screeningId: screeningId ?? null, kind, preferredAt: kind === 'appointment' ? fromDateTimeInput(when) : null, notes: notes.trim() || null, consent: true }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['tele'] });
      void qc.invalidateQueries({ queryKey: ['centre-dashboard'] });
      void qc.invalidateQueries({ queryKey: ['patient'] });
      toast.success(t('tele.requested', { number: r.consult.number }));
      onOpenChange(false);
      navigate(`/centre/tele/${r.consult.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'blocked' && (e.details as unknown as { code: string; id?: string }[])?.[0]?.code === 'tele_open') {
        const open = (e.details as unknown as { id: string; number: string }[])[0]!;
        toast.info(t('tele.alreadyOpen', { number: open.number }));
        onOpenChange(false);
        navigate(`/centre/tele/${open.id}`);
      } else if (e instanceof ApiError && e.fields) setErrors(e.fields);
      else toast.error(e instanceof Error ? e.message : String(e));
    },
  });
  const valid = !!patient && consent && (kind === 'immediate' || !!fromDateTimeInput(when));
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('tele.requestTitle')}
      description={patient ? t('tele.requestFor', { name: fullName(patient) }) : undefined}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" disabled={!valid} loading={send.isPending} onClick={() => send.mutate()}>
            <Video />
            {kind === 'immediate' ? t('tele.sendNow') : t('tele.sendBooking')}
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t('tele.kindLabel')}>
          {(['immediate', 'appointment'] as const).map((k) => {
            const Icon = k === 'immediate' ? Zap : CalendarClock;
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => setKind(k)}
                className={cn('flex items-start gap-3 rounded-xl border p-4 text-left transition-colors', kind === k ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong hover:bg-surface-2')}
              >
                <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', kind === k ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-muted')}>
                  <Icon className="size-5" />
                </span>
                <span className="grid gap-0.5">
                  <span className="font-semibold">{t(`tele.kind.${k}`)}</span>
                  <span className="text-[13px] leading-snug text-muted">{t(`tele.kindBody.${k}`)}</span>
                </span>
              </button>
            );
          })}
        </div>
        {kind === 'appointment' && (
          <Field label={t('tele.preferredAt')} error={errors.preferredAt} hint={t('tele.preferredHint')}>
            {(id) => <Input id={id} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} min={toDateTimeInput(new Date())} />}
          </Field>
        )}
        <Field label={t('tele.notes')} hint={t('tele.notesHint')}>
          {(id) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />}
        </Field>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface-2 p-4 text-sm">
          <Checkbox checked={consent} onCheckedChange={setConsent} className="mt-0.5" />
          <span className="grid gap-1">
            <span className="flex items-center gap-1.5 font-semibold">
              <ShieldCheck className="size-4 text-accent-text" />
              {t('tele.consentTitle')}
            </span>
            <span className="text-muted">{t('tele.consentBody')}</span>
          </span>
        </label>
      </div>
    </Dialog>
  );
}
