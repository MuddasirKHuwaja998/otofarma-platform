import { aliasedTable, and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { dealParties, deals, dealSites, intakeSubmissions, regions, users } from '../../db/schema.js';
import { dealVisibility, requirePermission } from '../../lib/access.js';
import { BUSINESS_LABELS, DEAL_MODEL_LABELS, SPACE_LABELS, SPACE_TYPE_LABELS, STATUS_LABELS, label } from '../../lib/labels.js';
import { audit, todayIn } from '../../lib/platform.js';
import { buildCsv, buildXlsx, type Cell, type XlsxColumn } from '../../lib/xlsx.js';
import { DealListQuery, dealListConditions } from './routes.js';

const MAX_ROWS = 5000;

interface Payload {
  shop?: { businessTypeOther?: string; ownerFirstName?: string; ownerLastName?: string; email?: string; phone?: string; taxCode?: string };
  space?: { typeOther?: string };
}

const HEADERS = {
  it: [
    'Codice',
    'Data registrazione',
    'Stato',
    'Azienda',
    'Tipo di attività',
    'Dettaglio attività',
    'Titolare',
    'Partita IVA',
    'Codice fiscale',
    'Indirizzo',
    'CAP',
    'Città',
    'Provincia',
    'Regione',
    'Email aziendale',
    'Telefono aziendale',
    'Spazio disponibile',
    'Tipo di spazio',
    'Superficie (m²)',
    'Referente',
    'Telefono referente',
    'Email referente',
    'Responsabile Otofarma',
    'Percorso',
    'Prossima azione',
    'Scadenza prossima azione',
    'Origine',
    'Segnalato da',
    'Stato aggiornato il',
  ],
  en: [
    'Reference',
    'Registration date',
    'Status',
    'Company',
    'Type of business',
    'Business detail',
    'Owner',
    'VAT number',
    'Tax code',
    'Address',
    'Postal code',
    'City',
    'Province',
    'Region',
    'Company email',
    'Company phone',
    'Available space',
    'Type of space',
    'Area (m²)',
    'Contact person',
    'Contact phone',
    'Contact email',
    'Otofarma owner',
    'Route',
    'Next action',
    'Next action due',
    'Lead source',
    'Referred by',
    'Status updated on',
  ],
};
const WIDTHS = [14, 19, 34, 32, 28, 24, 24, 14, 19, 32, 8, 20, 10, 16, 30, 17, 28, 24, 13, 24, 18, 30, 22, 20, 40, 22, 18, 18, 20];
const TYPES: XlsxColumn['type'][] = ['text', 'datetime', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'text', 'number', 'text', 'text', 'text', 'text', 'text', 'text', 'datetime', 'text', 'text', 'datetime'];

/**
 * Registrations and deals as an Excel workbook or a CSV file (brief section 11), with the filters of the list.
 * Only deals the person may see are included, and tax codes only for people who may see identity details.
 */
export function registerDealExport(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;

  r.get(
    '/api/deals/export',
    { schema: { querystring: DealListQuery.extend({ format: z.enum(['xlsx', 'csv']).default('xlsx'), lang: z.enum(['it', 'en']).default('it') }) } },
    async (req, reply) => {
      const actor = actorOf(req);
      requirePermission(actor, 'deal.view');
      const q = req.query;
      const lang = q.lang;
      const owner = aliasedTable(users, 'owner');
      const rows = await db
        .select({ d: deals, regionName: regions.name, ownerName: owner.name })
        .from(deals)
        .leftJoin(regions, eq(regions.id, deals.regionId))
        .leftJoin(owner, eq(owner.id, deals.ownerId))
        .where(and(...dealListConditions(actor, q, config.TIME_ZONE)))
        .orderBy(desc(deals.createdAt))
        .limit(MAX_ROWS);
      const ids = rows.map((x) => x.d.id);
      const [parties, sites, subs] = ids.length
        ? await Promise.all([
            db.select().from(dealParties).where(inArray(dealParties.dealId, ids)).orderBy(dealParties.createdAt),
            db.select().from(dealSites).where(inArray(dealSites.dealId, ids)).orderBy(dealSites.createdAt),
            db.select({ dealId: intakeSubmissions.dealId, payload: intakeSubmissions.payload }).from(intakeSubmissions).where(inArray(intakeSubmissions.dealId, ids)).orderBy(desc(intakeSubmissions.createdAt)),
          ])
        : [[], [], []];
      const firstBy = <T extends { dealId: string | null }>(list: T[], ok: (x: T) => boolean = () => true) => {
        const m = new Map<string, T>();
        for (const x of list) if (x.dealId && !m.has(x.dealId) && ok(x)) m.set(x.dealId, x);
        return m;
      };
      const company = firstBy(parties, (p) => p.role === 'selling_entity');
      const owners = firstBy(parties, (p) => p.role === 'decision_maker');
      const contacts = firstBy(parties, (p) => p.role === 'owner_contact');
      const site = firstBy(sites);
      const payloads = firstBy(subs);

      const table: Cell[][] = rows.map(({ d, regionName, ownerName }) => {
        const p = (payloads.get(d.id)?.payload ?? {}) as Payload;
        const co = company.get(d.id);
        const ow = owners.get(d.id);
        const ct = contacts.get(d.id);
        const st = site.get(d.id);
        const identity = dealVisibility(actor, d).docClasses.has('identity');
        const ownerName2 = ow?.name ?? ([p.shop?.ownerFirstName, p.shop?.ownerLastName].filter(Boolean).join(' ') || null);
        const spaceKind = d.spaceType === 'other' && p.space?.typeOther ? p.space.typeOther : label(SPACE_TYPE_LABELS, d.spaceType, lang);
        return [
          d.number,
          d.createdAt,
          label(STATUS_LABELS, d.status, lang),
          d.name,
          label(BUSINESS_LABELS, d.businessType, lang),
          p.shop?.businessTypeOther ?? null,
          ownerName2,
          d.vatNumber ?? co?.vatNumber ?? null,
          identity ? (co?.taxCode ?? p.shop?.taxCode ?? null) : null,
          st?.addressLine || null,
          st?.postcode ?? null,
          d.town || st?.city || null,
          d.province,
          regionName,
          co?.email ?? p.shop?.email ?? null,
          co?.phone ?? p.shop?.phone ?? null,
          label(SPACE_LABELS, d.spaceAvailability, lang),
          spaceKind,
          d.spaceAreaM2,
          ct?.name ?? null,
          ct?.phone ?? null,
          ct?.email ?? null,
          ownerName,
          label(DEAL_MODEL_LABELS, d.dealModel, lang),
          d.nextActionText,
          d.nextActionDue,
          d.leadSource,
          d.referrer,
          d.statusChangedAt,
        ];
      });

      const columns: XlsxColumn[] = HEADERS[lang].map((header, i) => ({ header, width: WIDTHS[i], type: TYPES[i] }));
      const day = todayIn(config.TIME_ZONE);
      const base = `${lang === 'en' ? 'deals' : 'trattative'}-otofarma-${day}`;
      await audit(db, actor, { action: 'deal.exported', entityType: 'deal', summary: `${table.length} ${q.format.toUpperCase()}`, data: { format: q.format, rows: table.length } });
      reply.header('cache-control', 'no-store');
      if (q.format === 'csv') {
        reply.header('content-type', 'text/csv; charset=utf-8');
        reply.header('content-disposition', `attachment; filename="${base}.csv"`);
        return buildCsv(columns, table, config.TIME_ZONE);
      }
      const file = buildXlsx({ sheetName: lang === 'en' ? 'Deals' : 'Trattative', title: lang === 'en' ? 'Otofarma Holding – deals' : 'Otofarma Holding – trattative', columns, rows: table, timeZone: config.TIME_ZONE });
      reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      reply.header('content-disposition', `attachment; filename="${base}.xlsx"`);
      return reply.send(Buffer.from(file));
    },
  );
}
