import { asc, eq, inArray } from 'drizzle-orm';
import { earStyle, type ContractSignature } from '@oto/shared';
import type { Tx } from '../../db/client.js';
import { items, locations, patients, reservationLines, users } from '../../db/schema.js';
import { todayIn } from '../../lib/platform.js';
import type { OdiensContractInput } from './contractPdf.js';
import { currentContractSignatures, type Reservation } from './service.js';

/** Local date and time (YYYY-MM-DDTHH:MM) in the platform's time zone. */
function localIso(d: Date | null, timeZone: string): string | null {
  if (!d) return null;
  return new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d).replace(' ', 'T');
}

/** Everything the ODIENS form shows, from the reservation, its lines, the patient and the shop. */
export async function contractPdfInput(tx: Tx, r: Reservation, loc: typeof locations.$inferSelect, tz: string): Promise<OdiensContractInput> {
  const [[p], lines, sigs] = await Promise.all([
    tx.select().from(patients).where(eq(patients.id, r.patientId)),
    tx.select().from(reservationLines).where(eq(reservationLines.reservationId, r.id)).orderBy(asc(reservationLines.sort)),
    currentContractSignatures(tx, r),
  ]);
  const itemIds = [...new Set(lines.map((l) => l.itemId).filter((x): x is string => !!x))];
  const styles = new Map((itemIds.length ? await tx.select({ id: items.id, formFactor: items.formFactor }).from(items).where(inArray(items.id, itemIds)) : []).map((i) => [i.id, earStyle(i.formFactor)]));
  const userIds = [r.createdBy, sigs[0]?.signedBy].filter((x): x is string => !!x);
  const names = new Map((userIds.length ? await tx.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, userIds)) : []).map((u) => [u.id, u.name]));

  // Patient details as sent (snapshot), else as they are now.
  const snap = (r.patientSnapshot ?? {}) as Record<string, string | null | undefined>;
  const pick = (k: string) => (r.number && snap[k] !== undefined ? snap[k] : p ? ((p as Record<string, unknown>)[k] as string | null) : null) ?? '';

  const aids = lines.filter((l) => l.kind === 'hearing_aid');
  const extras = lines.filter((l) => l.kind !== 'hearing_aid');
  const count = aids.reduce((n, l) => n + (l.side === 'both' ? 2 : 1), 0);
  const aidStyles = [...new Set(aids.map((l) => (l.itemId ? styles.get(l.itemId) : null) ?? null))];

  // VAT included in the prices: split the total (after any discount, shared out by amount) into taxable and VAT.
  const gross = lines.map((l) => l.unitCents * l.quantity);
  const subtotal = gross.reduce((a, b) => a + b, 0) || 1;
  let taxable = 0;
  lines.forEach((l, i) => {
    const net = gross[i]! - Math.round((r.discountCents * gross[i]!) / subtotal);
    const rate = l.vatRate ?? (l.kind === 'hearing_aid' ? 4 : 22);
    taxable += Math.round(net / (1 + rate / 100));
  });
  const rates = new Set(lines.map((l) => l.vatRate ?? (l.kind === 'hearing_aid' ? 4 : 22)));
  const deposit = r.depositReceivedCents || r.initialDepositCents || 0;
  const signatures: Partial<Record<ContractSignature, OdiensContractInput['signatures'][ContractSignature]>> = {};
  for (const s of sigs) signatures[s.kind as ContractSignature] = s.strokes;
  const status = r.status;
  const notes = [r.discountCents > 0 ? `Sconto applicato € ${(r.discountCents / 100).toFixed(2).replace('.', ',')}${r.discountReason ? ` (${r.discountReason})` : ''}` : null, r.paymentMethod === 'installments' && r.installmentsCount ? `Finanziaria${r.financingProvider ? ` ${r.financingProvider}` : ''}: ${r.installmentsCount} rate${r.installmentCents ? ` da € ${(r.installmentCents / 100).toFixed(2).replace('.', ',')}` : ''}` : null, r.notes]
    .filter(Boolean)
    .join(' · ');

  return {
    number: r.number,
    date: todayIn(tz, r.contractSignedAt ?? r.firstSubmittedAt ?? r.createdAt),
    shop: {
      name: loc.name,
      code: loc.code,
      address: [loc.addressLine, [loc.postcode, loc.town, loc.province ? `(${loc.province})` : null].filter(Boolean).join(' ')].filter(Boolean).join(', '),
      phone: loc.phone,
    },
    consultant: names.get(r.createdBy ?? '') ?? null,
    audioprosthetist: r.audioprosthetist,
    patient: {
      name: `${pick('lastName')} ${pick('firstName')}`.trim(),
      address: [pick('addressLine'), pick('streetNumber')].filter(Boolean).join(' '),
      town: [pick('town'), pick('province') ? `(${pick('province')})` : ''].filter(Boolean).join(' '),
      postcode: pick('postcode'),
      email: pick('email'),
      mobile: pick('phone'),
      birthPlace: pick('birthPlace'),
      birthDate: pick('birthDate'),
      asl: r.asl ?? '',
      code: pick('code'),
      taxCode: pick('taxCode').toUpperCase(),
    },
    types: { hearingAids: count > 0, aslPractice: r.aslPractice, accessories: extras.length > 0 },
    aids: { count, style: aidStyles.length === 1 ? aidStyles[0]! : null, side: count === 1 ? ((aids[0]?.side as 'right' | 'left') ?? null) : null, amountCents: aids.reduce((a, l) => a + l.unitCents * l.quantity, 0) },
    extras: extras.map((l) => ({ name: l.name, quantity: l.quantity, amountCents: l.unitCents * l.quantity })),
    totals: { taxableCents: taxable, vatCents: r.totalCents - taxable, vatLabel: rates.size === 1 ? `IVA ${[...rates][0]}%` : 'IVA', totalCents: r.totalCents, depositCents: deposit, balanceCents: Math.max(0, r.totalCents - deposit) },
    payment: r.paymentMethod === 'other' ? (r.paymentOther ?? 'altro') : r.paymentMethod,
    prescription: r.prescriptionSource,
    insurance: r.insurance,
    phase: { awaiting: ['submitted', 'under_review', 'docs_required', 'approved', 'payment_pending', 'in_production', 'ready_to_ship', 'shipped', 'ready_for_delivery'].includes(status), fitted: status === 'delivered' },
    signatures,
    signedAt: r.contractSignMethod === 'screen' ? localIso(r.contractSignedAt, tz) : null,
    signedBy: names.get(sigs[0]?.signedBy ?? '') ?? null,
    deliveredOn: r.deliveredOn,
    notes: notes || null,
    hash: r.contractHash ?? '',
  };
}

