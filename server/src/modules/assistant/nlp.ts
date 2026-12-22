/**
 * Text understanding for the assistant, CPU only and without outside services: Italian (and some English) is folded,
 * corrected for typos against the knowledge base's own words, mapped through a synonym list (so "test dell'udito",
 * "audio test" and "hearing test" all become AUDIOTEST), cleared of filler words and reduced to light stems.
 * Both the knowledge base and every question go through the same steps, so they always meet on the same words.
 */

/** Lower case, no accents, apostrophes and punctuation as spaces. "Com'è l'AUDIOTEST?" → "com e l audiotest". */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’'`´]/g, ' ')
    .replace(/[^a-z0-9€]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words that carry no meaning for matching (Italian and English). "come", "dove", "cosa" are here on purpose. */
export const STOPWORDS = new Set(
  (
    // Italian
    'a ad al allo ai agli all alla alle anche ancora avere ce c che chi ci cio co col coi come con contro cosa cose cui da dal dallo dai dagli dall dalla dalle de dei del dell della delle dello degli devo deve devi dovrei di do dove e ed ecco era eri ero essere fa faccio fai fare far gli ha hai hanno ho i il in io la le lei li lo loro lui ma me mi mia mie miei mio molto ne nei nel nell nella nelle nello negli no noi nostro nostra o od per perche pero piu po poi posso puoi puo potrei qua qual quale quali qualche quel quella quelle quello quelli questo questa questi queste qui se sei si sia sono sta stai stanno sto su sul sull sulla sulle sullo sui sugli suo sua suoi sue te ti tra tu tua tue tuo tuoi un una uno vi voi vorrei voglio vuoi vuole gia mai sempre allora dunque cioe quindi tipo magari proprio bene ok okay okey ehm uhm boh dimmi dica dici mostrami spiegami spiega aiutami aiuto sapere so sai capire riesco riesci possibile modo serve servono bisogna occorre esattamente esatto per favore favore prego grazie scusa scusami salve ciao va tutto tutta tutti tutte troppo troppa dentro proprio mio miei sistema senti ascolta guarda ehi eh quanto quanta quanti quante much many' +
    ' ' +
    // English
    'a an and are as at be can could do does for from how i if in into is it its me my of on or please should show tell the this that to use using want what where which who why will with would you your'
  ).split(' '),
);

/** A light stemmer for Italian and English: strips the common endings so that "registrare", "registrato" and "registro" meet. */
export function stem(w: string): string {
  if (w.length <= 3 || /^\d/.test(w) || w.startsWith('_')) return w;
  // English plurals and verb forms first (only on words that do not end in a vowel, i.e. not Italian).
  if (/(ing|ed)$/.test(w) && w.length > 5) w = w.replace(/(ing|ed)$/, '');
  else if (/[^aeious]s$/.test(w) && w.length > 4) w = w.slice(0, -1);
  // Superlatives: "lentissimo" → "lent", "utilissima" → "util".
  if (/issim[oaie]$/.test(w) && w.length > 8) w = w.replace(/issim[oaie]$/, '');
  const suffixes = ['azioni', 'azione', 'zioni', 'zione', 'amento', 'amenti', 'imento', 'imenti', 'mente', 'ando', 'endo', 'ato', 'ata', 'ati', 'ate', 'ito', 'ita', 'iti', 'ite', 'uto', 'uta', 'uti', 'ute', 'are', 'ere', 'ire', 'ano', 'ono', 'iamo', 'ava', 'avo', 'eva', 'ero'];
  for (const s of suffixes) {
    if (w.endsWith(s) && w.length - s.length >= 4) {
      w = w.slice(0, -s.length);
      break;
    }
  }
  if (/[aeiou]$/.test(w) && w.length > 4) w = w.slice(0, -1);
  if (/[aeiou]$/.test(w) && w.length > 5) w = w.slice(0, -1);
  return w;
}

/** Damerau–Levenshtein distance, stopping early once it is over `max`. */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2 = new Array<number>(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let cur = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2]! + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    for (let j = 0; j <= b.length; j++) prev2[j] = prev[j]!;
    [prev, cur] = [cur, prev];
  }
  return prev[b.length]!;
}

/** Character trigrams of a string, for fuzzy similarity of whole phrases. */
export function trigrams(s: string): Set<string> {
  const t = new Set<string>();
  const p = ` ${s} `;
  for (let i = 0; i < p.length - 2; i++) t.add(p.slice(i, i + 3));
  return t;
}

export function dice(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return (2 * n) / (a.size + b.size);
}

export interface Lexicon {
  /** Phrase (folded) → canonical token, longest phrases first. */
  phrases: [string, string][];
  phraseMap: Map<string, string>;
  phraseRe: RegExp | null;
  /** Every word the knowledge base and the synonyms know, with how often it appears. */
  vocab: Map<string, number>;
  /** Vocabulary words by first letter, for quick typo correction. */
  byFirst: Map<string, string[]>;
  /** Stems of the vocabulary: a word with a known stem is a form of a known word, not a typo. */
  stems?: Set<string>;
  /** Stem → one-word synonym with that stem, so other forms of the word map to the same meaning. */
  stemSynonym?: Map<string, string>;
}

/** Builds the synonym phrases and the vocabulary used for typo correction. */
export function buildLexicon(synonyms: Record<string, string[]>, texts: string[]): Lexicon {
  const phrases: [string, string][] = [];
  for (const [canon, list] of Object.entries(synonyms)) {
    const token = `_${fold(canon).replace(/\s+/g, '')}`;
    for (const v of [canon, ...list]) {
      const f = fold(v);
      if (f) phrases.push([f, token]);
    }
  }
  phrases.sort((a, b) => b[0].length - a[0].length);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const phraseRe = phrases.length ? new RegExp(`(?<![a-z0-9])(${phrases.map((p) => esc(p[0])).join('|')})(?![a-z0-9])`, 'g') : null;
  const vocab = new Map<string, number>();
  const add = (s: string) => {
    for (const w of fold(s).split(' ')) if (w.length >= 3 && !/^\d+$/.test(w)) vocab.set(w, (vocab.get(w) ?? 0) + 1);
  };
  for (const t of texts) add(t);
  for (const [f] of phrases) add(f);
  const byFirst = new Map<string, string[]>();
  for (const w of vocab.keys()) {
    const k = w[0]!;
    if (!byFirst.has(k)) byFirst.set(k, []);
    byFirst.get(k)!.push(w);
  }
  const stems = new Set([...vocab.keys()].filter((w) => w.length >= 4).map(stem).filter((x) => x.length >= 4));
  const stemSynonym = new Map<string, string>();
  for (const [f, tok] of phrases) {
    if (f.includes(' ') || f.length < 5) continue;
    const st = stem(f);
    const seen = stemSynonym.get(st);
    // Only when every one-word synonym with this stem means the same thing.
    if (seen === undefined) stemSynonym.set(st, f);
    else if (phrases.find((p) => p[0] === seen)?.[1] !== tok) stemSynonym.set(st, '');
  }
  for (const [k, v] of stemSynonym) if (!v) stemSynonym.delete(k);
  return { phrases, phraseMap: new Map(phrases.map(([f, t]) => [f, t] as [string, string]).reverse()), phraseRe, vocab, byFirst, stems, stemSynonym };
}

/** Italian word endings: two words that differ only by these are forms of one word, not a typo. */
const ENDINGS = /(?:ando|endo|arsi|ato|ata|ati|ate|ito|ita|iti|ite|uto|uta|are|ere|ire|ami|emi|imi|ano|ono|ava|evo|a|e|i|o)$/;
const rootOf = (w: string) => w.replace(ENDINGS, '');

/** The closest known word, if the typo is small enough to be sure (one letter for short words, two for long ones). */
export function correctWord(w: string, lex: Lexicon): string {
  if (w.length < 4 || lex.vocab.has(w) || STOPWORDS.has(w) || /^\d/.test(w)) return w;
  // Another form of a one-word synonym reads as that synonym ("signor" → "signora", a customer).
  const syn = lex.stemSynonym?.get(stem(w));
  if (syn) return syn;
  // A known stem means it is a form of a known word ("presentato", "ordino"): the stemmer handles it.
  if (lex.stems?.has(stem(w))) return w;
  const max = w.length >= 8 ? 2 : 1;
  let best = w;
  let bestD = max + 1;
  let bestF = 0;
  // Same first letter first (almost every typo keeps it), then everything for very short lists.
  const pools = [lex.byFirst.get(w[0]!) ?? []];
  for (const pool of pools) {
    for (const v of pool) {
      // Two letters apart only by changing letters, not by dropping two ("capitale" is not a typo of "capite").
      if (Math.abs(v.length - w.length) > 1) continue;
      // Another form of the same word ("presentato" / "presentami") is a different word, not a typo, unless that form
      // is itself a known synonym ("signor" → "signora", a customer).
      if (rootOf(v) === rootOf(w) && v !== w && !lex.phraseMap.has(v)) continue;
      // Short words are only corrected for swapped letters ("frima" → "firma"): "vinto" must not become "visto".
      if (w.length < 6 && (v.length !== w.length || [...v].sort().join('') !== [...w].sort().join(''))) continue;
      const d = editDistance(w, v, max);
      const f = lex.vocab.get(v) ?? 0;
      if (d < bestD || (d === bestD && f > bestF)) {
        best = v;
        bestD = d;
        bestF = f;
      }
    }
  }
  return bestD <= max ? best : w;
}

export interface Analysed {
  /** The folded text after typo correction and synonyms (stopwords kept): for showing and for phrase similarity. */
  text: string;
  /** Content words, stemmed, synonyms as single tokens. */
  tokens: string[];
  /** Content words before stemming, joined: for trigram similarity. */
  core: string;
  trigrams: Set<string>;
  /** Words that were corrected (typo → known word). */
  corrected: [string, string][];
  /** Words the knowledge base does not know at all, even after correction. */
  unknown: string[];
}

/** Runs a text through every step. `correct` is off for the knowledge base itself (its words are the reference). */
export function analyse(text: string, lex: Lexicon, correct = true): Analysed {
  const corrected: [string, string][] = [];
  let words = fold(text).split(' ').filter(Boolean);
  if (correct) {
    words = words.map((w) => {
      const c = correctWord(w, lex);
      if (c !== w) corrected.push([w, c]);
      return c;
    });
  }
  let joined = words.join(' ');
  if (lex.phraseRe) joined = joined.replace(lex.phraseRe, (m) => lex.phraseMap.get(m) ?? m);
  const content = joined.split(' ').filter((w) => w && !STOPWORDS.has(w));
  const unknown = correct ? content.filter((w) => !w.startsWith('_') && w.length >= 3 && !lex.vocab.has(w) && !/^\d+$/.test(w)) : [];
  const tokens = [...new Set(content.map(stem))];
  const core = content.join(' ');
  return { text: joined, tokens, core, trigrams: trigrams(core), corrected, unknown };
}
