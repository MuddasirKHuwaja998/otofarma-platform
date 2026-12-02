import { formatMoney } from '@oto/shared';

/** A version reduced to comparable, human-readable values. */
export interface ComparableVersion {
  versionNo: number;
  kind: string;
  title: string;
  validUntil: string | null;
  acquisitionType: string;
  percentAcquiredBp: number | null;
  fixedConsiderationCents: number;
  payableToSellersCents: number;
  payableTreatment: string;
  debtAssumedCents: number;
  debtTreatment: string;
  agreedPriceCents: number;
  terms: string | null;
  sites: { id: string; label: string }[];
  obligations: { type: string; payer: string; payee: string; basis: string; amountCents: number | null; percentBp: number | null; frequency: string; startOn: string | null; endOn: string | null }[];
  payments: { kind: string; amountCents: number; dueOn: string | null; milestone: string | null }[];
  payFigures?: { personLabel: string; figureKind: string; amountCents: number; frequency: string }[];
}

export interface DiffEntry {
  field: string;
  label: string;
  from: string | null;
  to: string | null;
  /** Fields that change an approved commitment (price, payee, site list or another approved term). */
  material: boolean;
}

const pct = (bp: number | null) => (bp == null ? null : `${(bp / 100).toLocaleString('it-IT')}%`);

function obligationLine(o: ComparableVersion['obligations'][number]) {
  const amount = o.basis === 'percent_of_revenue' ? pct(o.percentBp) : formatMoney(o.amountCents);
  return `${o.type.replace(/_/g, ' ')}: ${o.payer} → ${o.payee}, ${amount} ${o.frequency.replace(/_/g, ' ')}${o.startOn ? ` from ${o.startOn}` : ''}${o.endOn ? ` to ${o.endOn}` : ''}`;
}

function paymentLine(p: ComparableVersion['payments'][number]) {
  return `${p.kind}: ${formatMoney(p.amountCents)}${p.dueOn ? ` due ${p.dueOn}` : ''}${p.milestone ? ` (${p.milestone})` : ''}`;
}

function payLine(p: NonNullable<ComparableVersion['payFigures']>[number]) {
  return `${p.personLabel} — ${p.figureKind.replace(/_/g, ' ')}: ${formatMoney(p.amountCents)} ${p.frequency}`;
}

/** Field-by-field comparison used by the approval inbox and the version history. */
export function diffVersions(a: ComparableVersion, b: ComparableVersion): DiffEntry[] {
  const out: DiffEntry[] = [];
  const scalar = (field: string, label: string, fa: string | null, fb: string | null, material: boolean) => {
    if ((fa ?? '') !== (fb ?? '')) out.push({ field, label, from: fa, to: fb, material });
  };
  scalar('kind', 'Document type', a.kind, b.kind, true);
  scalar('title', 'Title', a.title, b.title, false);
  scalar('validUntil', 'Valid until', a.validUntil, b.validUntil, true);
  scalar('acquisitionType', 'Acquisition type', a.acquisitionType, b.acquisitionType, true);
  scalar('percentAcquired', 'Percentage acquired', pct(a.percentAcquiredBp), pct(b.percentAcquiredBp), true);
  scalar('agreedPrice', 'Agreed price', formatMoney(a.agreedPriceCents), formatMoney(b.agreedPriceCents), true);
  scalar('fixedConsideration', 'Fixed consideration', formatMoney(a.fixedConsiderationCents), formatMoney(b.fixedConsiderationCents), true);
  scalar(
    'payableToSellers',
    'Payable to sellers',
    `${formatMoney(a.payableToSellersCents)} (${a.payableTreatment})`,
    `${formatMoney(b.payableToSellersCents)} (${b.payableTreatment})`,
    true,
  );
  scalar('debt', 'Debt assumed or settled', `${formatMoney(a.debtAssumedCents)} (${a.debtTreatment})`, `${formatMoney(b.debtAssumedCents)} (${b.debtTreatment})`, true);
  scalar('terms', 'Other terms', a.terms, b.terms, true);

  const lists: [string, string, string[], string[]][] = [
    ['sites', 'Sites covered', a.sites.map((s) => s.label).sort(), b.sites.map((s) => s.label).sort()],
    ['obligations', 'Ongoing obligations', a.obligations.map(obligationLine), b.obligations.map(obligationLine)],
    ['payments', 'Payment schedule', a.payments.map(paymentLine), b.payments.map(paymentLine)],
  ];
  if (a.payFigures && b.payFigures) lists.push(['payFigures', 'Pay terms', a.payFigures.map(payLine), b.payFigures.map(payLine)]);
  for (const [field, label, la, lb] of lists) {
    const removed = la.filter((x) => !lb.includes(x));
    const added = lb.filter((x) => !la.includes(x));
    for (const x of removed) out.push({ field, label, from: x, to: null, material: true });
    for (const x of added) out.push({ field, label, from: null, to: x, material: true });
  }
  return out;
}
