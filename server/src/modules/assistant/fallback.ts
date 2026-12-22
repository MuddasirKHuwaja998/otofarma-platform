import type { Hit } from './engine.js';

/**
 * The confidence rules (rule-based, no guessing): answer only when the best match is clearly good and clearly ahead
 * of the next one; offer the two closest when two different answers are equally likely; show a few suggestions when
 * the match is weak; and say so politely, logging the question, when nothing fits.
 */

export const THRESHOLDS = {
  /** At or above: confident enough to answer. */
  high: 0.5,
  /** Below: no reliable match at all. */
  low: 0.4,
  /** How far ahead the best answer must be of a different one to answer straight away. */
  margin: 0.07,
  /** So good that a close second does not matter. */
  sure: 0.86,
} as const;

export type Decision =
  | { kind: 'answer'; hit: Hit }
  | { kind: 'clarify'; options: Hit[] }
  | { kind: 'suggest'; options: Hit[] }
  | { kind: 'none'; options: Hit[] };

export function decide(hits: Hit[]): Decision {
  const [top, ...rest] = hits;
  // Too little of the question is explained by anything we know: better to say so than to suggest something unrelated.
  if (top && top.score < THRESHOLDS.high && top.cover < 0.45) return { kind: 'none', options: [] };
  if (!top || top.score < THRESHOLDS.low) return { kind: 'none', options: hits.filter((h) => h.score >= THRESHOLDS.low * 0.95).slice(0, 3) };
  const second = rest.find((h) => h.entry.id !== top.entry.id);
  const gap = second ? top.score - second.score : 1;
  if (top.score >= THRESHOLDS.high && (gap >= THRESHOLDS.margin || (top.score >= THRESHOLDS.sure && gap >= 0.025))) return { kind: 'answer', hit: top };
  // Two different answers almost equally likely: ask which one, instead of picking at random (three if a third is as close).
  if (top.score >= THRESHOLDS.high && second) {
    const third = rest.find((h) => h.entry.id !== top.entry.id && h.entry.id !== second.entry.id);
    if (third && top.score - third.score < THRESHOLDS.margin) return { kind: 'suggest', options: [top, second, third] };
    return { kind: 'clarify', options: [top, second] };
  }
  return { kind: 'suggest', options: hits.filter((h) => h.score >= THRESHOLDS.low * 0.85).slice(0, 3) };
}

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

/** What the assistant says around a decision. {name} is the person's first name. */
export const LINES = {
  clarify: ['Vuoi sapere di una di queste due cose?', 'Ho due risposte possibili: quale ti serve?', 'Intendi questo o quest’altro?'],
  suggest: ['Non sono sicuro di aver capito bene. Forse intendevi:', 'Credo tu stia cercando una di queste:', 'Ci sono vicino, ma voglio essere sicuro. Intendi una di queste?'],
  none: [
    'Mi dispiace, {name}: su questo non ho una risposta sicura e preferisco non inventare.',
    'Questa non la so ancora, {name}. Non voglio darti un’informazione sbagliata.',
    'Su questo non ho una risposta affidabile, mi spiace.',
  ],
  noneLogged: 'Ho segnalato la domanda alla sede, così la aggiungiamo alle mie risposte.',
  noneHelp: 'Prova a dirmelo con altre parole (per esempio cosa vuoi fare e in quale sezione), oppure scegli un argomento:',
  outOfScope: [
    'Posso aiutarti solo con la piattaforma Otofarma: pazienti, AUDIOTEST, VISTATEST, teleaudiologia, contratti ODIENS, consegne, materiali e sede.',
    'Di questo non mi occupo, {name}: sono l’assistente della piattaforma Otofarma. Su pazienti, test, contratti ODIENS o consegne invece ti aiuto volentieri.',
  ],
  empty: 'Dimmi pure cosa ti serve: per esempio “come registro un paziente” o “come faccio il test dell’udito”.',
  rejected: 'Va bene. Dimmelo con altre parole: cosa vuoi fare e in quale sezione? Così trovo la risposta giusta.',
  related: 'Ti può servire anche:',
  next: 'Dopo questo, di solito serve:',
  nothingMore: 'Su questo ti ho detto tutto quello che so. Vuoi chiedermi altro?',
  answerLead: ['Certo, {name}.', 'Ecco, {name}.', 'Te lo spiego subito, {name}.', 'Volentieri, {name}.'],
} as const;

export function say(line: string, name: string): string {
  let s = name ? line.replace(/\{name\}/g, name) : line.replace(/\{name\},\s*/g, '').replace(/,?\s*\{name\}/g, '');
  s = s.replace(/,\s*([,:!.?])/g, '$1');
  s = s.replace(/\s+([,.:!?])/g, '$1').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export const sayOne = (lines: readonly string[], name: string) => say(pick(lines), name);
