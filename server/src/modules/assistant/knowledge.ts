import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/**
 * The knowledge base: plain JSON files in server/assets/assistant/kb, one per area of the platform. Each entry is one
 * thing a person may want to know, with many ways of asking it, one answer, and where it lives in the menu.
 * Anyone can improve the assistant by editing these files: no code changes needed.
 */

export const AUDIENCES = ['shop', 'hq', 'owner'] as const;
export type Audience = (typeof AUDIENCES)[number];

const Entry = z.object({
  id: z.string().regex(/^[a-z0-9_.-]+$/),
  /** The area of the platform (matches the page the person is on, for a small boost). */
  area: z.string(),
  /** Who it is for; empty means everybody. */
  aud: z.array(z.enum(AUDIENCES)).default([]),
  /** Short title, used for suggestions ("Forse intendevi…"). */
  title: z.string().min(3),
  /** Ways of asking it. */
  q: z.array(z.string().min(2)).min(3),
  /** The answer, in Italian. **bold**, "- " bullets and "1. " steps are shown as such. {name} and {shop} are filled in. */
  a: z.string().min(10),
  /** A longer explanation, for "spiegami meglio". */
  more: z.string().optional(),
  /** A button that opens the right page. */
  go: z.object({ to: z.string().startsWith('/'), label: z.string() }).optional(),
  /** Related entries, offered after the answer. */
  rel: z.array(z.string()).default([]),
  /** A dynamic answer worked out on the server (who am I, which shop…). */
  dyn: z.string().optional(),
});
/** The English side of an entry (kb-en/*.json, same id): what is shown when the person writes or speaks English. */
const EnEntry = z.object({
  id: z.string(),
  title: z.string().min(3),
  a: z.string().min(10),
  more: z.string().optional(),
  /** The label of the button that opens the page (the page itself is the Italian entry's). */
  go: z.string().optional(),
});
export type KbEnglish = Omit<z.infer<typeof EnEntry>, 'id'>;
export type KbEntry = z.infer<typeof Entry> & { en?: KbEnglish };

const here = path.dirname(fileURLToPath(import.meta.url));
export const ASSISTANT_DIR = path.resolve(here, '..', '..', '..', 'assets', 'assistant');

export interface Knowledge {
  entries: KbEntry[];
  synonyms: Record<string, string[]>;
}

let cached: Knowledge | null = null;

export function loadKnowledge(dir = ASSISTANT_DIR): Knowledge {
  if (cached && dir === ASSISTANT_DIR) return cached;
  const kbDir = path.join(dir, 'kb');
  const entries: KbEntry[] = [];
  for (const f of fs.readdirSync(kbDir).filter((x) => x.endsWith('.json')).sort()) {
    const raw = JSON.parse(fs.readFileSync(path.join(kbDir, f), 'utf8')) as unknown[];
    raw.forEach((e, i) => {
      const r = Entry.safeParse(e);
      if (!r.success) throw new Error(`assistant kb ${f} #${i}: ${r.error.issues[0]?.path.join('.')} ${r.error.issues[0]?.message}`);
      entries.push(r.data);
    });
  }
  const ids = new Set<string>();
  for (const e of entries) {
    if (ids.has(e.id)) throw new Error(`assistant kb: duplicate id ${e.id}`);
    ids.add(e.id);
  }
  for (const e of entries) for (const r of e.rel) if (!ids.has(r)) throw new Error(`assistant kb: ${e.id} relates to unknown ${r}`);
  // English answers, by id.
  const enDir = path.join(dir, 'kb-en');
  if (fs.existsSync(enDir)) {
    const byId = new Map(entries.map((e) => [e.id, e]));
    for (const f of fs.readdirSync(enDir).filter((x) => x.endsWith('.json')).sort()) {
      const raw = JSON.parse(fs.readFileSync(path.join(enDir, f), 'utf8')) as unknown[];
      raw.forEach((x, i) => {
        const r = EnEntry.safeParse(x);
        if (!r.success) throw new Error(`assistant kb-en ${f} #${i}: ${r.error.issues[0]?.path.join('.')} ${r.error.issues[0]?.message}`);
        const target = byId.get(r.data.id);
        if (!target) throw new Error(`assistant kb-en ${f}: unknown id ${r.data.id}`);
        const { id: _id, ...en } = r.data;
        target.en = en;
      });
    }
  }
  const synonyms = JSON.parse(fs.readFileSync(path.join(dir, 'synonyms.json'), 'utf8')) as Record<string, string[]>;
  const k = { entries, synonyms };
  if (dir === ASSISTANT_DIR) cached = k;
  return k;
}
