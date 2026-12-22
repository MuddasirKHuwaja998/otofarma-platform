import { analyse, buildLexicon, dice, type Analysed, type Lexicon } from './nlp.js';
import type { Audience, KbEntry, Knowledge } from './knowledge.js';

/**
 * Finds the knowledge-base entries closest to a question. Every way of asking an entry is compared with the question
 * on two levels: the meaningful words they share, weighted by how rare (telling) each word is, and the similarity of
 * the letters (so plurals, half-words and small slips still count). The best way of asking gives the entry's score.
 */

/** Tokens that mark the kind of question (from synonyms.json). */
const MARKERS = new Set(['_howto', '_whatis', '_where', '_why', '_when']);

interface Utterance {
  entry: KbEntry;
  a: Analysed;
  weight: number;
}

export interface Hit {
  entry: KbEntry;
  score: number;
  /** The way of asking that matched best. */
  matched: string;
  /** How much of the question this entry explains (0–1), across its questions and its answer. */
  cover: number;
}

export class Engine {
  readonly lex: Lexicon;
  readonly entries: KbEntry[];
  readonly byId: Map<string, KbEntry>;
  private utterances: Utterance[] = [];
  /** Every meaningful word of an entry (its questions at full weight, its answer at half), for whole-entry coverage. */
  private bags = new Map<string, Map<string, number>>();
  private idf = new Map<string, number>();
  private maxIdf = 1;
  readonly questionCount: number;

  constructor(k: Knowledge) {
    this.entries = k.entries;
    this.byId = new Map(k.entries.map((e) => [e.id, e]));
    const texts = k.entries.flatMap((e) => [e.title, ...e.q]);
    this.lex = buildLexicon(k.synonyms, texts);
    const df = new Map<string, number>();
    for (const e of k.entries) {
      const seen = new Set<string>();
      for (const q of [e.title, ...e.q]) {
        const a = analyse(q, this.lex, false);
        if (!a.tokens.length) continue;
        this.utterances.push({ entry: e, a, weight: q === e.title ? 0.97 : 1 });
        for (const t of a.tokens) seen.add(t);
      }
      for (const t of seen) df.set(t, (df.get(t) ?? 0) + 1);
      const bag = new Map<string, number>();
      for (const t of seen) bag.set(t, 1);
      for (const t of analyse(e.a.replace(/\*\*/g, ''), this.lex, false).tokens) if (!bag.has(t)) bag.set(t, 0.5);
      this.bags.set(e.id, bag);
    }
    const n = k.entries.length;
    for (const [t, d] of df) this.idf.set(t, Math.log(1 + n / d));
    this.maxIdf = Math.log(1 + n);
    this.questionCount = k.entries.reduce((s, e) => s + e.q.length, 0);
  }

  /** How telling a word is; words the knowledge base never uses count as fully telling (so they lower the match). */
  weightOf(t: string): number {
    return this.idf.get(t) ?? this.maxIdf;
  }

  private bagHits(id: string, tokens: string[]): boolean {
    const bag = this.bags.get(id);
    return !!bag && tokens.some((t) => bag.has(t));
  }

  analyse(text: string): Analysed {
    return analyse(text, this.lex, true);
  }

  /** True when the question shares at least one meaningful word with the knowledge base. */
  knowsAny(a: Analysed): boolean {
    return a.tokens.some((t) => this.idf.has(t));
  }

  search(a: Analysed, opts: { audience: Audience; area?: string | null; limit?: number }): Hit[] {
    if (!a.tokens.length) return [];
    const wq = a.tokens.reduce((s, t) => s + this.weightOf(t), 0);
    const qset = new Set(a.tokens);
    const best = new Map<string, Hit>();
    for (const u of this.utterances) {
      let wi = 0;
      for (const t of u.a.tokens) if (qset.has(t)) wi += this.weightOf(t);
      const ch = dice(a.trigrams, u.a.trigrams);
      if (wi === 0 && ch < 0.45 && !this.bagHits(u.entry.id, a.tokens)) continue;
      const wu = u.a.tokens.reduce((s, t) => s + this.weightOf(t), 0);
      const covQ = wi / wq;
      const covU = wu ? wi / wu : 0;
      // The question's own words matter a little more than the entry's extra words.
      const f = covQ + covU ? (1.6 * covQ * covU) / (0.6 * covQ + covU) : 0;
      let s = (0.78 * f + 0.22 * ch) * u.weight;
      const e = u.entry;
      if (opts.area && e.area === opts.area) s += 0.035;
      if (e.aud.length && !e.aud.includes(opts.audience) && !(opts.audience === 'owner')) s *= 0.9;
      const prev = best.get(e.id);
      if (!prev || s > prev.score) best.set(e.id, { entry: e, score: Math.min(1, s), matched: u.a.core, cover: 0 });
    }
    // Whole-entry coverage: how much of the question the entry explains, across all its questions and its answer.
    // "How to / what is / where" markers say what kind of question it is, not what it is about: not counted here.
    const topic = a.tokens.filter((t) => !MARKERS.has(t));
    const wt = topic.reduce((sum, t) => sum + this.weightOf(t), 0);
    for (const h of best.values()) {
      const bag = this.bags.get(h.entry.id)!;
      let w = 0;
      let wAll = 0;
      for (const t of a.tokens) wAll += (bag.get(t) ?? 0) * this.weightOf(t);
      for (const t of topic) w += (bag.get(t) ?? 0) * this.weightOf(t);
      h.cover = wt ? w / wt : wAll / wq;
      const cover = wAll / wq;
      h.score = Math.min(1, 0.68 * h.score + 0.32 * cover);
    }
    return [...best.values()].sort((x, y) => y.score - x.score).slice(0, opts.limit ?? 6);
  }
}
