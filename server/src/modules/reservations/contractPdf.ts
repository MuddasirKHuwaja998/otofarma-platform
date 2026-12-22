import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPROVE_7_10, APPROVE_ALL, CONDITIONS, FINANCE_CLAUSE, PRIVACY, type ContractSignature, type SignatureStrokes } from '@oto/shared';
import { render, safe } from '../sales/pdf.js';

/**
 * The ODIENS "Commissione di prenotazione e acquisto apparecchi acustici" (2027 form, with insurance), drawn as on the
 * paper and filled in from the reservation: four copies (ODIENS, patient, shop, operator), each with the patient's
 * signatures on the lines where the paper asks for them. Texts are the form's own, word for word.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const LOGO = path.resolve(here, '..', '..', '..', 'assets', 'odiens-logo.png');
const TABO = path.resolve(here, '..', '..', '..', 'assets', 'odiens-tabo.png');

const INK = '#111111';
const GREY = '#555555';
const FILL = '#0b2a6f'; // filled-in values, like a pen

export const COPY_LABELS = ['1 - COPIA ODIENS SRL', '2 - COPIA PAZIENTE', '3 - COPIA PER L’OTTICA', '4 - COPIA OPERATORE'];

export interface OdiensContractInput {
  number: string | null;
  date: string;
  shop: { name: string; code: string; address: string; phone: string | null };
  consultant: string | null;
  audioprosthetist: string | null;
  patient: { name: string; address: string; town: string; postcode: string; email: string; mobile: string; birthPlace: string; birthDate: string; asl: string; code: string; taxCode: string };
  types: { hearingAids: boolean; aslPractice: boolean; accessories: boolean };
  aids: { count: number; style: 'endo' | 'retro' | null; side: 'right' | 'left' | null; amountCents: number };
  extras: { name: string; quantity: number; amountCents: number }[];
  totals: { taxableCents: number; vatCents: number; vatLabel: string; totalCents: number; depositCents: number; balanceCents: number };
  payment: string | null;
  prescription: string | null;
  insurance: boolean | null;
  phase: { awaiting: boolean; fitted: boolean };
  signatures: Partial<Record<ContractSignature, SignatureStrokes>>;
  signedAt: string | null;
  signedBy: string | null;
  deliveredOn: string | null;
  notes: string | null;
  hash: string;
}

const euro = (cents: number) => new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' } as Intl.NumberFormatOptions).format(cents / 100);
const itDate = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

type Doc = PDFKit.PDFDocument;

function box(doc: Doc, x: number, y: number, size: number, on: boolean) {
  doc.lineWidth(0.7).strokeColor(INK).rect(x, y, size, size).stroke();
  if (on) {
    doc.save().lineWidth(1.3).strokeColor(FILL);
    doc.moveTo(x + 1.5, y + 1.5).lineTo(x + size - 1.5, y + size - 1.5).moveTo(x + size - 1.5, y + 1.5).lineTo(x + 1.5, y + size - 1.5).stroke();
    doc.restore();
  }
}

function check(doc: Doc, x: number, y: number, label: string, on: boolean, size = 7, font = 6.6) {
  box(doc, x, y, size, on);
  doc.font('Helvetica').fontSize(font).fillColor(INK).text(label, x + size + 3, y + (size - font) / 2 + 0.4, { lineBreak: false });
}

/** A label, a dotted line, and the value written on it. */
function line(doc: Doc, x: number, y: number, w: number, label: string, value: string, opts: { labelW?: number; size?: number } = {}) {
  doc.font('Helvetica').fontSize(opts.size ?? 7.2).fillColor(INK);
  const lw = opts.labelW ?? doc.widthOfString(label) + 3;
  if (label) doc.text(label, x, y, { lineBreak: false });
  doc.save().lineWidth(0.4).strokeColor(GREY).moveTo(x + lw, y + 8).lineTo(x + w, y + 8).stroke().restore();
  if (value) {
    // Long values shrink to fit their line before they are ever cut.
    const room = w - lw - 3;
    let size = 7.6;
    doc.font('Helvetica-Bold');
    while (size > 5.4 && doc.fontSize(size).widthOfString(safe(value)) > room) size -= 0.2;
    doc.fontSize(size).fillColor(FILL).text(safe(value), x + lw + 2, y - 0.6 + (7.6 - size) / 2, { width: room, height: 9, ellipsis: true });
  }
}

/** Draws a signature's strokes fitted into a box, like ink on the line. */
function signature(doc: Doc, s: SignatureStrokes | undefined, x: number, y: number, w: number, h: number) {
  if (!s || s.width <= 0 || s.height <= 0) return;
  const pts = s.strokes.flat();
  const minX = Math.min(...pts.map((p) => p[0]));
  const maxX = Math.max(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  const maxY = Math.max(...pts.map((p) => p[1]));
  const sw = Math.max(1, maxX - minX);
  const sh = Math.max(1, maxY - minY);
  const scale = Math.min(w / sw, h / sh);
  const ox = x + (w - sw * scale) / 2;
  const oy = y + (h - sh * scale) / 2;
  doc.save().lineWidth(0.8).strokeColor(FILL).lineCap('round').lineJoin('round');
  for (const st of s.strokes) {
    if (!st.length) continue;
    doc.moveTo(ox + (st[0]![0] - minX) * scale, oy + (st[0]![1] - minY) * scale);
    for (const [px, py] of st.slice(1)) doc.lineTo(ox + (px - minX) * scale, oy + (py - minY) * scale);
    doc.stroke();
  }
  doc.restore();
}

/** "Firma ......" with the signature drawn over the dotted line. */
function signLine(doc: Doc, x: number, y: number, w: number, s: SignatureStrokes | undefined, prefix?: { label: string; value: string }) {
  let cx = x;
  doc.font('Helvetica').fontSize(5.6).fillColor(INK);
  if (prefix) {
    doc.text(prefix.label, cx, y, { lineBreak: false });
    cx += doc.widthOfString(prefix.label) + 1;
    doc.save().lineWidth(0.3).strokeColor(GREY).dash(0.6, { space: 0.9 }).moveTo(cx, y + 5.5).lineTo(cx + 34, y + 5.5).stroke().undash().restore();
    if (prefix.value) doc.font('Helvetica-Bold').fontSize(5.8).fillColor(FILL).text(prefix.value, cx + 1, y - 0.6, { lineBreak: false });
    cx += 38;
    doc.font('Helvetica').fontSize(5.6).fillColor(INK);
  }
  doc.text('Firma', cx, y, { lineBreak: false });
  cx += doc.widthOfString('Firma') + 1;
  doc.save().lineWidth(0.3).strokeColor(GREY).dash(0.6, { space: 0.9 }).moveTo(cx, y + 5.5).lineTo(x + w, y + 5.5).stroke().undash().restore();
  signature(doc, s, cx + 4, y - 7, x + w - cx - 8, 13);
}

function page(doc: Doc, d: OdiensContractInput, copy: string) {
  const L = 22;
  const R = doc.page.width - 22;
  const W = R - L;
  doc.lineWidth(0.9).strokeColor(INK).rect(L, 24, W, 778).stroke();

  // --- Header: the shop's box (OTTICO), ODIENS' addresses, the logo.
  doc.lineWidth(0.7).rect(L + 6, 30, 232, 70).stroke();
  doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text('OTTICO', L + 70, 34, { lineBreak: false });
  doc.circle(L + 128, 40, 4.5).lineWidth(0.8).stroke().circle(L + 139, 40, 4.5).stroke();
  doc.font('Helvetica-Bold').fontSize(8.6).fillColor(FILL).text(safe(d.shop.name), L + 14, 52, { width: 222, lineBreak: false, ellipsis: true });
  doc.font('Helvetica').fontSize(7.2).fillColor(FILL).text(safe(d.shop.address), L + 14, 64, { width: 222, height: 20, ellipsis: true });
  doc.text(safe(`${d.shop.phone ? `Tel. ${d.shop.phone} · ` : ''}Codice ${d.shop.code}`), L + 14, 88, { width: 222, lineBreak: false, ellipsis: true });
  doc.font('Helvetica').fontSize(7.6).fillColor(INK);
  const addr = ['Sede Legale: Viale A. Gramsci, 12', '80122 Napoli', 'Sede Operativa: Via Ripuaria 50 K', '80014 Varcaturo (Na)', '+39 388.4015384', 'Numero Verde: 800.200410'];
  addr.forEach((t, i) => doc.text(t, L + 244, 32 + i * 11, { width: 150, align: 'center', lineBreak: false }));
  try {
    doc.image(LOGO, R - 150, 36, { width: 142 });
  } catch {
    doc.font('Helvetica-Bold').fontSize(26).text('odiens', R - 140, 46, { lineBreak: false });
  }

  // --- Title and the kind of commission.
  doc.font('Helvetica-Bold').fontSize(12.4).fillColor(INK).text('COMMISSIONE DI PRENOTAZIONE E ACQUISTO APPARECCHI ACUSTICI', L, 106, { width: W, align: 'center' });
  const kinds: [string, boolean][] = [['APPARECCHI ACUSTICI', d.types.hearingAids], ['RIPARAZIONI', false], ['AURICOLARI', false], ['MATERIALE VARIO', d.types.accessories], ['PRATICA ASL', d.types.aslPractice]];
  kinds.forEach(([t, on], i) => check(doc, L + 8 + i * ((W - 12) / 5), 124, t, on, 8, 6.6));

  // --- Patient (left) and the order data (right of it).
  const top = 138;
  const colR = L + 352; // conditions column
  doc.lineWidth(0.6).rect(L + 6, top, colR - L - 10, 122).stroke();
  const p = d.patient;
  line(doc, L + 10, top + 12, 252, 'Cognome e Nome', p.name);
  line(doc, L + 10, top + 30, 252, 'Indirizzo', p.address);
  line(doc, L + 10, top + 48, 188, 'Località', p.town);
  line(doc, L + 202, top + 48, 60, 'CAP', p.postcode);
  line(doc, L + 10, top + 66, 140, 'E-mail', p.email);
  line(doc, L + 154, top + 66, 108, 'Cell.', p.mobile);
  line(doc, L + 10, top + 84, 252, 'C.F.', p.taxCode);
  line(doc, L + 10, top + 102, 118, 'nato a', p.birthPlace);
  line(doc, L + 132, top + 102, 54, 'il', itDate(p.birthDate));
  line(doc, L + 190, top + 102, 72, 'A.S.L.', p.asl);
  const side = [
    ['Data', itDate(d.date)],
    ['Codice', p.code],
    ['Consulente Ottico', d.consultant ?? ''],
    ['Audioprotesista', d.audioprosthetist ?? ''],
  ];
  side.forEach(([label, value], i) => {
    const y = top + 4 + i * 29;
    doc.lineWidth(0.5).rect(L + 268, y, 74, 26).stroke();
    doc.font('Helvetica').fontSize(6.2).fillColor(INK).text(label!, L + 268, y + 2, { width: 74, align: 'center', lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(6.6).fillColor(FILL).text(safe(value!), L + 270, y + 13, { width: 70, height: 8, align: 'center', ellipsis: true });
  });

  // --- Conditions of sale, with the patient's signatures.
  const cx = colR;
  const cw = R - cx - 4;
  doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text('ORDINE N.', cx + 30, top + 2, { lineBreak: false });
  doc.font('Helvetica-Bold').fontSize(11).fillColor(FILL).text(d.number ?? '', cx + 96, top + 2, { lineBreak: false });
  doc.lineWidth(0.6).strokeColor(INK).rect(cx, top + 16, cw, 372).stroke();
  doc.font('Helvetica-Bold').fontSize(6.6).fillColor(INK).text('CONDIZIONI GENERALI DI VENDITA', cx, top + 20, { width: cw, align: 'center' });
  let y = top + 30;
  const para = (t: string) => {
    doc.font('Helvetica').fontSize(4.8).fillColor(INK).text(safe(t), cx + 5, y, { width: cw - 10, lineGap: 0.1, align: 'justify' });
    y = doc.y + 1.2;
  };
  const sig = d.signatures;
  CONDITIONS.forEach((t, i) => {
    para(t);
    if (i === 6) {
      signLine(doc, cx + 6, y + 6, cw - 12, sig.clause7, { label: 'Data', value: sig.clause7 ? itDate(d.signedAt) : '' });
      y += 15;
    }
    if (i === 8) {
      doc.font('Helvetica').fontSize(5.6).fillColor(INK).text('Data', cx + 6, y + 1, { lineBreak: false });
      doc.save().lineWidth(0.3).strokeColor(GREY).dash(0.6, { space: 0.9 }).moveTo(cx + 20, y + 6.5).lineTo(cx + 60, y + 6.5).stroke().undash().restore();
      if (d.deliveredOn) doc.font('Helvetica-Bold').fontSize(5.8).fillColor(FILL).text(itDate(d.deliveredOn), cx + 22, y + 0.4, { lineBreak: false });
      y += 11;
    }
  });
  y += 2;
  para(APPROVE_ALL);
  signLine(doc, cx + 6, y + 3, cw - 12, sig.conditions);
  y += 13;
  para(APPROVE_7_10);
  signLine(doc, cx + 6, y + 3, cw - 12, sig.clauses7and10);
  y += 13;
  para(PRIVACY);
  signLine(doc, cx + 6, y + 3, cw - 12, sig.privacy);

  // --- Binaural note, description and amounts.
  let ty = top + 128;
  doc.lineWidth(0.8).rect(L + 6, ty, colR - L - 10, 14).stroke();
  doc.font('Helvetica-Bold').fontSize(6.9).fillColor(INK).text('Il sistema di applicazione binaurale è necessario per ottenere la stereofonia dell’ascolto digitale', L + 6, ty + 3.6, { width: colR - L - 10, align: 'center', lineBreak: false });
  ty += 18;
  const descW = 230;
  const amtX = L + 6 + descW;
  const amtW = colR - amtX - 6;
  doc.lineWidth(0.6).rect(L + 6, ty, descW, 12).stroke().rect(amtX, ty, amtW, 12).stroke();
  doc.font('Helvetica-Bold').fontSize(7.4).text('DESCRIZIONE', L + 6, ty + 2.6, { width: descW, align: 'center', lineBreak: false }).text('IMPORTO', amtX, ty + 2.6, { width: amtW, align: 'center', lineBreak: false });
  ty += 16;
  const two = d.aids.count >= 2;
  const one = d.aids.count === 1;
  check(doc, L + 10, ty, 'N. 02 Apparecchi acustici', two, 8, 8);
  doc.font('Helvetica-Bold').fontSize(8.4).fillColor(INK).text('€  3.000', amtX + 6, ty, { lineBreak: false });
  if (two) doc.fillColor(FILL).text(euro(d.aids.amountCents), amtX + 6, ty + 10, { width: amtW - 10, align: 'right', lineBreak: false });
  ty += 13;
  check(doc, L + 22, ty, 'ENDO', two && d.aids.style === 'endo', 7, 7);
  check(doc, L + 90, ty, 'RETRO', two && d.aids.style === 'retro', 7, 7);
  ty += 14;
  check(doc, L + 10, ty, 'N. 01 Apparecchio acustico', one, 8, 8);
  doc.font('Helvetica-Bold').fontSize(8.4).fillColor(INK).text('€  1.500', amtX + 6, ty, { lineBreak: false });
  if (one) doc.fillColor(FILL).text(euro(d.aids.amountCents), amtX + 6, ty + 10, { width: amtW - 10, align: 'right', lineBreak: false });
  ty += 13;
  check(doc, L + 22, ty, 'DX', one && d.aids.side === 'right', 7, 7);
  check(doc, L + 62, ty, 'SX', one && d.aids.side === 'left', 7, 7);
  check(doc, L + 102, ty, 'ENDO', one && d.aids.style === 'endo', 7, 7);
  check(doc, L + 160, ty, 'RETRO', one && d.aids.style === 'retro', 7, 7);
  ty += 12;
  for (const x of d.extras.slice(0, 2)) {
    doc.font('Helvetica').fontSize(6.6).fillColor(FILL).text(safe(`${x.quantity} × ${x.name}`), L + 10, ty, { width: descW - 12, lineBreak: false, ellipsis: true });
    doc.font('Helvetica-Bold').text(euro(x.amountCents), amtX + 6, ty, { width: amtW - 10, align: 'right', lineBreak: false });
    ty += 9;
  }
  if (d.extras.length > 2) {
    doc.font('Helvetica').fontSize(6.4).fillColor(FILL).text(`+ altri ${d.extras.length - 2} articoli (vedi annotazioni)`, L + 10, ty, { lineBreak: false });
    ty += 9;
  }
  doc.font('Helvetica-Bold').fontSize(6.4).fillColor(INK).text('GARANZIA: ', L + 10, ty + 1, { continued: true }).font('Helvetica').text('24 (ventiquattro) mesi a partire dalla data di consegna', { lineBreak: false });

  // Amounts column.
  let ay = top + 196;
  const amt = (label: string, value: string, bold = false) => {
    doc.lineWidth(0.5).rect(amtX, ay, amtW, 14).stroke();
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 7.4 : 6.4).fillColor(INK).text(label, amtX + 3, ay + 4, { lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(bold ? 8.4 : 7.4).fillColor(FILL).text(value, amtX + 3, ay + 3.4, { width: amtW - 6, align: 'right', lineBreak: false });
    ay += 14;
  };
  ay = Math.max(ay, ty + 12);
  amt('Imponibile €', euro(d.totals.taxableCents));
  amt(`${d.totals.vatLabel} €`, euro(d.totals.vatCents));
  amt('TOTALE €', euro(d.totals.totalCents), true);
  doc.font('Helvetica').fontSize(6.4).fillColor(INK).text('Acconto all’ordine', amtX + 3, ay + 3, { lineBreak: false });
  doc.font('Helvetica-Bold').fontSize(7.4).fillColor(FILL).text(`€ ${euro(d.totals.depositCents)}`, amtX + 3, ay + 11, { width: amtW - 6, align: 'right', lineBreak: false });
  doc.font('Helvetica').fontSize(6.4).fillColor(INK).text('alla consegna', amtX + 3, ay + 22, { lineBreak: false });
  doc.font('Helvetica-Bold').fontSize(7.4).fillColor(FILL).text(`€ ${euro(d.totals.balanceCents)}`, amtX + 3, ay + 30, { width: amtW - 6, align: 'right', lineBreak: false });

  // Payment.
  let py = Math.max(ty + 14, top + 196);
  check(doc, L + 10, py, 'CONTANTI', d.payment === 'cash', 8, 7.4);
  py += 13;
  check(doc, L + 10, py, 'FINANZIARIA', d.payment === 'installments', 8, 7.4);
  doc.font('Helvetica').fontSize(4.9).fillColor(INK).text(safe(FINANCE_CLAUSE), L + 10, py + 10, { width: descW - 8, lineGap: 0.1 });
  py = doc.y + 9;
  signLine(doc, L + 40, py, 170, sig.financing);
  py += 12;
  check(doc, L + 10, py, 'PAGODIL', d.payment === 'pagodil', 8, 7.4);
  py += 13;
  check(doc, L + 10, py, 'PAGOLIGHT', d.payment === 'pagolight', 8, 7.4);
  if (d.payment && !['cash', 'installments', 'pagodil', 'pagolight'].includes(d.payment)) {
    doc.font('Helvetica-Bold').fontSize(6.6).fillColor(FILL).text(safe(`Altro: ${d.payment}`), L + 90, py + 1, { lineBreak: false });
  }
  py += 14;
  doc.font('Helvetica-Bold').fontSize(6.6).fillColor(INK).text('PRESCRIZIONE:', L + 10, py, { lineBreak: false });
  check(doc, L + 66, py - 1, 'TELEVISITA MEDICA', d.prescription === 'televisita', 6.5, 6);
  check(doc, L + 66, py + 9, 'FORNITA DAL CLIENTE', d.prescription === 'cliente', 6.5, 6);
  check(doc, L + 148, py + 1, 'NO ASSICURAZIONE', d.insurance === false, 9, 7.4);
  check(doc, L + 248, py + 1, 'SI ASSICURAZIONE', d.insurance === true, 9, 7.4);

  // --- Lower half: audiogram, rehabilitation programme, eye check (filled by the audioprotesista / optician).
  const ly = 540;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(INK).text('ODIENS s.r.l.', L + 60, ly - 10, { lineBreak: false });
  doc.font('Helvetica').fontSize(6.2).text('Au S. (bleu)  X   <      Au D. (rosso)  O   >', L + 12, ly + 2, { lineBreak: false });
  doc.font('Helvetica-Bold').fontSize(7.6).text('AUDIOGRAMMA Tonale', L + 40, ly + 12, { lineBreak: false });
  const gx = L + 22;
  const gy = ly + 24;
  const gw = 190;
  const gh = 716 - gy - 18;
  const freqs = ['125', '250', '500', '750', '1000', '1500', '2000', '3000', '4000', '6000', '8000'];
  doc.lineWidth(0.3).strokeColor(GREY);
  for (let i = 0; i <= 13; i++) {
    const yy = gy + (i * gh) / 13;
    doc.moveTo(gx, yy).lineTo(gx + gw, yy).stroke();
    doc.font('Helvetica').fontSize(5).fillColor(INK).text(String(-10 + i * 10), gx - 14, yy - 2, { width: 12, align: 'right', lineBreak: false });
  }
  freqs.forEach((f, i) => {
    const xx = gx + (i * gw) / (freqs.length - 1);
    doc.moveTo(xx, gy).lineTo(xx, gy + gh).stroke();
    doc.font('Helvetica').fontSize(4.6).text(f, xx - 9, gy + gh + 3 + (i % 2) * 6, { width: 18, align: 'center', lineBreak: false });
  });
  doc.font('Helvetica').fontSize(5).fillColor(GREY).text('udito normale', gx + 4, gy + (gh / 13) * 1 + 1, { lineBreak: false });

  const rx = L + 228;
  doc.font('Helvetica-Bold').fontSize(7.6).fillColor(INK).text('PROGRAMMA di RIABILITAZIONE', rx, ly - 8, { lineBreak: false });
  doc.font('Helvetica').fontSize(6.6).text('Post-Applicazione Audioprotesica', rx, ly + 3, { lineBreak: false }).text('Procedure Psico-Audiologiche:', rx, ly + 12, { lineBreak: false });
  doc.lineWidth(0.5).rect(rx, ly + 24, 116, 148).stroke();
  doc.fontSize(6.4).text('Emotività:', rx + 4, ly + 28, { lineBreak: false });
  check(doc, rx + 4, ly + 38, 'normale', false, 6, 6);
  check(doc, rx + 4, ly + 50, 'evidente', false, 6, 6);
  doc.fontSize(6.4).text('Auricolari:', rx + 4, ly + 66, { lineBreak: false });
  ['peduncolo', 'aletta', 'colo', 'piena'].forEach((t, i) => {
    const yy = ly + 77 + i * 14;
    check(doc, rx + 4, yy, t, false, 6, 6);
    check(doc, rx + 56, yy, 'dx', false, 6, 6);
    check(doc, rx + 78, yy, 'sx', false, 6, 6);
  });
  check(doc, rx + 4, ly + 135, 'ventilazione mm.', false, 6, 6);

  const vx = cx;
  doc.font('Helvetica-Bold').fontSize(8).fillColor(INK).text('CONTROLLO DELLA VISTA', vx, ly - 8, { width: R - vx - 4, align: 'center', lineBreak: false });
  try {
    doc.image(TABO, vx + 16, ly + 7, { width: R - vx - 32 });
  } catch {
    /* the dial is decoration */
  }
  const vy = ly + 58;
  doc.font('Helvetica-Bold').fontSize(6.2).text('DISTANZA INTERPUPILLARE', vx + 2, vy, { lineBreak: false });
  doc.save().lineWidth(0.3).strokeColor(GREY).dash(0.6, { space: 0.9 }).moveTo(vx + 92, vy + 6).lineTo(R - 6, vy + 6).stroke().undash().restore();
  const tw = R - vx - 6;
  const cwv = tw / 6;
  const headers = ['Sf.', 'Cil.', 'Asse', 'Sf.', 'Cil.', 'Asse'];
  doc.lineWidth(0.4).strokeColor(INK);
  headers.forEach((h, i) => {
    doc.rect(vx + i * cwv, vy + 12, cwv, 12).stroke();
    doc.font('Helvetica-Bold').fontSize(6).text(h, vx + i * cwv, vy + 15.5, { width: cwv, align: 'center', lineBreak: false });
  });
  ['PER DISTANZA', 'A PERMANENZA', 'PER LETTURA'].forEach((t, j) => {
    const yy = vy + 24 + j * 30;
    for (let i = 0; i < 6; i++) doc.rect(vx + i * cwv, yy, cwv, 30).stroke();
    doc.font('Helvetica').fontSize(5.4).fillColor(INK).text(t, vx + cwv * 2, yy + 2, { width: cwv * 2, align: 'center', lineBreak: false });
  });

  // --- Audioprotesista's recommendation, the fitting phases, the notes.
  const by = 760 - 44;
  doc.lineWidth(0.5).rect(L + 6, by, 160, 26).stroke();
  doc.font('Helvetica').fontSize(4.9).fillColor(INK).text('Il post applicazione audioprotesica necessita di riabilitazione e ciò non comporta irregolarità o vizio dell’apparecchio rispondendo solo ad esigenze di personalizzazione del presidio medico.', L + 9, by + 3, { width: 154 });
  doc.rect(L + 168, by, 100, 26).stroke().fontSize(5.4).text('Firma Audioprotesista', L + 168, by + 2, { width: 100, align: 'center', lineBreak: false });
  doc.rect(L + 270, by, 168, 26).stroke().fontSize(6.6).text('Vista l’audiometria si consiglia l’applicazione degli app. acustici come da descrizione.', L + 274, by + 5, { width: 160 });
  doc.rect(L + 440, by, R - L - 446, 26).stroke().fontSize(5.4).text('Firma Audioprotesista', L + 440, by + 2, { width: R - L - 446, align: 'center', lineBreak: false });

  const fy = by + 29;
  doc.rect(L + 6, fy, W - 12, 15).fillAndStroke('#f2f2f2', INK);
  doc.font('Helvetica-Bold').fontSize(8.4).fillColor(INK).text('FASE PROTESICA:', L + 10, fy + 4, { lineBreak: false });
  const phases: [string, boolean][] = [['Attesa conferma', d.phase.awaiting], ['Auricolari', false], ['Applicazione protesica', d.phase.fitted], ['1 visita riabilit.', false], ['2 visita riabilit.', false], ['3 visita riabilit.', false], ['4 visita riabilit.', false]];
  let phx = L + 92;
  doc.font('Helvetica').fontSize(5.2);
  for (const [t, on] of phases) {
    check(doc, phx, fy + 4, t, on, 6.5, 5.2);
    phx += 6.5 + 3 + doc.font('Helvetica').fontSize(5.2).widthOfString(t) + 9;
  }
  doc.font('Helvetica').fontSize(5.6).fillColor(INK).text('La scelta della tipologia della protesi di alta personalizzazione e definizione è vincolata in base alla prescrizione medica e alle specifiche tecniche del Laboratorio Audioprotesico', L + 6, fy + 19, { width: W - 12, align: 'center', lineBreak: false });
  doc.font('Helvetica-Bold').fontSize(7).text('ANNOTAZIONI:', L + 10, fy + 30, { lineBreak: false });
  const extraNotes = d.extras.length > 2 ? d.extras.slice(2).map((x) => `${x.quantity} × ${x.name} € ${euro(x.amountCents)}`).join('; ') : '';
  const signedNote = d.signedAt ? `Firme del cliente raccolte elettronicamente sullo schermo il ${itDate(d.signedAt.slice(0, 10))} alle ${d.signedAt.slice(11, 16)}${d.signedBy ? ` (operatore: ${d.signedBy})` : ''} · impronta ${d.hash.slice(0, 12)}` : '';
  const notes = [d.notes, extraNotes, signedNote].filter(Boolean).join(' · ');
  doc.font('Helvetica').fontSize(5.8).fillColor(FILL).text(safe(notes), L + 62, fy + 30.6, { width: W - 70, height: 14, ellipsis: true });

  doc.font('Helvetica').fontSize(7).fillColor(INK).text(copy, L, 808, { width: W, align: 'center', lineBreak: false });
}

export function renderOdiensContract(d: OdiensContractInput, copies: string[] = COPY_LABELS): Promise<Buffer> {
  return render({ size: 'A4', margin: 0, autoFirstPage: false, info: { Title: `Commissione ODIENS ${d.number ?? ''}`.trim(), Author: 'ODIENS SRL' } }, (doc) => {
    for (const c of copies) {
      doc.addPage({ size: 'A4', margin: 0 });
      page(doc, d, c);
    }
  });
}
