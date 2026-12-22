import { AnimatePresence, m as motion } from 'motion/react';
import { greetName } from '@oto/shared';
import { ArrowRight, Mic, RotateCcw, Send, ThumbsDown, ThumbsUp, Volume2, VolumeX, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { get, post } from '@/lib/api';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { canListen, canSpeak, isSpeaking, listen, primeSpeech, speak, stopSpeaking, type Listening } from './speech';

/**
 * Oto, the platform assistant (December 2026): the animated robot at the bottom right opens a small chat. Typing gets
 * a written answer; the microphone listens and answers in writing and out loud. Answers come from the knowledge base
 * on the server, never made up, with a button to the right page.
 */

interface Choice {
  id: string;
  title: string;
}
interface Reply {
  kind: 'answer' | 'clarify' | 'suggest' | 'none' | 'out_of_scope' | 'smalltalk' | 'more' | 'related';
  text: string;
  entryId?: string;
  options?: Choice[];
  actions?: { label: string; to: string }[];
  related?: Choice[];
  feedback: boolean;
  corrected?: [string, string][];
}
interface Msg {
  key: number;
  from: 'me' | 'bot';
  text: string;
  reply?: Reply;
  messageId?: string;
  rated?: boolean | null;
}

const MUTE_KEY = 'oto-assistant-muted';
const TIP_KEY = 'oto-assistant-tip';
const store = {
  get: (k: string) => {
    try {
      return sessionStorage.getItem(k) ?? localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string, session = false) => {
    try {
      (session ? sessionStorage : localStorage).setItem(k, v);
    } catch {
      /* storage off: fine */
    }
  },
};

let seq = 0;
const nextKey = () => ++seq;

/** **bold**, "- " bullets and "1. " steps, everything else as plain text. */
function Rich({ text }: { text: string }) {
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>));
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const L = list.ordered ? 'ol' : 'ul';
    blocks.push(
      <L key={`l${blocks.length}`} className={cn('my-1 grid gap-1 pl-5', list.ordered ? 'list-decimal' : 'list-disc')}>
        {list.items.map((it, i) => (
          <li key={i}>{inline(it)}</li>
        ))}
      </L>,
    );
    list = null;
  };
  for (const line of text.split('\n')) {
    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    const ul = line.match(/^\s*[-•]\s+(.*)$/);
    if (ol || ul) {
      const ordered = !!ol;
      if (!list || list.ordered !== ordered) {
        flush();
        list = { ordered, items: [] };
      }
      list.items.push((ol ?? ul)![1]!);
    } else {
      flush();
      if (line.trim()) blocks.push(<p key={`p${blocks.length}`}>{inline(line)}</p>);
    }
  }
  flush();
  return <div className="grid gap-1.5">{blocks}</div>;
}

function BotFace({ size = 36 }: { size?: number }) {
  return <img src="/assistant/oto-bot.png" alt="" width={size} height={size} className="shrink-0 select-none object-contain" style={{ width: size, height: size }} draggable={false} />;
}

export function Assistant() {
  const { t } = useTranslation();
  const { data: s } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const micRound = useRef(0);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(() => store.get(MUTE_KEY) === '1');
  const [tip, setTip] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const ctx = useRef<{ last?: string | null; options?: string[] }>({});
  const rec = useRef<Listening | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const greeted = useRef(false);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const firstName = greetName(s?.user?.name);
  const voiceOk = canListen();

  // A small "Ciao Miko! Serve aiuto?" once per session, a few seconds after arriving.
  useEffect(() => {
    if (store.get(TIP_KEY)) return;
    const id = window.setTimeout(() => setTip(true), 2500);
    const off = window.setTimeout(() => setTip(false), 11000);
    return () => {
      window.clearTimeout(id);
      window.clearTimeout(off);
    };
  }, []);

  const scrollDown = useCallback(() => {
    requestAnimationFrame(() => list.current?.scrollTo({ top: list.current.scrollHeight, behavior: reduced ? 'auto' : 'smooth' }));
  }, [reduced]);
  useEffect(scrollDown, [msgs, busy, scrollDown]);

  const remember = (r: Reply) => {
    ctx.current = { last: r.entryId ?? ctx.current.last ?? null, options: r.options?.map((o) => o.id) ?? [] };
  };

  const openChat = async () => {
    setOpen(true);
    setTip(false);
    store.set(TIP_KEY, '1', true);
    window.setTimeout(() => field.current?.focus(), 150);
    if (greeted.current) return;
    greeted.current = true;
    setBusy(true);
    try {
      const h = await get<{ reply: Reply }>(`/api/assistant/hello?page=${encodeURIComponent(location.pathname)}`);
      setMsgs([{ key: nextKey(), from: 'bot', text: h.reply.text, reply: h.reply }]);
      remember(h.reply);
    } catch {
      setMsgs([{ key: nextKey(), from: 'bot', text: t('assistant.offline') }]);
      greeted.current = false;
    } finally {
      setBusy(false);
    }
  };

  // While the page scrolls (phones), the robot steps aside; it comes back a moment after scrolling stops.
  useEffect(() => {
    const main = document.getElementById('main');
    if (!main) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      document.documentElement.dataset.scrolling = '1';
      clearTimeout(timer);
      timer = setTimeout(() => delete document.documentElement.dataset.scrolling, 900);
    };
    main.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      main.removeEventListener('scroll', onScroll);
      clearTimeout(timer);
      delete document.documentElement.dataset.scrolling;
    };
  }, [location.pathname]);

  // Leaving the page or the app (phone locked, another tab) releases the microphone and the voice.
  useEffect(() => {
    const off = () => {
      if (document.visibilityState !== 'hidden') return;
      rec.current?.abort();
      stopSpeaking();
      setSpeaking(false);
    };
    document.addEventListener('visibilitychange', off);
    return () => document.removeEventListener('visibilitychange', off);
  }, []);

  const close = () => {
    setOpen(false);
    rec.current?.abort();
    stopSpeaking();
    setSpeaking(false);
  };

  const ask = async (body: { message?: string; pick?: string }, shown: string, via: 'text' | 'voice') => {
    if (busyRef.current) return;
    busyRef.current = true;
    stopSpeaking();
    setSpeaking(false);
    setMsgs((m) => [...m, { key: nextKey(), from: 'me', text: shown }]);
    setBusy(true);
    const started = Date.now();
    try {
      const r = await post<{ reply: Reply; messageId: string }>('/api/assistant/ask', { ...body, via, page: location.pathname, context: ctx.current });
      // A short, natural pause, as if reading the question.
      const wait = Math.max(0, Math.min(900, 250 + r.reply.text.length * 2) - (Date.now() - started));
      if (wait && !reduced) await new Promise((res) => setTimeout(res, wait));
      setMsgs((m) => [...m, { key: nextKey(), from: 'bot', text: r.reply.text, reply: r.reply, messageId: r.messageId, rated: null }]);
      remember(r.reply);
      if (via === 'voice' && !muted && canSpeak()) speak(r.reply.text, { onStart: () => setSpeaking(true), onEnd: () => setSpeaking(false) });
    } catch {
      setMsgs((m) => [...m, { key: nextKey(), from: 'bot', text: t('assistant.offline') }]);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const send = () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    void ask({ message: text }, text, 'text');
  };

  const choose = (c: Choice, via: 'text' | 'voice' = 'text') => void ask({ pick: c.id }, c.title, via);

  const toggleMic = () => {
    setMicError(null);
    if (listening) {
      rec.current?.stop();
      return;
    }
    // The tap unlocks the voice on iPhone for the answer that follows.
    primeSpeech();
    const wasSpeaking = isSpeaking();
    stopSpeaking();
    setSpeaking(false);
    setListening(true);
    // A phone needs a moment to hand the audio back from the voice to the microphone.
    if (wasSpeaking) setTimeout(startListening, 250);
    else startListening();
  };

  const startListening = () => {
    // Each press is its own round: a late signal from an earlier one never touches the current one.
    const round = ++micRound.current;
    const mine = () => round === micRound.current;
    const r = listen({
      onPartial: (text) => mine() && setInput(text),
      onFinal: (text) => {
        if (!mine()) return;
        setInput('');
        void ask({ message: text }, text, 'voice');
      },
      onError: (code) => {
        if (!mine() || code === 'aborted') return;
        if (code === 'no-speech') {
          setMicError(t('assistant.micNoSpeech'));
          return;
        }
        setMicError(
          code === 'not-allowed' || code === 'service-not-allowed'
            ? t('assistant.micBlocked')
            : code === 'no-speech'
              ? t('assistant.micNoSpeech')
              : code === 'audio-capture'
                ? t('assistant.micMissing')
                : code === 'network'
                  ? t('assistant.micNetwork')
                  : t('assistant.micRetry'),
        );
      },
      onEnd: () => {
        if (!mine()) return;
        setListening(false);
        rec.current = null;
      },
    });
    if (r) rec.current = r;
    else if (mine()) {
      setListening(false);
      setMicError(t(canListen() ? 'assistant.micRetry' : 'assistant.micError'));
    }
  };

  const rate = async (msg: Msg, helpful: boolean) => {
    if (!msg.messageId) return;
    setMsgs((m) => m.map((x) => (x.key === msg.key ? { ...x, rated: helpful } : x)));
    try {
      await post('/api/assistant/feedback', { messageId: msg.messageId, helpful });
    } catch {
      /* not essential */
    }
    if (!helpful) setMsgs((m) => [...m, { key: nextKey(), from: 'bot', text: t('assistant.sorryUnhelpful') }]);
  };

  const restart = () => {
    stopSpeaking();
    ctx.current = {};
    greeted.current = false;
    setMsgs([]);
    void openChat();
  };

  const go = (to: string) => {
    navigate(to);
    if (window.innerWidth < 640) close();
  };

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open]);

  // Not on the full-screen hearing test: the patient must not be distracted.
  if (/^\/centre\/audiotest\/[^/]+\/test/.test(location.pathname)) return null;

  return (
    <div className="print:hidden">
      <AnimatePresence>
        {!open && tip && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6 }}
            onClick={() => void openChat()}
            className="oto-tip fixed right-4 z-40 max-w-[230px] print:hidden sm:right-5 rounded-2xl rounded-br-md border border-line bg-surface px-3.5 py-2.5 text-left text-[13.5px] shadow-lg"
          >
            {firstName ? t('assistant.tipName', { name: firstName }) : t('assistant.tip')}
          </motion.button>
        )}
      </AnimatePresence>

      {!open && (
        <button
          type="button"
          onClick={() => void openChat()}
          aria-label={t('assistant.open')}
          title={t('assistant.open')}
          className="oto-fab group fixed right-2 z-40 grid place-items-center rounded-full outline-none transition-transform hover:scale-105 focus-visible:ring-4 focus-visible:ring-accent/40 print:hidden sm:right-4"
        >
          <img src={reduced ? '/assistant/oto-bot.png' : '/assistant/oto-bot.webp'} alt="" width={108} height={108} loading="lazy" decoding="async" draggable={false} className="select-none object-contain drop-shadow-[0_6px_14px_rgba(16,33,63,0.22)]" />
        </button>
      )}

      <AnimatePresence>
        {open && (
          <motion.section
            role="dialog"
            aria-label={t('assistant.title')}
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-x-2 bottom-2 z-40 flex h-[min(640px,calc(100dvh-16px))] print:hidden flex-col overflow-hidden rounded-[20px] border border-line bg-surface shadow-2xl sm:inset-x-auto sm:bottom-4 sm:right-4 sm:h-[min(620px,calc(100dvh-32px))] sm:w-[390px]"
          >
            <header className="flex items-center gap-2.5 border-b border-line bg-[linear-gradient(135deg,color-mix(in_srgb,var(--accent)_12%,var(--surface)),var(--surface)_80%)] px-3.5 py-2.5">
              <div className="relative">
                <img src={reduced || !speaking ? '/assistant/oto-bot.png' : '/assistant/oto-bot.webp'} alt="" width={44} height={44} className="size-11 object-contain" />
                <span className={cn('absolute bottom-0.5 right-0.5 size-2.5 rounded-full ring-2 ring-surface', listening ? 'animate-pulse bg-danger' : 'bg-success')} aria-hidden />
              </div>
              <div className="grid min-w-0 flex-1 leading-tight">
                <span className="text-[15px] font-semibold">Oto</span>
                <span className="truncate text-[12px] text-muted">{listening ? t('assistant.listening') : speaking ? t('assistant.speaking') : t('assistant.subtitle')}</span>
              </div>
              {canSpeak() && (
                <button
                  type="button"
                  onClick={() => {
                    const v = !muted;
                    setMuted(v);
                    store.set(MUTE_KEY, v ? '1' : '0');
                    if (v) {
                      stopSpeaking();
                      setSpeaking(false);
                    }
                  }}
                  className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
                  aria-label={muted ? t('assistant.unmute') : t('assistant.mute')}
                  title={muted ? t('assistant.unmute') : t('assistant.mute')}
                >
                  {muted ? <VolumeX className="size-[18px]" /> : <Volume2 className="size-[18px]" />}
                </button>
              )}
              <button type="button" onClick={restart} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg" aria-label={t('assistant.restart')} title={t('assistant.restart')}>
                <RotateCcw className="size-[17px]" />
              </button>
              <button type="button" onClick={close} className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg" aria-label={t('common.close')}>
                <X className="size-5" />
              </button>
            </header>

            <div ref={list} className="scroll-thin flex-1 space-y-3 overflow-y-auto px-3.5 py-4" aria-live="polite">
              {msgs.map((m) =>
                m.from === 'me' ? (
                  <div key={m.key} className="flex justify-end" data-from="me">
                    <p className="max-w-[82%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-[14px] text-accent-fg">{m.text}</p>
                  </div>
                ) : (
                  <div key={m.key} className="flex items-end gap-2">
                    <BotFace size={30} />
                    <div className="grid min-w-0 max-w-[88%] gap-2">
                      <div className="rounded-2xl rounded-bl-md bg-surface-2 px-3.5 py-2.5 text-[14px] leading-relaxed">
                        <Rich text={m.text} />
                        {m.reply?.corrected?.length ? (
                          <p className="mt-1.5 text-[11.5px] text-subtle">{t('assistant.readAs', { words: m.reply.corrected.map(([a, b]) => `“${a}” → “${b}”`).join(', ') })}</p>
                        ) : null}
                      </div>
                      {!!m.reply?.actions?.length && (
                        <div className="flex flex-wrap gap-1.5">
                          {m.reply.actions.map((a) => (
                            <button key={a.to} type="button" onClick={() => go(a.to)} className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-[13px] font-medium text-accent-fg shadow-sm hover:bg-accent-hover">
                              {a.label}
                              <ArrowRight className="size-3.5" />
                            </button>
                          ))}
                        </div>
                      )}
                      {!!m.reply?.options?.length && (
                        <div className="flex flex-wrap gap-1.5">
                          {m.reply.options.map((o) => (
                            <button key={o.id} type="button" onClick={() => choose(o)} disabled={busy} className="rounded-full border border-accent/40 bg-surface px-3 py-1.5 text-left text-[13px] font-medium text-accent-text hover:bg-accent-soft disabled:opacity-60">
                              {o.title}
                            </button>
                          ))}
                        </div>
                      )}
                      {!!m.reply?.related?.length && (
                        <div className="grid gap-1">
                          <span className="text-[11.5px] text-subtle">{t('assistant.related')}</span>
                          <div className="flex flex-wrap gap-1.5">
                            {m.reply.related.map((o) => (
                              <button key={o.id} type="button" onClick={() => choose(o)} disabled={busy} className="rounded-full border border-line bg-surface px-3 py-1 text-left text-[12.5px] text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-60">
                                {o.title}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {m.reply?.feedback && m.messageId && (
                        <div className="flex items-center gap-1 text-subtle">
                          {m.rated === null || m.rated === undefined ? (
                            <>
                              <span className="mr-1 text-[11.5px]">{t('assistant.helpful')}</span>
                              <button type="button" onClick={() => void rate(m, true)} className="grid size-7 place-items-center rounded-full hover:bg-surface-2 hover:text-success" aria-label={t('assistant.yes')}>
                                <ThumbsUp className="size-3.5" />
                              </button>
                              <button type="button" onClick={() => void rate(m, false)} className="grid size-7 place-items-center rounded-full hover:bg-surface-2 hover:text-danger" aria-label={t('assistant.no')}>
                                <ThumbsDown className="size-3.5" />
                              </button>
                            </>
                          ) : (
                            <span className="text-[11.5px]">{m.rated ? t('assistant.thanksYes') : t('assistant.thanksNo')}</span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ),
              )}
              {busy && (
                <div className="flex items-end gap-2" aria-label={t('assistant.typing')}>
                  <BotFace size={30} />
                  <div className="flex gap-1 rounded-2xl rounded-bl-md bg-surface-2 px-3.5 py-3">
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="size-1.5 animate-bounce rounded-full bg-muted" style={{ animationDelay: `${i * 120}ms` }} />
                    ))}
                  </div>
                </div>
              )}
            </div>

            <footer className="border-t border-line p-2.5">
              {micError && <p className="px-1.5 pb-1.5 text-[12px] text-danger">{micError}</p>}
              {listening && <p className="px-1.5 pb-1.5 text-[12px] text-accent-text">{t('assistant.listeningHint')}</p>}
              <div className="flex items-end gap-1.5">
                <textarea
                  ref={field}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  rows={1}
                  maxLength={500}
                  placeholder={listening ? t('assistant.listening') : t('assistant.placeholder')}
                  aria-label={t('assistant.placeholder')}
                  className="max-h-28 min-h-[42px] flex-1 resize-none rounded-2xl border border-line bg-surface-2 px-3.5 py-2.5 text-[14px] outline-none focus:border-accent"
                />
                {voiceOk && (
                  <button
                    type="button"
                    onClick={toggleMic}
                    disabled={busy}
                    className={cn('relative grid size-[42px] shrink-0 place-items-center rounded-full transition-colors disabled:opacity-50', listening ? 'bg-danger text-white' : 'bg-surface-2 text-fg hover:bg-accent-soft hover:text-accent-text')}
                    aria-label={listening ? t('assistant.stopListening') : t('assistant.speak')}
                    title={listening ? t('assistant.stopListening') : t('assistant.speak')}
                  >
                    {listening && <span className="absolute inset-0 animate-ping rounded-full bg-danger/40" aria-hidden />}
                    <Mic className="relative size-[19px]" />
                  </button>
                )}
                <button type="button" onClick={send} disabled={busy || !input.trim()} className="grid size-[42px] shrink-0 place-items-center rounded-full bg-accent text-accent-fg transition-opacity disabled:opacity-40" aria-label={t('assistant.send')}>
                  <Send className="size-[18px]" />
                </button>
              </div>
              <p className="px-1.5 pt-1.5 text-[10.5px] text-subtle">{voiceOk ? t('assistant.footnoteVoice') : t('assistant.footnote')}</p>
            </footer>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
