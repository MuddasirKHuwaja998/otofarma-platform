import { useQueryClient } from '@tanstack/react-query';
import { greetName } from '@oto/shared';
import { AnimatePresence, m as motion } from 'motion/react';
import { AlertCircle, ArrowRight, Check, ChevronRight, Keyboard, Mic, MicOff, Send, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { post } from '@/lib/api';
import { message as notifMessage } from '@/lib/messages';
import { useSession } from '@/lib/session';
import { useTheme, type Appearance } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Rich } from './Assistant';
import { canListen, canSpeak, listen, primeSpeech, speak, stopSpeaking, type Listening } from './speech';
import { NO, TONE_TEXT, YES, type CommandReply, type OtoReply } from './types';

/**
 * Voice commands for the Owner (December 2026): a see-through caption that rises at the bottom of the screen, shows
 * the words as they are spoken, then does the job (opens the page, enters the shop, shows the numbers) and fades away.
 * Separate from Oto's chat, which stays for questions. Opened by the microphone in the header; typing works too.
 */

type Phase = 'listening' | 'thinking' | 'result' | 'error' | 'typing';
const MUTE_KEY = 'oto-assistant-muted';
const LANG_KEY = 'oto-mic-lang';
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
  const location = useLocation();
  const qc = useQueryClient();
  const { update: updateAppearance } = useTheme();
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('listening');
  const [partial, setPartial] = useState('');
  const [heard, setHeard] = useState('');
  const [reply, setReplyState] = useState<OtoReply | null>(null);
  // The latest reply and answer, for the microphone's callbacks (they outlive the render that started them).
  const replyRef = useRef<OtoReply | null>(null);
  const setReply = (r: OtoReply | null) => {
    replyRef.current = r;
    setReplyState(r);
  };
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [lang, setLang] = useState<'it' | 'en'>(() => (read(LANG_KEY) === 'en' ? 'en' : 'it'));
  const [muted, setMuted] = useState(() => read(MUTE_KEY) === '1');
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
  const voiceOk = canListen();

  const stopMic = () => {
    round.current++;
    rec.current?.abort();
    rec.current = null;
  };

  const close = useCallback(() => {
    stopMic();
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

  // Closes by itself after a result, unless the pointer is on it.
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

  // Leaving the app (phone locked, another tab) releases the microphone.
  useEffect(() => {
    const off = () => document.visibilityState === 'hidden' && stopMic();
    document.addEventListener('visibilitychange', off);
    return () => document.removeEventListener('visibilitychange', off);
  }, []);

  const say = (text: string, l: 'it' | 'en', then?: () => void) => {
    if (muted || !canSpeak()) {
      if (then) window.setTimeout(then, 300);
      return;
    }
    speak(text, { lang: l, onEnd: then });
  };

  const applyEffects = async (c: CommandReply) => {
    const switching = (c.effects ?? []).some((e) => e.type === 'session');
    for (const e of c.effects ?? []) {
      if (e.type === 'session') {
        qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
        await qc.invalidateQueries({ queryKey: ['session'] });
      } else if (e.type === 'appearance') updateAppearance(e.patch as Partial<Appearance>);
      else if (e.type === 'back') window.setTimeout(() => navigate(-1), 300);
      else if (e.type === 'close') window.setTimeout(close, 600);
      else if (e.type === 'navigate') window.setTimeout(() => navigate(e.to), switching ? 0 : 350);
    }
  };

  /** How long the caption stays: a page change only needs a moment, numbers longer, a question waits. */
  const holdFor = (r: OtoReply) => {
    const c = r.command;
    if (c?.confirm) return null;
    if (c && !c.cards?.length && !c.items?.length && !c.notes?.length && (c.effects ?? []).length) return 2800;
    if (r.kind === 'none' || r.kind === 'out_of_scope') return 12000;
    return 16000;
  };

  const run = async (text: string, via: 'voice' | 'text') => {
    const said = text.trim();
    if (!said) return;
    viaRef.current = via;
    stopSpeaking();
    // A confirmation answered in words.
    if (replyRef.current?.command?.confirm && !answeredRef.current && (YES.test(said) || NO.test(said))) {
      void answer(YES.test(said));
      return;
    }
    setHeard(said);
    setPartial('');
    setError(null);
    setAnswered(null);
    setCloseIn(null);
    setPhase('thinking');
    try {
      const r = await post<{ reply: OtoReply }>('/api/assistant/ask', { message: said, via, page: location.pathname, context: lastCmd ? { cmd: lastCmd } : {} });
      const rep = r.reply;
      setReply(rep);
      setPhase('result');
      lastCmd = rep.command ? { intent: rep.command.intent, items: (rep.command.items ?? []).map((i) => i.to ?? `say:${i.send ?? ''}`) } : null;
      if (rep.command) void applyEffects(rep.command);
      setCloseIn(holdFor(rep));
      const l = rep.command?.lang ?? (rep.kind === 'answer' ? 'it' : lang);
      if (via === 'voice') say(rep.text, l, rep.command?.confirm ? () => startListening() : undefined);
    } catch {
      setReply(null);
      setError(t('voice.offline'));
      setPhase('error');
    }
  };

  const answer = async (yes: boolean) => {
    const c = replyRef.current?.command?.confirm;
    if (!c || answeredRef.current) return;
    stopMic();
    setAnswered(yes ? 'yes' : 'no');
    setPhase('thinking');
    try {
      const r = await post<{ reply: OtoReply }>('/api/assistant/confirm', { token: c.token, yes });
      setReply(r.reply);
      setHeard(yes ? t('voice.yes') : t('voice.no'));
      setPhase('result');
      setAnswered(null);
      if (r.reply.command) void applyEffects(r.reply.command);
      setCloseIn(2800);
      if (viaRef.current === 'voice') say(r.reply.text, r.reply.command?.lang ?? lang);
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

  function startListening() {
    if (!voiceOk) {
      setPhase('typing');
      setError(t('voice.noMic'));
      window.setTimeout(() => input.current?.focus(), 60);
      return;
    }
    stopMic();
    primeSpeech();
    stopSpeaking();
    const mine = ++round.current;
    const isMine = () => mine === round.current;
    setError(null);
    setPartial('');
    setCloseIn(null);
    setPhase('listening');
    const r = listen(
      {
        onPartial: (text) => isMine() && setPartial(text),
        onFinal: (text) => {
          if (!isMine()) return;
          void run(text, 'voice');
        },
        onError: (code) => {
          if (!isMine() || code === 'aborted') return;
          setError(errorText(code));
          setPhase('error');
        },
        onEnd: () => {
          if (!isMine()) return;
          rec.current = null;
          // Stopped without words: back to where it was.
          const had = !!replyRef.current;
          setPhase((p) => (p === 'listening' ? (had ? 'result' : 'error') : p));
          setError((e) => e ?? (had ? null : t('voice.errNoSpeech')));
        },
      },
      lang,
    );
    if (r) rec.current = r;
    else {
      setError(t('voice.errRetry'));
      setPhase('error');
    }
  }

  // The microphone in the header: opens the caption already listening (in the same tap, so the browser allows it).
  useEffect(() => {
    const onVoice = () => {
      if (open && phase === 'listening') {
        stopMic();
        setPhase(reply ? 'result' : 'typing');
        return;
      }
      setOpen(true);
      setReply(null);
      setHeard('');
      setAnswered(null);
      startListening();
    };
    window.addEventListener('oto:voice', onVoice);
    return () => window.removeEventListener('oto:voice', onVoice);
  });

  const toggleLang = () => {
    const v = lang === 'it' ? 'en' : 'it';
    setLang(v);
    write(LANG_KEY, v);
    if (phase === 'listening') window.setTimeout(startListening, 50);
  };
  const toggleMute = () => {
    const v = !muted;
    setMuted(v);
    write(MUTE_KEY, v ? '1' : '0');
    if (v) stopSpeaking();
  };
  const typeInstead = () => {
    stopMic();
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
  const go = (to: string) => {
    navigate(to);
    window.setTimeout(close, 250);
  };

  const c = reply?.command;
  const done = phase === 'result' && !!c && !c.confirm;
  const failed = phase === 'result' && !!reply && (reply.kind === 'none' || reply.kind === 'out_of_scope');
  // A page change says it in the caption itself; numbers, lists and questions open the panel above it.
  const quick = phase === 'result' && !!c && !c.cards?.length && !c.items?.length && !c.notes?.length && !c.confirm && !c.suggest?.length && !c.more && (c.effects ?? []).length > 0;
  const showBody = phase === 'result' && !!reply && !quick;
  const label =
    phase === 'listening'
      ? t('voice.listening')
      : phase === 'thinking'
        ? t('voice.thinking')
        : phase === 'error'
          ? t('voice.problem')
          : phase === 'typing'
            ? t('voice.type')
            : failed
              ? t('voice.notUnderstood')
              : quick
                ? t('voice.done')
                : heard
                  ? t('voice.youSaid')
                  : t('voice.title');
  const caption =
    phase === 'listening'
      ? partial || t('voice.speakNow')
      : phase === 'thinking'
        ? `«${heard}»`
        : phase === 'error'
          ? error
          : quick
            ? reply!.text.replace(/\*\*/g, '')
            : heard
              ? `«${heard}»`
              : '';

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
          <motion.div layout transition={{ type: 'spring', stiffness: 380, damping: 36 }} className="oto-voice-glass overflow-hidden rounded-[26px]">
            <AnimatePresence initial={false}>
              {showBody && reply && (
                <motion.div key="body" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.25 }}>
                  <div className="scroll-thin grid max-h-[min(52vh,460px)] gap-3 overflow-y-auto px-4 pb-1 pt-4 text-[14.5px] leading-relaxed">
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
                          <button type="button" onClick={() => void answer(true)} className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-[13.5px] font-medium text-accent-fg hover:bg-accent-hover">
                            <Check className="size-4" aria-hidden />
                            {c.confirm.confirmLabel}
                          </button>
                          <button type="button" onClick={() => void answer(false)} className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full border border-line bg-surface px-4 text-[13.5px] font-medium hover:bg-surface-2">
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
                onClick={() => (phase === 'listening' ? (stopMic(), setPhase(reply ? 'result' : 'typing')) : startListening())}
                className={cn('oto-orb relative grid size-12 shrink-0 place-items-center rounded-full text-white outline-none focus-visible:ring-4 focus-visible:ring-accent/40', phase === 'error' && 'oto-orb-muted')}
                aria-label={phase === 'listening' ? t('voice.stop') : t('voice.speak')}
                title={phase === 'listening' ? t('voice.stop') : t('voice.speak')}
              >
                {phase === 'listening' && (
                  <>
                    <span className="oto-orb-ring" aria-hidden />
                    <span className="oto-orb-ring oto-orb-ring-2" aria-hidden />
                  </>
                )}
                {phase === 'listening' ? (
                  <span className="oto-eq" aria-hidden>
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                ) : phase === 'thinking' ? (
                  <span className="oto-spin" aria-hidden />
                ) : done || quick ? (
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
                  <span className={cn('text-[11px] font-semibold uppercase tracking-[0.08em]', failed || phase === 'error' ? 'text-warning' : done || quick ? 'text-success' : 'text-accent-text')}>{label}</span>
                  <span className={cn('text-[16px] font-medium sm:text-[17px]', phase === 'listening' && !partial ? 'text-muted' : 'text-fg', phase === 'error' ? 'line-clamp-3 text-[14px] font-normal leading-snug' : 'line-clamp-2 leading-snug')}>{caption}</span>
                </div>
              )}

              <div className="flex shrink-0 items-center">
                {voiceOk && (
                  <button type="button" onClick={toggleLang} className="grid h-9 min-w-9 place-items-center rounded-full px-1.5 text-[12px] font-bold tracking-wide text-muted hover:bg-surface hover:text-fg" aria-label={t('voice.lang', { lang: lang === 'it' ? 'italiano' : 'English' })} title={t('voice.lang', { lang: lang === 'it' ? 'italiano' : 'English' })}>
                    {lang.toUpperCase()}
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
              <motion.div key={`${heard}-${closeIn}`} className="h-[3px] origin-left bg-accent/50" initial={{ scaleX: 1 }} animate={{ scaleX: 0 }} transition={{ duration: closeIn / 1000, ease: 'linear' }} aria-hidden />
            )}
          </motion.div>
          {phase === 'listening' && !reply && !partial && (
            <p className="mt-2 text-center text-[12px] text-muted [text-shadow:0_1px_8px_var(--bg)]">{firstName ? t('voice.hintName', { name: firstName }) : t('voice.hint')}</p>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
