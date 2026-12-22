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

/** Starts listening in Italian; calls back with the words heard so far and, at the end, the final sentence. */
export function listen(handlers: { onPartial: (text: string) => void; onFinal: (text: string) => void; onError: (code: string) => void; onEnd: () => void }): Recognition | null {
  const C = ctor();
  if (!C) return null;
  const r = new C();
  r.lang = 'it-IT';
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  let finalText = '';
  r.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i]!;
      if (res.isFinal) finalText += res[0].transcript;
      else interim += res[0].transcript;
    }
    handlers.onPartial((finalText + ' ' + interim).trim());
  };
  r.onerror = (e) => handlers.onError(e.error);
  r.onend = () => {
    if (finalText.trim()) handlers.onFinal(finalText.trim());
    handlers.onEnd();
  };
  try {
    r.start();
  } catch {
    return null;
  }
  return r;
}

let voice: SpeechSynthesisVoice | null = null;
function italianVoice(): SpeechSynthesisVoice | null {
  if (voice) return voice;
  const all = window.speechSynthesis.getVoices();
  const it = all.filter((v) => v.lang?.toLowerCase().startsWith('it'));
  // The nicer, natural voices first when the device has them.
  const pref = ['Google italiano', 'Alice', 'Federica', 'Elsa', 'Isabella', 'Paola', 'Microsoft Elsa', 'Microsoft Isabella', 'Luca', 'Diego'];
  voice = pref.map((n) => it.find((v) => v.name.includes(n))).find(Boolean) ?? it.find((v) => v.localService) ?? it[0] ?? null;
  return voice;
}
if (canSpeak()) window.speechSynthesis.onvoiceschanged = () => (voice = null);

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

export function speak(text: string, handlers: { onStart?: () => void; onEnd?: () => void } = {}) {
  if (!canSpeak()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(speakable(text));
  u.lang = 'it-IT';
  const v = italianVoice();
  if (v) u.voice = v;
  u.rate = 1.02;
  u.pitch = 1.05;
  u.onstart = () => handlers.onStart?.();
  u.onend = () => handlers.onEnd?.();
  u.onerror = () => handlers.onEnd?.();
  synth.speak(u);
}

export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel();
}
