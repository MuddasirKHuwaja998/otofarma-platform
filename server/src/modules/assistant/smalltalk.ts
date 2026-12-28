import fs from 'node:fs';
import path from 'node:path';
import { ASSISTANT_DIR } from './knowledge.js';
import { fold, STOPWORDS } from './nlp.js';

/**
 * A little conversation (Miko, December 2026: "a little hi, hello, how are you, come va"): greetings, thanks, who are
 * you… in Italian and English. From smalltalk.json, so the lines can be changed without touching code.
 */

interface RuleFile {
  id: string;
  patterns: string[];
  replies: string[];
  /** The same lines in English (said when the person writes or speaks English). */
  replies_en?: string[];
  /** Only when the message is nothing but this (no real question in it). */
  alone?: boolean;
}
export interface SmallTalkRule extends Omit<RuleFile, 'patterns'> {
  patterns: RegExp[];
}

let rules: SmallTalkRule[] | null = null;
export function smallTalkRules(): SmallTalkRule[] {
  if (!rules) {
    const raw = JSON.parse(fs.readFileSync(path.join(ASSISTANT_DIR, 'smalltalk.json'), 'utf8')) as RuleFile[];
    rules = raw.map((r) => ({ ...r, patterns: r.patterns.map((p) => new RegExp(p)) }));
  }
  return rules;
}

/** The words of a folded text that are not filler. */
const contentWords = (folded: string) => folded.split(' ').filter((w) => w && !STOPWORDS.has(w));

export interface SmallTalkMatch {
  rule: SmallTalkRule;
  /** What is left of the message once the small talk is taken out (may hold a real question). */
  rest: string;
}

/** A greeting at the start ("ciao, come registro…"): returns the rest of the message. */
export function stripGreeting(text: string): { greeted: boolean; rest: string; word: string | null } {
  let f = fold(text);
  let greeted = false;
  let word: string | null = null;
  const greet = smallTalkRules().find((r) => r.id === 'greet')!;
  // "Ehi ciao", "ciao buongiorno": take every greeting off the front.
  for (let i = 0; i < 3; i++) {
    const m = greet.patterns.map((re) => f.match(re)).find((x) => x && x.index === 0 && x[0].length);
    if (!m) break;
    greeted = true;
    word ??= replyGreeting(m[0]);
    f = f.slice(m[0].length).trim();
  }
  return { greeted, rest: f, word };
}

/** Greet back the way the person greeted ("buongiorno" → "Buongiorno", "ciao" → "Ciao"), else by the time of day. */
function replyGreeting(said: string): string | null {
  const f = said.trim();
  if (/\bbuongiorno|\bbuon giorno|\bgood morning/.test(f)) return 'Buongiorno';
  if (/\bbuonasera|\bbuona sera|\bgood evening/.test(f)) return 'Buonasera';
  if (/\bbuon pomeriggio|\bgood afternoon/.test(f)) return 'Buon pomeriggio';
  if (/\b(ciao|salve|hey|hi|hello|ehi|ehila)\b/.test(f)) return 'Ciao';
  return null;
}

/** The small-talk rule a message is, if any. Rules marked "alone" only count when nothing else is asked. */
export function matchSmallTalk(text: string, isQuestion: (rest: string) => boolean = (rest) => contentWords(rest).length > 0): SmallTalkMatch | null {
  const f = fold(text);
  if (!f) return null;
  for (const rule of smallTalkRules()) {
    if (rule.id === 'greet') continue;
    for (const re of rule.patterns) {
      const m = f.match(re);
      if (!m) continue;
      const rest = (f.slice(0, m.index) + ' ' + f.slice((m.index ?? 0) + m[0].length)).replace(/\s+/g, ' ').trim();
      if (rule.alone && isQuestion(rest)) continue;
      return { rule, rest };
    }
  }
  return null;
}

/** "Buongiorno", "Buon pomeriggio" or "Buonasera" (or the English ones), by the time in Italy. */
export function greetingNow(now = new Date(), lang: 'it' | 'en' = 'it'): string {
  const h = Number(new Intl.DateTimeFormat('it-IT', { hour: 'numeric', hour12: false, timeZone: 'Europe/Rome' }).format(now));
  if (lang === 'en') return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  return h < 12 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera';
}

export function fillSmallTalk(line: string, name: string, now = new Date(), lang: 'it' | 'en' = 'it'): string {
  const loc = lang === 'en' ? 'en-GB' : 'it-IT';
  const time = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }).format(now);
  const date = new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Rome' }).format(now);
  let s = line.replace(/\{greeting\}/g, greetingNow(now, lang)).replace(/\{time\}/g, time).replace(/\{date\}/g, date);
  s = name ? s.replace(/\{name\}/g, name) : s.replace(/\s*\{name\}/g, '').replace(/,\s*([,:!.?])/g, '$1');
  return s.replace(/\s+([,.:!?])/g, '$1').trim();
}
