import { AlertTriangle, CheckCircle2, CircleHelp, Ear, FlaskConical, Headphones, MessagesSquare, Mic2, RotateCcw, Tv, Users, Volume1, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { AudioFrequency, ScreeningOutcome } from '@oto/shared';
import { Badge } from '@/components/ui/badge';
import { dateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Audiogram, AudiogramLegend, EAR_COLOR } from './Audiogram';
import { fullName, PatientInitials } from './patients';
import type { Screening, TeleStatusKey } from './types';

const OUTCOME_TONE: Record<ScreeningOutcome, { tone: 'success' | 'warning' | 'neutral' | 'danger'; icon: LucideIcon }> = {
  pass: { tone: 'success', icon: CheckCircle2 },
  refer: { tone: 'warning', icon: Ear },
  incomplete: { tone: 'neutral', icon: CircleHelp },
  unreliable: { tone: 'neutral', icon: RotateCcw },
};

export function OutcomeBadge({ outcome, trial }: { outcome: ScreeningOutcome | null; trial?: boolean }) {
  const { t } = useTranslation();
  if (!outcome) return <Badge tone="neutral">{t('audiotest.inProgress')}</Badge>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={OUTCOME_TONE[outcome].tone}>{t(`audiotest.outcome.${outcome}`)}</Badge>
      {trial && (
        <Badge tone="neutral" className="gap-1">
          <FlaskConical className="size-3" />
          {t('audiotest.trialShort')}
        </Badge>
      )}
    </span>
  );
}

const TELE_TONE: Record<TeleStatusKey, 'accent' | 'warning' | 'success' | 'neutral' | 'danger'> = {
  requested: 'warning',
  scheduled: 'accent',
  in_progress: 'accent',
  completed: 'success',
  cancelled: 'neutral',
};

export function TeleStatusBadge({ status }: { status: TeleStatusKey }) {
  const { t } = useTranslation();
  return <Badge tone={TELE_TONE[status]}>{t(`tele.status.${status}`)}</Badge>;
}

const DAILY_ICON: Record<string, LucideIcon> = { conversation: MessagesSquare, noise: Users, tv: Tv, quietVoices: Volume1 };

/** Notices that keep a result honest: trial mode (protocol not approved) and uncalibrated levels. */
export function ScreeningNotices({ s }: { s: Pick<Screening, 'trial' | 'mode'> }) {
  const { t } = useTranslation();
  if (!s.trial && s.mode === 'calibrated') return null;
  return (
    <div className="grid gap-2">
      {s.trial && (
        <p className="flex items-start gap-2.5 rounded-xl border border-warning/40 bg-warning-soft px-3.5 py-2.5 text-[13px] leading-snug text-[oklch(0.42_0.1_70)] dark:text-warning">
          <FlaskConical className="mt-0.5 size-4 shrink-0" />
          {t('audiotest.trialNotice')}
        </p>
      )}
      {s.mode === 'uncalibrated' && (
        <p className="flex items-start gap-2.5 rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-[13px] leading-snug text-muted">
          <Headphones className="mt-0.5 size-4 shrink-0" />
          {t('audiotest.uncalibratedNotice')}
        </p>
      )}
    </div>
  );
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => onChange(!on)} className={cn('rounded-full border px-3 py-1 text-[12.5px] font-medium transition-colors', on ? 'border-accent bg-accent-soft text-accent-text' : 'border-line text-muted hover:text-fg')}>
      {children}
    </button>
  );
}

/**
 * The results page: hearing profile (audiogram with the speech banana), what it may mean, everyday
 * situations, and the way on to teleaudiology. Never presented as a diagnosis.
 */
export function ScreeningResult({ s, cta, actions, still = false }: { s: Screening; cta?: ReactNode; actions?: ReactNode; still?: boolean }) {
  const { t } = useTranslation();
  const [banana, setBanana] = useState(true);
  const [sounds, setSounds] = useState(false);
  const [bands, setBands] = useState(true);
  const it = s.interpretation;
  const outcome = s.outcome ?? 'incomplete';
  const calibrated = s.mode === 'calibrated';
  const affected = (it?.affected ?? []) as AudioFrequency[];
  const tone = OUTCOME_TONE[outcome];
  const Icon = tone.icon;
  const heroClass = {
    pass: 'from-[oklch(0.95_0.05_155)] to-[oklch(0.98_0.02_155)] text-[oklch(0.32_0.08_155)] dark:from-[oklch(0.3_0.06_155)] dark:to-[oklch(0.24_0.03_155)] dark:text-[oklch(0.9_0.06_155)]',
    refer: 'from-[oklch(0.95_0.06_75)] to-[oklch(0.985_0.02_80)] text-[oklch(0.38_0.09_65)] dark:from-[oklch(0.33_0.07_70)] dark:to-[oklch(0.25_0.03_70)] dark:text-[oklch(0.92_0.07_80)]',
    incomplete: 'from-surface-3 to-surface-2 text-fg',
    unreliable: 'from-surface-3 to-surface-2 text-fg',
  }[outcome];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {/* Who and when */}
      <section className="card flex flex-wrap items-center gap-4 p-[var(--pad-card)]">
        {s.patient && <PatientInitials p={s.patient} size={48} />}
        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent-text">AUDIOTEST · {t('audiotest.profileSub')}</p>
          <h2 className="truncate text-xl font-semibold tracking-tight">{s.patient ? fullName(s.patient) : '—'}</h2>
          <p className="text-[13px] text-muted">
            {s.number} · {dateTime(s.completedAt ?? s.startedAt)}
            {s.location && ` · ${s.location.name}`}
            {s.operatorName && ` · ${t('audiotest.byOperator', { name: s.operatorName })}`}
          </p>
        </div>
        {actions && <div className="flex w-full flex-wrap gap-2 sm:w-auto print:hidden">{actions}</div>}
      </section>

      <ScreeningNotices s={s} />

      {/* Outcome */}
      <section className={cn('relative overflow-hidden rounded-[var(--radius)] border border-line bg-gradient-to-br p-6 sm:p-7', heroClass)}>
        <div className="flex items-start gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/60 dark:bg-white/10">
            <Icon className="size-6" />
          </span>
          <div className="grid gap-1.5">
            <h3 className="text-[22px] font-semibold leading-tight tracking-tight">{t(`audiotest.hero.${outcome}`)}</h3>
            <p className="max-w-2xl text-[14.5px] leading-relaxed opacity-90">{t(`audiotest.heroBody.${outcome}`)}</p>
          </div>
        </div>
      </section>

      {/* Hearing profile */}
      <section className="card p-[var(--pad-card)]">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold tracking-tight">{t('audiotest.profileTitle')}</h3>
            <p className="text-[13px] text-muted">{t('audiotest.profileBody')}</p>
          </div>
          {!still && (
            <div className="flex flex-wrap gap-1.5 print:hidden">
              <Toggle on={banana} onChange={setBanana}>{t('audiotest.chart.banana')}</Toggle>
              <Toggle on={sounds} onChange={setSounds}>{t('audiotest.chart.sounds')}</Toggle>
              <Toggle on={bands} onChange={setBands}>{t('audiotest.chart.bands')}</Toggle>
            </div>
          )}
        </div>
        <Audiogram summary={s.summary} protocol={s.config.protocol} ceilings={s.config.ceilings} calibrated={calibrated} highlight={affected} showBanana={banana} showSounds={sounds} showBands={bands} still={still} />
        <div className="mt-4 grid gap-2">
          <AudiogramLegend banana={banana} highlight={affected.length > 0} />
          <p className="text-xs text-subtle">{t('audiotest.chart.illustrative')}</p>
        </div>
        {it && (
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {(['right', 'left'] as const)
              .filter((ear) => it.ears[ear].tested)
              .map((ear) => {
                const e = it.ears[ear];
                return (
                  <div key={ear} className="flex items-start gap-3 rounded-xl border border-line px-4 py-3">
                    <span className="mt-1 size-2.5 shrink-0 rounded-full" style={{ background: EAR_COLOR[ear] }} aria-hidden />
                    <div className="grid gap-0.5">
                      <p className="text-sm font-semibold">{t(`audiotest.ear.${ear}`)}</p>
                      <p className="text-[13px] text-muted">{e.elevated.length ? t(`audiotest.earPattern.${e.pattern}`, { list: e.elevated.map((f) => `${f} Hz`).join(', ') }) : t('audiotest.earPattern.none')}</p>
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </section>

      {/* What it may mean */}
      {it && (
        <section className="card p-[var(--pad-card)]">
          <h3 className="mb-3 text-lg font-semibold tracking-tight">{t('audiotest.meaningTitle')}</h3>
          <ul className="grid gap-2.5">
            {it.messages.map((k) => (
              <li key={k} className="flex items-start gap-3 text-[14.5px] leading-relaxed">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
                {t(`audiotest.msg.${k}`)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {it && it.daily.length > 0 && (
        <section className="card p-[var(--pad-card)]">
          <h3 className="mb-4 text-lg font-semibold tracking-tight">{t('audiotest.dailyTitle')}</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {it.daily.map((k) => {
              const DIcon = DAILY_ICON[k] ?? MessagesSquare;
              return (
                <div key={k} className="flex items-start gap-3.5">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-surface-3 text-fg">
                    <DIcon className="size-5" />
                  </span>
                  <div className="grid gap-0.5">
                    <p className="font-semibold">{t(`audiotest.daily.${k}.title`)}</p>
                    <p className="text-[13.5px] leading-snug text-muted">{t(`audiotest.daily.${k}.body`)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Hearing matters, and the way on */}
      <section className="card overflow-hidden">
        <div className="bg-[radial-gradient(120%_120%_at_0%_0%,color-mix(in_oklch,var(--accent)_14%,transparent),transparent_60%)] p-6 sm:p-7">
          <p className="max-w-3xl text-[19px] font-semibold leading-snug tracking-tight">{t('audiotest.headline')}</p>
          <p className="mt-2 max-w-3xl text-[14.5px] leading-relaxed text-muted">{t('audiotest.supporting')}</p>
          {cta && <div className="mt-5 print:hidden">{cta}</div>}
          <p className="mt-4 text-center text-xs text-subtle sm:text-left">{t('audiotest.disclaimer')}</p>
        </div>
      </section>

      {s.checks && (
        <details className="card group p-[var(--pad-card)] text-sm print:hidden">
          <summary className="cursor-pointer list-none font-medium text-muted marker:hidden group-open:mb-3">{t('audiotest.detailsTitle')}</summary>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            <Detail label={t('audiotest.detail.mode')} value={s.mode === 'calibrated' ? `${t('audiotest.mode.calibrated')} · ${s.calibration?.headphoneModel ?? ''}` : t('audiotest.mode.uncalibrated')} />
            <Detail label={t('audiotest.detail.protocol')} value={s.protocol ? `${t('audiotest.version', { n: s.protocol.version })}${s.protocol.approvedAt ? ` · ${t('audiotest.approvedBy', { name: s.protocol.approvedByName })}` : ` · ${t('audiotest.notApproved')}`}` : '—'} />
            <Detail label={t('audiotest.detail.headphones')} value={t(`audiotest.check.headphones.${s.checks.headphones}`)} icon={<Headphones className="size-3.5" />} />
            <Detail label={t('audiotest.detail.noise')} value={`${t(`audiotest.check.noise.${s.checks.noise.status}`)}${s.checks.noise.levelDbfs != null ? ` (${Math.round(s.checks.noise.levelDbfs)} dBFS)` : ''}`} icon={<Mic2 className="size-3.5" />} />
            <Detail label={t('audiotest.detail.reliability')} value={s.summary ? (s.summary.reliable ? t('audiotest.reliable') : t('audiotest.notReliable')) : '—'} icon={s.summary && !s.summary.reliable ? <AlertTriangle className="size-3.5 text-warning" /> : undefined} />
            <Detail label={t('audiotest.detail.falseResponses')} value={s.summary ? `${s.summary.falseResponses} / ${s.summary.catchTrials}` : '—'} />
          </dl>
        </details>
      )}
    </div>
  );
}

function Detail({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line py-1.5 last:border-0 sm:[&:nth-last-child(2)]:border-0">
      <dt className="text-muted">{label}</dt>
      <dd className="flex items-center gap-1.5 text-right font-medium">
        {icon}
        {value}
      </dd>
    </div>
  );
}
