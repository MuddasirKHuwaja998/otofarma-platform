import type { Lang } from '../../lib/labels.js';
import { ACCENT, BAND, footers, header, INK, money, MUTED, render, RULE, safe, shortDate, SUBTLE } from '../sales/pdf.js';
import type { RuleSnapshot } from './service.js';

export const STATUS: Record<Lang, Record<string, string>> = {
  it: {
    estimated: 'Stimata',
    pending: 'In attesa dei requisiti',
    accrued: 'Maturata',
    approved: 'Approvata',
    awaiting_payment: 'In pagamento',
    paid: 'Pagata',
    cancelled: 'Annullata',
  },
  en: {
    estimated: 'Estimated',
    pending: 'Pending eligibility',
    accrued: 'Accrued',
    approved: 'Approved',
    awaiting_payment: 'Awaiting payment',
    paid: 'Paid',
    cancelled: 'Cancelled',
  },
};

const PAYMENT_STATUS: Record<Lang, Record<string, string>> = {
  it: { awaiting: 'Da pagare', paid: 'Pagato', cancelled: 'Annullato' },
  en: { awaiting: 'To be paid', paid: 'Paid', cancelled: 'Cancelled' },
};

const pct = (bp: number, lang: Lang) => `${(bp / 100).toLocaleString(lang === 'en' ? 'en-GB' : 'it-IT', { maximumFractionDigits: 2 })}%`;

/** "12,5% sul netto" / "50,00 € per apparecchio", as the facility reads its agreement. */
export function ruleLabel(r: Pick<RuleSnapshot, 'kind' | 'value' | 'base' | 'products'> | null, lang: Lang): string {
  if (!r) return '';
  if (r.kind === 'percent') return lang === 'en' ? `${pct(r.value, lang)} of ${r.base === 'gross' ? 'gross' : 'net'}` : `${pct(r.value, lang)} sul ${r.base === 'gross' ? 'lordo' : 'netto'}`;
  const unit = r.products === 'hearing_aids' ? (lang === 'en' ? 'per hearing aid' : 'per apparecchio') : lang === 'en' ? 'per unit' : 'per pezzo';
  return `${money(r.value, lang)} ${unit}`;
}

export interface StatementRow {
  number: string | null;
  date: string;
  kind: 'commission' | 'adjustment';
  contract: string | null;
  patient: string | null;
  facility: string | null;
  products: string;
  rule: string;
  amountCents: number;
  status: string;
  payment: string | null;
  note: string | null;
}

export interface StatementInput {
  lang: Lang;
  facility: { name: string; code: string } | null;
  period: string;
  payment: { number: string; status: string; totalCents: number; paidOn: string | null; reference: string | null; count: number } | null;
  summary: { earnedCents: number; paidCents: number; awaitingCents: number; approvedCents: number; accruedCents: number; expectedCents: number; adjustmentsCents: number };
  rows: StatementRow[];
}

const W = {
  it: {
    title: 'Estratto provvigioni',
    network: 'Rete Otofarma',
    payment: 'Pagamento',
    period: 'Periodo',
    kpi: ['Maturate nel periodo', 'Pagate', 'In pagamento', 'Approvate, da pagare', 'Previste (non ancora dovute)'],
    adjustments: (v: string) => `di cui rettifiche ${v}`,
    payBox: ['Stato', 'Data di pagamento', 'Riferimento', 'Voci', 'Importo'],
    cols: ['N.', 'Data', 'Contratto', 'Paziente', 'Struttura', 'Prodotti', 'Regola', 'Importo', 'Stato', 'Pagamento'],
    adjustment: 'Rettifica',
    total: 'Totale maturato',
    none: 'Nessuna provvigione nel periodo scelto.',
    note: 'Le provvigioni "stimate" e "in attesa dei requisiti" non sono ancora dovute: diventano maturate quando il contratto soddisfa la condizione dell’accordo (di norma la consegna al paziente). Le provvigioni maturate non cambiano più; ogni correzione compare come rettifica. Il paziente è indicato solo con il codice.',
    footer: (d: string, p: number, n: number) => `Otofarma S.p.A. · Estratto provvigioni · stampato il ${d} · pagina ${p} di ${n}`,
  },
  en: {
    title: 'Commission statement',
    network: 'Otofarma network',
    payment: 'Payment',
    period: 'Period',
    kpi: ['Earned in the period', 'Paid', 'Awaiting payment', 'Approved, not yet paid', 'Expected (not yet due)'],
    adjustments: (v: string) => `including adjustments ${v}`,
    payBox: ['Status', 'Payment date', 'Reference', 'Entries', 'Amount'],
    cols: ['No.', 'Date', 'Contract', 'Patient', 'Facility', 'Products', 'Rule', 'Amount', 'Status', 'Payment'],
    adjustment: 'Adjustment',
    total: 'Total earned',
    none: 'No commissions in the chosen period.',
    note: '"Estimated" and "pending eligibility" commissions are not due yet: they accrue when the contract meets the agreement’s condition (usually delivery to the patient). Accrued commissions no longer change; any correction appears as an adjustment. Patients are shown by code only.',
    footer: (d: string, p: number, n: number) => `Otofarma S.p.A. · Commission statement · printed on ${d} · page ${p} of ${n}`,
  },
};

export function renderStatement(input: StatementInput): Promise<Buffer> {
  const w = W[input.lang];
  const printed = shortDate(new Date().toISOString());
  const scope = input.facility ? `${input.facility.name} · ${input.facility.code}` : w.network;
  return render({ size: 'A4', layout: 'landscape', margins: { top: 84, bottom: 44, left: 36, right: 36 }, info: { Title: `${w.title} — ${scope}`, Author: 'Otofarma S.p.A.' } }, (doc) => {
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    header(doc, `${w.title} · ${scope}`);
    doc.on('pageAdded', () => header(doc, `${w.title} · ${scope}`));

    doc.font('Helvetica-Bold').fontSize(17).fillColor(INK).text(input.payment ? `${w.title} · ${input.payment.number}` : w.title, left, 86, { width });
    doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(safe(scope), { width });
    doc.font('Helvetica').fontSize(8.5).fillColor(SUBTLE).text(safe(`${input.payment ? w.payment : w.period}: ${input.period}`), { width });
    doc.moveDown(0.8);

    const boxes = (labels: string[], values: string[], subs: string[] = [], accent = -1) => {
      const gap = 8;
      const n = labels.length;
      const kw = (width - gap * (n - 1)) / n;
      const ky = doc.y;
      labels.forEach((label, i) => {
        const x = left + i * (kw + gap);
        doc.roundedRect(x, ky, kw, 50, 5).fillAndStroke(BAND, RULE);
        doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(label, x + 9, ky + 8, { width: kw - 18, lineBreak: false });
        // Long values (a bank reference) shrink to fit their box instead of wrapping out of it.
        let size = 13;
        doc.font('Helvetica-Bold');
        while (size > 7 && doc.fontSize(size).widthOfString(safe(values[i]!)) > kw - 18) size -= 0.5;
        doc.fontSize(size).fillColor(i === accent ? ACCENT : INK).text(safe(values[i]!), x + 9, ky + 20 + (13 - size) / 2, { width: kw - 18, lineBreak: false });
        if (subs[i]) doc.font('Helvetica').fontSize(7).fillColor(SUBTLE).text(safe(subs[i]!), x + 9, ky + 37, { width: kw - 18, lineBreak: false });
      });
      doc.y = ky + 62;
      doc.x = left;
    };

    if (input.payment) {
      const p = input.payment;
      boxes(w.payBox, [PAYMENT_STATUS[input.lang][p.status] ?? p.status, p.paidOn ? shortDate(p.paidOn) : '—', p.reference || '—', String(p.count), money(p.totalCents, input.lang)], [], 4);
    } else {
      const s = input.summary;
      boxes(
        w.kpi,
        [money(s.earnedCents, input.lang), money(s.paidCents, input.lang), money(s.awaitingCents, input.lang), money(s.approvedCents + s.accruedCents, input.lang), money(s.expectedCents, input.lang)],
        [s.adjustmentsCents ? w.adjustments(money(s.adjustmentsCents, input.lang)) : ''],
        0,
      );
    }

    const showFacility = !input.facility;
    const all = [0.1, 0.065, 0.095, 0.075, showFacility ? 0.12 : 0, 0.15, 0.14, 0.08, 0.09, 0.085];
    const keep = all.map((x, i) => (x > 0 ? i : -1)).filter((i) => i >= 0);
    const scale = 1 / keep.reduce((t, i) => t + all[i]!, 0);
    const widths = keep.map((i) => all[i]! * scale * width);
    const RIGHT = new Set([7]);
    const drawRow = (cells: string[], opts: { head?: boolean; band?: boolean; bold?: boolean; muted?: boolean; span?: number } = {}) => {
      const shown = keep.map((i) => cells[i] ?? '');
      const span = opts.span ?? 1;
      const cellW = (j: number) => (j === 0 ? widths.slice(0, span).reduce((a, b) => a + b, 0) : widths[j]!);
      doc.font(opts.head || opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.head ? 7 : 8);
      const hh = Math.max(...shown.map((c, j) => (j > 0 && j < span ? 0 : doc.heightOfString(safe(c), { width: cellW(j) - 6 }))), 9);
      if (doc.y + hh + 8 > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
        doc.y = doc.page.margins.top;
        if (!opts.head) drawRow([...w.cols], { head: true });
      }
      const y = doc.y;
      if (opts.band) doc.rect(left, y - 3, width, hh + 7).fill(BAND);
      let x = left;
      shown.forEach((c, j) => {
        if (j > 0 && j < span) {
          x += widths[j]!;
          return;
        }
        doc.font(opts.head || opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.head ? 7 : 8).fillColor(opts.head ? MUTED : opts.muted ? SUBTLE : INK);
        doc.text(safe(c), x + 3, y, { width: cellW(j) - 6, align: RIGHT.has(keep[j]!) ? 'right' : 'left' });
        x += j === 0 ? widths[0]! : widths[j]!;
      });
      doc.y = y + hh + 7;
      doc.moveTo(left, doc.y - 3).lineTo(left + width, doc.y - 3).strokeColor(RULE).lineWidth(opts.head ? 0.9 : 0.4).stroke();
      doc.x = left;
    };
    drawRow([...w.cols], { head: true });
    if (!input.rows.length) doc.moveDown(0.6).font('Helvetica').fontSize(9.5).fillColor(MUTED).text(w.none, left, doc.y, { width, align: 'center' });
    input.rows.forEach((r, i) =>
      drawRow(
        [
          r.number ?? '—',
          shortDate(r.date),
          r.contract ?? '',
          r.patient ?? '',
          r.facility ?? '',
          r.kind === 'adjustment' ? `${w.adjustment}${r.note ? `: ${r.note}` : ''}` : r.products,
          r.rule,
          money(r.amountCents, input.lang),
          STATUS[input.lang][r.status] ?? r.status,
          r.payment ?? '',
        ],
        { band: i % 2 === 1, muted: r.status === 'cancelled' },
      ),
    );
    if (input.rows.length) {
      // Only what is due counts: estimates and commissions still pending are shown but not added up.
      const counted = input.rows.filter((r) => !['cancelled', 'estimated', 'pending'].includes(r.status));
      const cells = Array<string>(10).fill('');
      cells[0] = `${w.total} (${counted.length})`;
      cells[7] = money(counted.reduce((t, r) => t + r.amountCents, 0), input.lang);
      drawRow(cells, { bold: true, span: keep.indexOf(7) });
    }
    doc.moveDown(0.6);
    if (doc.y > doc.page.height - doc.page.margins.bottom - 30) {
      doc.addPage();
      doc.y = doc.page.margins.top;
    }
    doc.font('Helvetica').fontSize(7.5).fillColor(SUBTLE).text(w.note, left, doc.y, { width });
    footers(doc, (p, n) => w.footer(printed, p, n));
  });
}
