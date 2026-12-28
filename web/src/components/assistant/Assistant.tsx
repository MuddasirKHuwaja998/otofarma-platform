import { AnimatePresence, m as motion } from 'motion/react';
import { greetName } from '@oto/shared';
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronDown, ChevronRight, Mic, RotateCcw, Search, Send, Sparkles, Square, ThumbsDown, ThumbsUp, Volume2, VolumeX, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { get, post } from '@/lib/api';
import { message as notifMessage } from '@/lib/messages';
import { useTheme, type Appearance } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { canListen, canSpeak, isSpeaking, listen, primeSpeech, speak, stopSpeaking, type Listening } from './speech';
import { NO, scrollPage, TONE_TEXT, YES, type CommandReply } from './types';

/**
 * Oto, the platform assistant (December 2026): the animated robot at the bottom right opens a small chat. Typing gets
 * a written answer; the microphone listens and answers in writing and out loud. Answers come from the knowledge base
 * on the server, never made up, with a button to the right page. "Argomenti" lists everything it knows, by section;
 * every answer can be read aloud. On a phone the chat fills the screen and stays above the keyboard.
 */

interface Choice {
  id: string;
  title: string;
}

/** What the Owner can say, shown first in "Argomenti". */
const COMMAND_EXAMPLES = {
  it: ['Com’è andata oggi?', 'Cosa devo approvare?', 'Trattative in ritardo', 'Quante trattative abbiamo?', 'Quanto abbiamo incassato questo mese?', 'Entra nel negozio San Gennaro', 'Apri l’agenda di San Gennaro', 'Torna in sede', 'Cerca Esposito', 'Nuova trattativa', 'Contratti da controllare', 'Ci sono consulti da programmare?', 'Ho notifiche?', 'Tema scuro', 'Cosa puoi fare?'],
  en: ['How did today go?', 'What do I need to approve?', 'Overdue deals', 'How many deals do we have?', 'How much did we take this month?', 'Go into the San Gennaro shop', 'Open the agenda of San Gennaro', 'Back to head office', 'Find Esposito', 'New deal', 'Contracts to review', 'Any consultations to schedule?', 'Any new notifications?', 'Dark mode', 'What can you do?'],
};

interface Reply {
  kind: 'answer' | 'clarify' | 'suggest' | 'none' | 'out_of_scope' | 'smalltalk' | 'more' | 'related' | 'command';
  text: string;
  entryId?: string;
  options?: Choice[];
  actions?: { label: string; to: string }[];
  related?: Choice[];
  feedback: boolean;
  corrected?: [string, string][];
  more?: boolean;
  suggest?: string[];
  command?: CommandReply;
  /** The language the reply is written in (the voice reads it in that language). */
  lang?: 'it' | 'en';
}
interface TopicSection {
  id: string;
  label: string;
  topics: Choice[];
}
interface Msg {
  key: number;
  from: 'me' | 'bot';
  text: string;
  reply?: Reply;
  messageId?: string;
  rated?: boolean | null;
  /** The first message: its suggestions are shown as a list. */
  welcome?: boolean;
  /** A confirmation card already answered. */
  answered?: 'yes' | 'no';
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

/**
 * The conversation outlives the page frame: entering a shop or going back to head office swaps the whole app shell
 * (and Oto with it), so the chat, open or closed, its messages and its context are kept here and picked up again.
 */
type Turn = { last?: string | null; options?: string[]; cmd?: { intent: string; items: string[] } };
const kept: { userId: string | null; open: boolean; msgs: Msg[]; greeted: boolean; ctx: { current: Turn } } = { userId: null, open: false, msgs: [], greeted: false, ctx: { current: {} } };

/** Lower case, no accents: "Già" and "gia" match in the topics search. */
const fold = (v: string) => v.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const PHONE = '(max-width: 639.98px)';
function usePhone() {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(PHONE).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(PHONE);
    if (!mq) return;
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

/** The part of the screen not covered by the phone's keyboard, so the chat stays above it. */
function useVisibleArea(active: boolean) {
  const [area, setArea] = useState<{ height: number; top: number } | null>(null);
  useEffect(() => {
    const v = window.visualViewport;
    if (!active || !v) return;
    const on = () => setArea({ height: Math.round(v.height), top: Math.round(v.offsetTop) });
    on();
    v.addEventListener('resize', on);
    v.addEventListener('scroll', on);
    return () => {
      v.removeEventListener('resize', on);
      v.removeEventListener('scroll', on);
    };
  }, [active]);
  return area;
}

/** **bold**, "- " bullets and "1. " steps, everything else as plain text. */
export function Rich({ text }: { text: string }) {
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

/** An Owner's command, answered: number tiles, a list to tap, notifications, a confirmation card, a link to the page. */
function CommandView({ c, m, busy, go, say, confirm }: { c: CommandReply; m: Msg; busy: boolean; go: (to: string) => void; say: (text: string) => void; confirm: (yes: boolean) => void }) {
  const { t, i18n } = useTranslation();
  const when = (iso: string) => {
    const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    const en = i18n.language === 'en';
    if (mins < 60) return en ? `${Math.max(1, mins)} min ago` : `${Math.max(1, mins)} min fa`;
    const h = Math.round(mins / 60);
    if (h < 24) return en ? `${h} h ago` : `${h} h fa`;
    return new Date(iso).toLocaleDateString(en ? 'en-GB' : 'it-IT', { day: 'numeric', month: 'short' });
  };
  return (
    <>
      {!!c.cards?.length && (
        <div className={cn('grid gap-1.5', c.cards.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
          {c.cards.map((k) => (
            <button key={k.label} type="button" onClick={() => k.to && go(k.to)} disabled={!k.to} className="grid min-h-[64px] content-between gap-1 rounded-xl border border-line bg-surface px-3 py-2 text-left transition-colors hover:border-accent/50 hover:bg-surface-2 disabled:cursor-default">
              <span className="text-[11.5px] leading-tight text-muted">{k.label}</span>
              <span className={cn('text-[17px] font-semibold tabular-nums leading-tight', k.tone ? TONE_TEXT[k.tone] : 'text-fg')}>{k.value}</span>
            </button>
          ))}
        </div>
      )}
      {!!c.items?.length && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {c.items.map((it, i) => (
            <li key={`${it.title}-${i}`}>
              <button type="button" onClick={() => (it.to ? go(it.to) : it.send && say(it.send))} disabled={busy && !it.to} className="flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left hover:bg-surface-2 disabled:opacity-60">
                <span className="grid min-w-0 flex-1 leading-tight">
                  <span className="truncate text-[13.5px] font-medium">{it.title}</span>
                  {it.sub && <span className="truncate text-[11.5px] text-muted">{it.sub}</span>}
                </span>
                {it.right && <span className={cn('shrink-0 text-[12px] tabular-nums', it.tone ? TONE_TEXT[it.tone] : 'text-muted')}>{it.right}</span>}
                <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!!c.notes?.length && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {c.notes.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => n.link && go(n.link)} disabled={!n.link} className="flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-surface-2 disabled:cursor-default">
                <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent" aria-hidden />
                <span className="grid min-w-0 flex-1 leading-snug">
                  <span className="text-[13px] font-medium">{notifMessage('notif', n.kind ?? undefined, (n.params ?? {}) as Parameters<typeof notifMessage>[2], n.title)}</span>
                  <span className="text-[11px] text-subtle">{when(n.createdAt)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {c.confirm && (
        <div className="grid gap-2 rounded-xl border border-accent/40 bg-accent-soft/40 p-3">
          <div className="grid gap-0.5">
            <span className="text-[13.5px] font-semibold">{c.confirm.title}</span>
            {c.confirm.detail && <span className="text-[12px] text-muted">{c.confirm.detail}</span>}
          </div>
          {m.answered ? (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-muted">
              {m.answered === 'yes' ? <Check className="size-3.5 text-success" aria-hidden /> : <X className="size-3.5" aria-hidden />}
              {m.answered === 'yes' ? t('assistant.confirmed') : t('assistant.cancelled')}
            </span>
          ) : (
            <div className="flex gap-2">
              <button type="button" onClick={() => confirm(true)} disabled={busy} className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-[13.5px] font-medium text-accent-fg hover:bg-accent-hover disabled:opacity-60">
                <Check className="size-4" aria-hidden />
                {c.confirm.confirmLabel}
              </button>
              <button type="button" onClick={() => confirm(false)} disabled={busy} className="inline-flex min-h-10 flex-1 items-center justify-center rounded-full border border-line bg-surface px-4 text-[13.5px] font-medium hover:bg-surface-2 disabled:opacity-60">
                {c.confirm.cancelLabel}
              </button>
            </div>
          )}
        </div>
      )}
      {c.more && (
        <button type="button" onClick={() => go(c.more!.to)} className="inline-flex min-h-9 w-fit items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-[13.5px] font-medium text-accent-fg shadow-sm hover:bg-accent-hover">
          {c.more.label}
          <ArrowRight className="size-3.5" aria-hidden />
        </button>
      )}
    </>
  );
}

export function Assistant() {
  const { t } = useTranslation();
  const { data: s } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const sameUser = kept.userId === (s?.user?.id ?? null);
  const [open, setOpen] = useState(() => sameUser && kept.open);
  const [msgs, setMsgs] = useState<Msg[]>(() => (sameUser ? kept.msgs : []));
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const micRound = useRef(0);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(() => store.get(MUTE_KEY) === '1');
  const [tip, setTip] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const ctx = kept.ctx;
  const qc = useQueryClient();
  const { update: updateAppearance } = useTheme();
  const { i18n } = useTranslation();
  const owner = !!(s as { owner?: boolean } | undefined)?.owner;
  const [micLang, setMicLang] = useState<'it' | 'en'>(() => (store.get('oto-mic-lang') === 'en' ? 'en' : 'it'));
  const uiLang: 'it' | 'en' = i18n.language === 'en' ? 'en' : 'it';
  // The Owner chooses the listening language (IT / EN); everyone else is heard in the platform's language.
  const listenLang: 'it' | 'en' = owner ? micLang : uiLang;
  const rec = useRef<Listening | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const greeted = useRef(sameUser && kept.greeted);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const firstName = greetName(s?.user?.name);
  const voiceOk = canListen();
  const speakOk = canSpeak();
  const phone = usePhone();
  const visible = useVisibleArea(open && phone);
  const [view, setView] = useState<'chat' | 'topics'>('chat');
  const [filter, setFilter] = useState('');
  const [section, setSection] = useState<string | null>(null);
  const [reading, setReading] = useState<number | null>(null);
  const topicsQ = useQuery({
    queryKey: ['assistant-topics', location.pathname],
    queryFn: () => get<{ sections: TopicSection[]; total: number }>(`/api/assistant/topics?page=${encodeURIComponent(location.pathname)}`),
    enabled: open && view === 'topics',
    staleTime: 5 * 60_000,
  });
  const shownSections = useMemo(() => {
    const lang = i18n.language === 'en' ? 'en' : 'it';
    // The Owner's commands first: tapping one says it to Oto.
    const commands: TopicSection[] = owner ? [{ id: 'commands', label: t('assistant.commandsSection'), topics: COMMAND_EXAMPLES[lang].map((x, i) => ({ id: `cmd:${i}`, title: x })) }] : [];
    const all = [...commands, ...(topicsQ.data?.sections ?? [])];
    const f = fold(filter.trim());
    if (!f) return all;
    const words = f.split(/\s+/);
    return all.map((x) => ({ ...x, topics: x.topics.filter((tp) => words.every((w) => fold(`${tp.title} ${x.label}`).includes(w))) })).filter((x) => x.topics.length);
  }, [topicsQ.data, filter, owner, i18n.language, t]);

  // Kept for the next frame (and forgotten when someone else signs in).
  useEffect(() => {
    const id = s?.user?.id ?? null;
    if (kept.userId !== id) {
      kept.userId = id;
      kept.ctx.current = {};
    }
    kept.open = open;
    kept.msgs = msgs;
    kept.greeted = greeted.current;
  });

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
    if (r.command) {
      ctx.current = { last: ctx.current.last ?? null, options: [], cmd: { intent: r.command.intent, items: (r.command.items ?? []).map((i) => i.to ?? `say:${i.send ?? ''}`) } };
      return;
    }
    ctx.current = { last: r.entryId ?? ctx.current.last ?? null, options: r.options?.map((o) => o.id) ?? [] };
  };

  /** What an Owner's command does on screen: opens the page, refreshes after entering a shop, changes the look. */
  const applyEffects = async (c: CommandReply) => {
    // Entering or leaving a shop: like the shop-view buttons, every list starts clean and the new page opens at once.
    const switching = (c.effects ?? []).some((e) => e.type === 'session');
    for (const e of c.effects ?? []) {
      if (e.type === 'session') {
        qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
        await qc.invalidateQueries({ queryKey: ['session'] });
      }
      else if (e.type === 'appearance') updateAppearance(e.patch as Partial<Appearance>);
      else if (e.type === 'back') window.setTimeout(() => navigate(-1), 350);
      else if (e.type === 'scroll') scrollPage(e.to);
      else if (e.type === 'refresh') void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' });
      else if (e.type === 'close') window.setTimeout(() => close(), 700);
      else if (e.type === 'navigate') {
        // On a phone the page is the answer: the chat steps aside (still speaking) once it has said where it goes.
        const onPhone = window.innerWidth < 640;
        window.setTimeout(
          () => {
            if (onPhone) {
              kept.open = false;
              setOpen(false);
            }
            navigate(e.to);
          },
          switching ? 0 : onPhone ? 1100 : 450,
        );
      }
    }
  };

  const say = (text: string, lang: 'it' | 'en') => {
    if (muted || !canSpeak()) return;
    speak(text, { lang, onStart: () => setSpeaking(true), onEnd: () => setSpeaking(false) });
  };

  /** "Sì" / "No" on a confirmation card (tapped, typed or said). */
  const answerConfirm = async (m: Msg, yes: boolean, via: 'text' | 'voice') => {
    const c = m.reply?.command?.confirm;
    if (!c || m.answered) return;
    setMsgs((all) => all.map((x) => (x.key === m.key ? { ...x, answered: yes ? 'yes' : 'no' } : x)));
    setBusy(true);
    try {
      const r = await post<{ reply: Reply }>('/api/assistant/confirm', { token: c.token, yes });
      setMsgs((all) => [...all, { key: nextKey(), from: 'bot', text: r.reply.text, reply: r.reply }]);
      remember(r.reply);
      if (r.reply.command) await applyEffects(r.reply.command);
      if (via === 'voice') say(r.reply.text, r.reply.command?.lang ?? 'it');
    } catch {
      setMsgs((all) => [...all, { key: nextKey(), from: 'bot', text: t('assistant.offline') }]);
    } finally {
      setBusy(false);
    }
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
      setMsgs([{ key: nextKey(), from: 'bot', text: h.reply.text, reply: h.reply, welcome: true }]);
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

  // "Continua con Oto" from the voice caption: the question goes on here, in the chat.
  useEffect(() => {
    const onAsk = (e: Event) => {
      const text = (e as CustomEvent<string>).detail;
      if (!text) return;
      void openChat().then(() => ask({ message: text }, text, 'text'));
    };
    window.addEventListener('oto:ask', onAsk);
    return () => window.removeEventListener('oto:ask', onAsk);
  });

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
    setView('chat');
    rec.current?.abort();
    stopSpeaking();
    setSpeaking(false);
    setReading(null);
  };

  /** Reads one answer aloud (or stops it). From a tap, so it works on iPhone too. */
  const readAloud = (m: Msg) => {
    if (reading === m.key) {
      stopSpeaking();
      setReading(null);
      setSpeaking(false);
      return;
    }
    primeSpeech();
    speak(m.text, {
      lang: m.reply?.lang ?? uiLang,
      onStart: () => {
        setReading(m.key);
        setSpeaking(true);
      },
      onEnd: () => {
        setReading((k) => (k === m.key ? null : k));
        setSpeaking(false);
      },
    });
    setReading(m.key);
  };

  const openTopics = () => {
    stopSpeaking();
    setReading(null);
    setFilter('');
    setSection(null);
    setView('topics');
  };

  const pickTopic = (c: Choice) => {
    setView('chat');
    if (c.id.startsWith('cmd:')) void ask({ message: c.title }, c.title, 'text');
    else void ask({ pick: c.id }, c.title, 'text');
  };

  const sayToOto = (text: string) => void ask({ message: text }, text, 'text');

  const ask = async (body: { message?: string; pick?: string; alternatives?: string[] }, shown: string, via: 'text' | 'voice') => {
    if (busyRef.current) return;
    // A pending confirmation answered in words: "sì", "annulla", "go ahead".
    if (body.message) {
      const waiting = [...msgs].reverse().find((m) => m.from === 'bot' && m.reply?.command?.confirm && !m.answered);
      const said = body.message.trim();
      if (waiting && (YES.test(said) || NO.test(said))) {
        setMsgs((m) => [...m, { key: nextKey(), from: 'me', text: shown }]);
        void answerConfirm(waiting, YES.test(said), via);
        return;
      }
      // "Intendevi «…»?" answered: "sì" does it, "no" asks for other words.
      const lastBot = [...msgs].reverse().find((m) => m.from === 'bot');
      const guess = lastBot?.reply?.command?.guess;
      if (guess && (YES.test(said) || NO.test(said))) {
        if (YES.test(said)) {
          void ask({ message: guess }, shown, via);
          return;
        }
        const text = t('voice.guessNo', { lng: lastBot?.reply?.lang ?? uiLang });
        setMsgs((m) => [...m, { key: nextKey(), from: 'me', text: shown }, { key: nextKey(), from: 'bot', text, reply: { kind: 'smalltalk', text, feedback: false, lang: lastBot?.reply?.lang } as Reply }]);
        if (via === 'voice') say(text, lastBot?.reply?.lang ?? listenLang);
        return;
      }
    }
    busyRef.current = true;
    stopSpeaking();
    setSpeaking(false);
    setReading(null);
    setMsgs((m) => [...m, { key: nextKey(), from: 'me', text: shown }]);
    setBusy(true);
    const started = Date.now();
    try {
      // Spoken: the listening language. Typed or tapped: the words decide; a tie ("2", "sì", a choice) stays in the
      // language the conversation is in, else the platform's.
      const talking = [...msgs].reverse().find((m) => m.from === 'bot' && m.reply?.lang)?.reply?.lang;
      const r = await post<{ reply: Reply; messageId: string; heard?: string }>('/api/assistant/ask', { ...body, via, lang: via === 'voice' ? listenLang : (talking ?? uiLang), page: location.pathname, context: ctx.current });
      // Understood from another hearing of the same words: the message shows what was understood.
      if (r.heard) {
        const heard = r.heard;
        setMsgs((m) => m.map((x, i) => (i === m.length - 1 && x.from === 'me' ? { ...x, text: heard } : x)));
      }
      // A short, natural pause, as if reading the question.
      const wait = Math.max(0, Math.min(900, 250 + r.reply.text.length * 2) - (Date.now() - started));
      if (wait && !reduced) await new Promise((res) => setTimeout(res, wait));
      setMsgs((m) => [...m, { key: nextKey(), from: 'bot', text: r.reply.text, reply: r.reply, messageId: r.messageId, rated: null }]);
      remember(r.reply);
      if (r.reply.command) void applyEffects(r.reply.command);
      if (via === 'voice' && !r.reply.command?.quiet) say(r.reply.text, r.reply.lang ?? r.reply.command?.lang ?? listenLang);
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
      onFinal: (h) => {
        if (!mine()) return;
        setInput('');
        void ask({ message: h.text, alternatives: h.alternatives }, h.text, 'voice');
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
    }, listenLang, { continuous: false });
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
    setReading(null);
    setView('chat');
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
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (view === 'topics') setView('chat');
      else close();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, view]);

  // The question box grows with the text (up to a few lines).
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input, open]);

  // Phones: the page behind the full-screen chat does not scroll.
  useEffect(() => {
    if (!open || !phone) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, phone]);

  // Not on the full-screen hearing test: the patient must not be distracted.
  // Not over a test being taken (AUDIOTEST, a Screening 112 test): the patient needs the whole screen.
  if (/^\/centre\/(audiotest\/[^/]+\/test|screening112\/[^/]+\/[^/]+)/.test(location.pathname)) return null;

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
            initial={phone ? { opacity: 0, y: 24 } : { opacity: 0, y: 18, scale: 0.98 }}
            animate={phone ? { opacity: 1, y: 0 } : { opacity: 1, y: 0, scale: 1 }}
            exit={phone ? { opacity: 0, y: 24 } : { opacity: 0, y: 14, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            style={phone ? { top: visible?.top ?? 0, height: visible?.height ?? '100dvh' } : undefined}
            data-keyboard={phone && visible && visible.height < window.innerHeight * 0.8 ? '' : undefined}
            className={cn(
              'oto-chat fixed flex flex-col overflow-hidden bg-surface print:hidden',
              phone
                ? 'inset-x-0 top-0 z-50'
                : 'z-40 bottom-4 right-4 h-[min(660px,calc(100dvh-32px))] w-[min(410px,calc(100vw-32px))] rounded-[20px] border border-line shadow-2xl lg:w-[420px]',
            )}
          >
            <header className="oto-chat-head flex items-center gap-1.5 border-b border-line bg-[linear-gradient(135deg,color-mix(in_srgb,var(--accent)_12%,var(--surface)),var(--surface)_80%)] px-3 py-2.5 sm:gap-2 sm:px-3.5">
              {view === 'topics' ? (
                <button type="button" onClick={() => setView('chat')} className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg" aria-label={t('assistant.backToChat')} title={t('assistant.backToChat')}>
                  <ArrowLeft className="size-5" />
                </button>
              ) : (
                <div className="relative">
                  <img src={reduced || !speaking ? '/assistant/oto-bot.png' : '/assistant/oto-bot.webp'} alt="" width={44} height={44} className="size-11 object-contain" />
                  <span className={cn('absolute bottom-0.5 right-0.5 size-2.5 rounded-full ring-2 ring-surface', listening ? 'animate-pulse bg-danger' : 'bg-success')} aria-hidden />
                </div>
              )}
              <div className="grid min-w-0 flex-1 leading-tight">
                <span className="text-[15px] font-semibold">{view === 'topics' ? t('assistant.topicsTitle') : 'Oto'}</span>
                <span className="truncate text-[12px] text-muted">
                  {view === 'topics'
                    ? topicsQ.data
                      ? t('assistant.topicsCount', { count: topicsQ.data.total })
                      : t('assistant.topicsLoading')
                    : listening
                      ? t('assistant.listening')
                      : speaking
                        ? t('assistant.speaking')
                        : t('assistant.subtitle')}
                </span>
              </div>
              {view === 'chat' && (
                <button type="button" onClick={openTopics} className="inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-fg" aria-label={t('assistant.topics')} title={t('assistant.topicsHint')}>
                  <BookOpen className="size-[18px]" />
                  <span className="hidden min-[380px]:inline">{t('assistant.topics')}</span>
                </button>
              )}
              {speakOk && view === 'chat' && (
                <button
                  type="button"
                  onClick={() => {
                    const v = !muted;
                    setMuted(v);
                    store.set(MUTE_KEY, v ? '1' : '0');
                    if (v) {
                      stopSpeaking();
                      setSpeaking(false);
                      setReading(null);
                    }
                  }}
                  className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg"
                  aria-label={muted ? t('assistant.unmute') : t('assistant.mute')}
                  title={muted ? t('assistant.unmute') : t('assistant.mute')}
                >
                  {muted ? <VolumeX className="size-[18px]" /> : <Volume2 className="size-[18px]" />}
                </button>
              )}
              {view === 'chat' && (
                <button type="button" onClick={restart} className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg" aria-label={t('assistant.restart')} title={t('assistant.restart')}>
                  <RotateCcw className="size-[17px]" />
                </button>
              )}
              <button type="button" onClick={close} className="grid size-10 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-fg" aria-label={t('common.close')} title={t('common.close')}>
                <X className="size-5" />
              </button>
            </header>

            {view === 'topics' ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="border-b border-line p-3">
                  <label className="relative block">
                    <span className="sr-only">{t('assistant.topicsSearch')}</span>
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
                    <input
                      type="search"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      placeholder={t('assistant.topicsSearch')}
                      autoFocus={!phone}
                      className="h-11 w-full rounded-2xl border border-line bg-surface-2 pl-10 pr-3.5 text-base outline-none focus:border-accent sm:text-[14px]"
                    />
                  </label>
                </div>
                <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
                  {topicsQ.isLoading && <p className="px-3 py-6 text-center text-[13px] text-muted">{t('assistant.topicsLoading')}</p>}
                  {topicsQ.isError && <p className="px-3 py-6 text-center text-[13px] text-muted">{t('assistant.offline')}</p>}
                  {topicsQ.data && !shownSections.length && (
                    <div className="grid gap-3 px-3 py-6 text-center text-[13.5px] text-muted">
                      <p>{t('assistant.topicsEmpty')}</p>
                      <button
                        type="button"
                        onClick={() => {
                          const q = filter.trim();
                          setView('chat');
                          if (q) void ask({ message: q }, q, 'text');
                        }}
                        className="mx-auto inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-[13px] font-medium text-accent-fg hover:bg-accent-hover"
                      >
                        {t('assistant.askOto')}
                        <ArrowRight className="size-3.5" />
                      </button>
                    </div>
                  )}
                  {shownSections.map((x, idx) => {
                    const searching = !!filter.trim();
                    const expanded = searching || (section ?? shownSections[0]?.id) === x.id;
                    return (
                      <div key={x.id} className="border-b border-line/70 last:border-b-0">
                        <button
                          type="button"
                          onClick={() => setSection(expanded && !searching ? '' : x.id)}
                          aria-expanded={expanded}
                          className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-surface-2"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block text-[14px] font-semibold">{x.label}</span>
                            {idx === (owner ? 1 : 0) && !searching && x.id !== 'general' && x.id !== 'commands' && <span className="block text-[11.5px] text-subtle">{t('assistant.topicsHere')}</span>}
                          </span>
                          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11.5px] tabular-nums text-muted">{x.topics.length}</span>
                          <ChevronDown className={cn('size-4 shrink-0 text-subtle transition-transform', expanded && 'rotate-180')} aria-hidden />
                        </button>
                        {expanded && (
                          <ul className="grid gap-0.5 pb-2 pl-2">
                            {x.topics.map((tp) => (
                              <li key={tp.id}>
                                <button type="button" onClick={() => pickTopic(tp)} className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[14px] text-fg hover:bg-accent-soft hover:text-accent-text">
                                  <span className="min-w-0 flex-1">{tp.title}</span>
                                  <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div ref={list} className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-4 sm:px-3.5" aria-live="polite">
                {msgs.map((m) =>
                  m.from === 'me' ? (
                    <div key={m.key} className="flex justify-end" data-from="me">
                      <p className="max-w-[84%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-[15px] text-accent-fg sm:text-[14px]">{m.text}</p>
                    </div>
                  ) : (
                    <div key={m.key} className="flex items-end gap-2" data-from="bot">
                      <BotFace size={30} />
                      <div className="grid min-w-0 max-w-[90%] flex-1 gap-2 sm:max-w-[88%]">
                        <div className="w-fit max-w-full rounded-2xl rounded-bl-md bg-surface-2 px-3.5 py-2.5 text-[15px] leading-relaxed sm:text-[14px]">
                          <Rich text={m.text} />
                          {m.reply?.corrected?.length ? (
                            <p className="mt-1.5 text-[11.5px] text-subtle">{t('assistant.readAs', { words: m.reply.corrected.map(([a, b]) => `“${a}” → “${b}”`).join(', ') })}</p>
                          ) : null}
                        </div>
                        {m.reply?.command && <CommandView c={m.reply.command} m={m} busy={busy} go={go} say={sayToOto} confirm={(yes) => void answerConfirm(m, yes, 'text')} />}
                        {m.welcome && !!m.reply?.suggest?.length && (
                          <div className="grid gap-1.5">
                            {m.reply.suggest.map((x) => (
                              <button key={x} type="button" onClick={() => sayToOto(x)} disabled={busy} className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-left text-[14px] font-medium hover:border-accent/50 hover:bg-accent-soft hover:text-accent-text disabled:opacity-60">
                                <Sparkles className="size-4 shrink-0 text-accent-text" aria-hidden />
                                <span className="min-w-0 flex-1">{x}</span>
                                <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
                              </button>
                            ))}
                            <button type="button" onClick={openTopics} className="flex min-h-11 items-center gap-2 rounded-xl border border-dashed border-line px-3 py-2 text-left text-[14px] text-muted hover:border-accent/50 hover:bg-surface-2 hover:text-fg">
                              <BookOpen className="size-4 shrink-0" aria-hidden />
                              <span className="min-w-0 flex-1">{t('assistant.allTopics')}</span>
                              <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
                            </button>
                          </div>
                        )}
                        {!m.welcome && !!(m.reply?.suggest?.length || m.reply?.command?.suggest?.length) && (
                          <div className="flex flex-wrap gap-1.5">
                            {(m.reply?.command?.suggest ?? m.reply?.suggest ?? []).map((x) => (
                              <button key={x} type="button" onClick={() => sayToOto(x)} disabled={busy} className="min-h-9 rounded-full border border-accent/40 bg-surface px-3 py-1.5 text-left text-[13.5px] font-medium text-accent-text hover:bg-accent-soft disabled:opacity-60">
                                {x}
                              </button>
                            ))}
                          </div>
                        )}
                        {!!m.reply?.actions?.length && (
                          <div className="flex flex-wrap gap-1.5">
                            {m.reply.actions.map((a) => (
                              <button key={a.to} type="button" onClick={() => go(a.to)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-[13.5px] font-medium text-accent-fg shadow-sm hover:bg-accent-hover">
                                {a.label}
                                <ArrowRight className="size-3.5" />
                              </button>
                            ))}
                          </div>
                        )}
                        {m.welcome && !!m.reply?.options?.length && (
                          <div className="grid gap-1.5">
                            {m.reply.options.map((o) => (
                              <button key={o.id} type="button" onClick={() => choose(o)} disabled={busy} className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-left text-[14px] font-medium hover:border-accent/50 hover:bg-accent-soft hover:text-accent-text disabled:opacity-60">
                                <Sparkles className="size-4 shrink-0 text-accent-text" aria-hidden />
                                <span className="min-w-0 flex-1">{o.title}</span>
                                <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
                              </button>
                            ))}
                            <button type="button" onClick={openTopics} className="flex min-h-11 items-center gap-2 rounded-xl border border-dashed border-line px-3 py-2 text-left text-[14px] text-muted hover:border-accent/50 hover:bg-surface-2 hover:text-fg">
                              <BookOpen className="size-4 shrink-0" aria-hidden />
                              <span className="min-w-0 flex-1">{t('assistant.allTopics')}</span>
                              <ChevronRight className="size-4 shrink-0 text-subtle" aria-hidden />
                            </button>
                          </div>
                        )}
                        {!m.welcome && !!m.reply?.options?.length && (
                          <div className="flex flex-wrap gap-1.5">
                            {m.reply.options.map((o) => (
                              <button key={o.id} type="button" onClick={() => choose(o)} disabled={busy} className="min-h-9 rounded-full border border-accent/40 bg-surface px-3 py-1.5 text-left text-[13.5px] font-medium text-accent-text hover:bg-accent-soft disabled:opacity-60">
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
                                <button key={o.id} type="button" onClick={() => choose(o)} disabled={busy} className="min-h-8 rounded-full border border-line bg-surface px-3 py-1 text-left text-[13px] text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-60">
                                  {o.title}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {(m.reply?.feedback || (speakOk && m.reply && !m.welcome)) && (
                          <div className="flex flex-wrap items-center gap-1 text-subtle">
                            {m.reply?.more && m.reply.kind === 'answer' && (
                              <button type="button" onClick={() => void ask({ message: 'spiegami meglio' }, t('assistant.more'), 'text')} disabled={busy} className="mr-1 inline-flex min-h-8 items-center gap-1 rounded-full border border-line px-2.5 text-[12.5px] font-medium text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-60">
                                {t('assistant.more')}
                              </button>
                            )}
                            {speakOk && m.reply && !m.welcome && (
                              <button type="button" onClick={() => readAloud(m)} className={cn('grid size-8 place-items-center rounded-full hover:bg-surface-2 hover:text-fg', reading === m.key && 'bg-accent-soft text-accent-text')} aria-label={reading === m.key ? t('assistant.stopReading') : t('assistant.readAloud')} title={reading === m.key ? t('assistant.stopReading') : t('assistant.readAloud')} aria-pressed={reading === m.key}>
                                {reading === m.key ? <Square className="size-3.5" /> : <Volume2 className="size-4" />}
                              </button>
                            )}
                            {m.reply?.feedback && m.messageId && (
                              <>
                                {m.rated === null || m.rated === undefined ? (
                                  <>
                                    <span className="ml-1 mr-0.5 text-[11.5px]">{t('assistant.helpful')}</span>
                                    <button type="button" onClick={() => void rate(m, true)} className="grid size-8 place-items-center rounded-full hover:bg-surface-2 hover:text-success" aria-label={t('assistant.yes')}>
                                      <ThumbsUp className="size-3.5" />
                                    </button>
                                    <button type="button" onClick={() => void rate(m, false)} className="grid size-8 place-items-center rounded-full hover:bg-surface-2 hover:text-danger" aria-label={t('assistant.no')}>
                                      <ThumbsDown className="size-3.5" />
                                    </button>
                                  </>
                                ) : (
                                  <span className="ml-1 text-[11.5px]">{m.rated ? t('assistant.thanksYes') : t('assistant.thanksNo')}</span>
                                )}
                              </>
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
            )}

            {view === 'chat' && (
              <footer className="oto-chat-foot border-t border-line p-2.5">
                {micError && <p className="px-1.5 pb-1.5 text-[12px] text-danger">{micError}</p>}
                {listening && <p className="px-1.5 pb-1.5 text-[12px] text-accent-text">{t('assistant.listeningHint')}</p>}
                <div className="flex items-end gap-1.5">
                  <textarea
                    ref={field}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        send();
                      }
                    }}
                    rows={1}
                    maxLength={500}
                    enterKeyHint="send"
                    placeholder={listening ? t('assistant.listening') : owner ? t('assistant.placeholderOwner') : t('assistant.placeholder')}
                    aria-label={t('assistant.placeholder')}
                    className="max-h-[140px] min-h-[44px] flex-1 resize-none rounded-2xl border border-line bg-surface-2 px-3.5 py-2.5 text-base outline-none focus:border-accent sm:text-[14px]"
                  />
                  {owner && voiceOk && (
                    <button
                      type="button"
                      onClick={() => {
                        const v = micLang === 'it' ? 'en' : 'it';
                        setMicLang(v);
                        store.set('oto-mic-lang', v);
                      }}
                      className="grid h-11 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-[12px] font-semibold tracking-wide text-muted hover:bg-accent-soft hover:text-accent-text"
                      aria-label={t('assistant.micLang', { lang: micLang === 'it' ? 'italiano' : 'English' })}
                      title={t('assistant.micLangHint')}
                    >
                      {micLang.toUpperCase()}
                    </button>
                  )}
                  {voiceOk && (
                    <button
                      type="button"
                      onClick={toggleMic}
                      disabled={busy}
                      className={cn('relative grid size-11 shrink-0 place-items-center rounded-full transition-colors disabled:opacity-50', listening ? 'bg-danger text-white' : 'bg-surface-2 text-fg hover:bg-accent-soft hover:text-accent-text')}
                      aria-label={listening ? t('assistant.stopListening') : t('assistant.speak')}
                      title={listening ? t('assistant.stopListening') : t('assistant.speak')}
                    >
                      {listening && <span className="absolute inset-0 animate-ping rounded-full bg-danger/40" aria-hidden />}
                      <Mic className="relative size-[19px]" />
                    </button>
                  )}
                  <button type="button" onClick={send} disabled={busy || !input.trim()} className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-accent-fg transition-opacity disabled:opacity-40" aria-label={t('assistant.send')}>
                    <Send className="size-[18px]" />
                  </button>
                </div>
                <p className="px-1.5 pt-1.5 text-[11px] text-subtle">{owner ? t('assistant.footnoteOwner') : voiceOk ? t('assistant.footnoteVoice') : t('assistant.footnote')}</p>
              </footer>
            )}
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
