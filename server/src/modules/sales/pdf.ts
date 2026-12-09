import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { formatMoney } from '@oto/shared';
import type { Lang } from '../../lib/labels.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const LOGO = path.resolve(here, '..', '..', '..', 'assets', 'logo.png');

export const INK = '#14171c';
export const MUTED = '#5b6472';
export const SUBTLE = '#8a93a0';
export const ACCENT = '#008F3F'; // Otofarma green, as in the logo
export const RULE = '#dfe3e8';
export const BAND = '#f3f6f4';

/** The standard PDF fonts cover Western European text; map the few symbols they lack. */
export const safe = (t: string) => t.replace(/→/g, '›').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\u202f/g, ' ');

const locale = (lang: Lang) => (lang === 'en' ? 'en-GB' : 'it-IT');
/** Amounts as the web app writes them: Italian groups 4-digit amounts too ("1.768,43 €"). */
export function money(cents: number, lang: Lang): string {
  const loc = lang === 'en' ? 'en-IE' : 'it-IT';
  try {
    return safe(new Intl.NumberFormat(loc, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions).format(cents / 100));
  } catch {
    return safe(formatMoney(cents, loc));
  }
}

/** 9 December 2026 / 9 dicembre 2026 (calendar dates, never shifted by time zones). */
export function longDate(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return '';
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(locale(lang), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** 09/12/2026 */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function render(options: PDFKit.PDFDocumentOptions, draw: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ bufferPages: true, ...options });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      draw(doc);
      doc.end();
    } catch (e) {
      reject(e);
    }
  });
}

export function header(doc: PDFKit.PDFDocument, right: string) {
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const top = 34;
  if (fs.existsSync(LOGO)) doc.image(LOGO, left, top, { height: 26 });
  else doc.font('Helvetica-Bold').fontSize(13).fillColor(ACCENT).text('OTOFARMA', left, top + 4, { lineBreak: false });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(safe(right), left, top + 8, { width, align: 'right', lineBreak: false });
  doc.moveTo(left, top + 38).lineTo(left + width, top + 38).strokeColor(RULE).lineWidth(1).stroke();
}

export function footers(doc: PDFKit.PDFDocument, text: (page: number, pages: number) => string) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    // Writing inside the bottom margin must not start a new page.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor(SUBTLE).text(safe(text(i + 1, range.count)), left, doc.page.height - 30, { width, align: 'center', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
}

// ---------------------------------------------------------------------------
// The delivery receipt the patient signs (module 05)

export interface ReceiptInput {
  lang: Lang;
  number: string;
  contractDate: string;
  deliveredOn: string | null;
  confirmedBy: string | null;
  facility: { name: string; code: string; address: string; phone: string | null };
  patient: { name: string; code: string | null; birthDate: string | null; birthPlace: string | null; taxCode: string | null; address: string };
  lines: { kind: 'hearing_aid' | 'accessory'; side: string | null; name: string; code: string; quantity: number; serialRight: string | null; serialLeft: string | null }[];
}

const RECEIPT = {
  it: {
    docLabel: 'Ricevuta di consegna',
    eyebrow: 'RICEVUTA DI CONSEGNA',
    title: 'Consegna di apparecchi acustici',
    contract: (n: string, d: string) => `Contratto n. ${n} del ${d}`,
    facility: 'Struttura affiliata',
    patient: 'Paziente',
    patientCode: 'Codice paziente',
    born: (d: string, p: string | null) => `Nato/a il ${d}${p ? ` a ${p}` : ''}`,
    taxCode: 'Codice fiscale',
    phone: 'Tel.',
    items: 'Apparecchi e accessori consegnati',
    cols: ['Prodotto', 'Codice', 'Orecchio', 'Numero di serie', 'Q.tà'],
    ear: { right: 'Destro', left: 'Sinistro' } as Record<string, string>,
    declaration: (n: string) =>
      `Il/La sottoscritto/a dichiara di aver ricevuto gli apparecchi acustici e gli accessori sopra elencati, relativi al contratto n. ${n}, integri e completi della documentazione d'uso, e di essere stato/a informato/a sul loro corretto utilizzo e sulla loro manutenzione.`,
    date: 'Data di consegna',
    place: 'Luogo',
    signPatient: 'Firma del paziente (o di chi lo rappresenta)',
    signFacility: 'Timbro e firma della struttura',
    operator: (n: string) => `Operatore: ${n}`,
    note: 'La ricevuta firmata resta alla struttura e viene caricata nella prenotazione sulla piattaforma Otofarma.',
    footer: (n: string, d: string) => `Otofarma S.p.A. · Ricevuta di consegna ${n} · stampata il ${d}`,
  },
  en: {
    docLabel: 'Delivery receipt',
    eyebrow: 'DELIVERY RECEIPT',
    title: 'Delivery of hearing aids',
    contract: (n: string, d: string) => `Contract no. ${n} of ${d}`,
    facility: 'Affiliated facility',
    patient: 'Patient',
    patientCode: 'Patient code',
    born: (d: string, p: string | null) => `Born on ${d}${p ? ` in ${p}` : ''}`,
    taxCode: 'Tax code',
    phone: 'Tel.',
    items: 'Hearing aids and accessories delivered',
    cols: ['Product', 'Code', 'Ear', 'Serial number', 'Qty'],
    ear: { right: 'Right', left: 'Left' } as Record<string, string>,
    declaration: (n: string) =>
      `The undersigned confirms having received the hearing aids and accessories listed above, under contract no. ${n}, undamaged and complete with their user documentation, and having been shown how to use and look after them.`,
    date: 'Delivery date',
    place: 'Place',
    signPatient: 'Signature of the patient (or their representative)',
    signFacility: 'Stamp and signature of the facility',
    operator: (n: string) => `Operator: ${n}`,
    note: 'The signed receipt stays with the facility and is uploaded to the reservation on the Otofarma platform.',
    footer: (n: string, d: string) => `Otofarma S.p.A. · Delivery receipt ${n} · printed on ${d}`,
  },
} as const;

export function renderDeliveryReceipt(input: ReceiptInput): Promise<Buffer> {
  const w = RECEIPT[input.lang];
  const printed = shortDate(new Date().toISOString());
  return render({ size: 'A4', margins: { top: 90, bottom: 56, left: 56, right: 56 }, info: { Title: `${w.docLabel} ${input.number}`, Author: 'Otofarma S.p.A.' } }, (doc) => {
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    header(doc, `${w.docLabel} · ${input.number}`);

    doc.font('Helvetica').fontSize(8.5).fillColor(ACCENT).text(w.eyebrow, left, 96, { characterSpacing: 1.2 });
    doc.moveDown(0.25);
    doc.font('Helvetica-Bold').fontSize(19).fillColor(INK).text(w.title, { width });
    doc.moveDown(0.15);
    doc.font('Helvetica').fontSize(10.5).fillColor(MUTED).text(safe(w.contract(input.number, longDate(input.contractDate, input.lang))));
    doc.moveDown(1);

    // Facility and patient, side by side
    const gap = 14;
    const boxW = (width - gap) / 2;
    const pad = 12;
    const top = doc.y;
    const f = input.facility;
    const p = input.patient;
    const facilityLines = [f.address, `${f.code}${f.phone ? ` · ${w.phone} ${f.phone}` : ''}`].filter(Boolean);
    const patientLines = [
      p.birthDate ? w.born(shortDate(p.birthDate), p.birthPlace) : null,
      p.taxCode ? `${w.taxCode}: ${p.taxCode}` : null,
      p.address || null,
      p.code ? `${w.patientCode}: ${p.code}` : null,
    ].filter((x): x is string => !!x);
    const boxHeight = (title: string, name: string, lines: string[]) => {
      doc.font('Helvetica-Bold').fontSize(11);
      let h = pad + 12 + doc.heightOfString(safe(name), { width: boxW - pad * 2 }) + 3;
      doc.font('Helvetica').fontSize(9);
      for (const l of lines) h += doc.heightOfString(safe(l), { width: boxW - pad * 2 }) + 2;
      return h + pad + (title ? 0 : 0);
    };
    const h = Math.max(boxHeight(w.facility, f.name, facilityLines), boxHeight(w.patient, p.name, patientLines));
    const box = (x: number, title: string, name: string, lines: string[]) => {
      doc.roundedRect(x, top, boxW, h, 6).fillAndStroke(BAND, RULE);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(SUBTLE).text(title.toUpperCase(), x + pad, top + pad, { width: boxW - pad * 2, characterSpacing: 0.8 });
      doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(safe(name), x + pad, top + pad + 12, { width: boxW - pad * 2 });
      doc.moveDown(0.15);
      doc.font('Helvetica').fontSize(9).fillColor(INK);
      for (const l of lines) doc.text(safe(l), x + pad, doc.y + 2, { width: boxW - pad * 2 });
    };
    box(left, w.facility, f.name, facilityLines);
    box(left + boxW + gap, w.patient, p.name, patientLines);
    doc.y = top + h + 22;
    doc.x = left;

    // What was handed over
    doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(w.items, left, doc.y);
    doc.moveDown(0.5);
    const cols = [0.4, 0.13, 0.13, 0.26, 0.08];
    const rows: { cells: string[]; serialBlank: boolean }[] = [];
    for (const l of input.lines) {
      if (l.kind === 'hearing_aid') {
        const ears = l.side === 'both' ? ['right', 'left'] : [l.side ?? ''];
        for (const ear of ears) {
          const serial = ear === 'right' ? l.serialRight : ear === 'left' ? l.serialLeft : null;
          rows.push({ cells: [l.name, l.code, w.ear[ear] ?? '—', serial ?? '', '1'], serialBlank: !serial });
        }
      } else rows.push({ cells: [l.name, l.code, '—', '—', String(l.quantity)], serialBlank: false });
    }
    const drawRow = (cells: string[], head: boolean, serialBlank = false) => {
      const y = doc.y;
      let x = left;
      let rowH = 0;
      cells.forEach((c, i) => {
        const cw = cols[i]! * width;
        doc.font(head ? 'Helvetica-Bold' : 'Helvetica').fontSize(head ? 8 : 9.5).fillColor(head ? MUTED : INK);
        const align = i === cells.length - 1 ? 'right' : 'left';
        doc.text(safe(c), x, y, { width: cw - 8, align });
        rowH = Math.max(rowH, doc.heightOfString(safe(c), { width: cw - 8 }));
        if (serialBlank && i === 3) doc.moveTo(x, y + 11).lineTo(x + cw - 14, y + 11).strokeColor(SUBTLE).lineWidth(0.6).dash(1.5, { space: 2 }).stroke().undash();
        x += cw;
      });
      doc.y = y + Math.max(rowH, 12) + 7;
      doc.moveTo(left, doc.y - 3.5).lineTo(left + width, doc.y - 3.5).strokeColor(RULE).lineWidth(head ? 0.9 : 0.5).stroke();
      doc.x = left;
    };
    drawRow([...w.cols], true);
    for (const r of rows) drawRow(r.cells, false, r.serialBlank);

    // Declaration
    doc.moveDown(1);
    doc.font('Helvetica').fontSize(10).fillColor(INK).text(safe(w.declaration(input.number)), left, doc.y, { width, align: 'justify', lineGap: 2.5 });
    doc.moveDown(1.4);

    // Date and place
    const fieldY = doc.y;
    const half = (width - 30) / 2;
    const field = (x: number, labelText: string, value: string) => {
      doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(labelText, x, fieldY, { width: half });
      doc.font('Helvetica').fontSize(11).fillColor(INK).text(safe(value), x, fieldY + 14, { width: half, lineBreak: false });
      doc.moveTo(x, fieldY + 30).lineTo(x + half, fieldY + 30).strokeColor(SUBTLE).lineWidth(0.6).stroke();
    };
    field(left, w.date, input.deliveredOn ? shortDate(input.deliveredOn) : '');
    field(left + half + 30, w.place, '');
    doc.y = fieldY + 56;

    // Signatures
    if (doc.y > doc.page.height - 170) doc.addPage();
    const signY = doc.y;
    const sign = (x: number, labelText: string, under?: string) => {
      doc.moveTo(x, signY + 54).lineTo(x + half, signY + 54).strokeColor(INK).lineWidth(0.7).stroke();
      doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(labelText, x, signY + 60, { width: half });
      if (under) doc.font('Helvetica').fontSize(8.5).fillColor(INK).text(safe(under), x, doc.y + 1, { width: half });
    };
    sign(left, w.signPatient);
    sign(left + half + 30, w.signFacility, input.confirmedBy ? w.operator(input.confirmedBy) : undefined);
    doc.y = signY + 100;
    doc.font('Helvetica').fontSize(8).fillColor(SUBTLE).text(w.note, left, doc.y, { width });

    footers(doc, () => w.footer(input.number, printed));
  });
}

// ---------------------------------------------------------------------------
// The sales register (module 04)

export interface RegisterRow {
  number: string;
  date: string | null;
  patient: string;
  facility?: string;
  models: string;
  devices: number;
  ear: string;
  totalCents: number;
  method: string;
  payStatus: string;
  status: string;
  delivery: string;
  stage: 'reserved' | 'confirmed' | 'cancelled';
}

export interface RegisterInput {
  lang: Lang;
  scope: string;
  filters: string[];
  showFacility: boolean;
  summary: { devices: number; confirmed: number; revenueCents: number; averageCents: number; reserved: number; reservedCents: number; cancelled: number };
  rows: RegisterRow[];
}

const REGISTER = {
  it: {
    title: 'Registro vendite apparecchi acustici',
    filters: 'Filtri',
    all: 'Tutte le vendite',
    kpi: ['Apparecchi venduti', 'Contratti confermati', 'Fatturato vendite', 'Valore medio', 'In verifica', 'Annullati'],
    reservedSub: (n: string) => `${n} in attesa`,
    cols: ['Contratto', 'Data', 'Paziente', 'Struttura', 'Modello', 'Pz', 'Orecchio', 'Totale', 'Pagamento', 'Stato pagamento', 'Stato contratto', 'Consegna'],
    total: (n: number) => `Totale vendite confermate (${n})`,
    none: 'Nessuna vendita con questi filtri.',
    note: 'Importi IVA inclusa. Il fatturato conta solo le vendite confermate dalla sede (contratti approvati e successivi).',
    footer: (d: string, p: number, n: number) => `Otofarma S.p.A. · Registro vendite · generato il ${d} · pagina ${p} di ${n}`,
  },
  en: {
    title: 'Hearing aid sales register',
    filters: 'Filters',
    all: 'All sales',
    kpi: ['Hearing aids sold', 'Confirmed contracts', 'Sales revenue', 'Average value', 'Being checked', 'Cancelled'],
    reservedSub: (n: string) => `${n} pending`,
    cols: ['Contract', 'Date', 'Patient', 'Facility', 'Model', 'Qty', 'Ear', 'Total', 'Payment', 'Payment status', 'Contract status', 'Delivery'],
    total: (n: number) => `Total of confirmed sales (${n})`,
    none: 'No sales match these filters.',
    note: 'Amounts include VAT. Revenue counts only sales confirmed by head office (approved contracts and later).',
    footer: (d: string, p: number, n: number) => `Otofarma S.p.A. · Sales register · generated on ${d} · page ${p} of ${n}`,
  },
} as const;

export function renderSalesRegister(input: RegisterInput): Promise<Buffer> {
  const w = REGISTER[input.lang];
  const printed = shortDate(new Date().toISOString());
  return render({ size: 'A4', layout: 'landscape', margins: { top: 84, bottom: 44, left: 36, right: 36 }, info: { Title: `${w.title} — ${input.scope}`, Author: 'Otofarma S.p.A.' } }, (doc) => {
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    header(doc, `${w.title} · ${input.scope}`);
    doc.on('pageAdded', () => header(doc, `${w.title} · ${input.scope}`));

    doc.font('Helvetica-Bold').fontSize(17).fillColor(INK).text(w.title, left, 86, { width });
    doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(safe(input.scope), { width });
    doc.font('Helvetica').fontSize(8.5).fillColor(SUBTLE).text(safe(`${w.filters}: ${input.filters.length ? input.filters.join(' · ') : w.all}`), { width });
    doc.moveDown(0.8);

    // Headline figures
    const s = input.summary;
    const values = [String(s.devices), String(s.confirmed), money(s.revenueCents, input.lang), money(s.averageCents, input.lang), String(s.reserved), String(s.cancelled)];
    const subs = ['', '', '', '', w.reservedSub(money(s.reservedCents, input.lang)), ''];
    const gap = 8;
    const kw = (width - gap * 5) / 6;
    const ky = doc.y;
    values.forEach((v, i) => {
      const x = left + i * (kw + gap);
      doc.roundedRect(x, ky, kw, 50, 5).fillAndStroke(BAND, RULE);
      doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(w.kpi[i]!, x + 9, ky + 8, { width: kw - 18, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(14).fillColor(i === 2 ? ACCENT : INK).text(v, x + 9, ky + 20, { width: kw - 18, lineBreak: false });
      if (subs[i]) doc.font('Helvetica').fontSize(7).fillColor(SUBTLE).text(safe(subs[i]!), x + 9, ky + 38, { width: kw - 18, lineBreak: false });
    });
    doc.y = ky + 64;
    doc.x = left;

    // The table
    const all = input.showFacility ? [0.085, 0.06, 0.12, 0.11, 0.12, 0.03, 0.06, 0.075, 0.07, 0.08, 0.1, 0.09] : [0.09, 0.065, 0.15, 0, 0.15, 0.035, 0.065, 0.085, 0.08, 0.085, 0.105, 0.09];
    const keep = all.map((x, i) => (x > 0 ? i : -1)).filter((i) => i >= 0);
    const scale = 1 / keep.reduce((t, i) => t + all[i]!, 0);
    const widths = keep.map((i) => all[i]! * scale * width);
    const RIGHT = new Set([5, 7]);
    const drawRow = (cells: string[], opts: { head?: boolean; band?: boolean; bold?: boolean; muted?: boolean; span?: number } = {}) => {
      const shown = keep.map((i) => cells[i] ?? '');
      // The first cell may run across the next empty ones (the totals label).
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
    if (!input.rows.length) {
      doc.moveDown(0.6).font('Helvetica').fontSize(9.5).fillColor(MUTED).text(w.none, left, doc.y, { width, align: 'center' });
    }
    input.rows.forEach((r, i) =>
      drawRow([r.number, shortDate(r.date), r.patient, r.facility ?? '', r.models, String(r.devices), r.ear, money(r.totalCents, input.lang), r.method, r.payStatus, r.status, r.delivery], { band: i % 2 === 1, muted: r.stage === 'cancelled' }),
    );
    if (input.rows.length) {
      const cells = Array<string>(12).fill('');
      cells[0] = w.total(s.confirmed);
      cells[5] = String(s.devices);
      cells[7] = money(s.revenueCents, input.lang);
      drawRow(cells, { bold: true, span: keep.indexOf(5) });
    }
    doc.moveDown(0.6);
    if (doc.y > doc.page.height - doc.page.margins.bottom - 20) {
      doc.addPage();
      doc.y = doc.page.margins.top;
    }
    doc.font('Helvetica').fontSize(7.5).fillColor(SUBTLE).text(w.note, left, doc.y, { width });

    footers(doc, (p, n) => w.footer(printed, p, n));
  });
}
