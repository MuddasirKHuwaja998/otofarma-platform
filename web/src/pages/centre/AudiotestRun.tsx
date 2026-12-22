import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, AudioLines, Check, Ear, Hand, Headphones, Mic, Pause, Play, RotateCcw, Volume2, X } from 'lucide-react';
import { AnimatePresence, m as motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { nextStimulus, outputDbfs, pointState, testPoints, testProgress, type CalibrationRef, type Ear as EarKey, type ScreeningConfig, type Trial } from '@oto/shared';
import { measureRoom, noiseStatusFor, TonePlayer, type NoiseStatus } from '@/components/care/audio';
import { EAR_COLOR } from '@/components/care/Audiogram';
import type { Screening } from '@/components/care/types';
import { Checkbox, Spinner } from '@/components/ui/misc';
import { useConfirm } from '@/components/ui/overlay';
import { get, post } from '@/lib/api';
import { cn } from '@/lib/utils';

type Phase = 'intro' | 'headphones' | 'setup' | 'ready' | 'testing' | 'switch' | 'saving' | 'error';
type Where = 'left' | 'both' | 'right' | 'none';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Share of the test done, moving a little within each frequency so the bar never looks stuck. */
function progressOf(cfg: ScreeningConfig, trials: Trial[]): number {
  const { done, total } = testProgress(cfg, trials);
  const current = testPoints(cfg.protocol).find((k) => !pointState(cfg, trials, k).done);
  const partial = current ? Math.min(0.85, pointState(cfg, trials, current).trials / 7) : 0;
  return Math.min(1, (done + partial) / Math.max(1, total));
}

/**
 * The patient-facing test: a calm, full-screen space, visually apart from the operator screens.
 * The operator prepares (headphones, room, volume); the patient only presses one large button.
 */
export function AudiotestRun() {
  const { id } = useParams();
  const { data, isLoading } = useQuery({ queryKey: ['screening', id], queryFn: () => get<{ screening: Screening }>(`/api/centre/screenings/${id}`).then((r) => r.screening), staleTime: Infinity });
  if (isLoading || !data) {
    return (
      <Shell>
        <div className="grid flex-1 place-items-center">
          <Spinner className="size-8 text-white/70" />
        </div>
      </Shell>
    );
  }
  return <Runner s={data} />;
}

function Runner({ s }: { s: Screening }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const cfg = s.config;
  const calibration: CalibrationRef | null = s.calibration ? { referenceDbfs: s.calibration.referenceDbfs, maxLevel: s.calibration.maxLevel } : null;
  const player = useRef(new TonePlayer());
  const [phase, setPhase] = useState<Phase>(s.status === 'in_progress' ? 'intro' : 'error');
  const [headphones, setHeadphones] = useState<'ok' | 'skipped' | null>(null);
  const [noise, setNoise] = useState<{ status: NoiseStatus; levelDbfs: number | null } | null>(null);
  const [quietConfirmed, setQuietConfirmed] = useState(false);
  const [volumeConfirmed, setVolumeConfirmed] = useState(false);
  const [progress, setProgress] = useState(() => progressOf(cfg, []));
  const [ear, setEar] = useState<EarKey>(cfg.protocol.ears[0] ?? 'right');
  const [paused, setPaused] = useState(false);
  const [flash, setFlash] = useState(0);
  const trials = useRef<Trial[]>([]);
  const extra = useRef(0);
  const win = useRef({ open: false, pressed: false });
  const running = useRef(false);
  const pausedRef = useRef(false);
  const continueRef = useRef<(() => void) | null>(null);
  /** Goes up at every pause: a tone interrupted by a pause is not counted as an answer. */
  const pauseGen = useRef(0);

  useEffect(() => {
    const p = player.current;
    return () => {
      running.current = false;
      void p.close();
    };
  }, []);

  // Leaving the page by accident while testing.
  useEffect(() => {
    if (phase !== 'testing' && phase !== 'switch') return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [phase]);

  const finish = useMutation({
    meta: { silent: true },
    mutationFn: () =>
      post<{ screening: Screening }>(`/api/centre/screenings/${s.id}/complete`, {
        trials: trials.current,
        extraPresses: extra.current,
        checks: { headphones: headphones ?? 'skipped', noise: noise ?? { status: 'not_measured', levelDbfs: null }, quietConfirmed, volumeConfirmed },
      }),
    onSuccess: (r) => {
      qc.setQueryData(['screening', s.id], r.screening);
      void qc.invalidateQueries({ queryKey: ['centre-dashboard'] });
      void qc.invalidateQueries({ queryKey: ['screenings'] });
      navigate(`/centre/audiotest/${s.id}`, { replace: true });
    },
    onError: () => setPhase('error'),
  });

  const loop = useCallback(async () => {
    const p = cfg.protocol;
    let lastEar: EarKey | null = null;
    while (running.current) {
      if (pausedRef.current) {
        await sleep(150);
        continue;
      }
      const st = nextStimulus(cfg, trials.current);
      if (!st) {
        running.current = false;
        setPhase('saving');
        finish.mutate();
        return;
      }
      if (lastEar && st.ear !== lastEar) {
        setPhase('switch');
        await new Promise<void>((resolve) => (continueRef.current = resolve));
        continueRef.current = null;
        if (!running.current) return;
        setPhase('testing');
        await sleep(800);
      }
      lastEar = st.ear;
      setEar(st.ear);
      const gen = pauseGen.current;
      await sleep(p.gapMinMs + Math.random() * (p.gapMaxMs - p.gapMinMs));
      if (!running.current) return;
      if (pausedRef.current || gen !== pauseGen.current) continue;
      win.current = { open: true, pressed: false };
      if (st.catch || st.level === null) await sleep(p.toneMs + p.responseWindowMs);
      else {
        await player.current.play({ freq: st.freq, ear: st.ear, dbfs: outputDbfs(st.level, st.freq, calibration), ms: p.toneMs, pulsed: p.pulsed });
        await sleep(p.responseWindowMs);
      }
      const heard = win.current.pressed;
      win.current = { open: false, pressed: false };
      if (!running.current) return;
      if (gen !== pauseGen.current) continue;
      trials.current.push({ ear: st.ear, freq: st.freq, phase: st.phase, level: st.level, catch: st.catch, heard });
      setProgress(progressOf(cfg, trials.current));
    }
  }, [cfg, calibration, finish]);

  const press = useCallback(() => {
    if (phase === 'switch') {
      continueRef.current?.();
      return;
    }
    if (phase !== 'testing' || pausedRef.current) return;
    setFlash((f) => f + 1);
    if (win.current.open) win.current.pressed = true;
    else extra.current += 1;
  }, [phase]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.code === 'Space' || e.code === 'Enter') && (phase === 'testing' || phase === 'switch')) {
        e.preventDefault();
        if (!e.repeat) press();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [press, phase]);

  const begin = async () => {
    await player.current.unlock();
    trials.current = [];
    extra.current = 0;
    running.current = true;
    pausedRef.current = false;
    setPaused(false);
    setPhase('testing');
    void loop();
  };

  const pauseNow = useCallback(() => {
    if (pausedRef.current) return;
    pausedRef.current = true;
    pauseGen.current += 1;
    player.current.stopAll();
    setPaused(true);
  }, []);
  const togglePause = () => {
    if (!pausedRef.current) return pauseNow();
    // The tap that resumes also wakes the sound up again if the browser had suspended it.
    void player.current.unlock();
    pausedRef.current = false;
    setPaused(false);
  };

  // Screen locked, another app opened, the tab hidden: the test pauses by itself and waits for "Resume".
  useEffect(() => {
    if (phase !== 'testing') return;
    const h = () => {
      if (document.hidden) pauseNow();
    };
    document.addEventListener('visibilitychange', h);
    window.addEventListener('pagehide', h);
    return () => {
      document.removeEventListener('visibilitychange', h);
      window.removeEventListener('pagehide', h);
    };
  }, [phase, pauseNow]);

  const exit = async () => {
    const wasPaused = pausedRef.current;
    pausedRef.current = true;
    pauseGen.current += 1;
    const ok = await confirm({ title: t('audiotest.run.exitTitle'), body: t('audiotest.run.exitBody'), confirmLabel: t('audiotest.run.exitConfirm'), danger: true });
    if (!ok) {
      pausedRef.current = wasPaused;
      return;
    }
    running.current = false;
    player.current.stopAll();
    continueRef.current?.();
    await post(`/api/centre/screenings/${s.id}/abandon`).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: ['screenings'] });
    navigate(s.patient ? `/centre/patients/${s.patient.id}` : '/centre/audiotest', { replace: true });
  };

  const pct = Math.round(progress * 100);
  const steps: Phase[] = ['intro', 'headphones', 'setup', 'testing'];
  const stepIndex = phase === 'ready' ? 2 : phase === 'switch' || phase === 'saving' ? 3 : steps.indexOf(phase);

  return (
    <Shell onExit={phase === 'saving' ? undefined : exit} patientName={s.patient?.firstName} trial={s.trial} step={stepIndex}>
      <AnimatePresence mode="wait">
        <motion.div key={phase} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }} className="flex flex-1 flex-col">
          {phase === 'intro' && (
            <Center>
              <Badge icon={<Ear className="size-4" />}>{t('audiotest.run.forPatient')}</Badge>
              <h1 className="mt-5 text-center text-[30px] font-semibold leading-tight tracking-tight sm:text-[40px]">{t('audiotest.run.introTitle')}</h1>
              <ol className="mx-auto mt-8 grid max-w-xl gap-4 text-[17px] leading-relaxed text-white/85 sm:text-[19px]">
                {['one', 'two', 'three', 'four'].map((k, i) => (
                  <li key={k} className="flex items-start gap-4">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-[15px] font-semibold">{i + 1}</span>
                    {t(`audiotest.run.intro.${k}`)}
                  </li>
                ))}
              </ol>
              <Primary onClick={() => setPhase('headphones')} className="mt-10">
                {t('audiotest.run.next')}
                <ArrowRight />
              </Primary>
            </Center>
          )}

          {phase === 'headphones' && (
            <HeadphoneCheck
              player={player.current}
              dbfs={(level) => outputDbfs(level, 1000, calibration)}
              onDone={(r) => {
                setHeadphones(r);
                setPhase('setup');
              }}
            />
          )}

          {phase === 'setup' && (
            <RoomAndVolume
              s={s}
              noise={noise}
              setNoise={setNoise}
              quietConfirmed={quietConfirmed}
              setQuietConfirmed={setQuietConfirmed}
              volumeConfirmed={volumeConfirmed}
              setVolumeConfirmed={setVolumeConfirmed}
              onNext={() => setPhase('ready')}
            />
          )}

          {phase === 'ready' && (
            <Center>
              <EarTag ear={cfg.protocol.ears[0] ?? 'right'} big />
              <h1 className="mt-6 text-center text-[30px] font-semibold leading-tight tracking-tight sm:text-[38px]">{t('audiotest.run.readyTitle')}</h1>
              <p className="mx-auto mt-3 max-w-lg text-center text-[17px] leading-relaxed text-white/75">{t('audiotest.run.readyBody')}</p>
              <Primary onClick={() => void begin()} className="mt-10">
                <Play />
                {t('audiotest.run.startTest')}
              </Primary>
            </Center>
          )}

          {(phase === 'testing' || phase === 'switch') && (
            <div className="flex flex-1 flex-col items-center px-5 pb-6 pt-2">
              <div className="w-full max-w-xl">
                <div className="flex items-center justify-between text-sm text-white/70">
                  <EarTag ear={ear} />
                  <span className="tabular-nums">{pct}%</span>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('audiotest.run.progress')}>
                  <motion.div className="h-full rounded-full" style={{ background: EAR_COLOR[ear] }} animate={{ width: `${pct}%` }} transition={{ type: 'spring', stiffness: 120, damping: 24 }} />
                </div>
              </div>
              {phase === 'switch' ? (
                <div className="flex flex-1 flex-col items-center justify-center text-center">
                  <EarTag ear={cfg.protocol.ears[1] ?? 'left'} big />
                  <h2 className="mt-6 text-[28px] font-semibold tracking-tight sm:text-[34px]">{t('audiotest.run.switchTitle')}</h2>
                  <p className="mt-2 max-w-md text-[17px] text-white/75">{t('audiotest.run.switchBody')}</p>
                  <Primary onClick={press} className="mt-8">
                    {t('audiotest.run.continue')}
                    <ArrowRight />
                  </Primary>
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center">
                  <ResponseButton onPress={press} flash={flash} disabled={paused} color={EAR_COLOR[ear]} label={t('audiotest.run.heard')} />
                  <p className="mt-8 max-w-md text-center text-[17px] leading-relaxed text-white/75" aria-live="polite">
                    {paused ? t('audiotest.run.pausedBody') : t('audiotest.run.pressHint')}
                  </p>
                </div>
              )}
              {phase === 'testing' && (
                <div className="flex w-full max-w-xl items-center justify-between gap-2">
                  <button onClick={togglePause} className="flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-white/80 transition-colors hover:bg-white/10">
                    {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
                    {paused ? t('audiotest.run.resume') : t('audiotest.run.pause')}
                  </button>
                  <span className="hidden text-xs text-white/40 sm:block">{t('audiotest.run.keyHint')}</span>
                </div>
              )}
            </div>
          )}

          {phase === 'saving' && (
            <Center>
              <Spinner className="size-10 text-white/80" />
              <h1 className="mt-6 text-center text-[26px] font-semibold tracking-tight">{t('audiotest.run.savingTitle')}</h1>
              <p className="mt-2 text-center text-white/70">{t('audiotest.run.savingBody')}</p>
            </Center>
          )}

          {phase === 'error' && (
            <Center>
              <AlertTriangle className="size-10 text-[oklch(0.8_0.14_70)]" />
              <h1 className="mt-5 text-center text-[24px] font-semibold tracking-tight">{s.status !== 'in_progress' ? t('audiotest.run.closedTitle') : t('audiotest.run.errorTitle')}</h1>
              <p className="mx-auto mt-2 max-w-md text-center text-white/70">{s.status !== 'in_progress' ? t('audiotest.run.closedBody') : t('audiotest.run.errorBody')}</p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                {s.status === 'in_progress' && trials.current.length > 0 && (
                  <Primary onClick={() => { setPhase('saving'); finish.mutate(); }}>
                    <RotateCcw />
                    {t('audiotest.run.retrySave')}
                  </Primary>
                )}
                <button onClick={() => navigate(`/centre/audiotest/${s.id}`, { replace: true })} className="rounded-full border border-white/20 px-5 py-3 text-[15px] font-medium hover:bg-white/10">
                  {t('audiotest.run.backToOperator')}
                </button>
              </div>
            </Center>
          )}
        </motion.div>
      </AnimatePresence>
    </Shell>
  );
}

// ---------------------------------------------------------------------------

function HeadphoneCheck({ player, dbfs, onDone }: { player: TonePlayer; dbfs: (level: number) => number; onDone: (r: 'ok' | 'skipped') => void }) {
  const { t } = useTranslation();
  const [side, setSide] = useState<EarKey>('right');
  const [answers, setAnswers] = useState<Partial<Record<EarKey, Where>>>({});
  const [playing, setPlaying] = useState(false);
  const [level, setLevel] = useState(40);
  const [played, setPlayed] = useState(false);
  const play = async () => {
    setPlaying(true);
    await player.unlock();
    await player.play({ freq: 1000, ear: side, dbfs: dbfs(level), ms: 1200, pulsed: true });
    setPlaying(false);
    setPlayed(true);
  };
  const answer = (w: Where) => {
    const next = { ...answers, [side]: w };
    setAnswers(next);
    setPlayed(false);
    if (side === 'right') setSide('left');
  };
  const done = answers.right && answers.left;
  const ok = done && answers.right === 'right' && answers.left === 'left';
  const problem = !done ? null : ok ? null : answers.right === 'none' || answers.left === 'none' ? 'none' : answers.right === 'left' && answers.left === 'right' ? 'swapped' : answers.right === 'both' || answers.left === 'both' ? 'both' : 'mixed';
  const retry = (louder: boolean) => {
    setAnswers({});
    setSide('right');
    setPlayed(false);
    if (louder) setLevel((l) => Math.min(60, l + 20));
  };
  return (
    <Center>
      <Badge icon={<Headphones className="size-4" />}>{t('audiotest.run.headphonesStep')}</Badge>
      {!done ? (
        <>
          <h1 className="mt-5 text-center text-[28px] font-semibold leading-tight tracking-tight sm:text-[36px]">{t('audiotest.run.headphonesTitle')}</h1>
          <p className="mx-auto mt-3 max-w-lg text-center text-[17px] leading-relaxed text-white/75">{t('audiotest.run.headphonesBody')}</p>
          <div className="mt-8 flex flex-col items-center gap-6">
            <button onClick={() => void play()} disabled={playing} className="flex items-center gap-3 rounded-full bg-white/10 px-6 py-3.5 text-[16px] font-semibold ring-1 ring-white/15 transition-colors hover:bg-white/15 disabled:opacity-60">
              {playing ? <Volume2 className="size-5 animate-pulse" /> : <Play className="size-5" />}
              {played ? t('audiotest.run.playAgain') : t('audiotest.run.playSound', { n: side === 'right' ? 1 : 2 })}
            </button>
            {played && (
              <div className="grid w-full max-w-lg gap-3">
                <p className="text-center text-[17px] font-medium">{t('audiotest.run.whereQuestion')}</p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(['left', 'both', 'right', 'none'] as Where[]).map((w) => (
                    <button key={w} onClick={() => answer(w)} className="rounded-2xl bg-white/10 px-3 py-4 text-[15px] font-semibold ring-1 ring-white/15 transition-colors hover:bg-white/20">
                      {t(`audiotest.run.where.${w}`)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      ) : ok ? (
        <>
          <span className="mt-6 grid size-16 place-items-center rounded-full bg-[oklch(0.6_0.14_152)]">
            <Check className="size-8" />
          </span>
          <h1 className="mt-5 text-center text-[28px] font-semibold tracking-tight">{t('audiotest.run.headphonesOk')}</h1>
          <Primary onClick={() => onDone('ok')} className="mt-8">
            {t('audiotest.run.next')}
            <ArrowRight />
          </Primary>
        </>
      ) : (
        <>
          <AlertTriangle className="mt-6 size-10 text-[oklch(0.8_0.14_70)]" />
          <h1 className="mt-4 text-center text-[26px] font-semibold tracking-tight">{t('audiotest.run.headphonesProblem')}</h1>
          <p className="mx-auto mt-2 max-w-lg text-center text-[16px] leading-relaxed text-white/75">{t(`audiotest.run.problem.${problem}`)}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Primary onClick={() => retry(problem === 'none')}>
              <RotateCcw />
              {problem === 'none' ? t('audiotest.run.retryLouder') : t('audiotest.run.retry')}
            </Primary>
            <button onClick={() => onDone('skipped')} className="rounded-full border border-white/20 px-5 py-3 text-[15px] font-medium text-white/80 hover:bg-white/10">
              {t('audiotest.run.skipCheck')}
            </button>
          </div>
        </>
      )}
    </Center>
  );
}

function RoomAndVolume(props: {
  s: Screening;
  noise: { status: NoiseStatus; levelDbfs: number | null } | null;
  setNoise: (n: { status: NoiseStatus; levelDbfs: number | null }) => void;
  quietConfirmed: boolean;
  setQuietConfirmed: (v: boolean) => void;
  volumeConfirmed: boolean;
  setVolumeConfirmed: (v: boolean) => void;
  onNext: () => void;
}) {
  const { t } = useTranslation();
  const { s, noise, setNoise, quietConfirmed, setQuietConfirmed, volumeConfirmed, setVolumeConfirmed, onNext } = props;
  const [measuring, setMeasuring] = useState(false);
  const [live, setLive] = useState(-100);
  const abort = useRef<AbortController | null>(null);
  const measure = async () => {
    setMeasuring(true);
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      // Never wait for ever: a microphone that does not answer counts as "not measured".
      const median = await Promise.race([
        measureRoom({ seconds: 3, onLevel: setLive, signal: ctl.signal }),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 9000)),
      ]);
      if (!ctl.signal.aborted) setNoise({ status: noiseStatusFor(median), levelDbfs: Math.round(median * 10) / 10 });
    } catch {
      if (!ctl.signal.aborted) setNoise({ status: 'not_measured', levelDbfs: null });
    } finally {
      if (!ctl.signal.aborted) setMeasuring(false);
    }
  };
  // The room is measured as soon as this step opens: one tap less for the operator.
  useEffect(() => {
    if (!noise) void measure();
    return () => abort.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const needsConfirm = !noise || noise.status !== 'quiet';
  const canGo = volumeConfirmed && !measuring && (!needsConfirm || quietConfirmed);
  const meter = Math.max(0, Math.min(100, ((live + 80) / 60) * 100));
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-5 py-8">
      <div className="w-full max-w-xl">
        <Badge icon={<Hand className="size-4" />}>{t('audiotest.run.forOperator')}</Badge>
        <h1 className="mt-4 text-[26px] font-semibold leading-tight tracking-tight sm:text-[32px]">{t('audiotest.run.setupTitle')}</h1>

        <div className="mt-6 grid gap-4">
          <div className="rounded-2xl bg-white/[0.06] p-5 ring-1 ring-white/10">
            <p className="flex items-center gap-2 font-semibold">
              <Mic className="size-4" />
              {t('audiotest.run.roomTitle')}
            </p>
            <p className="mt-1 text-sm text-white/70">{t('audiotest.run.roomBody')}</p>
            <div className="mt-4 h-3 overflow-hidden rounded-full bg-white/10">
              <div className={cn('h-full rounded-full transition-[width] duration-100', meter < 50 ? 'bg-[oklch(0.7_0.14_152)]' : meter < 66 ? 'bg-[oklch(0.8_0.14_85)]' : 'bg-[oklch(0.68_0.18_30)]')} style={{ width: `${measuring ? meter : noise?.levelDbfs != null ? Math.max(0, Math.min(100, ((noise.levelDbfs + 80) / 60) * 100)) : 0}%` }} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button onClick={() => void measure()} disabled={measuring} className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold ring-1 ring-white/15 hover:bg-white/15 disabled:opacity-60">
                {measuring ? <Spinner className="size-4" /> : <Mic className="size-4" />}
                {noise ? t('audiotest.run.measureAgain') : t('audiotest.run.measure')}
              </button>
              {noise && !measuring && <span className={cn('rounded-full px-3 py-1 text-xs font-semibold', noise.status === 'quiet' ? 'bg-[oklch(0.6_0.14_152/0.25)] text-[oklch(0.85_0.12_152)]' : noise.status === 'not_measured' ? 'bg-white/10 text-white/75' : 'bg-[oklch(0.75_0.15_70/0.25)] text-[oklch(0.88_0.12_80)]')}>{t(`audiotest.check.noise.${noise.status}`)}</span>}
            </div>
            {!measuring && needsConfirm && (
              <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm text-white/85">
                <Checkbox checked={quietConfirmed} onCheckedChange={setQuietConfirmed} className="mt-0.5 border-white/30 bg-transparent" />
                {!noise || noise.status === 'not_measured' ? t('audiotest.run.confirmQuiet') : t('audiotest.run.confirmNoisy')}
              </label>
            )}
          </div>

          <div className="rounded-2xl bg-white/[0.06] p-5 ring-1 ring-white/10">
            <p className="flex items-center gap-2 font-semibold">
              <Volume2 className="size-4" />
              {t('audiotest.run.volumeTitle')}
            </p>
            <p className="mt-1 text-sm text-white/70">{s.calibration?.volumeInstruction || (s.mode === 'calibrated' ? t('audiotest.run.volumeCalibrated') : t('audiotest.run.volumeUncalibrated'))}</p>
            <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm text-white/85">
              <Checkbox checked={volumeConfirmed} onCheckedChange={setVolumeConfirmed} className="mt-0.5 border-white/30 bg-transparent" />
              {t('audiotest.run.confirmVolume')}
            </label>
          </div>
        </div>
        <div className="mt-8 flex justify-end">
          <Primary onClick={onNext} disabled={!canGo}>
            {t('audiotest.run.handToPatient')}
            <ArrowRight />
          </Primary>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Shell({ children, onExit, patientName, trial, step }: { children: ReactNode; onExit?: () => void; patientName?: string; trial?: boolean; step?: number }) {
  const { t } = useTranslation();
  return (
    <div className="fixed inset-0 z-[45] flex flex-col overflow-y-auto bg-[radial-gradient(120%_80%_at_50%_0%,oklch(0.27_0.05_220),oklch(0.16_0.02_240)_70%)] text-white" data-mode="dark">
      <header className="flex items-center gap-3 px-5 py-4">
        <span className="grid size-9 place-items-center rounded-xl bg-white/10">
          <AudioLines className="size-5" />
        </span>
        <div className="grid leading-tight">
          <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/60">Otofarma Holding</span>
          <span className="text-[15px] font-semibold">AUDIOTEST{patientName ? ` · ${patientName}` : ''}</span>
        </div>
        {step !== undefined && step >= 0 && (
          <div className="ml-auto hidden items-center gap-1.5 sm:flex" aria-hidden>
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={cn('h-1.5 rounded-full transition-all', i === step ? 'w-6 bg-white' : i < step ? 'w-3 bg-white/60' : 'w-3 bg-white/20')} />
            ))}
          </div>
        )}
        {trial && <span className="ml-auto rounded-full bg-[oklch(0.75_0.15_70/0.2)] px-2.5 py-1 text-[11px] font-semibold text-[oklch(0.88_0.12_80)] sm:ml-3">{t('audiotest.trialShort')}</span>}
        {onExit && (
          <button onClick={onExit} className={cn('grid size-9 place-items-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white', !trial && 'ml-auto sm:ml-3')} aria-label={t('audiotest.run.exit')}>
            <X className="size-5" />
          </button>
        )}
      </header>
      {children}
    </div>
  );
}

function Center({ children }: { children: ReactNode }) {
  return <div className="flex flex-1 flex-col items-center justify-center px-5 py-8">{children}</div>;
}

function Badge({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[12px] font-semibold uppercase tracking-[0.08em] text-white/80 ring-1 ring-white/10">
      {icon}
      {children}
    </span>
  );
}

function Primary({ children, onClick, className, disabled }: { children: ReactNode; onClick: () => void; className?: string; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} className={cn('flex h-14 items-center justify-center gap-2.5 rounded-full bg-white px-8 text-[17px] font-semibold text-[oklch(0.25_0.04_230)] shadow-lg transition-[transform,opacity] hover:scale-[1.02] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-5', className)}>
      {children}
    </button>
  );
}

function EarTag({ ear, big }: { ear: EarKey; big?: boolean }) {
  const { t } = useTranslation();
  return (
    <span className={cn('inline-flex items-center gap-2.5 font-semibold', big ? 'rounded-full bg-white/10 px-5 py-2.5 text-[18px] ring-1 ring-white/15' : 'text-[15px] text-white')}>
      <span className={cn('rounded-full', big ? 'size-3.5' : 'size-2.5')} style={{ background: EAR_COLOR[ear] }} />
      {t(`audiotest.ear.${ear}`)}
    </span>
  );
}

/** The one big button the patient presses. */
function ResponseButton({ onPress, flash, disabled, color, label }: { onPress: () => void; flash: number; disabled: boolean; color: string; label: string }) {
  return (
    <div className="relative grid place-items-center">
      <AnimatePresence>
        {flash > 0 && (
          <motion.span key={flash} initial={{ scale: 1, opacity: 0.5 }} animate={{ scale: 1.5, opacity: 0 }} transition={{ duration: 0.6, ease: 'easeOut' }} className="pointer-events-none absolute size-[220px] rounded-full sm:size-[260px]" style={{ background: color }} />
        )}
      </AnimatePresence>
      <motion.button
        type="button"
        onPointerDown={(e) => {
          e.preventDefault();
          onPress();
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
        disabled={disabled}
        whileTap={{ scale: 0.94 }}
        className="relative grid size-[220px] place-items-center rounded-full bg-white text-[oklch(0.25_0.04_230)] shadow-[0_20px_60px_-12px_rgba(0,0,0,0.55)] ring-[10px] ring-white/10 transition-opacity focus-visible:outline-none focus-visible:ring-white/40 disabled:opacity-40 sm:size-[260px]"
        aria-label={label}
      >
        <span className="grid place-items-center gap-2">
          <Ear className="size-14 sm:size-16" strokeWidth={1.7} style={{ color }} />
          <span className="text-[20px] font-bold uppercase tracking-[0.06em] sm:text-[22px]">{label}</span>
        </span>
      </motion.button>
    </div>
  );
}
