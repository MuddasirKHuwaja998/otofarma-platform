import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, FlaskConical, Headphones, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { get, post } from '@/lib/api';
import { date } from '@/lib/format';
import { cn } from '@/lib/utils';
import { fullName, PatientFinder, PatientInitials } from './patients';
import type { PatientBrief, Screening } from './types';

export interface AudiotestSetup {
  protocol: { id: string; version: number; approved: boolean; approvedAt: string | null; approvedByName: string | null };
  calibrations: { id: string; name: string; headphoneModel: string; deviceNote: string | null; volumeInstruction: string | null; validUntil: string | null }[];
}

/**
 * Starting a screening: who the patient is, then which headphones. With a validated profile the
 * result is in dB HL; without one it is indicative only.
 */
export function StartScreeningDialog({ open, onOpenChange, patient: preset, repeatOf }: { open: boolean; onOpenChange: (o: boolean) => void; patient?: PatientBrief | null; repeatOf?: string | null }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [patient, setPatient] = useState<PatientBrief | null>(preset ?? null);
  const [cal, setCal] = useState<string | null | undefined>(undefined);
  const { data: setup } = useQuery({ queryKey: ['audiotest-setup'], queryFn: () => get<AudiotestSetup>('/api/centre/audiotest/setup'), enabled: open });
  useEffect(() => {
    if (open) {
      setPatient(preset ?? null);
      setCal(undefined);
    }
  }, [open, preset]);
  useEffect(() => {
    if (setup && cal === undefined) setCal(setup.calibrations[0]?.id ?? null);
  }, [setup, cal]);
  const start = useMutation({
    mutationFn: () => post<{ screening: Screening }>('/api/centre/screenings', { patientId: patient!.id, calibrationId: cal ?? null, repeatOf: repeatOf ?? null }),
    onSuccess: (r) => {
      onOpenChange(false);
      navigate(`/centre/audiotest/${r.screening.id}/test`);
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={patient ? t('audiotest.prepareTitle') : t('audiotest.whoTitle')}
      description={patient ? undefined : t('audiotest.whoBody')}
      footer={
        patient ? (
          <>
            {!preset && (
              <Button variant="ghost" onClick={() => setPatient(null)} className="mr-auto">
                <ArrowLeft />
                {t('audiotest.changePatient')}
              </Button>
            )}
            <Button variant="primary" size="lg" disabled={cal === undefined} loading={start.isPending} onClick={() => start.mutate()}>
              <Play />
              {t('audiotest.begin')}
            </Button>
          </>
        ) : undefined
      }
    >
      {!patient ? (
        <PatientFinder onPick={setPatient} />
      ) : (
        <div className="grid gap-5">
          <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3">
            <PatientInitials p={patient} size={40} />
            <div className="grid min-w-0">
              <span className="truncate font-semibold">{fullName(patient)}</span>
              <span className="truncate text-xs text-muted">
                {patient.code}
                {patient.age !== null && ` · ${t('patients.ageYears', { count: patient.age })}`}
              </span>
            </div>
            <CheckCircle2 className="ml-auto size-5 text-success" />
          </div>
          <div className="grid gap-2">
            <p className="text-sm font-semibold">{t('audiotest.headphonesTitle')}</p>
            {!setup ? (
              <Skeleton className="h-16 rounded-xl" />
            ) : (
              <div className="grid gap-2" role="radiogroup" aria-label={t('audiotest.headphonesTitle')}>
                {setup.calibrations.map((c) => (
                  <Choice key={c.id} on={cal === c.id} onClick={() => setCal(c.id)} title={c.name} body={`${c.headphoneModel}${c.validUntil ? ` · ${t('audiotest.validUntil', { date: date(c.validUntil) })}` : ''}`} tag={t('audiotest.mode.calibrated')} tagTone="success" />
                ))}
                <Choice on={cal === null} onClick={() => setCal(null)} title={t('audiotest.uncalibratedTitle')} body={t('audiotest.uncalibratedBody')} tag={t('audiotest.indicative')} tagTone="neutral" />
              </div>
            )}
          </div>
          {setup && !setup.protocol.approved && (
            <p className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-[13px] leading-snug text-[oklch(0.42_0.1_70)] dark:text-warning">
              <FlaskConical className="mt-0.5 size-4 shrink-0" />
              {t('audiotest.trialNotice')}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}

function Choice({ on, onClick, title, body, tag, tagTone }: { on: boolean; onClick: () => void; title: string; body: string; tag: string; tagTone: 'success' | 'neutral' }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={cn('flex items-center gap-3 rounded-xl border p-3.5 text-left transition-colors', on ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong hover:bg-surface-2')}>
      <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', on ? 'bg-accent text-accent-fg' : 'bg-surface-3 text-muted')}>
        <Headphones className="size-5" />
      </span>
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate font-semibold">{title}</span>
        <span className="text-[13px] leading-snug text-muted">{body}</span>
      </span>
      <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold', tagTone === 'success' ? 'bg-success-soft text-success' : 'bg-surface-3 text-muted')}>{tag}</span>
    </button>
  );
}
