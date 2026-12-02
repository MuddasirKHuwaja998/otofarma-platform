import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { formatMoney } from '@oto/shared';

const here = path.dirname(fileURLToPath(import.meta.url));
const LOGO = path.resolve(here, '..', '..', '..', 'assets', 'logo.png');

export interface PdfInput {
  draft: boolean;
  template: { name: string; body: string; version: number };
  deal: { number: string; name: string; town: string };
  counterparty: string | null;
  version: {
    versionNo: number;
    kind: string;
    title: string;
    validUntil: string | null;
    currency: string;
    acquisitionType: string;
    percentAcquiredBp: number | null;
    fixedConsiderationCents: number;
    payableToSellersCents: number;
    payableTreatment: string;
    debtAssumedCents: number;
    debtTreatment: string;
    agreedPriceCents: number;
    terms: string | null;
  };
  sites: { label: string; addressLine: string; city: string }[];
  obligations: { type: string; payer: string; payee: string; basis: string; amountCents: number | null; percentBp: number | null; frequency: string; startOn: string | null; endOn: string | null }[];
  payments: { kind: string; description: string | null; amountCents: number; dueOn: string | null; milestone: string | null }[];
  issuedOn: string;
  approverName: string | null;
}

const KIND_LABEL: Record<string, string> = { offer: 'Offer', loi: 'Letter of intent (non-binding)', final_agreement: 'Final agreement' };
const INK = '#14171c';
const MUTED = '#5b6472';
// Otofarma brand green, as in the logo.
const ACCENT = '#008F3F';
const RULE = '#dfe3e8';

/** Written-out dates for documents people sign: 27 December 2026. */
export function longDate(iso: string | null | undefined, fallback = '—'): string {
  if (!iso) return fallback;
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** The PDF fonts (standard Helvetica) cover Western European text; map the few symbols they lack. */
const safe = (t: string) => t.replace(/→/g, '›').replace(/[“”]/g, '"').replace(/[‘’]/g, "'");

function fill(template: string, input: PdfInput): string {
  const map: Record<string, string> = {
    deal_name: input.deal.name,
    deal_number: input.deal.number,
    town: input.deal.town,
    counterparty: input.counterparty ?? input.deal.name,
    date: longDate(input.issuedOn),
    version: String(input.version.versionNo),
    valid_until: longDate(input.version.validUntil),
    agreed_price: formatMoney(input.version.agreedPriceCents),
    sites: input.sites.map((s) => `${s.label}, ${s.addressLine}, ${s.city}`).join('; '),
  };
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_m, k: string) => map[k] ?? `{{${k}}}`);
}

/** Renders a dated offer, LOI or agreement PDF from an HQ-managed template (brief section 3). */
export function renderOfferPdf(input: PdfInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margins: { top: 64, bottom: 64, left: 56, right: 56 }, bufferPages: true, info: { Title: `${input.deal.number} — ${input.version.title}`, Author: 'Otofarma S.p.A.' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const left = doc.page.margins.left;

    // Header
    if (fs.existsSync(LOGO)) {
      doc.image(LOGO, left, 40, { height: 28 });
    } else {
      doc.font('Helvetica-Bold').fontSize(13).fillColor(ACCENT).text('OTOFARMA', left, 44, { continued: true }).fillColor(INK).font('Helvetica').text(' S.p.A.');
    }
    doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(`${input.deal.number} · version ${input.version.versionNo} · ${longDate(input.issuedOn)}`, left, 48, { width, align: 'right' });
    doc.moveTo(left, 80).lineTo(left + width, 80).strokeColor(RULE).lineWidth(1).stroke();

    doc.moveDown(2);
    doc.y = 100;
    doc.font('Helvetica').fontSize(9).fillColor(ACCENT).text((KIND_LABEL[input.version.kind] ?? input.version.kind).toUpperCase(), { characterSpacing: 1 });
    doc.moveDown(0.3);
    doc.font('Helvetica-Bold').fontSize(20).fillColor(INK).text(safe(input.version.title), { width });
    doc.moveDown(0.2);
    doc.font('Helvetica').fontSize(10.5).fillColor(MUTED).text(`${input.deal.name} — ${input.deal.town}`);
    if (input.version.validUntil) doc.text(`Valid until ${longDate(input.version.validUntil)}`);
    doc.moveDown(1);

    // Template body
    const body = fill(input.template.body, input);
    // A "# Heading" line may be followed directly by its paragraph: only the heading line is bold.
    for (const block of safe(body).split(/\n\s*\n/)) {
      let t = block.trim();
      if (!t) continue;
      if (t.startsWith('# ')) {
        const [heading, ...rest] = t.split('\n');
        doc.moveDown(0.4).font('Helvetica-Bold').fontSize(12).fillColor(INK).text(heading!.slice(2).trim(), { width });
        doc.moveDown(0.2);
        t = rest.join('\n').trim();
        if (!t) continue;
      }
      doc.font('Helvetica').fontSize(10.5).fillColor(INK).text(t, { width, align: 'justify', lineGap: 2 });
      doc.moveDown(0.6);
    }

    const section = (title: string) => {
      if (doc.y > doc.page.height - 160) doc.addPage();
      doc.moveDown(0.6);
      doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(title);
      doc.moveDown(0.3);
    };
    const row = (cells: string[], widths: number[], bold = false) => {
      if (doc.y > doc.page.height - 90) doc.addPage();
      const y = doc.y;
      let x = left;
      let h = 0;
      cells.forEach((c, i) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).fillColor(bold ? MUTED : INK);
        const w = widths[i]! * width;
        const ch = doc.heightOfString(c, { width: w - 8 });
        doc.text(c, x, y, { width: w - 8 });
        h = Math.max(h, ch);
        x += w;
      });
      doc.y = y + h + 5;
      doc.moveTo(left, doc.y - 2).lineTo(left + width, doc.y - 2).strokeColor(RULE).lineWidth(0.5).stroke();
      doc.x = left;
    };

    const v = input.version;
    section('Price');
    row(['Component', 'Amount', 'Treatment'], [0.5, 0.25, 0.25], true);
    row(['Fixed consideration', formatMoney(v.fixedConsiderationCents), '—'], [0.5, 0.25, 0.25]);
    if (v.payableToSellersCents) row(['Payable to sellers', formatMoney(v.payableToSellersCents), v.payableTreatment === 'included' ? 'Included in price' : 'Additional'], [0.5, 0.25, 0.25]);
    if (v.debtAssumedCents) row(['Debt assumed or settled', formatMoney(v.debtAssumedCents), v.debtTreatment === 'included' ? 'Included in price' : 'Additional'], [0.5, 0.25, 0.25]);
    row(['Agreed price', formatMoney(v.agreedPriceCents), v.acquisitionType === 'share' && v.percentAcquiredBp ? `${v.percentAcquiredBp / 100}% of shares` : v.acquisitionType === 'asset' ? 'Asset purchase' : '—'], [0.5, 0.25, 0.25], true);

    if (input.sites.length) {
      section('Locations covered');
      row(['Site', 'Address'], [0.35, 0.65], true);
      input.sites.forEach((s) => row([s.label, `${s.addressLine}, ${s.city}`], [0.35, 0.65]));
    }
    if (input.obligations.length) {
      section('Ongoing obligations');
      row(['Obligation', 'Payer › payee', 'Amount', 'Frequency', 'Period'], [0.22, 0.26, 0.16, 0.14, 0.22], true);
      input.obligations.forEach((o) =>
        row(
          [
            (o.type.charAt(0).toUpperCase() + o.type.slice(1)).replace(/_/g, ' '),
            safe(`${o.payer} › ${o.payee}`),
            o.basis === 'percent_of_revenue' ? `${(o.percentBp ?? 0) / 100}% of revenue` : formatMoney(o.amountCents),
            o.frequency.replace(/_/g, '-'),
            `${longDate(o.startOn)} – ${longDate(o.endOn, 'open-ended')}`,
          ],
          [0.22, 0.26, 0.16, 0.14, 0.22],
        ),
      );
    }
    if (input.payments.length) {
      section('Payment schedule');
      row(['Payment', 'Due', 'Milestone', 'Amount'], [0.3, 0.18, 0.32, 0.2], true);
      const kindLabel = (k: string) => k.charAt(0).toUpperCase() + k.slice(1);
      input.payments.forEach((p) => row([safe(p.description ? `${kindLabel(p.kind)}: ${p.description}` : kindLabel(p.kind)), longDate(p.dueOn), safe(p.milestone ?? '—'), formatMoney(p.amountCents)], [0.3, 0.18, 0.32, 0.2]));
    }
    if (v.terms) {
      section('Other terms');
      doc.font('Helvetica').fontSize(10).fillColor(INK).text(safe(v.terms), { width, lineGap: 2 });
    }
    if (input.approverName && !input.draft) {
      doc.moveDown(1.2);
      doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(`Approved by ${input.approverName} under the Otofarma approval mandate.`);
    }

    // Footer and draft watermark on every page
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      if (input.draft) {
        doc.save();
        doc.rotate(-35, { origin: [doc.page.width / 2, doc.page.height / 2] });
        doc.font('Helvetica-Bold').fontSize(80).fillColor('#c8102e').opacity(0.08).text('DRAFT', 0, doc.page.height / 2 - 40, { width: doc.page.width, align: 'center' });
        doc.restore();
        doc.opacity(1);
      }
      doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(
        `${input.draft ? 'Draft — not for issue · ' : ''}Template "${input.template.name}" v${input.template.version} · Page ${i + 1} of ${range.count}`,
        left,
        doc.page.height - 44,
        { width, align: 'center', lineBreak: false },
      );
    }
    doc.end();
  });
}
