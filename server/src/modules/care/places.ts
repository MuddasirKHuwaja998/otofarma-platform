import { createRequire } from 'node:module';
import { z } from 'zod';
import { actorOf, typed, type App } from '../../context.js';

/**
 * Places of birth for the codice fiscale: every Italian comune since 1861 and every foreign country, with their
 * Belfiore codes and the dates they existed (ISTAT, Agenzia delle Entrate and Ministero dell'Interno/ANPR open data,
 * CC BY, packaged by @marketto/belfiore-connector-embedded, MIT). A person born in a comune that later merged keeps
 * that comune's code, so the search can be limited to places that existed on the date of birth.
 */

export interface BirthPlace {
  code: string;
  name: string;
  /** Province abbreviation for an Italian comune (NA), null for a country. */
  province: string | null;
  /** ISO country code for a foreign country, null for a comune. */
  country: string | null;
  from: string;
  to: string | null;
  key: string;
}

const require = createRequire(import.meta.url);
let cache: BirthPlace[] | null = null;
let byCode: Map<string, BirthPlace[]> | null = null;

const keyOf = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const day = (d: unknown) => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null);

async function load(): Promise<BirthPlace[]> {
  if (cache) return cache;
  const pkg = require('@marketto/belfiore-connector-embedded') as { belfioreConnector: { toArray(): Promise<Record<string, unknown>[]> } };
  const rows = await pkg.belfioreConnector.toArray();
  cache = rows
    .map((r) => {
      const to = day(r.expirationDate);
      return {
        code: String(r.belfioreCode).toUpperCase(),
        name: String(r.name),
        province: typeof r.province === 'string' ? r.province : null,
        country: typeof r.iso3166 === 'string' ? r.iso3166 : null,
        from: day(r.creationDate) ?? '1861-01-01',
        to: to && to >= '9999-01-01' ? null : to,
        key: keyOf(String(r.name)),
      };
    })
    .filter((p) => /^[A-Z]\d{3}$/.test(p.code));
  byCode = new Map();
  for (const p of cache) byCode.set(p.code, [...(byCode.get(p.code) ?? []), p]);
  return cache;
}

const activeOn = (p: BirthPlace, date: string | undefined) => !date || (p.from <= date && (!p.to || p.to >= date));

/** Places whose name starts with (then contains) the text, existing on the date given; comuni before countries. */
export async function searchBirthPlaces(q: string, date?: string, limit = 12): Promise<BirthPlace[]> {
  const all = await load();
  const k = keyOf(q);
  if (!k) return [];
  const starts: BirthPlace[] = [];
  const contains: BirthPlace[] = [];
  for (const p of all) {
    if (!activeOn(p, date)) continue;
    if (p.key.startsWith(k)) starts.push(p);
    else if (p.key.includes(k)) contains.push(p);
  }
  const rank = (a: BirthPlace, b: BirthPlace) => Number(!!a.country) - Number(!!b.country) || a.key.length - b.key.length || a.name.localeCompare(b.name, 'it');
  // The same name and code can appear for successive periods: keep one.
  const seen = new Set<string>();
  return [...starts.sort(rank), ...contains.sort(rank)].filter((p) => (seen.has(p.code + p.name) ? false : (seen.add(p.code + p.name), true))).slice(0, limit);
}

/** The place for a Belfiore code (the one existing on the date, when given). */
export async function birthPlaceByCode(code: string, date?: string): Promise<BirthPlace | null> {
  await load();
  const list = byCode!.get(code.toUpperCase()) ?? [];
  return list.find((p) => activeOn(p, date)) ?? (date ? null : (list[list.length - 1] ?? null));
}

/** "Napoli (NA)" or "Pakistan". */
export const placeLabel = (p: Pick<BirthPlace, 'name' | 'province'>) => (p.province ? `${p.name} (${p.province})` : p.name);

export function registerPlaceRoutes(app: App) {
  const r = typed(app);
  r.get(
    '/api/places/birth',
    { schema: { querystring: z.object({ q: z.string().trim().min(1).max(60), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }) } },
    async (req) => {
      actorOf(req);
      const items = await searchBirthPlaces(req.query.q, req.query.date);
      return { items: items.map((p) => ({ code: p.code, name: p.name, province: p.province, country: p.country, label: placeLabel(p) })) };
    },
  );
}
