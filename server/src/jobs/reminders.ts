import { and, eq, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import { ACTIVE_STAGES, EXPIRY_WARNING_DAYS } from '@oto/shared';
import type { Db } from '../db/client.js';
import { deals, diligenceItems, offerVersions } from '../db/schema.js';
import { addDays, notify, todayIn } from '../lib/platform.js';

/**
 * Reminder sweep (brief section 8: "Route reminders ... to the responsible role. Link each alert to its
 * record and suppress repeat notifications for the same event"). Each event has a stable key, so running
 * the sweep again never duplicates a notification.
 */
export async function runReminderSweep(db: Db, timeZone: string, now = new Date()): Promise<number> {
  const today = todayIn(timeZone, now);
  let sent = 0;
  await db.transaction(async (tx) => {
    const overdue = await tx
      .select({ id: deals.id, name: deals.name, due: deals.nextActionDue, text: deals.nextActionText, ownerId: deals.ownerId, nextOwner: deals.nextActionOwnerId })
      .from(deals)
      .where(and(inArray(deals.stage, [...ACTIVE_STAGES]), isNotNull(deals.nextActionDue), lt(deals.nextActionDue, now)));
    for (const d of overdue) {
      const to = d.nextOwner ?? d.ownerId;
      if (!to) continue;
      await notify(tx, to, { kind: 'overdue', title: `Overdue: ${d.text ?? 'next action'}`, body: d.name, link: `/hq/deals/${d.id}`, eventKey: `overdue:${d.id}:${d.due!.toISOString()}`, params: { action: d.text ?? '' } });
      sent++;
    }

    const expiring = await tx
      .select({ id: offerVersions.id, versionNo: offerVersions.versionNo, validUntil: offerVersions.validUntil, dealId: deals.id, name: deals.name, ownerId: deals.ownerId })
      .from(offerVersions)
      .innerJoin(deals, eq(deals.id, offerVersions.dealId))
      .where(
        and(
          inArray(offerVersions.status, ['approved', 'issued']),
          inArray(deals.stage, ['offer', 'final_agreement']),
          sql`${offerVersions.validUntil} between ${today}::date and ${addDays(today, EXPIRY_WARNING_DAYS)}::date`,
        ),
      );
    for (const o of expiring) {
      if (!o.ownerId) continue;
      await notify(tx, o.ownerId, { kind: 'offer_expiring', title: `Offer v${o.versionNo} expires on ${o.validUntil}`, body: o.name, link: `/hq/deals/${o.dealId}?tab=offers`, eventKey: `expiring:${o.id}`, params: { n: o.versionNo, date: String(o.validUntil) } });
      sent++;
    }

    const holds = await tx
      .select({ id: deals.id, name: deals.name, reviewOn: deals.holdReviewOn, to: deals.holdReviewOwnerId })
      .from(deals)
      .where(and(eq(deals.stage, 'on_hold'), isNotNull(deals.holdReviewOn), sql`${deals.holdReviewOn} <= ${today}::date`));
    for (const h of holds) {
      if (!h.to) continue;
      await notify(tx, h.to, { kind: 'hold_review', title: `Review held deal: ${h.name}`, body: `Review date ${h.reviewOn}`, link: `/hq/deals/${h.id}`, eventKey: `holdreview:${h.id}:${h.reviewOn}`, params: { deal: h.name, date: String(h.reviewOn) } });
      sent++;
    }

    const lateItems = await tx
      .select({ id: diligenceItems.id, title: diligenceItems.title, dueOn: diligenceItems.dueOn, ownerId: diligenceItems.ownerId, dealId: deals.id, name: deals.name })
      .from(diligenceItems)
      .innerJoin(deals, eq(deals.id, diligenceItems.dealId))
      .where(
        and(
          inArray(deals.stage, [...ACTIVE_STAGES]),
          isNotNull(diligenceItems.dueOn),
          sql`${diligenceItems.dueOn} < ${today}::date`,
          sql`${diligenceItems.status} not in ('accepted','waived')`,
        ),
      );
    for (const i of lateItems) {
      if (!i.ownerId) continue;
      await notify(tx, i.ownerId, { kind: 'diligence_overdue', title: `Overdue diligence: ${i.title}`, body: i.name, link: `/hq/deals/${i.dealId}?tab=diligence`, eventKey: `ddue:${i.id}:${i.dueOn}`, params: { title: i.title } });
      sent++;
    }
  });
  return sent;
}

export function startReminderJob(db: Db, timeZone: string, log: (msg: string, err?: unknown) => void): () => void {
  const tick = () =>
    runReminderSweep(db, timeZone).catch((err) => {
      // A failed sweep never affects operational records; it is logged and retried next tick.
      log('Reminder sweep failed', err);
    });
  const first = setTimeout(tick, 15_000);
  const timer = setInterval(tick, 10 * 60_000);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
