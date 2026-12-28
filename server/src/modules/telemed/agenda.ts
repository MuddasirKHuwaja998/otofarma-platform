import crypto from 'node:crypto';
import {
  APPOINTMENT_STATUSES,
  BOOKING_DAYS_AHEAD,
  BOOKING_SERVICE_KEYS,
  BOOKING_SERVICES,
  DEFAULT_HOURS,
  PUBLIC_BOOKING_SERVICES,
  SLOT_MINUTES,
  WEEKDAYS,
  freeSlots,
  hoursProblems,
  italianHoliday,
  openOn,
  zonedParts,
  zonedToUtc,
  roleHas,
  tidyName,
  type BookingService,
  type OpeningHours,
  type Role,
} from '@oto/shared';
import { and, asc, eq, gte, isNull, lt, notInArray, sql } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import { actorOf, typed, type App, type AppContext } from '../../context.js';
import type { Tx } from '../../db/client.js';
import { appointments, assignments, bookingSettings, locations, patients, users } from '../../db/schema.js';
import type { Actor } from '../../lib/access.js';
import { badRequest, blocked, notFound } from '../../lib/errors.js';
import { audit, notify } from '../../lib/platform.js';
import { requireCentre } from '../care/common.js';
import { activeLocation } from '../supplies/centre.js';

/**
 * Each shop's calendar (Miko, December 2026): staff book appointments directly, and patients book through the shop's
 * own link (/prenota/<code>), which the shop can also leave open on a tablet. Opening hours, slot length and how many
 * people the shop can see at once are set by each shop.
 */

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const TIME = z.string().regex(/^\d{2}:\d{2}$/);
const Hours = z.object(Object.fromEntries(WEEKDAYS.map((d) => [d, z.array(z.tuple([TIME, TIME])).max(3)])) as Record<(typeof WEEKDAYS)[number], z.ZodArray<z.ZodTuple<[typeof TIME, typeof TIME]>>>);

const slugFor = (code: string) => `${code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;

/** The shop's settings, created with the defaults the first time. */
export async function settingsOf(db: Tx, locationId: string, code: string) {
  const [s] = await db.select().from(bookingSettings).where(eq(bookingSettings.locationId, locationId));
  if (s) return s;
  const [c] = await db.insert(bookingSettings).values({ locationId, hours: DEFAULT_HOURS, publicSlug: slugFor(code) }).onConflictDoNothing().returning();
  if (c) return c;
  const [again] = await db.select().from(bookingSettings).where(eq(bookingSettings.locationId, locationId));
  return again!;
}

const apptView = (a: typeof appointments.$inferSelect, tz: string) => {
  const s = zonedParts(a.startsAt, tz);
  return {
    id: a.id,
    service: a.service,
    date: s.date,
    time: s.time,
    endTime: zonedParts(a.endsAt, tz).time,
    startsAt: a.startsAt,
    status: a.status,
    patientId: a.patientId,
    firstName: a.firstName,
    lastName: a.lastName,
    phone: a.phone,
    email: a.email,
    note: a.note,
    source: a.source,
    createdAt: a.createdAt,
  };
};

const PersonFields = {
  // Typed on a tablet in a hurry ("mario rossi"): saved as a name ("Mario Rossi").
  firstName: z.string().trim().min(1).max(80).transform((v) => tidyName(v) || v),
  lastName: z.string().trim().min(1).max(80).transform((v) => tidyName(v) || v),
  phone: z
    .string()
    .trim()
    .max(40)
    .refine((v) => v.replace(/\D/g, '').length >= 6, { message: 'Enter a phone number' }),
  email: z
    .string()
    .trim()
    .max(160)
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), { message: 'Enter a valid email' }),
};

export function registerAgendaRoutes(app: App, ctx: AppContext) {
  const r = typed(app);
  const { db, config } = ctx;
  const tz = config.TIME_ZONE;
  const linkUrl = (slug: string) => `${config.APP_URL.replace(/\/$/, '')}/prenota/${slug}`;

  const shop = async (actor: Actor) => {
    const { active } = await activeLocation(db, actor);
    requireCentre(actor, active, 'patient.manage');
    return active;
  };

  /** The busy spans of a day (appointments not cancelled or missed). */
  const busyOn = async (tx: Tx, locationId: string, date: string, exceptId?: string) => {
    const start = zonedToUtc(date, '00:00', tz);
    const end = new Date(start.getTime() + 26 * 3600_000);
    const rows = await tx
      .select({ id: appointments.id, start: appointments.startsAt, end: appointments.endsAt, status: appointments.status })
      .from(appointments)
      .where(and(eq(appointments.locationId, locationId), gte(appointments.startsAt, start), lt(appointments.startsAt, end)));
    return rows.filter((x) => !['cancelled', 'no_show'].includes(x.status) && x.id !== exceptId);
  };

  const slotsFor = async (locationId: string, code: string, date: string, service: BookingService, opts: { lead: number; exceptId?: string }) => {
    const s = await settingsOf(db, locationId, code);
    const busy = await busyOn(db, locationId, date, opts.exceptId);
    return freeSlots({ date, hours: s.hours as OpeningHours, slot: s.slotMinutes, minutes: BOOKING_SERVICES[service].minutes, capacity: s.capacity, busy, timeZone: tz, leadMinutes: opts.lead, closedOnHolidays: s.closedOnHolidays });
  };

  /** Books a time, checking again inside the transaction that it is still free (two people may pick it at once). */
  const book = async (tx: Tx, loc: { id: string; code: string }, input: { service: BookingService; date: string; time: string; lead: number; exceptId?: string; past?: boolean }) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agenda:${loc.id}`}))`);
    const startsAt = zonedToUtc(input.date, input.time, tz);
    const endsAt = new Date(startsAt.getTime() + BOOKING_SERVICES[input.service].minutes * 60_000);
    const busy = await busyOn(tx, loc.id, input.date, input.exceptId);
    if (input.past) {
      // The same time again: only the other appointments count, not the opening hours or the clock.
      const s = await settingsOf(tx, loc.id, loc.code);
      if (busy.filter((x) => x.start < endsAt && x.end > startsAt).length >= s.capacity) throw blocked('This time is no longer free', [{ code: 'slot_taken' }]);
      return { startsAt, endsAt };
    }
    const s = await settingsOf(tx, loc.id, loc.code);
    const free = freeSlots({ date: input.date, hours: s.hours as OpeningHours, slot: s.slotMinutes, minutes: BOOKING_SERVICES[input.service].minutes, capacity: s.capacity, busy, timeZone: tz, leadMinutes: input.lead, closedOnHolidays: s.closedOnHolidays });
    if (!free.includes(input.time)) throw blocked('This time is no longer free', [{ code: 'slot_taken' }]);
    return { startsAt, endsAt };
  };

  /** The shop's own staff who keep the calendar (not head office, who would get every shop's bookings). */
  const shopStaff = async (tx: Tx, locationId: string) => {
    const rows = await tx
      .select({ userId: assignments.userId, role: assignments.role })
      .from(assignments)
      .innerJoin(users, eq(users.id, assignments.userId))
      .where(and(eq(assignments.scopeKind, 'location'), eq(assignments.scopeId, locationId), isNull(assignments.revokedAt), eq(users.status, 'active'), sql`${assignments.validFrom} <= current_date`, sql`(${assignments.validTo} is null or ${assignments.validTo} >= current_date)`));
    return [...new Set(rows.filter((x) => roleHas(x.role as Role, 'patient.manage')).map((x) => x.userId))];
  };

  // ---- Staff

  r.get('/api/centre/agenda', { schema: { querystring: z.object({ from: DATE.optional(), days: z.coerce.number().int().min(1).max(31).default(7) }) } }, async (req) => {
    const actor = actorOf(req);
    const loc = await shop(actor);
    const s = await settingsOf(db, loc.id, loc.code);
    const today = zonedParts(new Date(), tz).date;
    const from = req.query.from ?? today;
    const start = zonedToUtc(from, '00:00', tz);
    const end = new Date(start.getTime() + req.query.days * 86_400_000 + 2 * 3600_000);
    const rows = await db
      .select()
      .from(appointments)
      .where(and(eq(appointments.locationId, loc.id), gte(appointments.startsAt, start), lt(appointments.startsAt, end)))
      .orderBy(asc(appointments.startsAt));
    const url = linkUrl(s.publicSlug);
    return {
      today,
      timeZone: tz,
      shop: { id: loc.id, name: loc.name, code: loc.code },
      settings: { hours: s.hours, slotMinutes: s.slotMinutes, capacity: s.capacity, linkEnabled: s.linkEnabled, closedOnHolidays: s.closedOnHolidays, link: url, qr: await QRCode.toDataURL(url, { margin: 1, width: 320, color: { dark: '#0b3d1f', light: '#ffffff' } }) },
      items: rows.map((a) => apptView(a, tz)),
    };
  });

  r.get('/api/centre/agenda/slots', { schema: { querystring: z.object({ date: DATE, service: z.enum(BOOKING_SERVICE_KEYS as [BookingService, ...BookingService[]]), except: z.string().uuid().optional() }) } }, async (req) => {
    const actor = actorOf(req);
    const loc = await shop(actor);
    return { times: await slotsFor(loc.id, loc.code, req.query.date, req.query.service, { lead: 0, exceptId: req.query.except }) };
  });

  const NewAppt = z.object({
    service: z.enum(BOOKING_SERVICE_KEYS as [BookingService, ...BookingService[]]),
    date: DATE,
    time: TIME,
    patientId: z.string().uuid().optional(),
    note: z.string().trim().max(500).optional(),
    ...PersonFields,
  });
  r.post('/api/centre/agenda', { schema: { body: NewAppt } }, async (req, reply) => {
    const actor = actorOf(req);
    const loc = await shop(actor);
    const b = req.body;
    if (b.patientId) {
      const [p] = await db.select({ id: patients.id }).from(patients).where(and(eq(patients.id, b.patientId), eq(patients.locationId, loc.id)));
      if (!p) throw notFound();
    }
    const created = await db.transaction(async (tx) => {
      const when = await book(tx, loc, { service: b.service, date: b.date, time: b.time, lead: 0 });
      const [a] = await tx
        .insert(appointments)
        .values({ locationId: loc.id, service: b.service, ...when, patientId: b.patientId ?? null, firstName: b.firstName, lastName: b.lastName, phone: b.phone, email: b.email ?? null, note: b.note ?? null, source: 'staff', createdBy: actor.userId })
        .returning();
      await audit(tx, actor, { action: 'appointment.booked', entityType: 'appointment', entityId: a!.id, summary: `Appointment ${b.service} on ${b.date} ${b.time} at ${loc.name}` });
      return a!;
    });
    reply.code(201);
    return { appointment: apptView(created, tz) };
  });

  const Patch = z.object({
    status: z.enum(APPOINTMENT_STATUSES).optional(),
    patientId: z.string().uuid().nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    date: DATE.optional(),
    time: TIME.optional(),
    cancelReason: z.string().trim().max(300).optional(),
  });
  r.patch('/api/centre/agenda/:id', { schema: { params: z.object({ id: z.string().uuid() }), body: Patch } }, async (req) => {
    const actor = actorOf(req);
    const loc = await shop(actor);
    const [a] = await db.select().from(appointments).where(and(eq(appointments.id, req.params.id), eq(appointments.locationId, loc.id)));
    if (!a) throw notFound();
    const b = req.body;
    if (b.patientId) {
      const [p] = await db.select({ id: patients.id }).from(patients).where(and(eq(patients.id, b.patientId), eq(patients.locationId, loc.id)));
      if (!p) throw notFound();
    }
    const u = await db.transaction(async (tx) => {
      const set: Partial<typeof appointments.$inferInsert> = { updatedAt: new Date() };
      if (b.status) set.status = b.status;
      if (b.status === 'cancelled') set.cancelReason = b.cancelReason ?? null;
      if (b.patientId !== undefined) set.patientId = b.patientId;
      if (b.note !== undefined) set.note = b.note;
      // Moved, or brought back after a cancellation or a no-show: the time must still be free.
      const reopened = b.status && ['booked', 'arrived'].includes(b.status) && ['cancelled', 'no_show'].includes(a.status);
      if (b.date || b.time || reopened) {
        const cur = zonedParts(a.startsAt, tz);
        const moving = !!(b.date || b.time);
        // Undoing a "no-show" or a cancellation for the same time is always allowed when nobody else took the time,
        // even if that time has passed (the patient arrived late).
        const when = await book(tx, loc, { service: a.service as BookingService, date: b.date ?? cur.date, time: b.time ?? cur.time, lead: 0, exceptId: a.id, past: !moving });
        Object.assign(set, when);
      }
      const [x] = await tx.update(appointments).set(set).where(eq(appointments.id, a.id)).returning();
      await audit(tx, actor, { action: 'appointment.updated', entityType: 'appointment', entityId: a.id, summary: `Appointment ${a.service}: ${Object.keys(b).join(', ')}` });
      return x!;
    });
    return { appointment: apptView(u, tz) };
  });

  r.put('/api/centre/agenda/settings', { schema: { body: z.object({ hours: Hours, slotMinutes: z.union(SLOT_MINUTES.map((n) => z.literal(n)) as unknown as [z.ZodLiteral<number>, z.ZodLiteral<number>]), capacity: z.number().int().min(1).max(5), linkEnabled: z.boolean(), closedOnHolidays: z.boolean().optional() }) } }, async (req) => {
    const actor = actorOf(req);
    const loc = await shop(actor);
    const problems = hoursProblems(req.body.hours as OpeningHours);
    if (problems.length) throw badRequest('Check the opening hours', Object.fromEntries(problems.map((d) => [`hours.${d}`, 'invalid'])));
    await settingsOf(db, loc.id, loc.code);
    await db.transaction(async (tx) => {
      await tx
        .update(bookingSettings)
        .set({ hours: req.body.hours as OpeningHours, slotMinutes: req.body.slotMinutes, capacity: req.body.capacity, linkEnabled: req.body.linkEnabled, ...(req.body.closedOnHolidays === undefined ? {} : { closedOnHolidays: req.body.closedOnHolidays }), updatedBy: actor.userId, updatedAt: new Date() })
        .where(eq(bookingSettings.locationId, loc.id));
      await audit(tx, actor, { action: 'agenda.settings', entityType: 'location', entityId: loc.id, summary: `Calendar settings changed at ${loc.name}` });
    });
    return { ok: true };
  });

  /** A new link (the old one stops working), if it was shared where it should not be. */
  r.post('/api/centre/agenda/settings/new-link', async (req) => {
    const actor = actorOf(req);
    const loc = await shop(actor);
    await settingsOf(db, loc.id, loc.code);
    const slug = slugFor(loc.code);
    await db.transaction(async (tx) => {
      await tx.update(bookingSettings).set({ publicSlug: slug, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(bookingSettings.locationId, loc.id));
      await audit(tx, actor, { action: 'agenda.new_link', entityType: 'location', entityId: loc.id, summary: `New booking link for ${loc.name}` });
    });
    return { link: linkUrl(slug) };
  });

  // ---- Public: the shop's booking link (no sign-in)

  const publicShop = async (slug: string) => {
    const [row] = await db
      .select({ s: bookingSettings, l: locations })
      .from(bookingSettings)
      .innerJoin(locations, eq(locations.id, bookingSettings.locationId))
      .where(and(eq(bookingSettings.publicSlug, slug), notInArray(locations.status, ['closed', 'suspended'])));
    if (!row || !row.s.linkEnabled) throw notFound();
    return row;
  };

  r.get('/api/public/booking/:slug', { schema: { params: z.object({ slug: z.string().max(80) }) } }, async (req) => {
    const { s, l } = await publicShop(req.params.slug);
    const today = zonedParts(new Date(), tz).date;
    const hours = s.hours as OpeningHours;
    const days: { date: string; open: boolean; holiday: string | null }[] = [];
    for (let i = 0; i < BOOKING_DAYS_AHEAD; i++) {
      const d = zonedParts(new Date(zonedToUtc(today, '12:00', tz).getTime() + i * 86_400_000), tz).date;
      days.push({ date: d, open: openOn(d, hours, s.closedOnHolidays), holiday: s.closedOnHolidays ? italianHoliday(d) : null });
    }
    return {
      shop: { name: l.name, town: l.town, address: [l.addressLine, l.postcode, l.town].filter(Boolean).join(', '), phone: l.phone },
      services: PUBLIC_BOOKING_SERVICES.map((k) => ({ key: k, minutes: BOOKING_SERVICES[k].minutes, priceCents: BOOKING_SERVICES[k].price, perArea: BOOKING_SERVICES[k].perArea })),
      today,
      days,
    };
  });

  r.get('/api/public/booking/:slug/slots', { schema: { params: z.object({ slug: z.string().max(80) }), querystring: z.object({ date: DATE, service: z.enum(PUBLIC_BOOKING_SERVICES as [BookingService, ...BookingService[]]) }) } }, async (req) => {
    const { l } = await publicShop(req.params.slug);
    return { times: await slotsFor(l.id, l.code, req.query.date, req.query.service, { lead: 30 }) };
  });

  const PublicBook = z.object({
    service: z.enum(PUBLIC_BOOKING_SERVICES as [BookingService, ...BookingService[]]),
    date: DATE,
    time: TIME,
    consent: z.literal(true),
    /** Left empty by people; filled in by robots. */
    website: z.string().max(0).optional(),
    note: z.string().trim().max(300).optional(),
    ...PersonFields,
  });
  r.post(
    '/api/public/booking/:slug',
    { schema: { params: z.object({ slug: z.string().max(80) }), body: PublicBook }, config: { rateLimit: { max: config.NODE_ENV === 'test' ? 1000 : 8, timeWindow: '10 minutes' } } },
    async (req, reply) => {
      const { l } = await publicShop(req.params.slug);
      const b = req.body;
      const today = zonedParts(new Date(), tz).date;
      const last = zonedParts(new Date(zonedToUtc(today, '12:00', tz).getTime() + (BOOKING_DAYS_AHEAD - 1) * 86_400_000), tz).date;
      if (b.date < today || b.date > last) throw badRequest('Choose a day in the next month', { date: 'out_of_range' });
      const created = await db.transaction(async (tx) => {
        const when = await book(tx, l, { service: b.service, date: b.date, time: b.time, lead: 30 });
        const [a] = await tx
          .insert(appointments)
          .values({ locationId: l.id, service: b.service, ...when, firstName: b.firstName, lastName: b.lastName, phone: b.phone, email: b.email ?? null, note: b.note ?? null, source: 'link', consentAt: new Date() })
          .returning();
        // The shop hears of it at once, in the bell, with a link to that day of the Agenda.
        const when2 = `${b.date.slice(8, 10)}/${b.date.slice(5, 7)} ${b.time}`;
        for (const userId of await shopStaff(tx, l.id)) {
          await notify(tx, userId, { kind: 'booking_new', title: `Online booking: ${b.firstName} ${b.lastName}, ${when2}`, link: `/centre/agenda?day=${b.date}`, eventKey: `booking:${a!.id}`, params: { name: `${b.firstName} ${b.lastName}`, when: when2 } });
        }
        return a!;
      });
      reply.code(201);
      const v = apptView(created, tz);
      return { appointment: { service: v.service, date: v.date, time: v.time, firstName: v.firstName }, shop: { name: l.name, phone: l.phone } };
    },
  );
}
