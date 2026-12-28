import {
  checkStep,
  digitsNext,
  DIGITS_START_SNR,
  EYE_DISTANCES,
  EYE_LEVELS,
  fieldUnit,
  formSteps,
  glyphPx,
  HIGH_PRESSURE_ALERT,
  highPressure,
  isMetaField,
  ORIENTATIONS,
  PERSON_KEYS,
  personValues,
  quizOf,
  referenceFields,
  referenceHint,
  screenTest,
  shownFields,
  startValues,
  type DigitsTrial,
  type EyeRun,
  type ScreenEye,
  type ScreenField,
  type ScreenPerson,
  type ScreenResult,
  type ScreenValues,
} from '@oto/shared/screening';
import { ArrowLeft, ArrowRight, Check, Clock, Delete, Headphones, Info, Play, RotateCcw, Square, Volume2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/misc';
import { loadCalibration, saveCalibration } from '@/components/vision/vision';
import { useBottomBar } from '@/lib/bottomBar';
import { cn } from '@/lib/utils';
import { AlertBox, AreaIcon, Sources, type Checkup } from './checkup';
import { loadDigits, mix, playDigits, randomDigits, stopDigits } from './digits';

/** What a runner sends to the server for one test. */
export type ResultBody =
  | { kind: 'form'; values: ScreenValues }
  | { kind: 'quiz'; answers: number[] }
  | { kind: 'digits'; length: number; log: DigitsTrial[] }
  | { kind: 'eye'; run: EyeRun };

export interface RunnerProps {
  id: string;
  checkup: Checkup;
  saving: boolean;
  onSave: (body: ResultBody) => void;
  onExit: () => void;
  /** Symbol tests: the eye to test (the other one after the first). */
  eye?: ScreenEye;
}

// ---------------------------------------------------------------------------
// Shared pieces

function Bar({ children }: { children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  useBottomBar(bar);
  return (
    <div ref={bar} className="sticky bottom-0 z-20 -mx-4 -mb-6 mt-auto border-t border-line bg-surface/95 backdrop-blur print:hidden sm:-mx-6 lg:-mx-8 lg:-mb-8">
      <div className="flex items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">{children}</div>
    </div>
  );
}

function Progress({ label, n, of }: { label: string; n: number; of: number }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between text-[12.5px] font-medium text-muted">
        <span>
          {label} {n} / {of}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${(100 * n) / of}%` }} />
      </div>
    </div>
  );
}

/** The test's card before it starts: what it is, how long, what is needed, the warning and the sources. */
export function TestIntro({ id, onStart, startLabel, children }: { id: string; onStart: () => void; startLabel?: string; children?: ReactNode }) {
  const { t } = useTranslation();
  const test = screenTest(id)!;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="card grid gap-4 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <AreaIcon area={test.area} size={44} />
          <div className="grid min-w-0 flex-1 gap-1">
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{test.name}</h1>
            <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5" />
                {t('checkup.minutes', { count: test.minutes })}
              </span>
              <span>·</span>
              <span>{test.kind}</span>
              {test.code && (
                <>
                  <span>·</span>
                  <span>{test.code}</span>
                </>
              )}
            </p>
          </div>
        </div>
        <p className="text-[15px] leading-relaxed">{test.desc}</p>
        <p className="flex items-start gap-2.5 rounded-xl bg-accent-soft/60 px-4 py-3 text-[13.5px] leading-snug">
          {test.runner === 'digits' ? <Headphones className="mt-0.5 size-4 shrink-0 text-accent-text" /> : <Info className="mt-0.5 size-4 shrink-0 text-accent-text" />}
          <span>{test.info}</span>
        </p>
        {children}
        {test.note && <p className="rounded-xl border-l-4 border-warning bg-warning-soft px-4 py-3 text-[13px] leading-snug">{test.note}</p>}
        <Sources id={id} />
      </section>
      <Bar>
        <span className="flex-1" />
        <Button variant="primary" size="lg" onClick={onStart}>
          <Play />
          {startLabel ?? t('checkup.start')}
        </Button>
      </Bar>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Forms

const shown = (v: unknown) => (typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? ''));

function ChoiceField({ f, value, error, onPick }: { f: ScreenField; value: unknown; error?: string; onPick: (v: string | number) => void }) {
  const { t } = useTranslation();
  const choices = f.choices ?? [];
  const grid = f.points ? 'grid-cols-4 sm:grid-cols-6' : f.scale ? 'grid-cols-6 sm:grid-cols-11' : f.compact ? (choices.length === 3 ? 'grid-cols-3' : 'grid-cols-2') : choices.length > 2 ? 'grid-cols-1' : 'grid-cols-2';
  return (
    <fieldset className="grid gap-2" data-key={f.key}>
      <legend className="mb-2 text-[14.5px] font-medium leading-snug">
        {f.label}
        {f.optional && <span className="ml-1.5 text-[12px] font-normal text-subtle">{t('checkup.optional')}</span>}
      </legend>
      {f.scale && (
        <div className="flex justify-between text-[11.5px] text-subtle">
          <span>0 · {t('checkup.scaleNone')}</span>
          <span>10 · {t('checkup.scaleMax')}</span>
        </div>
      )}
      <div className={cn('grid gap-2', grid)} role="radiogroup">
        {choices.map(([v, label]) => {
          const on = String(value) === String(v) && value !== undefined && value !== '';
          return (
            <button
              key={String(v)}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onPick(v)}
              className={cn(
                'min-h-11 rounded-xl border px-3 py-2.5 text-left text-[14px] leading-snug transition-colors',
                f.scale || f.points ? 'text-center tabular-nums' : '',
                on ? 'border-accent bg-accent text-accent-fg shadow-sm' : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2',
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
      {error && <p className="text-[12.5px] font-medium text-danger">{error}</p>}
    </fieldset>
  );
}

function NumberField({ f, values, value, error, onChange }: { f: ScreenField; values: ScreenValues; value: unknown; error?: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  const unit = fieldUnit(f, values);
  const id = `f-${f.key}`;
  const text = shown(value);
  return (
    <div className="grid gap-1.5" data-key={f.key}>
      <label htmlFor={id} className="text-[14.5px] font-medium leading-snug">
        {f.label}
        {f.optional && <span className="ml-1.5 text-[12px] font-normal text-subtle">{t('checkup.optional')}</span>}
      </label>
      <div className={cn('flex h-[var(--control-h,2.5rem)] items-center overflow-hidden rounded-[10px] border bg-surface focus-within:ring-[var(--ring-w)] focus-within:ring-accent/35', error ? 'border-danger' : 'border-line')}>
        {(f.min ?? 0) < 0 && (
          <button type="button" className="h-full border-r border-line px-3 text-[15px] font-semibold text-muted hover:bg-surface-2" onClick={() => onChange(text.startsWith('-') ? text.slice(1) : `-${text}`)} aria-label={t('checkup.sign')}>
            ±
          </button>
        )}
        <input
          id={id}
          type="text"
          inputMode={f.whole ? 'numeric' : 'decimal'}
          autoComplete="off"
          maxLength={13}
          value={text}
          placeholder={f.ex != null && f.ex !== '' ? `es. ${shown(f.ex)}` : ''}
          onChange={(e) => onChange(e.target.value)}
          className="h-full min-w-0 flex-1 bg-transparent px-3 text-[16px] tabular-nums outline-none placeholder:text-subtle"
          aria-invalid={!!error}
        />
        {unit && <span className="shrink-0 px-3 text-[13px] text-muted">{unit}</span>}
      </div>
      {(f.ref || error) && <p className={cn('text-[12.5px]', error ? 'font-medium text-danger' : 'text-subtle')}>{error ?? f.ref}</p>}
    </div>
  );
}

function TextField({ f, value, error, onChange }: { f: ScreenField; value: unknown; error?: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  const id = `f-${f.key}`;
  return (
    <div className="grid gap-1.5" data-key={f.key}>
      <label htmlFor={id} className="text-[14px] font-medium">
        {f.label} <span className="ml-1 text-[12px] font-normal text-subtle">{t('checkup.optional')}</span>
      </label>
      <input
        id={id}
        type={f.datetime ? 'datetime-local' : 'text'}
        autoComplete="off"
        maxLength={f.length ?? 20}
        value={String(value ?? '')}
        onChange={(e) => onChange(e.target.value)}
        className={cn('h-[var(--control-h,2.5rem)] rounded-[10px] border bg-surface px-3 text-[16px] outline-none focus:ring-[var(--ring-w)] focus:ring-accent/35', error ? 'border-danger' : 'border-line')}
      />
      {error && <p className="text-[12.5px] font-medium text-danger">{error}</p>}
    </div>
  );
}

function FixedField({ f, value }: { f: ScreenField; value: unknown }) {
  const { t } = useTranslation();
  const text = f.key === 'sex' ? (value === 'F' ? t('checkup.female') : value === 'M' ? t('checkup.male') : '—') : `${shown(value)} ${f.unit ?? ''}`.trim();
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-line px-4 py-3" data-key={f.key}>
      <span className="grid gap-0.5">
        <span className="text-[14px] font-medium">{f.label}</span>
        <span className="text-[12px] text-subtle">{t('checkup.fromCard')}</span>
      </span>
      <span className="text-[15px] font-semibold tabular-nums">{text}</span>
    </div>
  );
}

/** Miko's Amsler grid for the central-vision test (V04): one eye per step. */
function AmslerGrid({ step }: { step: number }) {
  const lines = Array.from({ length: 21 }, (_, n) => `M1 ${1 + n * 10}h200M${1 + n * 10} 1v200`).join('');
  return (
    <div className="grid justify-items-center gap-2 rounded-xl border border-line bg-white p-4 text-center text-black">
      <strong className="text-[14px]">Copri l’occhio {step ? 'destro' : 'sinistro'} e guarda il punto centrale.</strong>
      <svg viewBox="0 0 202 202" className="w-full max-w-[300px]" role="img" aria-label="Griglia di venti quadrati per lato con punto al centro">
        <rect width="202" height="202" fill="white" />
        <path d={lines} stroke="black" strokeWidth=".58" />
        <circle cx="101" cy="101" r="3" fill="black" />
      </svg>
    </div>
  );
}

export function FormRunner({ id, checkup, saving, onSave, onExit }: RunnerProps) {
  const { t } = useTranslation();
  const test = screenTest(id)!;
  const steps = useMemo(() => formSteps(id)!, [id]);
  const person: ScreenPerson = checkup.person;
  const start = useMemo(() => {
    const previous = checkup.results[id]?.result.values;
    if (previous) return { values: { ...previous, ...personValues(id, person) }, reusedFrom: [] as string[], reusedKeys: [] as string[] };
    const done = Object.fromEntries(Object.entries(checkup.results).map(([k, v]) => [k, v.result]));
    return startValues(id, person, done);
  }, [id, checkup.results, person]);
  const [phase, setPhase] = useState<'intro' | 'form'>('intro');
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<ScreenValues>(start.values);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const top = useRef<HTMLDivElement>(null);

  const scrollTop = () => top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const set = (key: string, v: string | number) => {
    setValues((x) => ({ ...x, [key]: v }));
    setErrors((e) => {
      if (!e[key]) return e;
      const { [key]: _, ...rest } = e;
      return rest;
    });
    setProblem('');
  };

  // On a computer the first field of each step is ready to type in (not on phones: it would open the keyboard).
  useEffect(() => {
    if (phase !== 'form' || !window.matchMedia('(pointer: fine)').matches) return;
    const el = top.current?.querySelector<HTMLInputElement>('input[inputmode]:not([disabled])');
    el?.focus({ preventScroll: true });
  }, [phase, step]);

  if (phase === 'intro') return <TestIntro id={id} onStart={() => setPhase('form')} startLabel={test.device ? t('checkup.enterValues') : undefined} />;

  const { title, fields } = steps[step]!;
  const visible = shownFields(fields, values);
  const meta = visible.filter(isMetaField);
  const main = visible.filter((f) => !isMetaField(f));
  const refs = referenceFields(id, step, values);
  const reused = start.reusedFrom.length > 0 && fields.some((f) => start.reusedKeys.includes(f.key));
  const last = step === steps.length - 1;

  const next = () => {
    const c = checkStep(id, step, values);
    setValues(c.values);
    setErrors(c.errors);
    setProblem(c.problem);
    if (Object.keys(c.errors).length) {
      const first = Object.keys(c.errors)[0];
      document.querySelector<HTMLElement>(`[data-key="${first}"] input, [data-key="${first}"] button`)?.focus();
      return;
    }
    if (c.problem) return;
    if (!last) {
      setStep(step + 1);
      scrollTop();
      return;
    }
    // Only the answers of the form go to the server (it works the result out again).
    onSave({ kind: 'form', values: c.values });
  };

  const render = (f: ScreenField) => {
    if ((PERSON_KEYS as readonly string[]).includes(f.key)) return <FixedField key={f.key} f={f} value={values[f.key]} />;
    if (f.free) return <TextField key={f.key} f={f} value={values[f.key]} error={errors[f.key]} onChange={(v) => set(f.key, v)} />;
    if (f.choices) return <ChoiceField key={f.key} f={f} value={values[f.key]} error={errors[f.key]} onPick={(v) => set(f.key, v)} />;
    return <NumberField key={f.key} f={f} values={values} value={values[f.key]} error={errors[f.key]} onChange={(v) => set(f.key, v)} />;
  };

  return (
    <div ref={top} className="flex flex-1 scroll-mt-24 flex-col gap-5">
      <section
        className="card grid gap-5 p-5 sm:p-6"
        onKeyDown={(e) => {
          // Enter in a field moves on, as the button does.
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !saving) {
            e.preventDefault();
            next();
          }
        }}
      >
        {steps.length > 1 && <Progress label={t('checkup.step')} n={step + 1} of={steps.length} />}
        <div className="grid gap-1">
          <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-subtle">{test.name}</p>
          <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.01em]">{title}</h2>
        </div>
        {step === 0 && (test.code || test.id === 'V04') && <p className="rounded-xl bg-surface-2 px-4 py-3 text-[13px] leading-snug text-muted">{test.info}</p>}
        {id === 'V04' && <AmslerGrid step={step} />}
        {reused && (
          <p className="rounded-xl border border-accent/30 bg-accent-soft/50 px-4 py-3 text-[13px] leading-snug">
            {t('checkup.reused', { tests: start.reusedFrom.map((x) => screenTest(x)?.name ?? x).join(' e ') })}
          </p>
        )}
        <div className="flex flex-1 flex-col gap-5">{main.map(render)}</div>
        {meta.length > 0 && (
          <details className="group rounded-xl border border-line px-4 py-3" open={meta.some((f) => values[f.key]) || meta.some((f) => errors[f.key])}>
            <summary className="cursor-pointer text-[13.5px] font-medium text-muted">{t('checkup.metaFields')}</summary>
            <div className="mt-4 grid gap-4">{meta.map(render)}</div>
          </details>
        )}
        {refs.length > 0 && (
          <details className="rounded-xl border border-line px-4 py-3" open={refs.some((r) => values[r.key] != null && values[r.key] !== '') || refs.some((r) => errors[r.key])}>
            <summary className="cursor-pointer text-[13.5px] font-medium text-muted">{t('checkup.reportLimits')}</summary>
            <p className="mt-3 text-[12.5px] text-muted">{referenceHint(id)}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {refs.map((r) => (
                <NumberField key={r.key} f={{ key: r.key, label: r.label, unit: r.unit, optional: true }} values={values} value={values[r.key]} error={errors[r.key]} onChange={(v) => set(r.key, v)} />
              ))}
            </div>
          </details>
        )}
        {id === 'C01' && highPressure(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)]))) && <AlertBox>{HIGH_PRESSURE_ALERT}</AlertBox>}
        {problem && <AlertBox>{problem}</AlertBox>}
      </section>
      <Bar>
        <Button
          variant="ghost"
          onClick={() => {
            if (step === 0) setPhase('intro');
            else {
              setStep(step - 1);
              scrollTop();
            }
          }}
        >
          <ArrowLeft />
          {step === 0 ? t('checkup.instructions') : t('checkup.back')}
        </Button>
        <span className="flex-1" />
        <Button variant="ghost" className="max-sm:hidden" onClick={onExit}>
          {t('checkup.later')}
        </Button>
        <Button variant="primary" size="lg" onClick={next} loading={saving}>
          {last ? t('checkup.seeResult') : t('checkup.continue')}
          {!last && <ArrowRight />}
        </Button>
      </Bar>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Questionnaires

export function QuizRunner({ id, checkup, saving, onSave }: RunnerProps) {
  const { t } = useTranslation();
  const quiz = quizOf(id)!;
  const previous = (checkup.results[id]?.result as ScreenResult & { answers?: number[] } | undefined)?.answers;
  const [phase, setPhase] = useState<'intro' | 'quiz'>('intro');
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<(number | undefined)[]>(() => previous ?? []);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // A keyboard works too: 1, 2, 3 for the answers, the left arrow to go back.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    if (phase !== 'quiz') return;
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [phase]);
  if (phase === 'intro') return <TestIntro id={id} onStart={() => setPhase('quiz')} />;
  const n = quiz.questions.length;
  const last = i === n - 1;
  const pick = (v: number) => {
    const a = [...answers];
    a[i] = v;
    setAnswers(a);
    window.clearTimeout(timer.current);
    // A tap moves on to the next question, as in Miko's app.
    if (!last) timer.current = window.setTimeout(() => setI((x) => Math.min(n - 1, x + 1)), 220);
  };
  const complete = answers.length === n && answers.every((x) => x !== undefined);
  keys.current = (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = Number(e.key);
    if (k >= 1 && k <= quiz.options.length) pick(quiz.options[k - 1]![0]);
    else if (e.key === 'ArrowLeft' && i > 0) setI(i - 1);
    else if (e.key === 'Enter' && last && complete && !saving) onSave({ kind: 'quiz', answers: answers as number[] });
  };
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="card grid gap-5 p-5 sm:p-6">
        <Progress label={t('checkup.question')} n={i + 1} of={n} />
        <p className="text-[13px] text-muted">{quiz.prompt}</p>
        <h2 className="min-h-[3.2em] text-[20px] font-semibold leading-snug tracking-[-0.01em]">{quiz.questions[i]}</h2>
        <div className={cn('grid gap-2', quiz.options.length === 2 ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-3')} role="radiogroup">
          {quiz.options.map(([v, label]) => {
            const on = answers[i] === v;
            return (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => pick(v)}
                className={cn('relative min-h-14 rounded-xl border px-4 py-3 text-[16px] font-medium transition-colors', on ? 'border-accent bg-accent text-accent-fg shadow-sm' : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2')}
              >
                {label}
                <kbd className={cn('absolute right-2.5 top-2 hidden font-sans text-[11px] font-semibold pointer-fine:block', on ? 'text-accent-fg/70' : 'text-subtle')} aria-hidden>
                  {quiz.options.findIndex(([x]) => x === v) + 1}
                </kbd>
              </button>
            );
          })}
        </div>
        {!last && answers[i] === undefined && <p className="text-center text-[12.5px] text-subtle">{t('checkup.tapToGoOn')}</p>}
      </section>
      <Bar>
        <Button variant="ghost" onClick={() => (i === 0 ? setPhase('intro') : setI(i - 1))}>
          <ArrowLeft />
          {i === 0 ? t('checkup.instructions') : t('checkup.back')}
        </Button>
        <span className="flex-1" />
        {last ? (
          <Button variant="primary" size="lg" disabled={!complete} loading={saving} onClick={() => onSave({ kind: 'quiz', answers: answers as number[] })}>
            {t('checkup.seeResult')}
          </Button>
        ) : (
          <Button variant="secondary" size="lg" disabled={answers[i] === undefined} onClick={() => setI(i + 1)}>
            {t('checkup.continue')}
            <ArrowRight />
          </Button>
        )}
      </Bar>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Digits in noise (U02)

export function DigitsRunner({ id, saving, onSave }: RunnerProps) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<'intro' | 'setup' | 'round'>('intro');
  const [length, setLength] = useState<6 | 24>(6);
  const [audioOk, setAudioOk] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const [log, setLog] = useState<DigitsTrial[]>([]);
  const [level, setLevel] = useState(DIGITS_START_SNR);
  const [round, setRound] = useState<{ target: string; heard: boolean; repeats: number; chosen: string }>({ target: '', heard: false, repeats: 0, chosen: '' });
  const tracks = useRef<Float32Array[] | null>(null);
  const mixture = useRef<Float32Array | null>(null);

  useEffect(() => () => stopDigits(), []);
  useEffect(() => {
    // Leaving the page or the app stops the sound.
    const hide = () => {
      if (document.hidden) {
        stopDigits();
        setPlaying(false);
      }
    };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);

  const play = async (data: () => Float32Array, after: () => void) => {
    if (playing) {
      stopDigits();
      setPlaying(false);
      return;
    }
    setError('');
    setPlaying(true);
    const fail = () => {
      stopDigits();
      setPlaying(false);
      setError(t('checkup.digits.noAudio'));
    };
    const guard = window.setTimeout(fail, 9000);
    try {
      tracks.current ??= await loadDigits();
      const how = await playDigits(data());
      window.clearTimeout(guard);
      setPlaying(false);
      if (how === 'ended') after();
    } catch {
      window.clearTimeout(guard);
      fail();
    }
  };

  const newRound = (lvl: number) => {
    const target = randomDigits();
    mixture.current = null;
    setRound({ target, heard: false, repeats: 0, chosen: '' });
    setLevel(lvl);
  };

  const listen = () => {
    const replay = round.heard;
    if (!playing) setRound((r) => ({ ...r, chosen: '', repeats: replay ? r.repeats + 1 : r.repeats }));
    void play(
      () => (mixture.current ??= mix(tracks.current!, round.target, level)),
      () => setRound((r) => ({ ...r, heard: true })),
    );
  };

  const confirm = (skip = false) => {
    if (playing || !round.heard || (!skip && round.chosen.length !== 3)) return;
    const entry = { target: round.target, input: skip ? '–' : round.chosen, repeats: round.repeats };
    const all = [...log, entry];
    setLog(all);
    if (all.length < length) newRound(digitsNext(level, entry.input === entry.target));
    else onSave({ kind: 'digits', length, log: all });
  };

  const key = (k: string) => {
    if (playing || !round.heard) return;
    if (k === 'del') setRound((r) => ({ ...r, chosen: r.chosen.slice(0, -1) }));
    else if (/^\d$/.test(k)) setRound((r) => (r.chosen.length < 3 ? { ...r, chosen: r.chosen + k } : r));
  };

  // A keyboard works too (digits, backspace, enter).
  useEffect(() => {
    if (phase !== 'round') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (/^\d$/.test(e.key)) key(e.key);
      else if (e.key === 'Backspace') key('del');
      else if (e.key === 'Enter') confirm();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (phase === 'intro')
    return (
      <TestIntro id={id} onStart={() => setPhase('setup')} startLabel={t('checkup.digits.prepare')}>
        <div className="grid gap-2">
          <p className="text-[13.5px] font-semibold">{t('checkup.digits.length')}</p>
          <div className="grid grid-cols-2 gap-2">
            {([6, 24] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setLength(n)}
                aria-pressed={length === n}
                className={cn('min-h-12 rounded-xl border px-3 py-2 text-[14px] font-medium', length === n ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:bg-surface-2')}
              >
                {t('checkup.digits.option', { n, minutes: n === 6 ? 2 : 5 })}
              </button>
            ))}
          </div>
        </div>
      </TestIntro>
    );

  const listenButton = (label: string, onClick: () => void, big = true) => (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'mx-auto flex items-center justify-center gap-3 rounded-full font-semibold shadow-md transition-transform active:scale-[0.98]',
        big ? 'h-16 px-8 text-[17px]' : 'h-12 px-6 text-[15px]',
        playing ? 'bg-danger text-white' : 'bg-accent text-accent-fg',
      )}
    >
      {playing ? <Square className="size-5" /> : <Volume2 className="size-6" />}
      {playing ? t('checkup.digits.stop') : label}
    </button>
  );

  if (phase === 'setup')
    return (
      <div className="flex flex-1 flex-col gap-5">
        <section className="card grid gap-5 p-5 text-center sm:p-8">
          <h2 className="text-[22px] font-semibold tracking-[-0.02em]">{t('checkup.digits.volumeTitle')}</h2>
          <p className="mx-auto max-w-md text-[15px] leading-relaxed text-muted">{t('checkup.digits.volumeBody')}</p>
          {listenButton(audioOk ? t('checkup.digits.again') : t('checkup.digits.example'), () => void play(() => mix(tracks.current!, '147', null), () => setAudioOk(true)))}
          <p className="mx-auto max-w-md text-[13px] leading-snug text-subtle">{t('checkup.digits.volumeHint')}</p>
          {error && <AlertBox className="text-left">{error}</AlertBox>}
        </section>
        <Bar>
          <Button variant="ghost" onClick={() => setPhase('intro')}>
            <ArrowLeft />
            {t('checkup.back')}
          </Button>
          <span className="flex-1" />
          <Button
            variant="primary"
            size="lg"
            disabled={!audioOk || playing}
            onClick={() => {
              setLog([]);
              newRound(DIGITS_START_SNR);
              setPhase('round');
            }}
          >
            {t('checkup.digits.begin')}
          </Button>
        </Bar>
      </div>
    );

  const n = log.length + 1;
  const lastRound = n === length;
  const keysOff = playing || !round.heard;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="card grid gap-5 p-5 sm:p-8">
        <Progress label={t('checkup.digits.triplet')} n={n} of={length} />
        <div className="grid gap-3 text-center">
          {listenButton(round.heard ? t('checkup.digits.replay') : t('checkup.digits.listen'), listen)}
          <p className="text-[13.5px] text-muted" aria-live="polite">
            {playing ? t('checkup.digits.listening') : round.heard ? t('checkup.digits.type') : t('checkup.digits.pressListen')}
          </p>
        </div>
        <div className="flex justify-center gap-3" aria-live="polite">
          {[0, 1, 2].map((k) => (
            <span key={k} className={cn('grid h-16 w-14 place-items-center rounded-xl border-2 text-[28px] font-semibold tabular-nums', round.chosen[k] ? 'border-accent bg-accent-soft' : 'border-line bg-surface-2 text-subtle')}>
              {round.chosen[k] ?? '–'}
            </span>
          ))}
        </div>
        <div className="mx-auto grid w-full max-w-xs grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => (
            <button key={k} type="button" disabled={keysOff || round.chosen.length === 3} onClick={() => key(k)} className="h-14 rounded-xl border border-line bg-surface text-[22px] font-semibold tabular-nums hover:bg-surface-2 disabled:opacity-40">
              {k}
            </button>
          ))}
          <button type="button" disabled={keysOff} onClick={() => confirm(true)} className="h-14 rounded-xl border border-line bg-surface-2 text-[13px] font-medium hover:bg-surface-3 disabled:opacity-40">
            {t('checkup.digits.unsure')}
          </button>
          <button type="button" disabled={keysOff || round.chosen.length === 3} onClick={() => key('0')} className="h-14 rounded-xl border border-line bg-surface text-[22px] font-semibold hover:bg-surface-2 disabled:opacity-40">
            0
          </button>
          <button type="button" disabled={keysOff || !round.chosen.length} onClick={() => key('del')} aria-label={t('checkup.digits.erase')} className="grid h-14 place-items-center rounded-xl border border-line bg-surface hover:bg-surface-2 disabled:opacity-40">
            <Delete className="size-6" />
          </button>
        </div>
        {error && <AlertBox>{error}</AlertBox>}
      </section>
      <Bar>
        <span className="text-[12.5px] text-subtle max-sm:hidden">{t('checkup.digits.keyboard')}</span>
        <span className="flex-1" />
        <Button variant="primary" size="lg" disabled={keysOff || round.chosen.length !== 3} loading={saving} onClick={() => confirm()}>
          {lastRound ? t('checkup.seeResult') : t('checkup.digits.confirm')}
        </Button>
      </Bar>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Symbols on the screen (V01 far, V02 near)

/** Miko's E: 0 opens right, 1 down, 2 left, 3 up. */
export function Opto({ dir, size, className }: { dir: number; size: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 5 5" className={className} aria-hidden>
      <path transform={`rotate(${dir * 90} 2.5 2.5)`} fill="currentColor" d="M0 0h5v1H1v1h4v1H1v1h4v1H0Z" />
    </svg>
  );
}

const screenSignature = () =>
  [window.innerWidth, window.devicePixelRatio, Math.round((window.visualViewport?.scale ?? 1) * 100), screen.orientation?.type ?? 0].join('_');

function Directions({ onPick, unsureLabel }: { onPick: (v: number) => void; unsureLabel?: string }) {
  return (
    <div className="grid gap-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[3, 1, 2, 0].map((d) => (
          <button key={d} type="button" onClick={() => onPick(d)} className="flex min-h-14 items-center justify-center gap-2.5 rounded-xl border border-line bg-surface text-[15px] font-medium hover:bg-surface-2">
            <Opto dir={d} size={22} />
            {ORIENTATIONS[d]}
          </button>
        ))}
      </div>
      {unsureLabel && (
        <button type="button" onClick={() => onPick(4)} className="min-h-11 rounded-xl text-[13.5px] font-medium text-accent-text hover:bg-surface-2">
          {unsureLabel}
        </button>
      )}
    </div>
  );
}

export function EyeRunner({ id, checkup, saving, onSave, eye: presetEye }: RunnerProps) {
  const { t } = useTranslation();
  const key = id as 'V01' | 'V02';
  const far = key === 'V01';
  const doneEyes = checkup.results[id]?.result.eyes ?? {};
  const [phase, setPhase] = useState<'intro' | 'setup' | 'near' | 'ready' | 'show' | 'answers'>(presetEye ? 'setup' : 'intro');
  const [eye, setEye] = useState<ScreenEye>(presetEye ?? (doneEyes.Destro && !doneEyes.Sinistro ? 'Sinistro' : 'Destro'));
  const [dist, setDist] = useState(EYE_DISTANCES[key][0]!);
  const cal = useMemo(loadCalibration, []);
  const [pxPerMm, setPxPerMm] = useState(cal.pxPerMm);
  const [calibrated, setCalibrated] = useState(cal.calibrated);
  const [run, setRun] = useState<{ series: number[]; sizes: number[]; signature: string; log: { target: number; v: number }[] } | null>(null);
  const [inputs, setInputs] = useState<number[]>([]);
  const [stage, setStage] = useState<{ label: string; content: 'count' | 'symbol' | 'blank'; n: number }>({ label: '', content: 'blank', n: 0 });
  const timers = useRef<number[]>([]);
  const clear = useCallback(() => {
    timers.current.forEach((x) => window.clearTimeout(x));
    timers.current = [];
  }, []);
  useEffect(() => clear, [clear]);

  const px = Math.round(pxPerMm * 50);
  const maxCard = Math.min(560, Math.floor((typeof window === 'undefined' ? 600 : window.innerWidth) - 48));

  // The screen must not change (zoom, rotation, size) during the test: start again from the set-up.
  useEffect(() => {
    if (!run || !['near', 'ready', 'show', 'answers'].includes(phase)) return;
    const check = () => {
      if (screenSignature() === run.signature) return;
      clear();
      setRun(null);
      setPhase('setup');
      toast.warning(t('checkup.eye.changed'));
    };
    window.addEventListener('resize', check);
    window.visualViewport?.addEventListener('resize', check);
    const hide = () => {
      if (document.hidden && phase === 'show') {
        clear();
        setPhase('ready');
      }
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('resize', check);
      window.visualViewport?.removeEventListener('resize', check);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [run, phase, clear, t]);

  const begin = () => {
    saveCalibration({ pxPerMm, calibrated, distanceM: cal.distanceM });
    const series = Array.from({ length: 6 }, () => Math.floor(Math.random() * 4));
    const sizes = EYE_LEVELS[key].map((l) => glyphPx(px, dist, l));
    const dpr = window.devicePixelRatio || 1;
    if (sizes.some((v) => (v * dpr) / 5 < 1.6 || v > Math.min(window.innerWidth * 0.72, 252))) {
      toast.error(t('checkup.eye.tooSmall'));
      return;
    }
    setRun({ series, sizes, signature: screenSignature(), log: [] });
    setInputs([]);
    setPhase(far ? 'ready' : 'near');
  };

  const add = (values: number[]) => {
    if (!run) return;
    const log = [...run.log];
    for (const v of values) log.push({ target: run.series[log.length]!, v });
    if (log.length < 6) {
      setRun({ ...run, log });
      setInputs([]);
      setPhase(far ? 'ready' : 'near');
      return;
    }
    setRun({ ...run, log });
    onSave({ kind: 'eye', run: { eye, dist, px, calibrated, signature: run.signature, log } });
  };

  const sequence = () => {
    if (!run) return;
    clear();
    setPhase('show');
    const offset = run.log.length;
    const at = (ms: number, fn: () => void) => timers.current.push(window.setTimeout(fn, ms));
    let ms = 0;
    for (let s = 10; s >= 1; s--) {
      at(ms, () => setStage({ label: t('checkup.eye.getReady', { m: dist / 100 }), content: 'count', n: s }));
      ms += 1000;
    }
    for (let p = 0; p < 3; p++) {
      at(ms, () => setStage({ label: t('checkup.eye.symbolOf', { n: p + 1 }), content: 'symbol', n: offset + p }));
      ms += 2600;
      at(ms, () => setStage((x) => ({ ...x, content: 'blank' })));
      ms += 550;
    }
    at(ms, () => {
      setInputs([]);
      setPhase('answers');
    });
  };

  if (phase === 'intro') return <TestIntro id={id} onStart={() => setPhase('setup')} startLabel={t('checkup.eye.setScreen')} />;

  if (phase === 'setup') {
    const cardW = pxPerMm * 85.6;
    return (
      <div className="flex flex-1 flex-col gap-5">
        <section className="card grid gap-5 p-5 sm:p-6">
          <div className="grid gap-1">
            <h2 className="text-[20px] font-semibold tracking-[-0.01em]">{t('checkup.eye.scaleTitle')}</h2>
            <p className="text-[14px] leading-snug text-muted">{t('checkup.eye.scaleBody')}</p>
          </div>
          <div className="overflow-hidden">
            <div className="relative rounded-xl border-2 border-accent bg-accent-soft" style={{ width: cardW, height: (cardW * 53.98) / 85.6, maxWidth: '100%' }}>
              <span className="absolute left-3 top-2 text-[12px] font-semibold text-accent-text">85,6 × 54 mm</span>
            </div>
          </div>
          <input
            type="range"
            min={150}
            max={maxCard}
            step={1}
            value={Math.round(cardW)}
            onChange={(e) => setPxPerMm(Number(e.target.value) / 85.6)}
            aria-label={t('checkup.eye.cardWidth')}
            className="w-full accent-[var(--color-accent)]"
          />
          <label htmlFor="eye-scale-ok" className="flex cursor-pointer items-center gap-3 text-[14px] font-medium">
            <Checkbox id="eye-scale-ok" checked={calibrated} onCheckedChange={setCalibrated} />
            {t('checkup.eye.checked')}
          </label>
          <div className="grid gap-2">
            <p className="text-[13.5px] font-semibold">{t('checkup.eye.whichEye')}</p>
            <div className="grid grid-cols-2 gap-2">
              {(['Destro', 'Sinistro'] as const).map((e) => (
                <button key={e} type="button" onClick={() => setEye(e)} aria-pressed={eye === e} className={cn('flex min-h-12 items-center justify-center gap-2 rounded-xl border text-[14px] font-medium', eye === e ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:bg-surface-2')}>
                  {doneEyes[e] && <Check className="size-4" />}
                  {t(`checkup.eye.${e}`)}
                </button>
              ))}
            </div>
          </div>
          {far && (
            <div className="grid gap-2">
              <p className="text-[13.5px] font-semibold">{t('checkup.eye.distance')}</p>
              <div className="grid grid-cols-2 gap-2">
                {EYE_DISTANCES.V01.map((d) => (
                  <button key={d} type="button" onClick={() => setDist(d)} aria-pressed={dist === d} className={cn('min-h-12 rounded-xl border text-[14px] font-medium', dist === d ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-surface hover:bg-surface-2')}>
                    {t('checkup.eye.metres', { m: d / 100 })}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="text-[13px] leading-snug text-subtle">{t('checkup.eye.cover')}</p>
        </section>
        <Bar>
          <span className="flex-1" />
          <Button variant="primary" size="lg" onClick={begin}>
            <Play />
            {calibrated ? t('checkup.eye.go') : t('checkup.eye.goRough')}
          </Button>
        </Bar>
      </div>
    );
  }

  if (!run) return null;
  if (run.log.length >= 6)
    return (
      <section className="card grid place-items-center gap-3 p-10 text-center">
        <Check className="size-8 text-accent-text" />
        <p className="text-[15px] font-medium">{t('checkup.saving')}</p>
      </section>
    );
  const scale = calibrated ? t('checkup.eye.scaleSet') : t('checkup.eye.scaleRough');

  if (phase === 'near') {
    const n = run.log.length;
    return (
      <div className="flex flex-1 flex-col gap-5">
        <section className="card grid gap-5 p-5 sm:p-6">
          <Progress label={t('checkup.eye.symbol')} n={n + 1} of={6} />
          <p className="text-center text-[13px] text-muted">{t('checkup.eye.nearLine', { eye: t(`checkup.eye.${eye}`).toLowerCase(), scale })}</p>
          <div className="grid min-h-[200px] place-items-center rounded-xl bg-white text-black sm:min-h-[260px]">
            <Opto dir={run.series[n]!} size={run.sizes[n]!} />
          </div>
          <h2 className="text-center text-[18px] font-semibold">{t('checkup.eye.whereOpen')}</h2>
          <Directions onPick={(v) => add([v])} />
        </section>
        <Bar>
          <Button variant="ghost" className="mx-auto" onClick={() => add([4])}>
            {t('checkup.eye.cannotSee')}
          </Button>
        </Bar>
      </div>
    );
  }

  if (phase === 'ready')
    return (
      <div className="flex flex-1 flex-col gap-5">
        <section className="card grid gap-4 p-5 sm:p-6">
          <h2 className="text-[20px] font-semibold tracking-[-0.01em]">{t('checkup.eye.sequence', { n: run.log.length / 3 + 1 })}</h2>
          <p className="text-[15px] leading-relaxed">{t('checkup.eye.readyBody', { m: dist / 100, eye: t(`checkup.eye.${eye}`).toLowerCase() })}</p>
          <p className="rounded-xl bg-accent-soft/60 px-4 py-3 text-[13.5px] leading-snug">{t('checkup.eye.readyHint')}</p>
          <p className="text-[13px] text-subtle">
            {t('checkup.eye.readyNote')} {scale}.
          </p>
        </section>
        <Bar>
          <span className="flex-1" />
          <Button variant="primary" size="lg" onClick={sequence}>
            <Play />
            {t('checkup.eye.countdown')}
          </Button>
        </Bar>
      </div>
    );

  if (phase === 'show')
    return (
      <div className="fixed inset-0 z-[80] grid place-items-center bg-white text-black" role="dialog" aria-modal aria-label={t('checkup.eye.sequence', { n: run.log.length / 3 + 1 })}>
        <p className="absolute top-6 text-[15px] font-medium text-neutral-600">{stage.label}</p>
        {stage.content === 'count' && <b className="text-[120px] font-semibold tabular-nums leading-none">{stage.n}</b>}
        {stage.content === 'symbol' && <Opto dir={run.series[stage.n]!} size={run.sizes[stage.n]!} />}
        <button
          type="button"
          onClick={() => {
            clear();
            setPhase('ready');
          }}
          className="absolute bottom-8 rounded-full border border-neutral-300 px-6 py-3 text-[14px] font-medium text-neutral-700"
        >
          {t('checkup.eye.stop')}
        </button>
      </div>
    );

  // Answers after a far sequence.
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="card grid gap-5 p-5 sm:p-6">
        <Progress label={t('checkup.eye.sequenceShort')} n={run.log.length / 3 + 1} of={2} />
        <div className="grid gap-1 text-center">
          <h2 className="text-[20px] font-semibold">{t('checkup.eye.whatSeen')}</h2>
          <p className="text-[13.5px] text-muted">{t('checkup.eye.sameOrder')}</p>
        </div>
        <div className="flex justify-center gap-3">
          {[0, 1, 2].map((k) => (
            <span key={k} className={cn('grid size-16 place-items-center rounded-xl border-2', inputs[k] !== undefined ? 'border-accent bg-accent-soft' : 'border-line bg-surface-2 text-subtle')}>
              {inputs[k] === undefined ? '–' : inputs[k] === 4 ? <span className="text-[22px] font-semibold">?</span> : <Opto dir={inputs[k]!} size={30} />}
            </span>
          ))}
        </div>
        {inputs.length < 3 && <Directions onPick={(v) => setInputs((x) => (x.length < 3 ? [...x, v] : x))} unsureLabel={t('checkup.eye.cannotRemember')} />}
        <Button variant="ghost" className="mx-auto" onClick={sequence}>
          <RotateCcw />
          {t('checkup.eye.watchAgain')}
        </Button>
      </section>
      <Bar>
        <Button variant="ghost" disabled={!inputs.length} onClick={() => setInputs((x) => x.slice(0, -1))}>
          <ArrowLeft />
          {t('checkup.eye.undo')}
        </Button>
        <span className="flex-1" />
        <Button variant="primary" size="lg" disabled={inputs.length !== 3} loading={saving} onClick={() => add(inputs)}>
          {run.log.length === 3 ? t('checkup.seeResult') : t('checkup.continue')}
        </Button>
      </Bar>
    </div>
  );
}
