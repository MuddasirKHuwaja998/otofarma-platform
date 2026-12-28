/**
 * Voice for the assistant, with the browser's own speech services (no outside service, no cost):
 * listening (Chrome, Edge, Safari) and speaking with an Italian voice installed on the device.
 */

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
export interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const canListen = () => typeof window !== 'undefined' && !!ctor() && window.isSecureContext;
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** What the caller holds while listening: stop (keep what was heard) or abort (drop it). */
export interface Listening {
  stop: () => void;
  abort: () => void;
}

/** The one recognition running on the page: browsers allow only one, and a second start fails silently. */
let active: { rec: Recognition; finish: (keep: boolean) => void } | null = null;

/**
 * Starts listening in Italian; calls back with the words heard so far and, at the end, the final sentence. Built to
 * work every time, not only the first: any earlier recognition is closed first; the end is reported exactly once,
 * even when the browser never sends its own "end" (the button would otherwise stay stuck on "listening"); the words
 * heard so far count when the person stops before the browser marks them final (common on phones); a start refused
 * because the last one is still closing is tried again once.
 */
export function listen(
  handlers: { onPartial: (text: string) => void; onFinal: (text: string) => void; onError: (code: string) => void; onEnd: () => void },
  lang: 'it' | 'en' = 'it',
): Listening | null {
  const C = ctor();
  if (!C) return null;
  active?.rec.abort();
  active?.finish(false);

  let finalText = '';
  let interim = '';
  let ended = false;
  let watch: ReturnType<typeof setTimeout> | undefined;
  let closing: ReturnType<typeof setTimeout> | undefined;
  let rec: Recognition;

  const finish = (keep: boolean) => {
    if (ended) return;
    ended = true;
    clearTimeout(watch);
    clearTimeout(closing);
    if (active?.rec === rec) active = null;
    const heard = (finalText.trim() || interim.trim()).replace(/\s+/g, ' ');
    if (keep && heard) handlers.onFinal(heard);
    handlers.onEnd();
  };

  const make = () => {
    const r = new C();
    r.lang = lang === 'en' ? 'en-GB' : 'it-IT';
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      let now = '';
      let gotFinal = false;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) {
          finalText += ` ${res[0].transcript}`;
          gotFinal = true;
        } else now += res[0].transcript;
      }
      interim = now;
      handlers.onPartial(`${finalText} ${interim}`.replace(/\s+/g, ' ').trim());
      // One sentence is all we listen for: once it is final, finish in a moment even if the browser never says "end".
      if (gotFinal) {
        clearTimeout(closing);
        closing = setTimeout(() => {
          try {
            rec.stop();
          } catch {
            /* already stopped */
          }
          finish(true);
        }, 700);
      }
    };
    r.onerror = (e) => {
      if (e.error !== 'aborted') handlers.onError(e.error);
      // Most browsers send "end" right after an error; some never do.
      clearTimeout(closing);
      closing = setTimeout(() => finish(e.error !== 'aborted'), 600);
    };
    r.onend = () => finish(true);
    return r;
  };

  rec = make();
  try {
    rec.start();
  } catch {
    // The previous recognition is still closing: one more try in a moment, with a fresh one.
    rec = make();
    setTimeout(() => {
      try {
        rec.start();
      } catch {
        handlers.onError('busy');
        finish(false);
      }
    }, 350);
  }
  // A sentence never takes this long: stop, and report the end ourselves if the browser stays quiet.
  watch = setTimeout(() => {
    try {
      rec.stop();
    } catch {
      /* already stopped */
    }
    closing = setTimeout(() => finish(true), 1500);
  }, 15000);
  active = { rec, finish };
  return {
    stop: () => {
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
      clearTimeout(closing);
      closing = setTimeout(() => finish(true), 1500);
    },
    abort: () => {
      try {
        rec.abort();
      } catch {
        /* already stopped */
      }
      finish(false);
    },
  };
}

const voices: Partial<Record<'it' | 'en', SpeechSynthesisVoice | null>> = {};
/** The device's nicest voice for the language (natural voices first when the device has them). */
function voiceFor(lang: 'it' | 'en'): SpeechSynthesisVoice | null {
  if (voices[lang] !== undefined) return voices[lang]!;
  const all = window.speechSynthesis.getVoices();
  const mine = all.filter((v) => v.lang?.toLowerCase().startsWith(lang));
  const pref =
    lang === 'en'
      ? ['Google UK English Female', 'Google US English', 'Serena', 'Kate', 'Samantha', 'Daniel', 'Microsoft Sonia', 'Microsoft Libby', 'Microsoft Aria', 'Microsoft Jenny']
      : ['Google italiano', 'Alice', 'Federica', 'Elsa', 'Isabella', 'Paola', 'Microsoft Elsa', 'Microsoft Isabella', 'Luca', 'Diego'];
  const v = pref.map((n) => mine.find((x) => x.name.includes(n))).find(Boolean) ?? mine.find((x) => x.localService) ?? mine[0] ?? null;
  if (all.length) voices[lang] = v;
  return v;
}
if (canSpeak())
  window.speechSynthesis.onvoiceschanged = () => {
    delete voices.it;
    delete voices.en;
  };

/** Plain words for the voice: no formatting, no emoji, arrows read as "poi". */
export function speakable(text: string): string {
  const num = String.raw`(\d+(?:[.,]\d+)*)`;
  return text
    .replace(/\*\*/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/^\s*(\d+)\.\s+/gm, '$1: ')
    .replace(/\s*→\s*/g, ', poi ')
    .replace(/:\s*\n/g, ': ')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(new RegExp(String.raw`\+\s?€\s?${num}`, 'g'), 'più $1 euro')
    .replace(new RegExp(String.raw`€\s?${num}`, 'g'), '$1 euro')
    .replace(new RegExp(String.raw`${num}\s?€`, 'g'), '$1 euro')
    .replace(/\s\+\s/g, ' e ')
    .replace(/\s=\s/g, ': ')
    // Names written in capitals are read as words, not spelled out.
    .replace(/\bAUDIOTEST\b/g, 'Audiotest')
    .replace(/\bVISTATEST\b/g, 'Vistatest')
    .replace(/\bODIENS\b/g, 'Odiens')
    .replace(/\bN\.\s?0?(\d)\b/g, 'numero $1')
    .replace(/\b(\d)\)\s/g, '$1: ')
    .replace(/\bDX\b/g, 'destro')
    .replace(/\bSX\b/g, 'sinistro')
    .replace(/\n+/g, '. ')
    .replace(/\s+/g, ' ')
    .replace(/\.\s*\./g, '.')
    .replace(/:\s*\./g, ':')
    .replace(/\s+([,.:;!?])/g, '$1')
    .trim();
}

/** Short pieces, one sentence or so each: Chrome stops a long utterance after about 15 seconds without saying so. */
function pieces(text: string): string[] {
  const out: string[] = [];
  for (const sentence of speakable(text).split(/(?<=[.!?:;])\s+/)) {
    let rest = sentence.trim();
    while (rest.length > 180) {
      const cut = rest.lastIndexOf(', ', 180);
      const at = cut > 60 ? cut + 1 : rest.lastIndexOf(' ', 180) > 60 ? rest.lastIndexOf(' ', 180) : 180;
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) out.push(rest);
  }
  return out;
}

let speech = 0;
let primed = false;

/**
 * iPhone and iPad speak only after the page has spoken once from a tap: a silent word, said when the microphone is
 * pressed, unlocks the voice for the answer that comes a moment later.
 */
export function primeSpeech() {
  if (primed || !canSpeak()) return;
  primed = true;
  try {
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    window.speechSynthesis.speak(u);
  } catch {
    /* not essential */
  }
}

/**
 * Says an answer aloud, piece by piece. Works every time: Chrome drops a new utterance spoken in the same instant as
 * cancelling the last one, so after a cancel it waits a moment; an answer interrupted by a newer one never reports
 * the end of the newer one.
 */
export function speak(text: string, handlers: { onStart?: () => void; onEnd?: () => void; lang?: 'it' | 'en' } = {}) {
  if (!canSpeak()) return;
  const synth = window.speechSynthesis;
  const id = ++speech;
  const busy = synth.speaking || synth.pending;
  if (busy) synth.cancel();
  const parts = pieces(text);
  if (!parts.length) return;
  const lang = handlers.lang ?? 'it';
  const v = voiceFor(lang);
  let started = false;
  const done = () => {
    if (id === speech) handlers.onEnd?.();
  };
  const say = (k: number) => {
    if (id !== speech) return;
    if (k >= parts.length) return done();
    const u = new SpeechSynthesisUtterance(parts[k]!);
    u.lang = lang === 'en' ? 'en-GB' : 'it-IT';
    if (v) u.voice = v;
    u.rate = 1.02;
    u.pitch = 1.05;
    u.onstart = () => {
      if (!started && id === speech) {
        started = true;
        handlers.onStart?.();
      }
    };
    u.onend = () => say(k + 1);
    u.onerror = (e) => (e.error === 'interrupted' || e.error === 'canceled' ? done() : say(k + 1));
    synth.speak(u);
    // Chrome on a computer can stay "paused" after the tab was in the background.
    if (synth.paused) synth.resume();
  };
  setTimeout(() => say(0), busy ? 180 : 0);
}

/** True while an answer is being said (or about to be). */
export const isSpeaking = () => canSpeak() && (window.speechSynthesis.speaking || window.speechSynthesis.pending);

export function stopSpeaking() {
  speech++;
  if (canSpeak() && (window.speechSynthesis.speaking || window.speechSynthesis.pending)) window.speechSynthesis.cancel();
}
