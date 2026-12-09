import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { codiceFiscaleCheck, grossCents, itemCode } from '@oto/shared';
import type { Tx } from './client.js';
import { demoCard, demoEar, demoPdf } from './demo-files.js';
import { items, notifications, patients, reservationDocumentBlobs, reservationDocuments, reservationEvents, reservationLines, reservations } from './schema.js';

/** A part of the Listino Otofarma 2026, so the demo facility can reserve real models at their official prices. */
const DEMO_CATALOGUE = [
  { name: 'Otofarma DIVA 2 RIC', category: 'hearing_aids', unit: 'pz', cents: 85000, vatIncluded: false, vatRate: 4, line: 'DIVA 2', formFactor: 'ric', imagePath: '/catalogo/diva-2-ric.webp', description: 'RIC con connettività diretta, IP68, 12 canali. Sistema ricaricabile agli ioni di litio: € 600 + IVA 4% cad. Charger Case in omaggio. Compatibile Sistema 3S (€ 250 cad.). Listino Otofarma 2026, pag. 23.' },
  { name: 'Otofarma DIVA 2 R312', category: 'hearing_aids', unit: 'pz', cents: 85000, vatIncluded: false, vatRate: 4, line: 'DIVA 2', formFactor: 'ric', imagePath: '/catalogo/diva-2-r312.webp', description: 'RIC pila 312 con connettività diretta, IP68, 12 canali. Compatibile Sistema 3S (€ 250 cad.). Listino Otofarma 2026, pag. 21.' },
  { name: 'Otofarma DAMA 2 RIC', category: 'hearing_aids', unit: 'pz', cents: 275000, vatIncluded: false, vatRate: 4, line: 'DAMA 2', formFactor: 'ric', imagePath: '/catalogo/dama-2-ric.webp', description: 'RIC ricaricabile agli ioni di litio, IP68, 16 canali, Acceleratore – Tap Control. Charger Case in omaggio. Listino Otofarma 2026, pag. 45.' },
  { name: 'Otofarma DEA 2 RIC', category: 'hearing_aids', unit: 'pz', cents: 425000, vatIncluded: false, vatRate: 4, line: 'DEA 2', formFactor: 'ric', imagePath: '/catalogo/dea-2-ric.webp', description: 'RIC ricaricabile agli ioni di litio, IP68, 20 canali, Acceleratore – Tap Control. Charger Case in omaggio. Listino Otofarma 2026, pag. 55.' },
  { name: 'Otofarma ODI M', category: 'hearing_aids', unit: 'pz', cents: 90000, vatIncluded: false, vatRate: 4, line: 'ODI', formFactor: 'bte', imagePath: '/catalogo/odi-m.webp', description: 'Retroauricolare pila 312 con connettività diretta, IP68, bobina telefonica, 12 canali. Listino Otofarma 2026, pag. 37.' },
  { name: 'Otofarma CIC IRON', category: 'hearing_aids', unit: 'pz', cents: 85000, vatIncluded: null, vatRate: null, line: 'IRON', formFactor: 'cic', imagePath: '/catalogo/cic-iron.webp', description: 'CIC, 4 programmi con pulsantino, 8 canali, pila 10. Compatibile Sistema 3S (€ 250 cad.). Listino Otofarma 2026, pag. 12.' },
  { name: 'Otofarma DIVA 2 S4 RIC – Kit completo', category: 'hearing_aids', unit: 'kit', cents: 350000, vatIncluded: false, vatRate: 4, line: 'DIVA 2', formFactor: 'ric', imagePath: '/catalogo/diva-2-s4-ric.webp', description: 'Kit completo: 2 apparecchi + charger. RIC ricaricabile agli ioni di litio, IP68, 12 canali. Garanzia 30 mesi. Charger Case in omaggio. Listino Otofarma 2026, pag. 27.' },
  { name: 'Sistema 3S – Intelligenza Artificiale', category: 'hearing_aids', unit: 'pz', cents: 25000, vatIncluded: false, vatRate: 4, line: 'Sistema 3S', formFactor: null, imagePath: '/catalogo/sistema-3s.webp', description: 'Per protesi. Da aggiungere agli apparecchi con il simbolo 3S. Include sensore ascolto, visita e assistenza telemedica audiologica, sostituzione guscio, iscrizione A.I.A. Listino Otofarma 2026, pag. 02.' },
  { name: 'Charger V', category: 'hearing_accessories', unit: 'pz', cents: 4900, vatIncluded: false, vatRate: 4, line: 'Caricatori', formFactor: null, imagePath: '/catalogo/charger-v.webp', description: 'Compatibile: DIVA 2 R, DAMA 2 R, DEA 2 R. Listino Otofarma 2026, pag. 70.' },
  { name: 'Dome Open / Closed / Power', category: 'hearing_accessories', unit: 'pz', cents: 300, vatIncluded: true, vatRate: null, line: 'Cupole e dome', formFactor: null, imagePath: '/catalogo/dome-micro.webp', description: 'Prezzo per 1 pezzo. Compatibile: MICRO IRON 10, MICRO IRON 312, NANI R, NANI SP, VITUS P. Listino Otofarma 2026, pag. 66.' },
  { name: 'Power Bank', category: 'hearing_accessories', unit: 'pz', cents: 8000, vatIncluded: false, vatRate: 4, line: 'Caricatori', formFactor: null, imagePath: '/catalogo/power-bank.webp', description: 'Compatibile: DIVA R, DAMA R, DEA R, DIVA P-R BTE, DAMA P-R BTE, DEA P-R BTE, Serie D2 BTE. Listino Otofarma 2026, pag. 70.' },
  { name: 'TV-Connector', category: 'hearing_accessories', unit: 'pz', cents: 15000, vatIncluded: false, vatRate: 4, line: 'Wireless e telecomandi', formFactor: null, imagePath: '/catalogo/tv-connector.webp', description: 'Sistema wireless. Compatibile: DIVA, DAMA, DEA, ODI, Serie D2. Listino Otofarma 2026, pag. 70.' },
] as const;

const seqNext = async (tx: Tx, seq: string) => Number(((await tx.execute(sql`select nextval(${seq}) as n`)).rows[0] as { n: string }).n);

const VOWELS = /[AEIOU]/;
function cfPart(s: string, isName: boolean): string {
  const letters = s.toUpperCase().replace(/[^A-Z]/g, '');
  const cons = [...letters].filter((c) => !VOWELS.test(c));
  const vow = [...letters].filter((c) => VOWELS.test(c));
  if (isName && cons.length >= 4) return cons[0]! + cons[2]! + cons[3]!;
  return [...cons, ...vow, 'X', 'X', 'X'].slice(0, 3).join('');
}

/** A well-formed codice fiscale for a fictional person (born in Naples, F839). */
function fictionalCf(first: string, last: string, birth: string, female: boolean): string {
  const [y, m, d] = birth.split('-').map(Number) as [number, number, number];
  const head = `${cfPart(last, false)}${cfPart(first, true)}${String(y % 100).padStart(2, '0')}${'ABCDEHLMPRST'[m - 1]}${String(d + (female ? 40 : 0)).padStart(2, '0')}F839`;
  return head + codiceFiscaleCheck(head);
}

export interface ReservationSeedContext {
  shopId: string;
  anna: string;
  contracts: string;
  year: string;
  day: (n: number) => string;
  at: (n: number, hour?: number) => Date;
  patient: (first: string, last: string, phone: string, age: number, daysAgo: number) => Promise<typeof patients.$inferSelect>;
  screenRefer: (p: typeof patients.$inferSelect, daysAgo: number) => Promise<{ id: string }>;
  teleDone: (p: typeof patients.$inferSelect, screeningId: string, daysAgo: number, report: string) => Promise<void>;
}

/**
 * Demo reservations at the stages a facility and the contracts office meet every day: a draft, one waiting for
 * head office, one sent back for a document, one ready to hand over and one already delivered.
 */
export async function seedReservationDemo(tx: Tx, c: ReservationSeedContext) {
  const { at, anna, contracts } = c;

  // Catalogue (demo only: the live site has the full Listino Otofarma 2026).
  const product: Record<string, typeof items.$inferSelect> = {};
  for (const it of DEMO_CATALOGUE) {
    const aid = it.category === 'hearing_aids' && it.name.startsWith('Otofarma ');
    const [row] = await tx
      .insert(items)
      .values({
        code: itemCode(await seqNext(tx, 'item_code_seq')),
        name: it.name,
        kind: 'product',
        category: it.category,
        unit: it.unit,
        description: it.description,
        salePriceCents: it.cents,
        vatIncluded: it.vatIncluded,
        vatRate: it.vatRate,
        line: it.line,
        formFactor: it.formFactor,
        imagePath: it.imagePath,
        brand: aid ? 'Otofarma' : null,
        model: aid ? it.name.slice(9) : null,
        availability: it.name === 'Otofarma ODI M' ? 'on_order' : 'available',
        createdBy: contracts,
      })
      .returning();
    product[it.name] = row!;
  }

  const contractDetails = async (p: typeof patients.$inferSelect, v: { birth: string; female: boolean; address: string; number: string; email?: string }) => {
    const [u] = await tx
      .update(patients)
      .set({ birthDate: v.birth, birthPlace: 'Napoli', taxCode: fictionalCf(p.firstName, p.lastName, v.birth, v.female), addressLine: v.address, streetNumber: v.number, town: 'Napoli', province: 'NA', postcode: '80134', email: v.email ?? null })
      .where(eq(patients.id, p.id))
      .returning();
    return u!;
  };

  type LineSpec = { name: string; kind: 'hearing_aid' | 'accessory'; side?: 'right' | 'left' | 'both'; quantity?: number };
  const docSet = async (resId: string, p: typeof patients.$inferSelect, number: string, when: Date, review: (kind: string) => { status: string; note?: string } = () => ({ status: 'pending' }), ears = false) => {
    const files: { kind: string; file: { content: Buffer; width?: number; height?: number }; mime: string; ext: string }[] = [
      { kind: 'contract', file: { content: demoPdf(['Contratto di fornitura apparecchi acustici', `Numero ${number}`, `Paziente: ${p.firstName} ${p.lastName}`, 'Documento dimostrativo generato per la demo della piattaforma Otofarma.', 'Nessun dato reale.']) }, mime: 'application/pdf', ext: 'pdf' },
      { kind: 'id_front', file: demoCard('id', 'front'), mime: 'image/png', ext: 'png' },
      { kind: 'id_back', file: demoCard('id', 'back'), mime: 'image/png', ext: 'png' },
      { kind: 'tax_front', file: demoCard('tax', 'front'), mime: 'image/png', ext: 'png' },
      { kind: 'tax_back', file: demoCard('tax', 'back'), mime: 'image/png', ext: 'png' },
      { kind: 'consent', file: { content: demoPdf(['Consenso informato e privacy', `Paziente: ${p.firstName} ${p.lastName}`, 'Documento dimostrativo generato per la demo della piattaforma Otofarma.']) }, mime: 'application/pdf', ext: 'pdf' },
      ...(ears ? [{ kind: 'ear_right', file: demoEar(), mime: 'image/png', ext: 'png' }, { kind: 'ear_left', file: demoEar(), mime: 'image/png', ext: 'png' }] : []),
    ];
    for (const f of files) {
      const r = review(f.kind);
      const [d] = await tx
        .insert(reservationDocuments)
        .values({
          reservationId: resId,
          kind: f.kind,
          page: 1,
          filename: `${f.kind}.${f.ext}`,
          mime: f.mime,
          sizeBytes: f.file.content.length,
          sha256: 'demo',
          width: f.file.width ?? null,
          height: f.file.height ?? null,
          qualityFlags: r.status === 'rejected' ? ['blurry'] : null,
          reviewStatus: r.status,
          reviewNote: r.note ?? null,
          reviewedBy: r.status === 'pending' ? null : contracts,
          reviewedAt: r.status === 'pending' ? null : new Date(when.getTime() + 3_600_000),
          uploadedBy: anna,
          createdAt: when,
        })
        .returning();
      await tx.insert(reservationDocumentBlobs).values({ documentId: d!.id, content: f.file.content });
    }
  };

  const reserve = async (
    p: typeof patients.$inferSelect,
    screeningId: string | null,
    v: {
      status: string;
      lines: LineSpec[];
      createdDaysAgo: number;
      discount?: { cents: number; reason: string };
      payment: Partial<typeof reservations.$inferInsert>;
      events: { kind: string; from?: string; to?: string; at: Date; by: string; body?: string; data?: Record<string, unknown> }[];
      extra?: Partial<typeof reservations.$inferInsert>;
      numbered: boolean;
      /** Year in the contract number (defaults to this year). */
      numberYear?: string;
    },
  ) => {
    const lines = v.lines.map((l, i) => {
      const it = product[l.name]!;
      return {
        itemId: it.id,
        kind: l.kind,
        side: l.kind === 'hearing_aid' ? l.side! : null,
        quantity: l.quantity ?? 1,
        code: it.code,
        name: it.name,
        brand: it.brand,
        model: it.model,
        technologyLevel: it.technologyLevel,
        listPriceCents: it.salePriceCents!,
        vatIncluded: it.vatIncluded,
        vatRate: it.vatRate,
        unitCents: grossCents(it.salePriceCents!, it.vatIncluded, it.vatRate),
        sort: i,
      };
    });
    const subtotal = lines.reduce((s, l) => s + l.unitCents * l.quantity, 0);
    const discount = v.discount?.cents ?? 0;
    const number = v.numbered ? `CT-${v.numberYear ?? c.year}-${String(await seqNext(tx, 'contract_number_seq')).padStart(5, '0')}` : null;
    const last = v.events[v.events.length - 1]!;
    const submitted = v.events.find((e) => e.kind === 'submitted');
    const [r] = await tx
      .insert(reservations)
      .values({
        number,
        locationId: c.shopId,
        patientId: p.id,
        screeningId,
        status: v.status,
        patientSnapshot: number
          ? { code: p.code, firstName: p.firstName, lastName: p.lastName, birthDate: p.birthDate, birthPlace: p.birthPlace, taxCode: p.taxCode, addressLine: p.addressLine, streetNumber: p.streetNumber, town: p.town, province: p.province, postcode: p.postcode, phone: p.phone, email: p.email }
          : null,
        subtotalCents: subtotal,
        discountCents: discount,
        discountReason: v.discount?.reason ?? null,
        discountBy: discount ? anna : null,
        totalCents: subtotal - discount,
        ...v.payment,
        createdBy: anna,
        submittedBy: submitted ? anna : null,
        submittedAt: submitted?.at ?? null,
        firstSubmittedAt: submitted?.at ?? null,
        statusChangedAt: last.at,
        createdAt: at(-v.createdDaysAgo, 11),
        updatedAt: last.at,
        ...v.extra,
      })
      .returning();
    await tx.insert(reservationLines).values(lines.map((l) => ({ ...l, reservationId: r!.id })));
    for (const e of v.events) await tx.insert(reservationEvents).values({ reservationId: r!.id, actorId: e.by, kind: e.kind, fromStatus: e.from ?? null, toStatus: e.to ?? null, body: e.body ?? null, data: e.data ?? null, createdAt: e.at });
    return r!;
  };

  /** Serial numbers in the style of the manufacturer's labels (demo only). */
  let serialSeq = 4100;
  const setSerials = async (resId: string, prefix: string) => {
    const lines = await tx.select().from(reservationLines).where(eq(reservationLines.reservationId, resId));
    for (const l of lines.filter((x) => x.kind === 'hearing_aid')) {
      const next = () => `${prefix}-${String(++serialSeq).padStart(6, '0')}`;
      await tx
        .update(reservationLines)
        .set({ serialRight: l.side === 'left' ? null : next(), serialLeft: l.side === 'right' ? null : next() })
        .where(eq(reservationLines.id, l.id));
    }
  };
  /** The delivery receipt signed by the patient (a demo PDF). */
  const receiptDoc = async (resId: string, p: typeof patients.$inferSelect, number: string, when: Date) => {
    const content = demoPdf(['Ricevuta di consegna apparecchi acustici', `Contratto ${number}`, `Paziente: ${p.firstName} ${p.lastName}`, 'Firmata dal paziente.', 'Documento dimostrativo generato per la demo della piattaforma Otofarma.']);
    const [d] = await tx
      .insert(reservationDocuments)
      .values({ reservationId: resId, kind: 'delivery', page: 1, filename: 'ricevuta-consegna-1.pdf', mime: 'application/pdf', sizeBytes: content.length, sha256: 'demo', uploadedBy: anna, createdAt: when })
      .returning();
    await tx.insert(reservationDocumentBlobs).values({ documentId: d!.id, content });
  };

  // 0. A year of sales, so the register, the charts and the deliveries have a history (oldest first, so the
  // contract numbers follow the dates). Days are counted back from today.
  type Past = { first: string; last: string; phone: string; age: number; birth: string; female: boolean; address: string; number: string; daysAgo: number; lines: LineSpec[]; payment: Partial<typeof reservations.$inferInsert>; paid?: boolean; outcome?: 'delivered' | 'in_production' | 'shipped' | 'payment_pending' | 'cancelled'; prefix: string };
  const history: Past[] = [
    { first: 'Rosa', last: 'Caputo', phone: '+39 333 555 0211', age: 71, birth: '1955-05-14', female: true, address: 'Via Foria', number: '42', daysAgo: 400, lines: [{ name: 'Otofarma DIVA 2 RIC', kind: 'hearing_aid', side: 'right' }, { name: 'Otofarma DIVA 2 RIC', kind: 'hearing_aid', side: 'left' }], payment: { paymentMethod: 'cash', paymentStatus: 'paid' }, paid: true, prefix: 'D2R' },
    { first: 'Ciro', last: 'Esposito', phone: '+39 338 555 0212', age: 76, birth: '1950-01-22', female: false, address: 'Via Duomo', number: '7', daysAgo: 372, lines: [{ name: 'Otofarma DAMA 2 RIC', kind: 'hearing_aid', side: 'right' }, { name: 'Otofarma DAMA 2 RIC', kind: 'hearing_aid', side: 'left' }, { name: 'Charger V', kind: 'accessory' }], payment: { paymentMethod: 'installments', financingProvider: 'Finanziaria convenzionata', installmentsCount: 12, installmentCents: 45000, initialDepositCents: 30000, financingStatus: 'approved', paymentStatus: 'paid' }, paid: true, prefix: 'DM2' },
    { first: 'Immacolata', last: 'Russo', phone: '+39 347 555 0213', age: 68, birth: '1958-09-03', female: true, address: 'Corso Garibaldi', number: '201', daysAgo: 338, lines: [{ name: 'Otofarma DIVA 2 S4 RIC – Kit completo', kind: 'hearing_aid', side: 'both' }], payment: { paymentMethod: 'bank_transfer', paymentStatus: 'paid' }, paid: true, prefix: 'DK4' },
    { first: 'Raffaele', last: 'Coppola', phone: '+39 339 555 0214', age: 80, birth: '1946-03-30', female: false, address: 'Via Toledo', number: '156', daysAgo: 305, lines: [{ name: 'Otofarma ODI M', kind: 'hearing_aid', side: 'right' }], payment: { paymentMethod: 'cash', paymentStatus: 'paid' }, paid: true, prefix: 'ODM' },
    { first: 'Concetta', last: 'Iovine', phone: '+39 320 555 0215', age: 73, birth: '1953-11-11', female: true, address: 'Via Cesare Rosaroll', number: '18', daysAgo: 276, lines: [{ name: 'Otofarma DEA 2 RIC', kind: 'hearing_aid', side: 'right' }, { name: 'Otofarma DEA 2 RIC', kind: 'hearing_aid', side: 'left' }, { name: 'TV-Connector', kind: 'accessory' }], payment: { paymentMethod: 'installments', financingProvider: 'Finanziaria convenzionata', installmentsCount: 24, installmentCents: 38000, initialDepositCents: 50000, financingStatus: 'approved', paymentStatus: 'paid' }, paid: true, prefix: 'DE2' },
    { first: 'Pietro', last: 'Amato', phone: '+39 328 555 0216', age: 69, birth: '1957-06-25', female: false, address: 'Via Salvator Rosa', number: '64', daysAgo: 246, lines: [{ name: 'Otofarma DIVA 2 RIC', kind: 'hearing_aid', side: 'left' }], payment: { paymentMethod: 'cheque', paymentStatus: 'paid' }, paid: true, prefix: 'D2R' },
    { first: 'Assunta', last: 'Sorrentino', phone: '+39 331 555 0217', age: 82, birth: '1944-08-08', female: true, address: 'Via dei Mille', number: '9', daysAgo: 212, lines: [{ name: 'Otofarma DAMA 2 RIC', kind: 'hearing_aid', side: 'right' }, { name: 'Otofarma DAMA 2 RIC', kind: 'hearing_aid', side: 'left' }], payment: { paymentMethod: 'bank_transfer', paymentStatus: 'paid' }, paid: true, prefix: 'DM2' },
    { first: 'Luigi', last: 'Cerullo', phone: '+39 345 555 0218', age: 74, birth: '1952-02-19', female: false, address: 'Via Tarsia', number: '33', daysAgo: 178, lines: [{ name: 'Otofarma CIC IRON', kind: 'hearing_aid', side: 'right' }, { name: 'Otofarma CIC IRON', kind: 'hearing_aid', side: 'left' }], payment: { paymentMethod: 'cash', paymentStatus: 'paid' }, paid: true, prefix: 'CIC' },
    { first: 'Anna Maria', last: 'Vitale', phone: '+39 333 555 0219', age: 66, birth: '1960-12-01', female: true, address: 'Via Pessina', number: '71', daysAgo: 149, lines: [{ name: 'Otofarma DIVA 2 S4 RIC – Kit completo', kind: 'hearing_aid', side: 'both' }, { name: 'Power Bank', kind: 'accessory' }], payment: { paymentMethod: 'installments', financingProvider: 'Finanziaria convenzionata', installmentsCount: 10, installmentCents: 32000, initialDepositCents: 40000, financingStatus: 'approved', paymentStatus: 'paid' }, paid: true, prefix: 'DK4' },
    { first: 'Domenico', last: 'Pagano', phone: '+39 338 555 0220', age: 78, birth: '1948-04-16', female: false, address: 'Via Santa Teresa degli Scalzi', number: '5', daysAgo: 118, lines: [{ name: 'Otofarma DEA 2 RIC', kind: 'hearing_aid', side: 'right' }, { name: 'Otofarma DEA 2 RIC', kind: 'hearing_aid', side: 'left' }], payment: { paymentMethod: 'bank_transfer', paymentStatus: 'paid' }, paid: true, prefix: 'DE2' },
    { first: 'Filomena', last: 'Russo', phone: '+39 347 555 0221', age: 70, birth: '1956-10-27', female: true, address: 'Vico Lungo Gelso', number: '12', daysAgo: 92, lines: [{ name: 'Otofarma DIVA 2 RIC', kind: 'hearing_aid', side: 'right' }, { name: 'Otofarma DIVA 2 RIC', kind: 'hearing_aid', side: 'left' }, { name: 'Sistema 3S – Intelligenza Artificiale', kind: 'accessory', quantity: 2 }], payment: { paymentMethod: 'cash', paymentStatus: 'paid' }, paid: true, prefix: 'D2R' },
    { first: 'Biagio', last: 'Lombardi', phone: '+39 339 555 0222', age: 75, birth: '1951-07-07', female: false, address: 'Via Broggia', number: '28', daysAgo: 70, lines: [{ name: 'Otofarma DAMA 2 RIC', kind: 'hearing_aid', side: 'left' }], payment: { paymentMethod: 'cash' }, outcome: 'cancelled', prefix: 'DM2' },
    { first: 'Lucrezia', last: 'Marra', phone: '+39 320 555 0223', age: 67, birth: '1959-03-09', female: true, address: 'Via Mezzocannone', number: '44', daysAgo: 62, lines: [{ name: 'Otofarma DAMA 2 RIC', kind: 'hearing_aid', side: 'right' }, { name: 'Otofarma DAMA 2 RIC', kind: 'hearing_aid', side: 'left' }], payment: { paymentMethod: 'bank_transfer', paymentStatus: 'paid' }, paid: true, prefix: 'DM2' },
    { first: 'Gaetano', last: 'Ferrante', phone: '+39 328 555 0224', age: 81, birth: '1945-09-21', female: false, address: 'Via Atri', number: '3', daysAgo: 40, lines: [{ name: 'Otofarma DEA 2 RIC', kind: 'hearing_aid', side: 'right' }, { name: 'Otofarma DEA 2 RIC', kind: 'hearing_aid', side: 'left' }], payment: { paymentMethod: 'installments', financingProvider: 'Finanziaria convenzionata', installmentsCount: 20, installmentCents: 42000, initialDepositCents: 50000, financingStatus: 'approved', depositReceivedCents: 50000, paymentStatus: 'deposit' }, outcome: 'in_production', prefix: 'DE2' },
    { first: 'Nunzia', last: 'Capasso', phone: '+39 331 555 0225', age: 72, birth: '1954-12-12', female: true, address: 'Via San Biagio dei Librai', number: '60', daysAgo: 24, lines: [{ name: 'Otofarma DIVA 2 S4 RIC – Kit completo', kind: 'hearing_aid', side: 'both' }], payment: { paymentMethod: 'bank_transfer', depositReceivedCents: 100000, paymentStatus: 'deposit' }, outcome: 'shipped', prefix: 'DK4' },
    { first: 'Michele', last: 'Sannino', phone: '+39 345 555 0226', age: 77, birth: '1949-05-02', female: false, address: 'Via Costantinopoli', number: '19', daysAgo: 8, lines: [{ name: 'Otofarma DIVA 2 RIC', kind: 'hearing_aid', side: 'right' }, { name: 'Otofarma DIVA 2 RIC', kind: 'hearing_aid', side: 'left' }], payment: { paymentMethod: 'installments', financingProvider: 'Finanziaria convenzionata', installmentsCount: 12, installmentCents: 15000, initialDepositCents: 0, financingStatus: 'pending', paymentStatus: 'unpaid' }, outcome: 'payment_pending', prefix: 'D2R' },
  ];
  for (const h of history) {
    const outcome = h.outcome ?? 'delivered';
    const d0 = h.daysAgo;
    const p0 = await c.patient(h.first, h.last, h.phone, h.age, d0 + 2);
    const p = await contractDetails(p0, { birth: h.birth, female: h.female, address: h.address, number: h.number });
    const yearOfContract = String(at(-d0, 11).getFullYear());
    const ev: { kind: string; from?: string; to?: string; at: Date; by: string; body?: string; data?: Record<string, unknown> }[] = [
      { kind: 'created', to: 'draft', at: at(-d0, 10), by: anna },
      { kind: 'submitted', from: 'draft', to: 'submitted', at: at(-d0, 11), by: anna },
      { kind: 'status', from: 'submitted', to: 'under_review', at: at(-d0 + 1, 9), by: contracts },
      { kind: 'status', from: 'under_review', to: 'approved', at: at(-d0 + 1, 15), by: contracts },
    ];
    const extra: Partial<typeof reservations.$inferInsert> = { approvedAt: at(-d0 + 1, 15), approvedBy: contracts };
    let status: string = outcome;
    if (outcome === 'cancelled') {
      ev.push({ kind: 'status', from: 'approved', to: 'cancelled', at: at(-d0 + 3, 10), by: contracts, body: 'Il paziente ha rinunciato prima della produzione.' });
      extra.cancelReason = 'Il paziente ha rinunciato prima della produzione.';
    } else if (outcome === 'payment_pending') {
      ev.push({ kind: 'status', from: 'approved', to: 'payment_pending', at: at(-d0 + 2, 10), by: contracts });
    } else {
      ev.push({ kind: 'status', from: 'approved', to: 'in_production', at: at(-d0 + 2, 9), by: contracts });
      extra.productionStartedAt = at(-d0 + 2, 9);
      // Late on purpose: still in production after the expected date.
      extra.expectedDeliveryOn = outcome === 'in_production' ? c.day(-4) : outcome === 'shipped' ? c.day(2) : c.day(-d0 + 24);
      if (outcome === 'shipped' || outcome === 'delivered') {
        const shipped = outcome === 'shipped' ? 2 : d0 - 20;
        ev.push({ kind: 'status', from: 'in_production', to: 'ready_to_ship', at: at(-shipped - 1, 16), by: contracts });
        ev.push({ kind: 'status', from: 'ready_to_ship', to: 'shipped', at: at(-shipped, 10), by: contracts, data: { carrier: 'BRT', tracking: `DEMO000${serialSeq}` } });
        Object.assign(extra, { shippedAt: at(-shipped, 10), shippingCarrier: 'BRT', shippingTracking: `DEMO000${serialSeq}` });
      }
      if (outcome === 'delivered') {
        ev.push({ kind: 'status', from: 'shipped', to: 'ready_for_delivery', at: at(-d0 + 23, 9), by: contracts });
        ev.push({ kind: 'status', from: 'ready_for_delivery', to: 'delivered', at: at(-d0 + 25, 11), by: anna, data: { deliveredOn: c.day(-d0 + 25) } });
        Object.assign(extra, { deliveredAt: at(-d0 + 25, 11), deliveredOn: c.day(-d0 + 25), deliveryConfirmedBy: anna });
      }
    }
    const r = await reserve(p, null, { status, numbered: true, createdDaysAgo: d0, lines: h.lines, payment: h.payment, extra, events: ev, numberYear: yearOfContract });
    if (h.paid) await tx.update(reservations).set({ depositReceivedCents: r.totalCents }).where(eq(reservations.id, r.id));
    await docSet(r.id, p, r.number!, at(-d0, 10), () => ({ status: 'accepted' }));
    if (outcome !== 'cancelled' && outcome !== 'payment_pending') await setSerials(r.id, h.prefix);
    if (outcome === 'delivered') await receiptDoc(r.id, p, r.number!, at(-d0 + 25, 11));
  }

  // 1. Giuseppe: hearing aids arrived at the pharmacy, ready to hand over.
  const [gRow] = await tx.select().from(patients).where(eq(patients.firstName, 'Giuseppe'));
  const giuseppe = await contractDetails(gRow!, { birth: '1954-03-12', female: false, address: 'Via dei Tribunali', number: '88' });
  const gScreen = (await tx.execute(sql`select id from screenings where patient_id = ${giuseppe.id} order by completed_at desc limit 1`)).rows[0] as { id: string };
  const g = await reserve(giuseppe, gScreen.id, {
    status: 'ready_for_delivery',
    numbered: true,
    createdDaysAgo: 20,
    lines: [
      { name: 'Otofarma DIVA 2 RIC', kind: 'hearing_aid', side: 'right' },
      { name: 'Otofarma DIVA 2 RIC', kind: 'hearing_aid', side: 'left' },
      { name: 'Sistema 3S – Intelligenza Artificiale', kind: 'accessory', quantity: 2 },
    ],
    payment: { paymentMethod: 'installments', financingProvider: 'Finanziaria convenzionata', installmentsCount: 10, installmentCents: 20000, initialDepositCents: 28800, financingStatus: 'approved', depositReceivedCents: 28800, paymentStatus: 'deposit' },
    extra: { approvedAt: at(-18, 15), approvedBy: contracts, productionStartedAt: at(-17, 9), shippedAt: at(-2, 10), shippingCarrier: 'BRT', shippingTracking: 'DEMO0004417', expectedDeliveryOn: c.day(0) },
    events: [
      { kind: 'created', to: 'draft', at: at(-20, 11), by: anna },
      { kind: 'submitted', from: 'draft', to: 'submitted', at: at(-20, 12), by: anna },
      { kind: 'status', from: 'submitted', to: 'under_review', at: at(-19, 10), by: contracts },
      { kind: 'status', from: 'under_review', to: 'approved', at: at(-18, 15), by: contracts },
      { kind: 'status', from: 'approved', to: 'in_production', at: at(-17, 9), by: contracts },
      { kind: 'status', from: 'in_production', to: 'ready_to_ship', at: at(-3, 16), by: contracts },
      { kind: 'status', from: 'ready_to_ship', to: 'shipped', at: at(-2, 10), by: contracts, data: { carrier: 'BRT', tracking: 'DEMO0004417' } },
      { kind: 'status', from: 'shipped', to: 'ready_for_delivery', at: at(0, 9), by: contracts },
    ],
  });
  await docSet(g.id, giuseppe, g.number!, at(-20, 11), () => ({ status: 'accepted' }), true);
  await setSerials(g.id, 'D2R');

  // 2. Teresa: sent yesterday, waiting for the contracts office.
  const teresa0 = await c.patient('Teresa', 'Romano', '+39 331 555 0166', 69, 10);
  const tScreen = await c.screenRefer(teresa0, 10);
  await c.teleDone(teresa0, tScreen.id, 9, 'Ipoacusia neurosensoriale bilaterale di grado medio. Indicata protesizzazione bilaterale con apparecchi ricaricabili.');
  const teresa = await contractDetails(teresa0, { birth: '1957-07-21', female: true, address: 'Via Chiaia', number: '41', email: 'teresa.romano@example.test' });
  const t = await reserve(teresa, tScreen.id, {
    status: 'submitted',
    numbered: true,
    createdDaysAgo: 1,
    lines: [
      { name: 'Otofarma DAMA 2 RIC', kind: 'hearing_aid', side: 'right' },
      { name: 'Otofarma DAMA 2 RIC', kind: 'hearing_aid', side: 'left' },
      { name: 'TV-Connector', kind: 'accessory' },
    ],
    discount: { cents: 20000, reason: 'Promozione clienti della farmacia' },
    payment: { paymentMethod: 'bank_transfer', depositReceivedCents: 50000, paymentStatus: 'deposit' },
    extra: { notes: 'La paziente preferisce il colore beige.' },
    events: [
      { kind: 'created', to: 'draft', at: at(-1, 10), by: anna },
      { kind: 'discount', at: at(-1, 10), by: anna, body: 'Promozione clienti della farmacia', data: { cents: 20000 } },
      { kind: 'submitted', from: 'draft', to: 'submitted', at: at(-1, 11), by: anna },
    ],
  });
  await docSet(t.id, teresa, t.number!, at(-1, 10));

  // 3. Salvatore: head office asked for a sharper photo of the back of the identity card.
  const salvatore0 = await c.patient('Salvatore', 'Gallo', '+39 345 555 0177', 74, 6);
  const sScreen = await c.screenRefer(salvatore0, 6);
  await c.teleDone(salvatore0, sScreen.id, 5, 'Ipoacusia bilaterale prevalente sulle frequenze acute. Indicata protesizzazione bilaterale.');
  const salvatore = await contractDetails(salvatore0, { birth: '1952-11-04', female: false, address: 'Corso Umberto I', number: '120' });
  const request = 'La foto del retro della carta d’identità è sfocata e non si leggono le date. Rifai la foto con più luce e caricala di nuovo.';
  const s = await reserve(salvatore, sScreen.id, {
    status: 'docs_required',
    numbered: true,
    createdDaysAgo: 3,
    lines: [{ name: 'Otofarma DIVA 2 S4 RIC – Kit completo', kind: 'hearing_aid', side: 'both' }],
    payment: { paymentMethod: 'cash', depositReceivedCents: 50000, paymentStatus: 'deposit' },
    extra: { requestMessage: request },
    events: [
      { kind: 'created', to: 'draft', at: at(-3, 16), by: anna },
      { kind: 'submitted', from: 'draft', to: 'submitted', at: at(-3, 17), by: anna },
      { kind: 'status', from: 'submitted', to: 'under_review', at: at(-2, 9), by: contracts },
      { kind: 'docs_required', from: 'under_review', to: 'docs_required', at: at(-2, 10), by: contracts, body: request },
    ],
  });
  await docSet(s.id, salvatore, s.number!, at(-3, 16), (k) => (k === 'id_back' ? { status: 'rejected', note: 'Foto sfocata: le date non si leggono.' } : { status: 'accepted' }));
  await tx.insert(notifications).values({ userId: anna, kind: 'reservation_docs_required', title: `Reservation ${s.number}: docs_required`, link: `/centre/reservations/${s.id}`, eventKey: `reservation:${s.id}:docs_required:demo`, params: { number: s.number!, shop: 'Farmacia San Gennaro', reservationStatus: 'docs_required' }, createdAt: at(-2, 10) });

  // 4. Pasquale: delivered last week.
  const pasquale0 = await c.patient('Pasquale', 'Ianniello', '+39 338 555 0188', 77, 46);
  const pScreen = await c.screenRefer(pasquale0, 46);
  await c.teleDone(pasquale0, pScreen.id, 45, 'Ipoacusia neurosensoriale bilaterale di grado medio-grave. Indicata protesizzazione bilaterale; controllo a 3 mesi.');
  const pasquale = await contractDetails(pasquale0, { birth: '1949-02-17', female: false, address: 'Via Foria', number: '15' });
  const pq = await reserve(pasquale, pScreen.id, {
    status: 'delivered',
    numbered: true,
    createdDaysAgo: 44,
    lines: [
      { name: 'Otofarma DEA 2 RIC', kind: 'hearing_aid', side: 'right' },
      { name: 'Otofarma DEA 2 RIC', kind: 'hearing_aid', side: 'left' },
      { name: 'Power Bank', kind: 'accessory' },
    ],
    payment: { paymentMethod: 'bank_transfer', depositReceivedCents: 892320, paymentStatus: 'paid' },
    extra: { approvedAt: at(-42, 12), approvedBy: contracts, productionStartedAt: at(-41, 9), shippedAt: at(-10, 10), expectedDeliveryOn: c.day(-8), deliveredAt: at(-6, 11), deliveredOn: c.day(-6), deliveryConfirmedBy: anna, shippingCarrier: 'BRT', shippingTracking: 'DEMO0003921' },
    events: [
      { kind: 'created', to: 'draft', at: at(-44, 10), by: anna },
      { kind: 'submitted', from: 'draft', to: 'submitted', at: at(-44, 11), by: anna },
      { kind: 'status', from: 'submitted', to: 'under_review', at: at(-43, 9), by: contracts },
      { kind: 'status', from: 'under_review', to: 'approved', at: at(-42, 12), by: contracts },
      { kind: 'status', from: 'approved', to: 'in_production', at: at(-41, 9), by: contracts },
      { kind: 'status', from: 'in_production', to: 'ready_to_ship', at: at(-12, 15), by: contracts },
      { kind: 'status', from: 'ready_to_ship', to: 'shipped', at: at(-10, 10), by: contracts, data: { carrier: 'BRT', tracking: 'DEMO0003921' } },
      { kind: 'status', from: 'shipped', to: 'ready_for_delivery', at: at(-8, 9), by: contracts },
      { kind: 'status', from: 'ready_for_delivery', to: 'delivered', at: at(-6, 11), by: anna, data: { deliveredOn: c.day(-6) } },
    ],
  });
  await docSet(pq.id, pasquale, pq.number!, at(-44, 10), () => ({ status: 'accepted' }));
  await setSerials(pq.id, 'DE2');
  await receiptDoc(pq.id, pasquale, pq.number!, at(-6, 11));

  // Contract numbers follow the dates they were sent, as they would have in real use.
  const numbered = await tx
    .select({ id: reservations.id, number: reservations.number, sentAt: reservations.firstSubmittedAt })
    .from(reservations)
    .where(and(eq(reservations.locationId, c.shopId), isNotNull(reservations.number)))
    .orderBy(asc(reservations.firstSubmittedAt));
  for (const r of numbered) await tx.update(reservations).set({ number: `TMP-${r.id}` }).where(eq(reservations.id, r.id));
  for (const [i, r] of numbered.entries()) {
    const number = `CT-${r.sentAt!.getFullYear()}-${String(i + 1).padStart(5, '0')}`;
    await tx.update(reservations).set({ number }).where(eq(reservations.id, r.id));
    await tx.execute(sql`update notifications set params = jsonb_set(params, '{number}', to_jsonb(${number}::text)), title = replace(title, ${r.number!}, ${number}) where link like ${`%${r.id}`}`);
  }

  // 5. Lucia: a draft started today, documents still to photograph.
  const lucia = await c.patient('Lucia', 'Ferrara', '+39 329 555 0199', 66, 3);
  const lScreen = await c.screenRefer(lucia, 3);
  await c.teleDone(lucia, lScreen.id, 2, 'Ipoacusia monolaterale destra di grado lieve-medio. Indicata protesizzazione monolaterale destra.');
  await reserve(lucia, lScreen.id, {
    status: 'draft',
    numbered: false,
    createdDaysAgo: 0,
    lines: [{ name: 'Otofarma DIVA 2 RIC', kind: 'hearing_aid', side: 'right' }],
    payment: {},
    events: [{ kind: 'created', to: 'draft', at: at(0, 9), by: anna }],
  });
}
