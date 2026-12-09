import { and, asc, eq, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { commissionNumber, commissionPaymentNumber } from '@oto/shared';
import { syncCommissions } from '../modules/commissions/service.js';
import type { Tx } from './client.js';
import { commissionPayments, commissionRules, commissions, items, notifications, reservations } from './schema.js';

/**
 * Demo commissions (module 06), for the demo database only: the network agreement, the accessories rule, the
 * facility's own agreement from the summer, an autumn promotion on DEA 2, and an old agreement no longer in use.
 * A year of contracts gets its commissions from the real engine; months already closed are approved and paid,
 * last month is in a payment run waiting for the bank transfer, and this month's are waiting for approval.
 */
export async function seedCommissionDemo(
  tx: Tx,
  c: { shopId: string; anna: string; finance: string; tz: string; day: (n: number) => string; at: (n: number, hour?: number) => Date },
) {
  const { day, at } = c;
  const [dea] = await tx.select({ id: items.id }).from(items).where(eq(items.name, 'Otofarma DEA 2 RIC'));
  const rule = (v: Partial<typeof commissionRules.$inferInsert> & Pick<typeof commissionRules.$inferInsert, 'name' | 'kind' | 'value' | 'products'>, createdDaysAgo: number) => ({
    base: 'net',
    eligibility: 'delivered',
    promo: false,
    active: true,
    createdBy: c.finance,
    updatedBy: c.finance,
    createdAt: at(-createdDaysAgo, 9),
    updatedAt: at(-createdDaysAgo, 9),
    ...v,
  });
  const year = Number(day(0).slice(0, 4));
  await tx.insert(commissionRules).values([
    rule(
      {
        name: 'Accordo 2025 – apparecchi acustici',
        description: 'Accordo di rete in vigore fino al 2025, sostituito dall’accordo standard 2026.',
        kind: 'percent',
        value: 800,
        products: 'hearing_aids',
        validTo: `${year - 1}-12-31`,
        active: false,
      },
      600,
    ),
    rule(
      {
        name: 'Accordo standard di rete – apparecchi acustici',
        description: 'Per ogni apparecchio venduto dalle strutture affiliate, sul prezzo al netto di IVA e sconti. Dovuta alla consegna al paziente.',
        kind: 'percent',
        value: 1000,
        products: 'hearing_aids',
        validFrom: day(-420),
      },
      430,
    ),
    rule(
      {
        name: 'Accessori e ricambi',
        description: 'Caricatori, accessori wireless e materiali di consumo venduti con un contratto.',
        kind: 'percent',
        value: 500,
        products: 'accessories',
        validFrom: day(-420),
      },
      430,
    ),
    rule(
      {
        name: 'Accordo Farmacia San Gennaro',
        description: 'Condizione riservata alla struttura dopo il primo semestre di attività: 12% sugli apparecchi acustici.',
        kind: 'percent',
        value: 1200,
        products: 'hearing_aids',
        locationId: c.shopId,
        validFrom: day(-150),
      },
      152,
    ),
    rule(
      {
        name: 'Promo autunno DEA 2',
        description: 'In aggiunta all’accordo: 40 € per ogni DEA 2 RIC nei contratti inviati da ottobre a dicembre.',
        kind: 'fixed',
        value: 4000,
        products: 'item',
        itemId: dea?.id ?? null,
        validFrom: `${year}-10-01`,
        validTo: `${year}-12-31`,
        promo: true,
      },
      75,
    ),
  ]);

  // The engine works out every contract's commissions from the rules, as it does on the live site.
  await syncCommissions(tx, eq(reservations.locationId, c.shopId), { tz: c.tz, actorId: c.finance });

  // A training bonus head office granted in September.
  await tx.insert(commissions).values({
    kind: 'adjustment',
    locationId: c.shopId,
    status: 'approved',
    amountCents: 5000,
    accruedOn: `${year}-09-30`,
    approvedAt: new Date(`${year}-09-30T10:00:00Z`),
    approvedBy: c.finance,
    reason: 'Bonus formazione AUDIOTEST: tre operatori certificati',
    createdBy: c.finance,
    createdAt: new Date(`${year}-09-30T10:00:00Z`),
  });

  // Numbers follow the accrual dates, as they would have in real use.
  const numbered = await tx
    .select({ id: commissions.id, accruedOn: commissions.accruedOn })
    .from(commissions)
    .where(and(eq(commissions.locationId, c.shopId), isNotNull(commissions.accruedOn)))
    .orderBy(asc(commissions.accruedOn), asc(commissions.createdAt));
  for (const r of numbered) await tx.update(commissions).set({ number: `TMP-${r.id}` }).where(eq(commissions.id, r.id));
  for (const [i, r] of numbered.entries()) await tx.update(commissions).set({ number: commissionNumber(i + 1, r.accruedOn!.slice(0, 4)) }).where(eq(commissions.id, r.id));
  await tx.execute(sql`select setval('commission_number_seq', ${Math.max(1, numbered.length)})`);

  // Closed months: approved a few days after accruing, then paid with the next month's transfer.
  const thisMonth = day(0).slice(0, 7);
  const lastMonth = monthBefore(thisMonth);
  const accrued = await tx
    .select({ id: commissions.id, accruedOn: commissions.accruedOn, amount: commissions.amountCents, status: commissions.status })
    .from(commissions)
    .where(and(eq(commissions.locationId, c.shopId), inArray(commissions.status, ['accrued', 'approved']), lt(commissions.accruedOn, `${thisMonth}-01`)));
  const byMonth = new Map<string, typeof accrued>();
  for (const r of accrued) byMonth.set(r.accruedOn!.slice(0, 7), [...(byMonth.get(r.accruedOn!.slice(0, 7)) ?? []), r]);
  let paymentSeq = 0;
  let lastPaid: { id: string; number: string; total: number; paidOn: string } | null = null;
  for (const month of [...byMonth.keys()].sort()) {
    const rows = byMonth.get(month)!;
    for (const r of rows) {
      if (r.status === 'accrued') {
        const approved = new Date(`${addDaysIso(r.accruedOn!, 3)}T10:00:00Z`);
        await tx.update(commissions).set({ status: 'approved', approvedAt: approved, approvedBy: c.finance }).where(eq(commissions.id, r.id));
      }
    }
    const next = monthAfter(month);
    const total = rows.reduce((t, r) => t + r.amount, 0);
    const number = commissionPaymentNumber(++paymentSeq, next.slice(0, 4));
    const created = new Date(`${next}-08T09:30:00Z`);
    const paidOn = `${next}-15`;
    const paid = month !== lastMonth && paidOn <= day(0);
    const [p] = await tx
      .insert(commissionPayments)
      .values({
        number,
        locationId: c.shopId,
        status: paid ? 'paid' : 'awaiting',
        totalCents: total,
        paidOn: paid ? paidOn : null,
        reference: paid ? `CRO ${next.replace('-', '')}15${String(4400 + paymentSeq).padStart(6, '0')}` : null,
        note: paid ? `Provvigioni di ${month}` : null,
        createdBy: c.finance,
        createdAt: created,
        paidBy: paid ? c.finance : null,
        paidAt: paid ? new Date(`${paidOn}T11:00:00Z`) : null,
        updatedAt: paid ? new Date(`${paidOn}T11:00:00Z`) : created,
      })
      .returning();
    await tx
      .update(commissions)
      .set({ status: paid ? 'paid' : 'awaiting_payment', paymentId: p!.id })
      .where(inArray(commissions.id, rows.map((r) => r.id)));
    if (paid) lastPaid = { id: p!.id, number, total, paidOn };
  }
  await tx.execute(sql`select setval('commission_payment_seq', ${Math.max(1, paymentSeq)})`);

  // What the facility manager was told: this month's accrual and the last transfer.
  const [recent] = await tx
    .select({ number: reservations.number, amount: sql<number>`sum(${commissions.amountCents})::bigint`, reservationId: commissions.reservationId })
    .from(commissions)
    .innerJoin(reservations, eq(reservations.id, commissions.reservationId))
    .where(and(eq(commissions.locationId, c.shopId), eq(commissions.status, 'accrued')))
    .groupBy(reservations.number, commissions.reservationId)
    .limit(1);
  if (recent) {
    const cents = Number(recent.amount);
    await tx.insert(notifications).values({
      userId: c.anna,
      kind: 'commission_accrued',
      title: `Commission accrued on ${recent.number}: ${(cents / 100).toFixed(2)} €`,
      link: '/centre/commissions',
      eventKey: `commission:${recent.reservationId}:accrued:${cents}`,
      params: { number: recent.number ?? '', cents },
      createdAt: at(-6, 11),
    });
  }
  if (lastPaid) {
    await tx.insert(notifications).values({
      userId: c.anna,
      kind: 'commission_paid',
      title: `Commission payment ${lastPaid.number}: ${(lastPaid.total / 100).toFixed(2)} € paid`,
      link: '/centre/commissions?tab=payments',
      eventKey: `commission-payment:${lastPaid.id}:paid`,
      params: { number: lastPaid.number, cents: lastPaid.total, date: lastPaid.paidOn },
      createdAt: new Date(`${lastPaid.paidOn}T11:05:00Z`),
      readAt: new Date(`${lastPaid.paidOn}T15:00:00Z`),
    });
  }
}

function monthAfter(ym: string) {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
function monthBefore(ym: string) {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
function addDaysIso(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
