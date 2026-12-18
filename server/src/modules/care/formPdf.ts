import { createHash } from 'node:crypto';
import type { SignatureStrokes } from '@oto/shared';
import { ACCENT, BAND, footers, header, INK, MUTED, render, RULE, safe, shortDate, SUBTLE } from '../sales/pdf.js';

/**
 * The patient's form: details, privacy notice and consents, and the patient's signature (drawn on the screen, or an
 * empty box to sign on paper). In Italian, as handed to the patient. Miko will send the final layout; the content
 * and the signing rules stay the same.
 */

export const CONSENT_TEXT = {
  notice:
    'Otofarma Holding e questa struttura affiliata trattano i dati personali e sanitari del paziente solo per lo screening uditivo e visivo, la teleaudiologia e i servizi collegati, nel rispetto del GDPR (Regolamento UE 2016/679). Il paziente può chiedere in qualsiasi momento di consultare, correggere o cancellare i propri dati.',
  privacy: 'Il paziente ha ricevuto e letto l’informativa sulla privacy.',
  health: 'Il paziente acconsente al trattamento dei propri dati sanitari per lo screening e i servizi collegati.',
  tele: 'Il paziente acconsente a condividere i propri dati e i risultati con il servizio di teleaudiologia di Otofarma Holding.',
  declaration: 'Il/La sottoscritto/a conferma che i dati sopra riportati sono corretti e completi e presta i consensi indicati.',
};

export interface PatientFormInput {
  code: string;
  firstName: string;
  lastName: string;
  sex: string | null;
  birthDate: string | null;
  birthPlace: string | null;
  taxCode: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  consent: { privacyAt: string | null; healthAt: string | null; teleAt: string | null; version: string | null };
  facility: { name: string; code: string; address: string; phone: string | null };
  signature: { strokes: SignatureStrokes | null; signedAt: string; signedBy: string | null } | null;
  generatedAt: string;
  detailsHash: string;
}

/** Fingerprint of what the patient signs for: a change to any of it needs a new signature. */
export function detailsHash(p: { firstName: string; lastName: string; sex: string | null; birthDate: string | null; birthPlaceCode: string | null; taxCode: string | null; consentVersion: string | null }): string {
  const v = [p.lastName.trim().toUpperCase(), p.firstName.trim().toUpperCase(), p.sex, p.birthDate, p.birthPlaceCode, (p.taxCode ?? '').toUpperCase(), p.consentVersion].join('|');
  return createHash('sha256').update(v).digest('hex');
}

const when = (iso: string | null) => (iso ? `${shortDate(iso)} ${iso.slice(11, 16)}` : '');

export function renderPatientForm(input: PatientFormInput): Promise<Buffer> {
  return render({ size: 'A4', margins: { top: 90, bottom: 56, left: 56, right: 56 }, info: { Title: `Scheda paziente ${input.code}`, Author: 'Otofarma' } }, (doc) => {
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    header(doc, `Scheda paziente · ${input.code}`);

    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(ACCENT).text('SCHEDA PAZIENTE E CONSENSI', left, 90, { characterSpacing: 1.2 });
    doc.moveDown(0.3).font('Helvetica-Bold').fontSize(20).fillColor(INK).text(safe(`${input.lastName} ${input.firstName}`));
    doc.moveDown(0.2).font('Helvetica').fontSize(9.5).fillColor(MUTED).text(safe(`${input.facility.name} · ${input.facility.code} · ${input.facility.address}${input.facility.phone ? ` · Tel. ${input.facility.phone}` : ''}`), { width });

    // Details, two columns of label and value.
    const rows: [string, string][] = [
      ['Cognome', input.lastName],
      ['Nome', input.firstName],
      ['Sesso', input.sex === 'F' ? 'Femmina' : input.sex === 'M' ? 'Maschio' : ''],
      ['Data di nascita', shortDate(input.birthDate)],
      ['Luogo di nascita', input.birthPlace ?? ''],
      ['Codice fiscale', (input.taxCode ?? '').toUpperCase()],
      ['Telefono', input.phone ?? ''],
      ['Email', input.email ?? ''],
      ['Indirizzo', input.address ?? ''],
      ['Codice paziente', input.code],
    ];
    let y = doc.y + 16;
    doc.rect(left, y, width, 2).fill(ACCENT);
    y += 10;
    const colW = width / 2;
    rows.forEach(([label, value], i) => {
      const x = left + (i % 2) * colW;
      const yy = y + Math.floor(i / 2) * 38;
      doc.font('Helvetica').fontSize(7.5).fillColor(SUBTLE).text(label.toUpperCase(), x, yy, { width: colW - 12, characterSpacing: 0.6 });
      doc.font(label === 'Codice fiscale' ? 'Courier-Bold' : 'Helvetica-Bold').fontSize(11).fillColor(INK).text(safe(value || '—'), x, yy + 11, { width: colW - 12, lineBreak: false, ellipsis: true });
    });
    y += Math.ceil(rows.length / 2) * 38 + 4;
    doc.moveTo(left, y).lineTo(left + width, y).strokeColor(RULE).lineWidth(1).stroke();

    // Notice and consents.
    y += 14;
    doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text('Informativa e consensi', left, y);
    doc.moveDown(0.4).font('Helvetica').fontSize(9).fillColor(MUTED).text(safe(CONSENT_TEXT.notice), { width, lineGap: 1.5 });
    const consent = (text: string, at: string | null) => {
      const top = doc.y + 8;
      doc.rect(left, top, 11, 11).lineWidth(1).strokeColor(at ? ACCENT : SUBTLE).stroke();
      if (at) doc.moveTo(left + 2.2, top + 5.8).lineTo(left + 4.6, top + 8.4).lineTo(left + 9, top + 2.8).lineWidth(1.6).strokeColor(ACCENT).stroke();
      doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(safe(text), left + 20, top, { width: width - 20 });
      if (at) doc.font('Helvetica').fontSize(8).fillColor(SUBTLE).text(`Registrato il ${when(at)}`, left + 20, doc.y + 1);
    };
    consent(CONSENT_TEXT.privacy, input.consent.privacyAt);
    consent(CONSENT_TEXT.health, input.consent.healthAt);
    if (input.consent.teleAt) consent(CONSENT_TEXT.tele, input.consent.teleAt);

    // Declaration and signature.
    y = doc.y + 18;
    doc.rect(left, y, width, 30).fill(BAND);
    doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(safe(CONSENT_TEXT.declaration), left + 10, y + 9, { width: width - 20 });
    y += 44;
    const boxH = 110;
    const boxW = width * 0.62;
    doc.font('Helvetica').fontSize(8).fillColor(SUBTLE).text('FIRMA DEL PAZIENTE (O DI CHI LO RAPPRESENTA)', left, y, { characterSpacing: 0.6 });
    const top = y + 12;
    doc.roundedRect(left, top, boxW, boxH, 6).lineWidth(1).strokeColor(RULE).stroke();
    const s = input.signature?.strokes;
    if (s && s.width > 0 && s.height > 0) {
      // Fit the strokes into the box, keeping their proportions.
      const pad = 10;
      const scale = Math.min((boxW - pad * 2) / s.width, (boxH - pad * 2) / s.height);
      const ox = left + pad + (boxW - pad * 2 - s.width * scale) / 2;
      const oy = top + pad + (boxH - pad * 2 - s.height * scale) / 2;
      doc.save().lineWidth(1.4).strokeColor('#10213f').lineCap('round').lineJoin('round');
      for (const stroke of s.strokes) {
        if (!stroke.length) continue;
        doc.moveTo(ox + stroke[0]![0] * scale, oy + stroke[0]![1] * scale);
        for (const [px, py] of stroke.slice(1)) doc.lineTo(ox + px * scale, oy + py * scale);
        doc.stroke();
      }
      doc.restore();
    }
    const sideX = left + boxW + 18;
    const sideW = width - boxW - 18;
    doc.font('Helvetica').fontSize(8).fillColor(SUBTLE).text('DATA', sideX, y, { characterSpacing: 0.6 });
    doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(input.signature ? shortDate(input.signature.signedAt) : '', sideX, top + 4, { width: sideW });
    if (!input.signature) doc.moveTo(sideX, top + 22).lineTo(sideX + sideW, top + 22).strokeColor(RULE).stroke();
    doc.font('Helvetica').fontSize(8).fillColor(SUBTLE).text('LUOGO', sideX, top + 40, { characterSpacing: 0.6 });
    doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(safe(input.signature ? input.facility.name : ''), sideX, top + 52, { width: sideW, lineBreak: false, ellipsis: true });
    if (!input.signature) doc.moveTo(sideX, top + 70).lineTo(sideX + sideW, top + 70).strokeColor(RULE).stroke();

    const note = input.signature
      ? `Firmato elettronicamente sullo schermo il ${when(input.signature.signedAt)}${input.signature.signedBy ? ` · operatore: ${input.signature.signedBy}` : ''} · testo versione ${input.consent.version ?? ''}.`
      : 'Da firmare a mano: stampare, far firmare il paziente e caricare la scansione nella scheda del paziente sulla piattaforma Otofarma.';
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(safe(note), left, top + boxH + 8, { width });

    footers(doc, (page, pages) => `Otofarma S.p.A. · Scheda paziente ${input.code} · generata il ${when(input.generatedAt)} · impronta ${input.detailsHash.slice(0, 12)} · pagina ${page} di ${pages}`);
  });
}
