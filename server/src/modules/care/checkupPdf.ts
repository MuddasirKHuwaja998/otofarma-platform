import { areaName, areaQuestion, areaSummary, readingOf, referenceOf, screenTest, SCREEN_AREAS, type ScreenResult } from '@oto/shared/screening';
import { ACCENT, BAND, footers, header, INK, MUTED, render, RULE, safe, shortDate, SUBTLE } from '../sales/pdf.js';

/**
 * The Screening 112 report for the doctor: the patient, then area by area each result with Miko's reading, what to do
 * next, the warnings and the details. In Italian, as handed to the patient.
 */

const DANGER = '#b42318';

export interface CheckupReportInput {
  number: string;
  status: string;
  trial: boolean;
  engine: string;
  person: { age: number; sex: string };
  tests: string[];
  skipped: string[];
  results: Record<string, { result: ScreenResult; alert: boolean; doneAt: Date | string; doneByName: string | null }>;
  location: { name: string; code: string; town: string | null } | null;
  operatorName: string | null;
  startedAt: Date | string;
  completedAt: Date | string | null;
  patientName: string;
  patientCode: string;
  birthDate: string | null;
  generatedAt: string;
  timeZone: string;
}

/** Standard PDF fonts lack a few of the app's symbols. */
const pdf = (t: unknown) =>
  safe(String(t ?? ''))
    .replace(/ ?✓/g, ' (ok)')
    .replace(/[‐‑]/g, '-');

const dayOf = (d: Date | string | null, tz: string) => (d ? shortDate(new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(d))) : '');

export function renderCheckupReport(input: CheckupReportInput): Promise<Buffer> {
  // "Screening 112" once, in the title of the first page (Miko: not on every page); the pages carry the number only.
  const title = input.number;
  return render({ size: 'A4', margins: { top: 86, bottom: 60, left: 50, right: 50 }, info: { Title: `Screening 112 ${input.number}`, Author: 'Otofarma' } }, (doc) => {
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const bottom = () => doc.page.height - doc.page.margins.bottom;
    header(doc, title);
    /** Starts a new page when less than `h` points are left. */
    const room = (h: number) => {
      if (doc.y + h > bottom()) doc.addPage();
    };
    const text = (t: unknown, o: { size?: number; bold?: boolean; color?: string; x?: number; w?: number; gap?: number } = {}) => {
      doc
        .font(o.bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(o.size ?? 9.5)
        .fillColor(o.color ?? INK)
        .text(pdf(t), o.x ?? left, doc.y, { width: o.w ?? width, lineGap: o.gap ?? 1.2 });
    };

    // ---- Patient
    const done = input.tests.filter((id) => input.results[id]);
    const areas = SCREEN_AREAS.filter((a) => input.tests.some((id) => screenTest(id)?.area === a));
    const doneAreas = areas.filter((a) => done.some((id) => screenTest(id)?.area === a));
    const alerts = done.filter((id) => input.results[id]!.alert).length;
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(ACCENT).text('SCREENING 112 · REPORT DEL PERCORSO', left, doc.page.margins.top, { characterSpacing: 1.2 });
    doc.moveDown(0.3);
    text(input.patientName, { size: 20, bold: true });
    doc.moveDown(0.15);
    const sex = input.person.sex === 'F' ? 'Donna' : input.person.sex === 'M' ? 'Uomo' : '';
    text([input.patientCode, input.birthDate ? `Nascita ${shortDate(input.birthDate)}` : '', `${input.person.age} anni`, sex].filter(Boolean).join(' · '), { color: MUTED });
    text(
      [input.location ? `${input.location.name} (${input.location.code})` : '', input.operatorName ? `Operatore ${input.operatorName}` : '', `Data ${dayOf(input.completedAt ?? input.startedAt, input.timeZone)}`, `Motore ${input.engine}`]
        .filter(Boolean)
        .join(' · '),
      { color: MUTED, size: 9 },
    );
    doc.moveDown(0.8);

    // ---- Summary band
    const bandTop = doc.y;
    const cells: [string, string][] = [
      ['Aree svolte', `${doneAreas.length} di ${areas.length}`],
      ['Prove concluse', `${done.length} di ${input.tests.length}`],
      ['Avvisi per il medico', String(alerts)],
    ];
    doc.rect(left, bandTop, width, 46).fill(BAND);
    cells.forEach(([k, v], i) => {
      const x = left + 14 + (i * (width - 28)) / 3;
      doc.font('Helvetica').fontSize(7.5).fillColor(SUBTLE).text(k.toUpperCase(), x, bandTop + 9, { characterSpacing: 0.6, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(14).fillColor(i === 2 && alerts ? DANGER : INK).text(v, x, bandTop + 21, { lineBreak: false });
    });
    doc.y = bandTop + 56;
    text(
      'Prove di screening a supporto del colloquio con il medico: descrivono le risposte e le misure raccolte oggi e non sono una diagnosi. Porta questo report al tuo medico.' +
        (input.trial ? ' Percorso svolto in modalità di prova, prima dell’approvazione del team clinico.' : ''),
      { size: 8.5, color: MUTED },
    );
    doc.moveDown(0.6);

    // ---- Areas
    for (const a of areas) {
      const ids = input.tests.filter((id) => screenTest(id)?.area === a);
      const doneHere = Object.fromEntries(ids.filter((id) => input.results[id]).map((id) => [id, input.results[id]!.result]));
      room(150);
      const top = doc.y + 4;
      doc.rect(left, top, width, 24).fill(ACCENT);
      doc.font('Helvetica-Bold').fontSize(11.5).fillColor('#ffffff').text(pdf(areaName(a)), left + 10, top + 7, { lineBreak: false });
      doc.font('Helvetica').fontSize(8.5).fillColor('#ffffff').text(`${Object.keys(doneHere).length} di ${ids.length} prove`, left, top + 8.5, { width: width - 10, align: 'right', lineBreak: false });
      doc.y = top + 32;
      const sum = areaSummary(a, doneHere);
      if (sum) {
        text(`In sintesi · ${sum.facts}`, { size: 8.5, color: MUTED });
        doc.moveDown(0.2);
      }
      const question = sum?.question ?? areaQuestion(a);
      if (question && Object.keys(doneHere).length) {
        text(`Da chiedere al medico · ${question}`, { size: 9, bold: true });
        doc.moveDown(0.4);
      }

      for (const id of ids) {
        const t = screenTest(id)!;
        const saved = input.results[id];
        if (!saved) {
          room(18);
          text(`${t.name} · non eseguita`, { size: 9, color: SUBTLE });
          doc.moveDown(0.3);
          continue;
        }
        const r = saved.result;
        const reading = readingOf(id, r);
        const ref = referenceOf(id, r);
        room(70);
        const y0 = doc.y;
        doc.moveTo(left, y0).lineTo(left + width, y0).strokeColor(RULE).lineWidth(0.8).stroke();
        doc.y = y0 + 6;
        const valueText = pdf(`${r.value} ${r.unit ?? ''}`.trim());
        doc.font('Helvetica-Bold').fontSize(12);
        const valueW = Math.min(170, doc.widthOfString(valueText) + 2);
        doc.fillColor(INK).text(valueText, left + width - valueW, y0 + 6, { width: valueW, align: 'right', lineBreak: false });
        doc.y = y0 + 6;
        text(t.name, { size: 10.5, bold: true, w: width - valueW - 12 });
        text([r.label, t.kind, t.code].filter(Boolean).join(' · '), { size: 8, color: SUBTLE, w: width - valueW - 12 });
        doc.moveDown(0.25);
        if (saved.alert && r.alert) {
          text(`Avviso · ${r.alert}`, { size: 9, bold: true, color: DANGER });
          doc.moveDown(0.2);
        }
        if (reading) {
          text(reading.summary, { size: 9.2 });
          text(`Indicazione · ${reading.action}`, { size: 9.2, color: MUTED });
          doc.moveDown(0.2);
        }
        const rows = (r.rows ?? []).filter((x) => Array.isArray(x) && x.length >= 2);
        if (rows.length) {
          // Two columns read top to bottom: the first half of the rows on the left, the rest on the right.
          const colW = (width - 12) / 2;
          const half = Math.ceil(rows.length / 2);
          for (let i = 0; i < half; i++) {
            room(14);
            const y = doc.y;
            let h = 0;
            for (const [j, row] of [rows[i], rows[i + half]].entries()) {
              if (!row) continue;
              const x = left + j * (colW + 12);
              doc.font('Helvetica').fontSize(8).fillColor(MUTED);
              const labelW = colW * 0.58;
              doc.text(pdf(row[0]), x, y, { width: labelW - 4 });
              const h1 = doc.y - y;
              doc.font('Helvetica-Bold').fontSize(8).fillColor(INK).text(pdf(row[1]), x + labelW, y, { width: colW - labelW, align: 'right' });
              h = Math.max(h, h1, doc.y - y);
            }
            doc.y = y + h + 2;
          }
          doc.moveDown(0.2);
        }
        const note = ref?.note && !(r.text ?? '').includes(ref.note) ? ref.note : '';
        if (ref?.brief || note) text([ref?.brief, note].filter(Boolean).join(' · '), { size: 7.8, color: SUBTLE });
        if (r.text) text(r.text, { size: 7.8, color: SUBTLE });
        doc.moveDown(0.6);
      }
      doc.moveDown(0.4);
    }

    // The header on every page after the first (drawn at the end, so long paragraphs can flow onto new pages).
    const range = doc.bufferedPageRange();
    for (let i = range.start + 1; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      header(doc, title);
    }
    footers(doc, (page, pages) => `${input.number} · generato il ${dayOf(input.generatedAt, input.timeZone)} · pagina ${page} di ${pages}`);
  });
}
