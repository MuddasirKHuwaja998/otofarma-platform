import { useQueryClient } from '@tanstack/react-query';
import { greetName } from '@oto/shared';
import { AnimatePresence, m as motion } from 'motion/react';
import { AlertCircle, ArrowRight, Check, ChevronRight, Keyboard, Mic, MicOff, Repeat, Send, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { post } from '@/lib/api';
import { message as notifMessage } from '@/lib/messages';
import { useSession } from '@/lib/session';
import { useTheme, type Appearance } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Rich } from './Assistant';
import { canListen, canSpeak, chime, dangling, isHandheld, listen, primeChime, primeSpeech, speak, stopSpeaking, type Heard, type Listening } from './speech';
import { NO, scrollPage, TONE_TEXT, YES, type CommandReply, type OtoReply } from './types';

/**
 * Voice commands for the Owner (December 2026): a see-through caption that rises at the bottom of the screen, shows
 * the words as they are spoken, does the job (opens the page, enters the shop, shows the numbers) and keeps listening
 * for the next one, like talking to a person: no need to press the microphone for every command. It rests by itself
 * after a quiet moment, and closes with «basta» / «grazie, è tutto», Esc or the ×. Separate from Oto's chat, which
 * stays for questions. Opened by the microphone in the header; typing works too.
 */

type Phase = 'starting' | 'listening' | 'thinking' | 'speaking' | 'result' | 'paused' | 'error' | 'typing';
const MUTE_KEY = 'oto-assistant-muted';
const LANG_KEY = 'oto-mic-lang';
const LIVE_KEY = 'oto-voice-continuous';
const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage off: fine */
  }
};

/** Lower case, no accents, no punctuation: how the little words below are matched. */
const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
/** «Basta», «grazie, è tutto», «that's all»: the conversation is over. */
const STOP =
  /^(?:ok |okay |va bene |perfetto |bene )?(?:basta(?: cosi)?|stop|fine|chiudi(?: tutto| pure)?|ho finito|abbiamo finito|a posto(?: cosi)?|tutto qui|e tutto|niente altro|nient altro|grazie(?: oto| mille| e tutto| basta| cosi)?|ciao(?: oto)?|arrivederci|a dopo|smetti di ascoltare|that s all|that is all|thanks(?: oto)?|thank you(?: oto)?|close|done|i m done|we re done|goodbye|bye|stop listening)(?: oto| grazie)?$/;
/** «Aspetta», «un attimo»: the microphone rests until tapped. */
const PAUSE = /^(?:pausa|metti in pausa|aspetta(?: un attimo| un momento)?|un attimo|un momento|attendi|fermati|wait(?: a moment| a second)?|hold on|pause|one moment|one sec)(?: oto| per favore| please)?$/;
/** «Ripeti»: says the last answer again. */
const REPEAT = /^(?:ripeti|ripetilo|ripetimelo|puoi ripetere|me lo ripeti|come hai detto|cosa hai detto|non ho sentito|repeat(?: that)?|say (?:that )?again|come again|what did you say)(?: per favore| please| oto)?$/;

/** «Entra nel negozio San Gennaro e poi apri l'agenda»: two commands, done one after the other. */
function chain(said: string): string[] {
  const parts = said
    .split(/[\s,]+(?:e poi|e dopo|e quindi|poi|dopodich[eé]|dopo di che|and then|then)\s+/i)
    .map((p) => p.trim().replace(/[.,;]+$/, ''))
    .filter(Boolean);
  return parts.length >= 2 && parts.length <= 3 && parts.every((p) => p.length >= 4) ? parts : [said];
}

/** A command whose whole answer fits in the caption: a page change, a scroll, the theme. */
const isQuick = (r: OtoReply | null) => {
  const c = r?.command;
  return !!c && !c.cards?.length && !c.items?.length && !c.notes?.length && !c.confirm && !c.suggest?.length && !c.more && (c.effects ?? []).length > 0;
};
const flat = (text: string) => text.replace(/\*\*/g, '');
const wait = (ms: number) => new Promise((res) => window.setTimeout(res, ms));

/** The last command's list, for "aprilo", "il secondo", "e il mese scorso?" (kept across page changes). */
let lastCmd: { intent: string; items: string[] } | null = null;

export function VoiceCommandHost() {
  const { data: s } = useSession();
  if (!s?.user || !s.owner) return null;
  return <VoiceCommand firstName={greetName(s.user.name)} />;
}

function VoiceCommand({ firstName }: { firstName: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { update: updateAppearance } = useTheme();
  const [open, setOpenState] = useState(false);
  const openRef = useRef(false);
  const setOpen = (v: boolean) => {
    openRef.current = v;
    setOpenState(v);
  };
  const [phase, setPhaseState] = useState<Phase>('listening');
  const phaseRef = useRef<Phase>('listening');
  const setPhase = (p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  };
  const [partial, setPartial] = useState('');
  const [heard, setHeard] = useState('');
  const [hearing, setHearing] = useState(false);
  const [reply, setReplyState] = useState<OtoReply | null>(null);
  // The latest reply and answer, for the microphone's callbacks (they outlive the render that started them).
  const replyRef = useRef<OtoReply | null>(null);
  const setReply = (r: OtoReply | null) => {
    replyRef.current = r;
    setReplyState(r);
  };
  /** What was just done, shown small while listening for the next command ("✓ Ecco le Trattative."). */
  const [trail, setTrail] = useState<string | null>(null);
  const [turns, setTurnsState] = useState(0);
  const turnsRef = useRef(0);
  const setTurns = (n: number) => {
    turnsRef.current = n;
    setTurnsState(n);
  };
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [lang, setLangState] = useState<'it' | 'en'>(() => (read(LANG_KEY) === 'en' ? 'en' : 'it'));
  const langRef = useRef(lang);
  const [muted, setMutedState] = useState(() => read(MUTE_KEY) === '1');
  const mutedRef = useRef(muted);
  /** The person's choice: keep listening after each command (default), or one command per tap. */
  const [continuous, setContinuousState] = useState(() => read(LIVE_KEY) !== '0');
  const continuousRef = useRef(continuous);
  const [answered, setAnsweredState] = useState<'yes' | 'no' | null>(null);
  const answeredRef = useRef<'yes' | 'no' | null>(null);
  const setAnswered = (a: 'yes' | 'no' | null) => {
    answeredRef.current = a;
    setAnsweredState(a);
  };
  const [closeIn, setCloseIn] = useState<number | null>(null);
  const [hover, setHover] = useState(false);
  const rec = useRef<Listening | null>(null);
  const round = useRef(0);
  const viaRef = useRef<'voice' | 'text'>('voice');
  const input = useRef<HTMLInputElement>(null);
  /** The conversation is running: the microphone reopens after each answer. */
  const liveRef = useRef(false);
  /** Half a sentence ("apri le…") waiting for its end. */
  const carryRef = useRef<Heard | null>(null);
  const silentRef = useRef(0);
  const lastActivityRef = useRef(0);
  /** The microphone has opened at least once in this conversation (a refusal after that is a phone wanting a tap). */
  const everReadyRef = useRef(false);
  const nextTimer = useRef<number | undefined>(undefined);
  const voiceOk = canListen();

  const clearNext = () => {
    window.clearTimeout(nextTimer.current);
    nextTimer.current = undefined;
  };
  const stopMic = () => {
    round.current++;
    rec.current?.abort();
    rec.current = null;
    setHearing(false);
  };

  const close = useCallback(() => {
    liveRef.current = false;
    carryRef.current = null;
    window.clearTimeout(nextTimer.current);
    round.current++;
    rec.current?.abort();
    rec.current = null;
    stopSpeaking();
    setOpen(false);
    setCloseIn(null);
  }, []);

  // While open, Oto's robot steps aside (on a phone they would sit on each other).
  useEffect(() => {
    const root = document.documentElement;
    if (open) root.dataset.otoVoice = '';
    else delete root.dataset.otoVoice;
    return () => {
      delete root.dataset.otoVoice;
    };
  }, [open]);

  // Closes by itself after a result (or a long rest), unless the pointer or the keyboard is on it.
  useEffect(() => {
    if (!open || closeIn === null || hover) return;
    const id = window.setTimeout(close, closeIn);
    return () => window.clearTimeout(id);
  }, [open, closeIn, hover, close]);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, close]);

  // Leaving the app (phone locked, another tab) releases the microphone: the conversation rests.
  useEffect(() => {
    const off = () => {
      if (document.visibilityState === 'hidden' && openRef.current && ['starting', 'listening', 'speaking'].includes(phaseRef.current)) pause();
    };
    document.addEventListener('visibilitychange', off);
    return () => document.removeEventListener('visibilitychange', off);
  });

  useEffect(() => () => window.clearTimeout(nextTimer.current), []);

  /** Rests the microphone; a tap (or the header's microphone) goes on. */
  function pause(why?: string) {
    liveRef.current = false;
    carryRef.current = null;
    clearNext();
    stopMic();
    if (phaseRef.current === 'speaking') stopSpeaking();
    setPartial('');
    setError(why ?? null);
    setPhase('paused');
    if (!mutedRef.current) chime('pause');
    setCloseIn(45000);
  }

  /** The microphone again in a moment, if the conversation is still running (or a yes / no is awaited). */
  function listenSoon(ms: number, force = false) {
    clearNext();
    nextTimer.current = window.setTimeout(() => {
      if (openRef.current && (liveRef.current || force)) startListening({ again: true, cue: true });
    }, ms);
  }

  const applyEffects = async (c: CommandReply) => {
    const switching = (c.effects ?? []).some((e) => e.type === 'session');
    for (const e of c.effects ?? []) {
      if (e.type === 'session') {
        qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
        await qc.invalidateQueries({ queryKey: ['session'] });
      } else if (e.type === 'appearance') updateAppearance(e.patch as Partial<Appearance>);
      else if (e.type === 'back') window.setTimeout(() => navigate(-1), 300);
      else if (e.type === 'scroll') scrollPage(e.to);
      else if (e.type === 'refresh') void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
      else if (e.type === 'close') window.setTimeout(close, 600);
      else if (e.type === 'navigate') window.setTimeout(() => navigate(e.to), switching ? 0 : 350);
    }
  };

  /** How long the caption stays when the conversation is not running: a page change a moment, numbers longer. */
  const holdFor = (r: OtoReply) => {
    if (r.command?.confirm) return null;
    if (isQuick(r)) return 2800;
    if (r.kind === 'none' || r.kind === 'out_of_scope') return 12000;
    return 16000;
  };

  /** After an answer: say it (unless it needs no voice), then listen for the next command. */
  const afterReply = (rep: OtoReply, via: 'voice' | 'text') => {
    const c = rep.command;
    const l = rep.lang ?? c?.lang ?? langRef.current;
    // A yes / no is awaited: a confirmation, or "Intendevi «…»?".
    const confirm = !!c?.confirm || !!c?.guess;
    const voiced = via === 'voice' && !c?.quiet && !mutedRef.current && canSpeak();
    const goOn = via === 'voice' && (liveRef.current || confirm);
    if (!goOn) {
      setPhase('result');
      setCloseIn(holdFor(rep));
      if (voiced) speak(rep.text, { lang: l });
      return;
    }
    setCloseIn(null);
    if (voiced) {
      setPhase('speaking');
      speak(rep.text, {
        lang: l,
        onEnd: () => {
          if (!openRef.current || phaseRef.current !== 'speaking') return;
          setPhase('result');
          // A phone needs a moment to hand the audio back from the voice to the microphone.
          listenSoon(isHandheld() ? 380 : 260, confirm);
        },
      });
    } else {
      setPhase('result');
      listenSoon(isQuick(rep) ? 900 : 600, confirm);
    }
  };

  /** «Basta», «grazie», «that's all»: a goodbye in the language it was said in, then the bar closes. */
  const goodbye = (said: string) => {
    liveRef.current = false;
    carryRef.current = null;
    clearNext();
    stopMic();
    const l: 'it' | 'en' = /^(?:ok |okay )?(?:that|thanks|thank|close|done|i m|we re|goodbye|bye|stop listening)/.test(said) ? 'en' : 'it';
    const text = firstName ? t('voice.bye', { name: firstName, lng: l }) : t('voice.byeNoName', { lng: l });
    setReply({ kind: 'command', text, command: { intent: 'bye', lang: l, text, effects: [{ type: 'close' }] } });
    setTrail(null);
    setPhase('result');
    setCloseIn(null);
    if (!mutedRef.current && canSpeak()) speak(text, { lang: l, onEnd: () => window.setTimeout(close, 250) });
    else window.setTimeout(close, 1400);
  };

  const repeat = () => {
    const last = replyRef.current;
    if (!last) return;
    if (mutedRef.current || !canSpeak()) {
      listenSoon(400);
      return;
    }
    setPhase('speaking');
    speak(last.text, {
      lang: last.lang ?? last.command?.lang ?? langRef.current,
      onEnd: () => {
        if (!openRef.current || phaseRef.current !== 'speaking') return;
        setPhase('result');
        listenSoon(isHandheld() ? 380 : 260);
      },
    });
  };

  const run = async (text: string, via: 'voice' | 'text', alternatives: string[] = []) => {
    const said = text.trim();
    if (!said) return;
    viaRef.current = via;
    clearNext();
    stopSpeaking();
    lastActivityRef.current = Date.now();
    // A confirmation answered in words.
    if (replyRef.current?.command?.confirm && !answeredRef.current && (YES.test(said) || NO.test(said))) {
      void answer(YES.test(said));
      return;
    }
    // "Intendevi «…»?" answered: "sì" does it, "no" asks for other words.
    const guess = replyRef.current?.command?.guess;
    if (guess && (YES.test(said) || NO.test(said))) {
      if (YES.test(said)) {
        void run(guess, via);
        return;
      }
      setHeard(said);
      const text = t('voice.guessNo', { lng: langRef.current });
      const rep: OtoReply = { kind: 'smalltalk', text, lang: langRef.current };
      setReply(rep);
      setTrail(null);
      afterReply(rep, via);
      return;
    }
    const p = plain(said);
    if (STOP.test(p)) {
      setHeard(said);
      goodbye(p);
      return;
    }
    if (PAUSE.test(p)) {
      setHeard(said);
      pause();
      return;
    }
    if (REPEAT.test(p) && replyRef.current) {
      setHeard(said);
      repeat();
      return;
    }
    const parts = chain(said);
    setHeard(said);
    setPartial('');
    setError(null);
    setAnswered(null);
    setCloseIn(null);
    setPhase('thinking');
    try {
      let rep: OtoReply | null = null;
      for (let i = 0; i < parts.length; i++) {
        const r = await post<{ reply: OtoReply; heard?: string }>('/api/assistant/ask', {
          message: parts[i],
          via,
          // Spoken: Oto answers in the listening language; typed: the words decide, this breaks a tie.
          lang: langRef.current,
          // The page as it is now (a command just before may have changed it).
          page: window.location.pathname,
          alternatives: parts.length === 1 && via === 'voice' && alternatives.length ? alternatives : undefined,
          context: lastCmd ? { cmd: lastCmd } : {},
        });
        rep = r.reply;
        if (r.heard) setHeard(r.heard);
        lastCmd = rep.command ? { intent: rep.command.intent, items: (rep.command.items ?? []).map((x) => x.to ?? `say:${x.send ?? ''}`) } : null;
        if (rep.command) await applyEffects(rep.command);
        if (i < parts.length - 1) {
          // Each step done shows in the caption; a step that needs an answer (a choice, a confirmation, not
          // understood) stops the chain there.
          const did = !!rep.command && !rep.command.confirm && !rep.command.items?.length && (rep.command.effects ?? []).length > 0;
          if (!did) break;
          setTrail(flat(rep.text));
          await wait((rep.command?.effects ?? []).some((e) => e.type === 'session') ? 1300 : 800);
        }
      }
      if (!rep || !openRef.current) return;
      setReply(rep);
      setTrail(isQuick(rep) ? flat(rep.text) : null);
      setTurns(turnsRef.current + 1);
      afterReply(rep, via);
    } catch {
      liveRef.current = false;
      setError(t('voice.offline'));
      setPhase('error');
    }
  };

  const answer = async (yes: boolean) => {
    const c = replyRef.current?.command?.confirm;
    if (!c || answeredRef.current) return;
    clearNext();
    stopMic();
    setAnswered(yes ? 'yes' : 'no');
    setHeard(yes ? t('voice.yes') : t('voice.no'));
    setPhase('thinking');
    try {
      const r = await post<{ reply: OtoReply }>('/api/assistant/confirm', { token: c.token, yes });
      setReply(r.reply);
      setTrail(flat(r.reply.text));
      setHeard(yes ? t('voice.yes') : t('voice.no'));
      setAnswered(null);
      if (r.reply.command) void applyEffects(r.reply.command);
      afterReply(r.reply, viaRef.current);
    } catch {
      setError(t('voice.offline'));
      setPhase('error');
    }
  };

  const errorText = (code: string) => {
    if (code === 'not-allowed') return t('voice.errBlocked');
    if (code === 'service-not-allowed') return /Safari/.test(navigator.userAgent) && !/Chrome|Edg/.test(navigator.userAgent) ? t('voice.errDictation') : t('voice.errBlocked');
    if (code === 'no-speech') return t('voice.errNoSpeech');
    if (code === 'audio-capture') return t('voice.errMissing');
    if (code === 'network') return t('voice.errNetwork');
    return t('voice.errRetry');
  };

  /** Words heard: done at once, or kept for a moment when the sentence stops halfway ("apri le…"). */
  const onHeard = (h: Heard) => {
    silentRef.current = 0;
    lastActivityRef.current = Date.now();
    const carry = carryRef.current;
    if (!carry && dangling(h.text)) {
      carryRef.current = h;
      startListening({ again: true });
      return;
    }
    carryRef.current = null;
    const whole: Heard = carry
      ? { text: `${carry.text} ${h.text}`, alternatives: [...h.alternatives.map((a) => `${carry.text} ${a}`), ...carry.alternatives.map((a) => `${a} ${h.text}`)].slice(0, 4) }
      : h;
    if (!mutedRef.current) chime('got');
    void run(whole.text, 'voice', whole.alternatives);
  };

  /** The microphone ended without words. */
  const onQuiet = (code: string | null) => {
    const carry = carryRef.current;
    if (carry) {
      carryRef.current = null;
      void run(carry.text, 'voice', carry.alternatives);
      return;
    }
    if (code && code !== 'no-speech') {
      // A phone that opens the microphone only after a tap (iPhone): rest, and wait for the tap.
      if ((code === 'not-allowed' || code === 'service-not-allowed') && everReadyRef.current && turnsRef.current > 0) {
        pause(t('voice.tapToContinue'));
        return;
      }
      liveRef.current = false;
      setError(errorText(code));
      setPhase('error');
      return;
    }
    if (liveRef.current) {
      // Quiet: keep listening for a while, then rest (privacy, battery).
      silentRef.current++;
      if (silentRef.current >= 3 || Date.now() - lastActivityRef.current > 30000) pause();
      else startListening({ again: true });
      return;
    }
    if (replyRef.current) setPhase('result');
    else {
      setError(t('voice.errNoSpeech'));
      setPhase('error');
    }
  };

  function startListening(opts: { again?: boolean; cue?: boolean } = {}) {
    if (!voiceOk) {
      setPhase('typing');
      setError(t('voice.noMic'));
      window.setTimeout(() => input.current?.focus(), 60);
      return;
    }
    clearNext();
    stopMic();
    if (!opts.again) {
      primeSpeech();
      primeChime();
    }
    // Never listen while Oto is talking: it would hear itself.
    stopSpeaking();
    const mine = ++round.current;
    const isMine = () => mine === round.current;
    let got = false;
    let failed: string | null = null;
    setError(null);
    setPartial(carryRef.current ? `${carryRef.current.text}…` : '');
    setCloseIn(null);
    setPhase('starting');
    const r = listen(
      {
        onReady: () => {
          if (!isMine()) return;
          everReadyRef.current = true;
          if (phaseRef.current === 'starting') setPhase('listening');
          if (opts.cue && !mutedRef.current) chime('ready');
        },
        onSpeech: () => isMine() && setHearing(true),
        onPartial: (text) => {
          if (!isMine()) return;
          if (phaseRef.current === 'starting') setPhase('listening');
          const carry = carryRef.current;
          setPartial(carry ? `${carry.text} ${text}` : text);
        },
        onFinal: (h) => {
          if (!isMine()) return;
          got = true;
          onHeard(h);
        },
        onError: (code) => {
          if (isMine() && code !== 'aborted') failed = code;
        },
        onEnd: () => {
          if (!isMine()) return;
          rec.current = null;
          setHearing(false);
          if (!got) onQuiet(failed);
        },
      },
      langRef.current,
    );
    if (r) rec.current = r;
    else {
      liveRef.current = false;
      setError(t('voice.errRetry'));
      setPhase('error');
    }
  }

  /** Starts (or restarts) the conversation. */
  const begin = (fresh: boolean) => {
    if (fresh) {
      setReply(null);
      setHeard('');
      setTrail(null);
      setTurns(0);
      setAnswered(null);
    }
    liveRef.current = continuousRef.current;
    silentRef.current = 0;
    lastActivityRef.current = Date.now();
    carryRef.current = null;
    startListening({ cue: true });
  };

  // The microphone in the header: opens the caption already listening (in the same tap, so the browser allows it);
  // pressed again while listening, the conversation rests.
  useEffect(() => {
    const onVoice = () => {
      if (open && ['starting', 'listening', 'speaking', 'thinking'].includes(phaseRef.current)) {
        pause();
        return;
      }
      if (!open) {
        everReadyRef.current = false;
        setOpen(true);
        begin(true);
        return;
      }
      begin(false);
    };
    window.addEventListener('oto:voice', onVoice);
    return () => window.removeEventListener('oto:voice', onVoice);
  });

  const toggleLang = () => {
    const v = lang === 'it' ? 'en' : 'it';
    langRef.current = v;
    setLangState(v);
    write(LANG_KEY, v);
    if (phase === 'listening' || phase === 'starting') window.setTimeout(() => startListening({ again: true }), 50);
  };
  const toggleMute = () => {
    const v = !muted;
    mutedRef.current = v;
    setMutedState(v);
    write(MUTE_KEY, v ? '1' : '0');
    if (v && phaseRef.current === 'speaking') {
      stopSpeaking();
      setPhase('result');
      listenSoon(200, !!replyRef.current?.command?.confirm);
    } else if (v) stopSpeaking();
  };
  const toggleContinuous = () => {
    const v = !continuous;
    continuousRef.current = v;
    setContinuousState(v);
    write(LIVE_KEY, v ? '1' : '0');
    liveRef.current = v && ['starting', 'listening', 'speaking', 'thinking'].includes(phaseRef.current);
  };
  const typeInstead = () => {
    liveRef.current = false;
    carryRef.current = null;
    clearNext();
    stopMic();
    stopSpeaking();
    setPhase('typing');
    setCloseIn(null);
    window.setTimeout(() => input.current?.focus(), 60);
  };
  const submitTyped = () => {
    const v = typed.trim();
    if (!v) return;
    setTyped('');
    void run(v, 'text');
  };
  const onOrb = () => {
    if (phase === 'thinking') return;
    if (phase === 'speaking') {
      // Interrupted: straight to listening.
      stopSpeaking();
      if (!liveRef.current) liveRef.current = continuousRef.current;
      startListening({ again: true });
      return;
    }
    if (phase === 'listening' || phase === 'starting') {
      pause();
      return;
    }
    begin(false);
  };
  const go = (to: string) => {
    navigate(to);
    // In a conversation the bar stays and keeps listening; otherwise it steps aside.
    if (!liveRef.current) window.setTimeout(close, 250);
  };

  const c = reply?.command;
  const quick = isQuick(reply);
  const failed = !!reply && (reply.kind === 'none' || reply.kind === 'out_of_scope');
  const done = !!c && !c.confirm && !failed;
  const showBody = !!reply && !quick;
  const ear = phase === 'listening' || phase === 'starting';
  const label =
    ear
      ? t('voice.listening')
      : phase === 'thinking'
        ? t('voice.thinking')
        : phase === 'error'
          ? t('voice.problem')
          : phase === 'typing'
            ? t('voice.type')
            : phase === 'paused'
              ? t('voice.paused')
              : failed
                ? t('voice.notUnderstood')
                : quick
                  ? t('voice.done')
                  : heard
                    ? t('voice.youSaid')
                    : t('voice.title');
  const caption = ear
    ? partial || (turns > 0 ? t('voice.next') : t('voice.speakNow'))
    : phase === 'thinking'
      ? `«${heard}»`
      : phase === 'error'
        ? error
        : phase === 'paused'
          ? error || t('voice.pausedHint')
          : quick
            ? flat(reply!.text)
            : heard
              ? `«${heard}»`
              : '';
  const hint =
    ear && !partial
      ? turns === 0 && !reply
        ? firstName
          ? t('voice.hintName', { name: firstName })
          : t('voice.hint')
        : liveRef.current && turns <= 3
          ? t('voice.hintLive')
          : null
      : phase === 'speaking' && (reply?.text.length ?? 0) > 90
        ? t('voice.hintInterrupt')
        : null;
  const orbLabel = phase === 'speaking' ? t('voice.interrupt') : ear ? t('voice.stop') : phase === 'paused' ? t('voice.resume') : t('voice.speak');

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="region"
          aria-label={t('voice.title')}
          initial={{ opacity: 0, y: 28, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.97, transition: { duration: 0.22 } }}
          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          className="oto-voice fixed left-1/2 z-[60] w-[min(680px,calc(100vw-20px))] -translate-x-1/2 print:hidden"
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
          onFocusCapture={() => setHover(true)}
          onBlurCapture={() => setHover(false)}
        >
          <motion.div layout transition={{ type: 'spring', stiffness: 380, damping: 36 }} className={cn('oto-voice-glass overflow-hidden rounded-[26px]', ear && liveRef.current && turns > 0 && 'is-live')}>
            <AnimatePresence initial={false}>
              {showBody && reply && (
                <motion.div key="body" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.25 }}>
                  <div className={cn('scroll-thin grid max-h-[min(52vh,460px)] gap-3 overflow-y-auto px-4 pb-1 pt-4 text-[14.5px] leading-relaxed transition-opacity duration-300', phase === 'thinking' && 'opacity-55')}>
                    <Rich text={reply.text} />
                    {!!c?.cards?.length && (
                      <div className={cn('grid gap-2', c.cards.length >= 4 ? 'grid-cols-2 sm:grid-cols-4' : c.cards.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
                        {c.cards.map((k) => (
                          <button key={k.label} type="button" onClick={() => k.to && go(k.to)} disabled={!k.to} className="grid min-h-[62px] content-between gap-1 rounded-2xl border border-line/70 bg-surface/70 px-3 py-2 text-left transition-colors hover:border-accent/50 hover:bg-surface disabled:cursor-default">
                            <span className="text-[11.5px] leading-tight text-muted">{k.label}</span>
                            <span className={cn('text-[18px] font-semibold tabular-nums leading-tight', k.tone ? TONE_TEXT[k.tone] : 'text-fg')}>{k.value}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {!!c?.items?.length && (
                      <ul className="divide-y divide-line/70 overflow-hidden rounded-2xl border border-line/70 bg-surface/70">
                        {c.items.slice(0, 4).map((it, i) => (
                          <li key={`${it.title}-${i}`}>
                            <button type="button" onClick={() => (it.to ? go(it.to) : it.send && void run(it.send, viaRef.current))} className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface">
                              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-[11.5px] font-semibold text-accent-text tabular-nums" aria-hidden>
                                {i + 1}
                              </span>
                              <span className="grid min-w-0 flex-1 leading-tight">
                                <span className="truncate text-[13.5px] font-medium">{it.title}</span>
                                {it.sub && <span className="truncate text-[11.5px] text-muted">{it.sub}</span>}
                              </span>
                              {it.right && <span className={cn('shrink-0 text-[12px] tabular-nums', it.tone ? TONE_TEXT[it.tone] : 'text-muted')}>{it.right}</span>}
                              <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
                            </button>
                          </li>
                        ))}
                        {c.items.length > 4 && c.more && (
                          <li>
                            <button type="button" onClick={() => go(c.more!.to)} className="w-full px-3 py-2 text-left text-[12.5px] font-medium text-accent-text hover:bg-surface">
                              {t('voice.moreItems', { count: c.items.length - 4 })}
                            </button>
                          </li>
                        )}
                      </ul>
                    )}
                    {!!c?.notes?.length && (
                      <ul className="divide-y divide-line/70 overflow-hidden rounded-2xl border border-line/70 bg-surface/70">
                        {c.notes.slice(0, 4).map((n) => (
                          <li key={n.id}>
                            <button type="button" onClick={() => n.link && go(n.link)} disabled={!n.link} className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-surface disabled:cursor-default">
                              <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" aria-hidden />
                              <span className="text-[13px] font-medium leading-snug">{notifMessage('notif', n.kind ?? undefined, (n.params ?? {}) as Parameters<typeof notifMessage>[2], n.title)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {c?.confirm && (
                      <div className="grid gap-2 rounded-2xl border border-accent/40 bg-accent-soft/50 p-3">
                        <span className="text-[13.5px] font-semibold">{c.confirm.title}</span>
                        {c.confirm.detail && <span className="text-[12px] text-muted">{c.confirm.detail}</span>}
                        <div className="flex gap-2">
                          <button type="button" onClick={() => void answer(true)} disabled={!!answered} className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-[13.5px] font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-60">
                            <Check className="size-4" aria-hidden />
                            {c.confirm.confirmLabel}
                          </button>
                          <button type="button" onClick={() => void answer(false)} disabled={!!answered} className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full border border-line bg-surface px-4 text-[13.5px] font-medium hover:bg-surface-2 disabled:opacity-60">
                            {c.confirm.cancelLabel}
                          </button>
                        </div>
                        {voiceOk && <span className="text-[11.5px] text-muted">{t('voice.sayYesNo')}</span>}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pb-2">
                      {c?.more && (
                        <button type="button" onClick={() => go(c.more!.to)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[13px] font-medium text-accent-fg shadow-sm hover:bg-accent-hover">
                          {c.more.label}
                          <ArrowRight className="size-3.5" aria-hidden />
                        </button>
                      )}
                      {!c &&
                        reply.actions?.map((a) => (
                          <button key={a.to} type="button" onClick={() => go(a.to)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[13px] font-medium text-accent-fg shadow-sm hover:bg-accent-hover">
                            {a.label}
                            <ArrowRight className="size-3.5" aria-hidden />
                          </button>
                        ))}
                      {(c?.suggest ?? reply.suggest ?? []).map((x) => (
                        <button key={x} type="button" onClick={() => void run(x, viaRef.current)} className="min-h-9 rounded-full border border-accent/40 bg-surface/70 px-3 text-[13px] font-medium text-accent-text hover:bg-accent-soft">
                          {x}
                        </button>
                      ))}
                      {!c && ['answer', 'more', 'clarify', 'suggest', 'related'].includes(reply.kind) && (
                        <button
                          type="button"
                          onClick={() => {
                            window.dispatchEvent(new CustomEvent('oto:ask', { detail: heard }));
                            close();
                          }}
                          className="min-h-9 rounded-full border border-line bg-surface/70 px-3 text-[13px] font-medium text-muted hover:bg-surface hover:text-fg"
                        >
                          {t('voice.continueInChat')}
                        </button>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className={cn('flex items-center gap-2.5 px-2.5 py-2.5 sm:gap-3 sm:px-3', showBody && 'border-t border-line/60')}>
              <button
                type="button"
                onClick={onOrb}
                className={cn(
                  'oto-orb relative grid size-12 shrink-0 place-items-center rounded-full text-white outline-none focus-visible:ring-4 focus-visible:ring-accent/40',
                  (phase === 'error' || phase === 'paused') && 'oto-orb-muted',
                  phase === 'starting' && 'oto-orb-starting',
                )}
                aria-label={orbLabel}
                title={orbLabel}
              >
                {phase === 'listening' && (
                  <>
                    <span className="oto-orb-ring" aria-hidden />
                    <span className="oto-orb-ring oto-orb-ring-2" aria-hidden />
                  </>
                )}
                {ear ? (
                  <span className={cn('oto-eq', hearing && 'is-hearing')} aria-hidden>
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                ) : phase === 'speaking' ? (
                  <span className="oto-eq is-speaking" aria-hidden>
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                ) : phase === 'thinking' ? (
                  <span className="oto-spin" aria-hidden />
                ) : phase === 'result' && (done || quick) ? (
                  <Check className="size-6" aria-hidden />
                ) : phase === 'error' ? (
                  voiceOk ? <MicOff className="size-5" aria-hidden /> : <AlertCircle className="size-5" aria-hidden />
                ) : (
                  <Mic className="size-5" aria-hidden />
                )}
              </button>

              {phase === 'typing' ? (
                <div className="grid min-w-0 flex-1 gap-1">
                  {error && <p className="text-[12px] leading-snug text-muted">{error}</p>}
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={input}
                      value={typed}
                      onChange={(e) => setTyped(e.target.value)}
                      onKeyDown={(e: ReactKeyboardEvent<HTMLInputElement>) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          submitTyped();
                        }
                      }}
                      placeholder={t('voice.typePlaceholder')}
                      aria-label={t('voice.type')}
                      enterKeyHint="send"
                      className="h-11 min-w-0 flex-1 rounded-full border border-line bg-surface/80 px-4 text-base outline-none focus:border-accent sm:text-[14.5px]"
                    />
                    <button type="button" onClick={submitTyped} disabled={!typed.trim()} className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-accent-fg disabled:opacity-40" aria-label={t('voice.send')}>
                      <Send className="size-[18px]" aria-hidden />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid min-w-0 flex-1 leading-tight" aria-live="polite" aria-atomic="true">
                  <span className="flex min-w-0 items-baseline gap-1.5">
                    <span className={cn('shrink-0 text-[11px] font-semibold uppercase tracking-[0.08em]', failed && !ear && phase !== 'thinking' ? 'text-warning' : phase === 'error' ? 'text-warning' : phase === 'paused' ? 'text-muted' : (done || quick) && !ear && phase !== 'thinking' ? 'text-success' : 'text-accent-text')}>{label}</span>
                    {ear && trail && (
                      <span className="flex min-w-0 items-center gap-1 truncate text-[11.5px] text-muted">
                        <Check className="size-3 shrink-0 text-success" aria-hidden />
                        <span className="truncate">{trail}</span>
                      </span>
                    )}
                  </span>
                  <span className={cn('text-[16px] font-medium sm:text-[17px]', ear && !partial ? 'text-muted' : 'text-fg', phase === 'error' || phase === 'paused' ? 'line-clamp-3 text-[14px] font-normal leading-snug' : 'line-clamp-2 leading-snug')}>{caption}</span>
                </div>
              )}

              <div className="flex shrink-0 items-center">
                {voiceOk && (
                  <button type="button" onClick={toggleLang} className="grid h-9 min-w-9 place-items-center rounded-full px-1.5 text-[12px] font-bold tracking-wide text-muted hover:bg-surface hover:text-fg" aria-label={t('voice.lang', { lang: lang === 'it' ? 'italiano' : 'English' })} title={t('voice.lang', { lang: lang === 'it' ? 'italiano' : 'English' })}>
                    {lang.toUpperCase()}
                  </button>
                )}
                {voiceOk && (
                  <button type="button" onClick={toggleContinuous} aria-pressed={continuous} className={cn('grid size-9 place-items-center rounded-full hover:bg-surface max-sm:hidden', continuous ? 'text-accent-text' : 'text-muted hover:text-fg')} aria-label={continuous ? t('voice.continuousOn') : t('voice.continuousOff')} title={continuous ? t('voice.continuousOn') : t('voice.continuousOff')}>
                    <Repeat className="size-[18px]" aria-hidden />
                  </button>
                )}
                {phase !== 'typing' && (
                  <button type="button" onClick={typeInstead} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface hover:text-fg max-[380px]:hidden" aria-label={t('voice.type')} title={t('voice.type')}>
                    <Keyboard className="size-[18px]" aria-hidden />
                  </button>
                )}
                {canSpeak() && (
                  <button type="button" onClick={toggleMute} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface hover:text-fg max-sm:hidden" aria-label={muted ? t('voice.unmute') : t('voice.mute')} title={muted ? t('voice.unmute') : t('voice.mute')}>
                    {muted ? <VolumeX className="size-[18px]" aria-hidden /> : <Volume2 className="size-[18px]" aria-hidden />}
                  </button>
                )}
                <button type="button" onClick={close} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface hover:text-fg" aria-label={t('voice.close')} title={t('voice.close')}>
                  <X className="size-5" aria-hidden />
                </button>
              </div>
            </div>
            {closeIn !== null && !hover && (
              <motion.div key={`${heard}-${closeIn}-${phase}`} className="h-[3px] origin-left bg-accent/50" initial={{ scaleX: 1 }} animate={{ scaleX: 0 }} transition={{ duration: closeIn / 1000, ease: 'linear' }} aria-hidden />
            )}
          </motion.div>
          {hint && <p className="mt-2 text-center text-[12px] text-muted [text-shadow:0_1px_8px_var(--bg)]">{hint}</p>}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
