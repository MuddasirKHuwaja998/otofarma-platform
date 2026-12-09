import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { FORM_FACTORS, ITEM_AVAILABILITY, ITEM_CATEGORIES, ITEM_KINDS, STARTER_ITEMS, VAT_RATES, itemCode } from '@oto/shared';
import { actorOf, idempotencyKey, typed, type App, type AppContext } from '../../context.js';
import { itemImages, items, locations, stockMovements, users } from '../../db/schema.js';
import { hasPermission, requirePermission, type Actor } from '../../lib/access.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../../lib/errors.js';
import { avatarContentType } from '../people/avatars.js';
import { audit, runIdempotent } from '../../lib/platform.js';
import { itemImageUrl, itemImageUrls, moveStock, nextSeq, reservedByItem } from './service.js';

/** Photos are resized in the browser before upload (about 900 px), so a real one is well under 1 MB. */
export const ITEM_IMAGE_MAX_BYTES = 2 * 1024 * 1024;

const uuid = z.string().uuid();
const optText = (max: number) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), z.string().trim().max(max).nullable().optional());

const ItemBody = z.object({
  name: z.string().trim().min(2, 'Enter the item name').max(160),
  kind: z.enum(ITEM_KINDS),
  category: z.enum(ITEM_CATEGORIES).default('other'),
  unit: z.string().trim().min(1).max(20).default('pz'),
  code: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(40).regex(/^[A-Za-z0-9._/-]+$/, 'Use letters, numbers, dots or dashes').nullable().optional()),
  description: optText(1000),
  salePriceCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
  vatIncluded: z.boolean().nullable().optional(),
  vatRate: z
    .number()
    .int()
    .refine((v) => (VAT_RATES as readonly number[]).includes(v), 'Choose a VAT rate')
    .nullable()
    .optional(),
  line: optText(60),
  formFactor: z.enum(FORM_FACTORS).nullable().optional(),
  reorderLevel: z.number().int().min(0).max(999_999).nullable().optional(),
  // Hearing aid catalogue fields (reservations read the official price from the catalogue).
  brand: optText(60),
  model: optText(80),
  technologyLevel: optText(40),
  availability: z.enum(ITEM_AVAILABILITY).optional(),
});

/** VAT only means something for priced products; a price "with VAT included" carries no separate rate. */
function vatFields(kind: string, b: { vatIncluded?: boolean | null; vatRate?: number | null }) {
  if (kind !== 'product') return { vatIncluded: null, vatRate: null };
  const out: { vatIncluded?: boolean | null; vatRate?: number | null } = {};
  if (b.vatIncluded !== undefined) out.vatIncluded = b.vatIncluded;
  if (b.vatRate !== undefined) out.vatRate = b.vatRate;
  if (b.vatIncluded === true || b.vatIncluded === null) out.vatRate = null;
  return out;
}

/** Anyone at head office who works with shops, requests or the warehouse can read the catalogue. */
function canReadCatalogue(actor: Actor): boolean {
  return ['catalogue.manage', 'request.queue', 'fulfilment.manage', 'location.view'].some((p) => hasPermission(actor, p as 'catalogue.manage'));
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  // Guard against spreadsheet formulas in exported text.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function registerCatalogueRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db } = ctx;

  r.get(
    '/api/items',
    {
      schema: {
        querystring: z.object({
          kind: z.enum(ITEM_KINDS).optional(),
          q: z.string().trim().max(100).optional(),
          inactive: z.enum(['true', 'false']).optional(),
        }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      if (!canReadCatalogue(actor)) throw forbidden();
      const conds = [];
      if (req.query.kind) conds.push(eq(items.kind, req.query.kind));
      if (req.query.inactive !== 'true') conds.push(eq(items.active, true));
      if (req.query.q) {
        const like = `%${req.query.q}%`;
        conds.push(or(ilike(items.name, like), ilike(items.code, like), ilike(items.description, like))!);
      }
      const rows = await db
        .select()
        .from(items)
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(asc(items.kind), asc(items.category), asc(items.name));
      const reserved = await reservedByItem(db, rows.map((i) => i.id));
      const [{ total, products }] = (await db
        .select({ total: sql<number>`count(*)::int`, products: sql<number>`count(*) filter (where ${items.kind} = 'product')::int` })
        .from(items)
        .where(eq(items.active, true))) as [{ total: number; products: number }];
      const images = await itemImageUrls(db, rows);
      return {
        items: rows.map((i) => {
          const res = reserved.get(i.id) ?? 0;
          return { ...i, imageUrl: images.get(i.id) ?? null, reserved: res, available: i.warehouseStock - res, low: i.reorderLevel !== null && i.warehouseStock - res <= i.reorderLevel };
        }),
        totals: { active: total, products, supplies: total - products },
        canManage: hasPermission(actor, 'catalogue.manage'),
        canStock: hasPermission(actor, 'fulfilment.manage') || hasPermission(actor, 'catalogue.manage'),
      };
    },
  );

  r.post('/api/items', { schema: { body: ItemBody.extend({ initialStock: z.number().int().min(0).max(999_999).optional() }) } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'catalogue.manage');
    const { initialStock, ...b } = req.body;
    return db.transaction(async (tx) => {
      const code = b.code ?? itemCode(await nextSeq(tx, 'item_code_seq'));
      const [taken] = await tx.select({ id: items.id }).from(items).where(sql`lower(${items.code}) = lower(${code})`);
      if (taken) throw badRequest('This code is already used', { code: 'This code is already used by another item' });
      const [item] = await tx
        .insert(items)
        .values({
          ...b,
          ...vatFields(b.kind, b),
          ...(b.kind !== 'product' ? { formFactor: null } : {}),
          code,
          salePriceCents: b.kind === 'product' ? (b.salePriceCents ?? null) : null,
          createdBy: actor.userId,
        })
        .returning();
      if (initialStock) await moveStock(tx, { itemId: item!.id, locationId: null, kind: 'restock', quantity: initialStock, reason: 'Initial stock', actorId: actor.userId });
      await audit(tx, actor, { action: 'item.created', entityType: 'item', entityId: item!.id, summary: `${code} ${b.name}` });
      return { ...item!, imageUrl: null, warehouseStock: initialStock ?? 0 };
    });
  });

  r.patch(
    '/api/items/:id',
    { schema: { params: z.object({ id: uuid }), body: ItemBody.partial().extend({ active: z.boolean().optional(), lockVersion: z.number().int().optional() }) } },
    async (req) => {
      const actor = actorOf(req);
      requirePermission(actor, 'catalogue.manage');
      const { lockVersion, ...b } = req.body;
      return db.transaction(async (tx) => {
        const [item] = await tx.select().from(items).where(eq(items.id, req.params.id)).for('update');
        if (!item) throw notFound();
        if (lockVersion !== undefined && lockVersion !== item.lockVersion) throw conflict();
        if (b.code && b.code.toLowerCase() !== item.code.toLowerCase()) {
          const [taken] = await tx.select({ id: items.id }).from(items).where(sql`lower(${items.code}) = lower(${b.code})`);
          if (taken) throw badRequest('This code is already used', { code: 'This code is already used by another item' });
        }
        const kind = b.kind ?? item.kind;
        const [row] = await tx
          .update(items)
          .set({
            ...b,
            code: b.code ?? item.code,
            ...vatFields(kind, b),
            ...(kind !== 'product' ? { salePriceCents: null, formFactor: null } : {}),
            updatedAt: new Date(),
            lockVersion: sql`${items.lockVersion} + 1`,
          })
          .where(eq(items.id, item.id))
          .returning();
        await audit(tx, actor, {
          action: b.salePriceCents !== undefined && b.salePriceCents !== item.salePriceCents ? 'item.price_changed' : 'item.updated',
          entityType: 'item',
          entityId: item.id,
          data: { fields: Object.keys(b), ...(b.salePriceCents !== undefined ? { fromPrice: item.salePriceCents, toPrice: b.salePriceCents } : {}) },
        });
        return { ...row!, imageUrl: (await itemImageUrls(tx, [row!])).get(row!.id) ?? null };
      });
    },
  );

  // --- Photos -------------------------------------------------------------------------------------
  // Anyone signed in may see them: head office in the catalogue, shops in their selling list.
  r.get('/api/items/:id/image', { schema: { params: z.object({ id: uuid }) } }, async (req, reply) => {
    if (!req.actor) throw unauthorized();
    const [row] = await db.select().from(itemImages).where(eq(itemImages.itemId, req.params.id));
    if (!row) throw notFound();
    return reply
      .type(row.contentType)
      .header('cache-control', 'private, max-age=31536000, immutable')
      .header('content-disposition', 'inline')
      .header('x-content-type-options', 'nosniff')
      .send(row.content);
  });

  r.put('/api/items/:id/image', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'catalogue.manage');
    const [item] = await db.select({ id: items.id, name: items.name }).from(items).where(eq(items.id, req.params.id));
    if (!item) throw notFound();
    const part = await req.file({ limits: { fileSize: ITEM_IMAGE_MAX_BYTES + 1 } });
    if (!part) throw badRequest('Choose a photo');
    let content: Buffer;
    try {
      content = await part.toBuffer();
    } catch (e) {
      if ((e as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') throw badRequest('The photo is too large');
      throw e;
    }
    if (part.file.truncated || content.length > ITEM_IMAGE_MAX_BYTES) throw badRequest('The photo is too large');
    if (!content.length) throw badRequest('Choose a photo');
    const contentType = avatarContentType(content);
    if (!contentType) throw badRequest('Use a JPG, PNG or WebP photo');
    const updatedAt = new Date();
    await db.transaction(async (tx) => {
      await tx
        .insert(itemImages)
        .values({ itemId: item.id, contentType, content, updatedAt })
        .onConflictDoUpdate({ target: itemImages.itemId, set: { contentType, content, updatedAt } });
      await tx.update(items).set({ updatedAt, lockVersion: sql`${items.lockVersion} + 1` }).where(eq(items.id, item.id));
      await audit(tx, actor, { action: 'item.photo_changed', entityType: 'item', entityId: item.id, summary: item.name });
    });
    return { imageUrl: itemImageUrl(item.id, updatedAt) };
  });

  r.delete('/api/items/:id/image', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    requirePermission(actor, 'catalogue.manage');
    return db.transaction(async (tx) => {
      const [item] = await tx.select({ id: items.id, name: items.name }).from(items).where(eq(items.id, req.params.id));
      if (!item) throw notFound();
      await tx.delete(itemImages).where(eq(itemImages.itemId, item.id));
      await tx.update(items).set({ imagePath: null, updatedAt: new Date(), lockVersion: sql`${items.lockVersion} + 1` }).where(eq(items.id, item.id));
      await audit(tx, actor, { action: 'item.photo_removed', entityType: 'item', entityId: item.id, summary: item.name });
      return { imageUrl: null };
    });
  });

  /** Warehouse stock: add a delivery from a supplier, remove (damaged, used) or set a counted figure. */
  r.post(
    '/api/items/:id/stock',
    {
      schema: {
        params: z.object({ id: uuid }),
        body: z.object({ mode: z.enum(['add', 'remove', 'set']), quantity: z.number().int().min(0).max(999_999), reason: optText(300) }),
      },
    },
    async (req, reply) => {
      const actor = actorOf(req);
      if (!hasPermission(actor, 'fulfilment.manage') && !hasPermission(actor, 'catalogue.manage')) throw forbidden();
      const b = req.body;
      if (b.mode !== 'set' && b.quantity === 0) throw badRequest('Enter a quantity', { quantity: 'Enter a quantity above zero' });
      const result = await runIdempotent(db, actor, `item-stock:${req.params.id}`, idempotencyKey(req), async (tx) => {
        const [item] = await tx.select().from(items).where(eq(items.id, req.params.id)).for('update');
        if (!item) throw notFound();
        const delta = b.mode === 'add' ? b.quantity : b.mode === 'remove' ? -b.quantity : b.quantity - item.warehouseStock;
        const balance = await moveStock(tx, {
          itemId: item.id,
          locationId: null,
          kind: b.mode === 'add' ? 'restock' : b.mode === 'set' ? 'count' : 'correction',
          quantity: delta,
          reason: b.reason ?? null,
          actorId: actor.userId,
        });
        await audit(tx, actor, { action: 'stock.warehouse_changed', entityType: 'item', entityId: item.id, data: { mode: b.mode, quantity: b.quantity, delta } });
        return { status: 200, body: { id: item.id, warehouseStock: balance } };
      });
      return reply.code(result.status).send(result.body);
    },
  );

  r.get('/api/items/:id/movements', { schema: { params: z.object({ id: uuid }) } }, async (req) => {
    const actor = actorOf(req);
    if (!canReadCatalogue(actor)) throw forbidden();
    const [item] = await db.select().from(items).where(eq(items.id, req.params.id));
    if (!item) throw notFound();
    const rows = await db
      .select({
        id: stockMovements.id,
        kind: stockMovements.kind,
        quantity: stockMovements.quantity,
        balanceAfter: stockMovements.balanceAfter,
        reason: stockMovements.reason,
        requestId: stockMovements.requestId,
        createdAt: stockMovements.createdAt,
        locationId: stockMovements.locationId,
        locationName: locations.name,
        locationCode: locations.code,
        actorName: users.name,
      })
      .from(stockMovements)
      .leftJoin(locations, eq(locations.id, stockMovements.locationId))
      .leftJoin(users, eq(users.id, stockMovements.actorId))
      .where(eq(stockMovements.itemId, item.id))
      .orderBy(desc(stockMovements.createdAt))
      .limit(100);
    const reserved = (await reservedByItem(db, [item.id])).get(item.id) ?? 0;
    return { item: { ...item, reserved, available: item.warehouseStock - reserved }, movements: rows };
  });

  /** One click to start: common shop materials and typical over-the-counter products (no prices). */
  r.post(
    '/api/items/starter',
    { schema: { body: z.object({ kinds: z.array(z.enum(ITEM_KINDS)).min(1), locale: z.enum(['it', 'en']).default('it') }) } },
    async (req) => {
      const actor = actorOf(req);
      requirePermission(actor, 'catalogue.manage');
      return db.transaction(async (tx) => {
        const existing = await tx.select({ name: items.name }).from(items);
        const names = new Set(existing.map((e) => e.name.toLowerCase()));
        let added = 0;
        for (const s of STARTER_ITEMS.filter((x) => req.body.kinds.includes(x.kind))) {
          const name = s.name[req.body.locale];
          if (names.has(name.toLowerCase())) continue;
          const code = itemCode(await nextSeq(tx, 'item_code_seq'));
          await tx.insert(items).values({ code, name, kind: s.kind, category: s.category, unit: s.unit, createdBy: actor.userId });
          added++;
        }
        await audit(tx, actor, { action: 'item.starter_added', entityType: 'item', data: { kinds: req.body.kinds, added } });
        return { added };
      });
    },
  );

  /** The selling list or the whole catalogue as CSV (semicolon-separated, opens directly in Italian Excel). */
  r.get(
    '/api/items/export.csv',
    { schema: { querystring: z.object({ kind: z.enum(ITEM_KINDS).optional() }) } },
    async (req, reply) => {
      const actor = actorOf(req);
      if (!canReadCatalogue(actor)) throw forbidden();
      const conds = [eq(items.active, true)];
      if (req.query.kind) conds.push(eq(items.kind, req.query.kind));
      const rows = await db.select().from(items).where(and(...conds)).orderBy(asc(items.kind), asc(items.category), asc(items.name));
      const header = ['Codice', 'Articolo', 'Tipo', 'Categoria', 'Unità', 'Prezzo di vendita (€)', 'Giacenza magazzino', 'Descrizione'];
      const lines = rows.map((i) =>
        [i.code, i.name, i.kind === 'product' ? 'Prodotto in vendita' : "Materiale d'uso", i.category, i.unit, i.salePriceCents === null ? '' : (i.salePriceCents / 100).toFixed(2).replace('.', ','), i.warehouseStock, i.description ?? '']
          .map(csvCell)
          .join(';'),
      );
      await db.transaction((tx) => audit(tx, actor, { action: 'export.items', entityType: 'item', data: { kind: req.query.kind ?? 'all', rows: rows.length } }));
      reply.header('content-type', 'text/csv; charset=utf-8');
      reply.header('content-disposition', `attachment; filename="${req.query.kind === 'product' ? 'listino' : 'catalogo'}-otofarma.csv"`);
      return `﻿${[header.join(';'), ...lines].join('\r\n')}\r\n`;
    },
  );

  void inArray;
}
