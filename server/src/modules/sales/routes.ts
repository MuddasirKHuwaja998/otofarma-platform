import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { CONFIRMED_SALE_STATUSES } from '@oto/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import { locations, reservations } from '../../db/schema.js';
import { canOnLocation, hasPermission, locationScopeCondition, type Actor } from '../../lib/access.js';
import { forbidden } from '../../lib/errors.js';
import type { Lang } from '../../lib/labels.js';
import { audit, todayIn } from '../../lib/platform.js';
import { buildXlsx, type Cell, type XlsxColumn } from '../../lib/xlsx.js';
import { requireCentre } from '../care/common.js';
import { activeLocation } from '../supplies/centre.js';
import { DELIVERY_STAGE, EAR, PAY_METHOD, PAY_STATUS, RES_STATUS, SALE_STAGE, T, tr } from './labels.js';
import { renderSalesRegister, shortDate } from './pdf.js';
import {
  DELIVERY_VIEWS,
  deliveryCounts,
  deliveryRows,
  deliveryViewCondition,
  saleRows,
  salesConditions,
  SalesQuery,
  salesPerformance,
  salesSummary,
  soldModels,
  type SaleRow,
  type SalesFilters,
} from './service.js';

/** How many rows the screen shows; the exports carry them all. */
const SCREEN_ROWS = 300;

const ExportQuery = SalesQuery.extend({ format: z.enum(['xlsx', 'pdf']).default('xlsx'), lang: z.enum(['it', 'en']).default('it') });

/**
 * Modules 04 and 05: the sales register and the deliveries of a facility, and the same across the network for
 * head office's contracts office. Everything is read from the reservations, so a delivery confirmed by the
 * facility updates the sales record at once (brief 8).
 */
export function registerSalesRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;
  const tz = config.TIME_ZONE;

  const facility = async (actor: Actor) => {
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'reservation.manage');
    return active;
  };
  /** Head office's contracts office, and the finance office for the commissions it pays. */
  const hqScope = (actor: Actor) => {
    const perms = (['reservation.review', 'commission.manage'] as const).filter((p) => hasPermission(actor, p));
    if (!perms.length) throw forbidden();
    return or(...perms.map((p) => locationScopeCondition(actor, p, { id: locations.id, regionId: locations.regionId })))!;
  };
  /** Earnings stay with the people allowed to see them: the facility manager and the finance office. */
  const hideCommissions = (rows: SaleRow[]) => rows.map((x) => ({ ...x, commissionCents: null }));

  const register = async (scope: SQL, f: SalesFilters, hq: boolean) => {
    const today = todayIn(tz);
    const where = and(scope, ...salesConditions(f, tz, today), f.locationId && hq ? eq(reservations.locationId, f.locationId) : undefined);
    const perfScope = and(scope, f.locationId && hq ? eq(reservations.locationId, f.locationId) : undefined);
    const [rows, performance, models] = await Promise.all([saleRows(db, where, tz, today), salesPerformance(db, perfScope, tz, f.year ?? Number(today.slice(0, 4))), soldModels(db, perfScope)]);
    return { rows, performance, models, today };
  };

  // -------------------------------------------------------------------------
  // Facility

  r.get('/api/centre/sales', { schema: { querystring: SalesQuery.omit({ locationId: true }) } }, async (req) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    const { rows, performance, models } = await register(eq(reservations.locationId, active.id), req.query, false);
    const showCommission = canOnLocation(actor, active, 'commission.view');
    const items = rows.slice(0, SCREEN_ROWS);
    return { items: showCommission ? items : hideCommissions(items), more: Math.max(0, rows.length - SCREEN_ROWS), summary: salesSummary(rows), performance, models, canExport: canOnLocation(actor, active, 'sales.export'), showCommission };
  });

  r.get('/api/centre/sales/export', { schema: { querystring: ExportQuery.omit({ locationId: true }) } }, async (req, reply) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    if (!canOnLocation(actor, active, 'sales.export')) throw forbidden('Ask the facility manager to download the register');
    const { rows } = await register(eq(reservations.locationId, active.id), req.query, false);
    return sendExport(reply, actor, req.query, rows, { scope: `${active.name} · ${active.code}`, hq: false, fileTag: active.code, commission: canOnLocation(actor, active, 'commission.view') });
  });

  r.get('/api/centre/deliveries', { schema: { querystring: z.object({ view: z.enum(DELIVERY_VIEWS).default('todo'), q: z.string().trim().max(80).optional() }) } }, async (req) => {
    const actor = actorOf(req);
    const active = await facility(actor);
    const today = todayIn(tz);
    const scope = eq(reservations.locationId, active.id);
    const search = searchCondition(req.query.q);
    const [items, counts] = await Promise.all([deliveryRows(db, and(scope, deliveryViewCondition(req.query.view, today), search), tz, today), deliveryCounts(db, scope, today)]);
    return { items, counts, today };
  });

  // -------------------------------------------------------------------------
  // Head office: the network

  r.get('/api/hq/sales', { schema: { querystring: SalesQuery } }, async (req) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    const { rows, performance, models } = await register(scope, req.query, true);
    // Facility by facility, over the same filters but every facility (so the table can be used to pick one).
    const allRows = req.query.locationId ? (await register(scope, { ...req.query, locationId: undefined }, true)).rows : rows;
    const byFacility = new Map<string, { location: SaleRow['location']; rows: SaleRow[] }>();
    for (const row of allRows) {
      const e = byFacility.get(row.location.id) ?? { location: row.location, rows: [] };
      e.rows.push(row);
      byFacility.set(row.location.id, e);
    }
    const facilities = [...byFacility.values()]
      .map((e) => ({ location: e.location, ...salesSummary(e.rows), delayed: e.rows.filter((x) => x.delayed).length }))
      .sort((a, b) => b.revenueCents - a.revenueCents || a.location.name.localeCompare(b.location.name));
    const showCommission = hasPermission(actor, 'commission.manage');
    const items = rows.slice(0, SCREEN_ROWS);
    return { items: showCommission ? items : hideCommissions(items), more: Math.max(0, rows.length - SCREEN_ROWS), summary: salesSummary(rows), performance, models, facilities, canExport: hasPermission(actor, 'sales.export'), showCommission };
  });

  r.get('/api/hq/sales/export', { schema: { querystring: ExportQuery } }, async (req, reply) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    if (!hasPermission(actor, 'sales.export')) throw forbidden();
    const { rows } = await register(scope, req.query, true);
    let label = req.query.lang === 'en' ? 'Otofarma network' : 'Rete Otofarma';
    let tag = 'rete';
    if (req.query.locationId) {
      const [loc] = await db.select({ name: locations.name, code: locations.code }).from(locations).where(eq(locations.id, req.query.locationId));
      if (loc) {
        label = `${loc.name} · ${loc.code}`;
        tag = loc.code;
      }
    }
    return sendExport(reply, actor, req.query, rows, { scope: label, hq: true, fileTag: tag, commission: hasPermission(actor, 'commission.manage') });
  });

  r.get('/api/hq/deliveries', { schema: { querystring: z.object({ view: z.enum(DELIVERY_VIEWS).default('todo'), q: z.string().trim().max(80).optional(), locationId: z.string().uuid().optional() }) } }, async (req) => {
    const actor = actorOf(req);
    const scope = hqScope(actor);
    const today = todayIn(tz);
    const loc = req.query.locationId ? eq(reservations.locationId, req.query.locationId) : undefined;
    const [items, counts, facilities] = await Promise.all([
      deliveryRows(db, and(scope, loc, deliveryViewCondition(req.query.view, today), searchCondition(req.query.q)), tz, today),
      deliveryCounts(db, and(scope, loc), today),
      // Facilities with confirmed sales, for the facility filter.
      db
        .selectDistinct({ id: locations.id, name: locations.name, code: locations.code, town: locations.town })
        .from(reservations)
        .innerJoin(locations, eq(locations.id, reservations.locationId))
        .where(and(scope, inArray(reservations.status, [...CONFIRMED_SALE_STATUSES])))
        .orderBy(locations.name),
    ]);
    return { items, counts, today, facilities };
  });

  // -------------------------------------------------------------------------
  // Exports

  async function sendExport(
    reply: FastifyReply,
    actor: Actor,
    q: SalesFilters & { format: 'xlsx' | 'pdf'; lang: Lang },
    rows: SaleRow[],
    o: { scope: string; hq: boolean; fileTag: string; commission: boolean },
  ) {
    const lang = q.lang;
    const day = todayIn(tz);
    const base = `${lang === 'en' ? 'sales-register' : 'registro-vendite'}-${o.fileTag.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}-${day}`;
    await audit(db, actor, { action: 'sales.exported', entityType: 'reservation', summary: `${rows.length} rows ${q.format.toUpperCase()} (${o.scope})`, data: { format: q.format, rows: rows.length, filters: filterSummary(q, 'en') } });
    reply.header('cache-control', 'no-store');
    const delivery = (row: SaleRow) => (row.delivery ? `${tr(DELIVERY_STAGE, row.delivery, lang)}${row.delayed ? ` · ${T.delayed[lang]}` : ''}` : row.stage === 'reserved' ? T.awaitingApproval[lang] : '');
    if (q.format === 'pdf') {
      const pdf = await renderSalesRegister({
        lang,
        scope: o.scope,
        filters: filterSummary(q, lang),
        showFacility: o.hq,
        summary: salesSummary(rows),
        rows: rows.map((row) => ({
          number: row.number,
          date: row.contractDate,
          patient: `${row.patient.lastName} ${row.patient.firstName}`,
          facility: row.location.name,
          models: row.models.join(', '),
          devices: row.devices,
          ear: tr(EAR, row.ear, lang),
          totalCents: row.totalCents,
          method: tr(PAY_METHOD, row.paymentMethod, lang),
          payStatus: tr(PAY_STATUS, row.paymentStatus, lang),
          status: tr(RES_STATUS, row.status, lang),
          delivery: delivery(row),
          stage: row.stage,
        })),
      });
      reply.header('content-type', 'application/pdf');
      reply.header('content-disposition', `attachment; filename="${base}.pdf"`);
      return reply.send(pdf);
    }
    const H = HEADERS[lang];
    const columns: XlsxColumn[] = [
      { header: H.number, width: 15 },
      { header: H.date, width: 13, type: 'date' },
      { header: H.patient, width: 26 },
      { header: H.patientCode, width: 13 },
      ...(o.hq ? [{ header: H.facility, width: 28 }, { header: H.facilityCode, width: 12 }] : []),
      { header: H.models, width: 30 },
      { header: H.devices, width: 10, type: 'number' },
      { header: H.ear, width: 11 },
      { header: H.accessories, width: 11, type: 'number' },
      { header: H.subtotal, width: 13, type: 'money' },
      { header: H.discount, width: 12, type: 'money' },
      { header: H.total, width: 13, type: 'money' },
      { header: H.method, width: 14 },
      { header: H.payStatus, width: 16 },
      { header: H.deposit, width: 14, type: 'money' },
      { header: H.balance, width: 13, type: 'money' },
      { header: H.stage, width: 24 },
      { header: H.status, width: 22 },
      { header: H.delivery, width: 24 },
      { header: H.expected, width: 15, type: 'date' },
      { header: H.deliveredOn, width: 15, type: 'date' },
      ...(o.commission ? [{ header: H.commission, width: 14, type: 'money' as const }] : []),
    ];
    const asDate = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`) : null);
    const table: Cell[][] = rows.map((row) => [
      row.number,
      asDate(row.contractDate),
      `${row.patient.lastName} ${row.patient.firstName}`,
      row.patient.code,
      ...(o.hq ? [row.location.name, row.location.code] : []),
      row.models.join(', '),
      row.devices,
      tr(EAR, row.ear, lang),
      row.accessories,
      row.subtotalCents / 100,
      row.discountCents / 100,
      row.totalCents / 100,
      tr(PAY_METHOD, row.paymentMethod, lang),
      tr(PAY_STATUS, row.paymentStatus, lang),
      row.depositReceivedCents / 100,
      Math.max(0, row.totalCents - row.depositReceivedCents) / 100,
      tr(SALE_STAGE, row.stage, lang),
      tr(RES_STATUS, row.status, lang),
      delivery(row),
      asDate(row.expectedDeliveryOn),
      asDate(row.deliveredOn),
      ...(o.commission ? [row.commissionCents !== null ? row.commissionCents / 100 : null] : []),
    ]);
    const file = buildXlsx({ sheetName: lang === 'en' ? 'Sales' : 'Vendite', title: `${lang === 'en' ? 'Sales register' : 'Registro vendite'} – ${o.scope}`, columns, rows: table, timeZone: tz });
    reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    reply.header('content-disposition', `attachment; filename="${base}.xlsx"`);
    return reply.send(Buffer.from(file));
  }
}

function searchCondition(q: string | undefined): SQL | undefined {
  if (!q) return undefined;
  const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  return sql`(${reservations.number} ilike ${like} or exists (select 1 from patients p where p.id = ${reservations.patientId} and (p.name_key ilike ${like.toLowerCase()} or p.code ilike ${like})))`;
}

/** The filters in words, printed on the PDF and kept in the audit log. */
function filterSummary(q: SalesFilters, lang: Lang): string[] {
  const out: string[] = [];
  const L = lang === 'en' ? { from: 'from', to: 'to', search: 'search', model: 'model', payment: 'payment', delivery: 'delivery' } : { from: 'dal', to: 'al', search: 'ricerca', model: 'modello', payment: 'pagamento', delivery: 'consegna' };
  if (q.from || q.to) out.push([q.from ? `${L.from} ${shortDate(q.from)}` : '', q.to ? `${L.to} ${shortDate(q.to)}` : ''].filter(Boolean).join(' '));
  if (q.q) out.push(`${L.search}: "${q.q}"`);
  if (q.model) out.push(`${L.model}: ${q.model}`);
  if (q.stage) out.push(tr(SALE_STAGE, q.stage, lang));
  if (q.status) out.push(tr(RES_STATUS, q.status, lang));
  if (q.payment) out.push(`${L.payment}: ${tr(PAY_STATUS, q.payment, lang)}`);
  if (q.delivery) out.push(`${L.delivery}: ${q.delivery === 'delayed' ? T.delayed[lang] : tr(DELIVERY_STAGE, q.delivery, lang)}`);
  return out;
}

const HEADERS = {
  it: {
    number: 'Contratto',
    date: 'Data contratto',
    patient: 'Paziente',
    patientCode: 'Codice paziente',
    facility: 'Struttura',
    facilityCode: 'Codice struttura',
    models: 'Modelli',
    devices: 'Apparecchi',
    ear: 'Orecchio',
    accessories: 'Accessori',
    subtotal: 'Listino (€)',
    discount: 'Sconto (€)',
    total: 'Totale (€)',
    method: 'Pagamento',
    payStatus: 'Stato pagamento',
    deposit: 'Acconto (€)',
    balance: 'Saldo da pagare (€)',
    stage: 'Tipo',
    status: 'Stato contratto',
    delivery: 'Consegna',
    expected: 'Consegna prevista',
    deliveredOn: 'Consegnato il',
    commission: 'Provvigione (€)',
  },
  en: {
    number: 'Contract',
    date: 'Contract date',
    patient: 'Patient',
    patientCode: 'Patient code',
    facility: 'Facility',
    facilityCode: 'Facility code',
    models: 'Models',
    devices: 'Hearing aids',
    ear: 'Ear',
    accessories: 'Accessories',
    subtotal: 'List price (€)',
    discount: 'Discount (€)',
    total: 'Total (€)',
    method: 'Payment',
    payStatus: 'Payment status',
    deposit: 'Deposit (€)',
    balance: 'Balance due (€)',
    stage: 'Type',
    status: 'Contract status',
    delivery: 'Delivery',
    expected: 'Expected delivery',
    deliveredOn: 'Delivered on',
    commission: 'Commission (€)',
  },
} as const;
