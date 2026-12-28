/**
 * Voice for the assistant, with the browser's own speech services (no outside service, no cost):
 * listening (Chrome, Edge, Safari) and speaking with an Italian voice installed on the device.
 */

interface RecognitionAlternative {
  transcript: string;
  confidence?: number;
}
interface RecognitionResult extends ArrayLike<RecognitionAlternative> {
  isFinal: boolean;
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
  onstart?: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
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

/** Phones and tablets (their browsers listen one sentence at a time, and beep on their own when the mic opens). */
export const isHandheld = () =>
  typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
export const isAndroid = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

/** What the caller holds while listening: stop (keep what was heard) or abort (drop it). */
export interface Listening {
  stop: () => void;
  abort: () => void;
}

/** A sentence as heard, with the browser's other guesses at the same words (tried by Oto when the first makes no sense). */
export interface Heard {
  text: string;
  alternatives: string[];
}

/**
 * A sentence that stops on a word that cannot end it ("apri le…", "entra nel negozio…", "show me the…"): the person
 * is still thinking, so we wait for the rest instead of acting on half a command.
 */
const DANGLING =
  /(?:^|\s)(?:il|lo|la|le|i|gli|l|un|una|uno|di|del|dello|della|delle|dei|degli|nel|nello|nella|nelle|nei|negli|al|allo|alla|alle|ai|agli|a|ad|da|in|su|sul|sulla|per|con|e|o|che|poi|apri|aprimi|mostrami|fammi|portami|vai|entra|cerca|trova|dimmi|quanto|quante|quanti|quali|quale|negozio|farmacia|the|an|to|of|into|and|for|open|show|go|find|me|my|about)$/i;
export const dangling = (text: string) => DANGLING.test(text.trim().replace(/[.,!?;:…]+$/, ''));

/** The one recognition running on the page: browsers allow only one, and a second start fails silently. */
let active: { rec: Recognition; finish: (keep: boolean) => void } | null = null;

/**
 * Listens for one command and reports it once, with the browser's other guesses. Built to work every time, not only
 * the first: any earlier recognition is closed first; the end is reported exactly once, even when the browser never
 * sends its own "end"; the words heard so far count when the person stops before the browser marks them final (common
 * on phones); a start refused because the last one is still closing is tried again once.
 *
 * On a computer (Chrome, Edge) the browser listens continuously and we decide when the sentence is over: a short
 * moment after the last words, longer when the sentence stops on "le", "nel", "apri"… — so a pause to think in the
 * middle of a command does not cut it. Phones listen one sentence at a time (their continuous mode repeats words).
 */
export function listen(
  handlers: {
    /** The microphone is really open (before this, words would be lost). */
    onReady?: () => void;
    /** A voice is heard. */
    onSpeech?: () => void;
    onPartial: (text: string) => void;
    onFinal: (heard: Heard) => void;
    onError: (code: string) => void;
    onEnd: () => void;
  },
  lang: 'it' | 'en' = 'it',
  opts: { continuous?: boolean } = {},
): Listening | null {
  const C = ctor();
  if (!C) return null;
  active?.rec.abort();
  active?.finish(false);
  const continuous = opts.continuous ?? !isHandheld();

  /** Each final piece, with up to 4 guesses. */
  let segs: string[][] = [];
  let interim = '';
  let ended = false;
  let ready = false;
  let spoke = false;
  let watch: ReturnType<typeof setTimeout> | undefined;
  let closing: ReturnType<typeof setTimeout> | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let rec: Recognition;

  const clean = (t: string) => t.replace(/\s+/g, ' ').trim();
  const finalText = () => clean(segs.map((p) => p[0] ?? '').join(' '));
  const heard = (): Heard => {
    const text = finalText() || clean(interim);
    const alts: string[] = [];
    if (segs.length) {
      for (let k = 1; k < 4; k++) {
        const alt = clean(segs.map((p) => p[k] ?? p[0] ?? '').join(' '));
        if (alt && alt.toLowerCase() !== text.toLowerCase() && !alts.includes(alt)) alts.push(alt);
      }
    }
    return { text, alternatives: alts };
  };
  const markReady = () => {
    if (ready) return;
    ready = true;
    handlers.onReady?.();
  };
  const markSpeech = () => {
    if (spoke) return;
    spoke = true;
    markReady();
    handlers.onSpeech?.();
  };

  const finish = (keep: boolean) => {
    if (ended) return;
    ended = true;
    clearTimeout(watch);
    clearTimeout(closing);
    clearTimeout(settle);
    if (active?.rec === rec) active = null;
    const h = heard();
    if (keep && h.text) handlers.onFinal(h);
    handlers.onEnd();
  };
  const stopNow = () => {
    try {
      rec.stop();
    } catch {
      /* already stopped */
    }
  };

  const make = () => {
    const r = new C();
    r.lang = lang === 'en' ? 'en-GB' : 'it-IT';
    r.interimResults = true;
    r.continuous = continuous;
    r.maxAlternatives = 4;
    r.onstart = () => {
      // Chrome on a computer is ready at "start"; phones a moment later ("audiostart").
      if (!isHandheld()) markReady();
    };
    r.onaudiostart = markReady;
    r.onspeechstart = markSpeech;
    r.onresult = (e) => {
      markSpeech();
      // Rebuilt from all results each time: the same sentence whatever order the browser reports it in.
      const fin: string[][] = [];
      let now = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i]!;
        if (res.isFinal) {
          const guesses: string[] = [];
          for (let k = 0; k < Math.min(res.length, 4); k++) {
            const tr = clean(res[k]?.transcript ?? '');
            if (tr) guesses.push(tr);
          }
          if (guesses.length) fin.push(guesses);
        } else now += res[0]?.transcript ?? '';
      }
      segs = fin;
      interim = now;
      handlers.onPartial(clean(`${finalText()} ${interim}`));
      clearTimeout(settle);
      if (!continuous) {
        // One sentence: once it is final, finish in a moment even if the browser never says "end".
        if (segs.length && !interim.trim()) settle = setTimeout(() => (stopNow(), finish(true)), 700);
        return;
      }
      // Continuous: the sentence is over after a short quiet; longer if it stops on "le", "nel", "apri"…
      const wait = interim.trim() ? 2000 : dangling(finalText()) ? 1600 : 700;
      settle = setTimeout(() => {
        stopNow();
        finish(true);
      }, wait);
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
  // Nothing said for a while (9 s on a computer), or a sentence that never ends: stop, and report the end ourselves
  // if the browser stays quiet.
  const check = () => {
    if (ended) return;
    stopNow();
    closing = setTimeout(() => finish(true), 1500);
  };
  watch = setTimeout(() => (spoke && continuous ? (watch = setTimeout(check, 16000)) : check()), continuous ? 9000 : 15000);
  active = { rec, finish };
  return {
    stop: () => {
      stopNow();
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

// ---------------------------------------------------------------------------------------------------------------
// Little sounds for hands-free use: the mic is open, the command was heard, the mic is resting. Soft and short.

let audio: AudioContext | null = null;
/** Made on the first tap (browsers allow sound only after one). */
export function primeChime() {
  if (audio || typeof window === 'undefined') return;
  try {
    const A = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (A) audio = new A();
  } catch {
    audio = null;
  }
}
export function chime(kind: 'ready' | 'got' | 'pause') {
  // Android beeps by itself when the mic opens; one sound is enough.
  if (!audio || (kind === 'ready' && isAndroid())) return;
  try {
    if (audio.state === 'suspended') void audio.resume();
    const notes = kind === 'ready' ? [740, 988] : kind === 'got' ? [1046] : [784, 587];
    const t0 = audio.currentTime + 0.01;
    notes.forEach((hz, i) => {
      const o = audio!.createOscillator();
      const g = audio!.createGain();
      o.type = 'sine';
      o.frequency.value = hz;
      const at = t0 + i * 0.085;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(kind === 'got' ? 0.035 : 0.05, at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      o.connect(g).connect(audio!.destination);
      o.start(at);
      o.stop(at + 0.18);
    });
  } catch {
    /* sound is a nicety */
  }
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
  let finished = false;
  let guard: ReturnType<typeof setTimeout> | undefined;
  const done = () => {
    if (finished) return;
    finished = true;
    clearTimeout(guard);
    if (id === speech) handlers.onEnd?.();
  };
  if (!parts.length) {
    setTimeout(done, 0);
    return;
  }
  const lang = handlers.lang ?? 'it';
  const v = voiceFor(lang);
  let started = false;
  // Some browsers never report the end of an answer: after the time it takes to say it, it counts as said.
  guard = setTimeout(
    () => {
      if (id === speech && (synth.speaking || synth.pending)) synth.cancel();
      done();
    },
    parts.join(' ').length * 85 + 4000,
  );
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
