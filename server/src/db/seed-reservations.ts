import { eq, sql } from 'drizzle-orm';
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
    screeningId: string,
    v: {
      status: string;
      lines: LineSpec[];
      createdDaysAgo: number;
      discount?: { cents: number; reason: string };
      payment: Partial<typeof reservations.$inferInsert>;
      events: { kind: string; from?: string; to?: string; at: Date; by: string; body?: string; data?: Record<string, unknown> }[];
      extra?: Partial<typeof reservations.$inferInsert>;
      numbered: boolean;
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
    const number = v.numbered ? `CT-${c.year}-${String(await seqNext(tx, 'contract_number_seq')).padStart(5, '0')}` : null;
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
    extra: { approvedAt: at(-18, 15), approvedBy: contracts, shippingCarrier: 'BRT', shippingTracking: 'DEMO0004417', expectedDeliveryOn: c.day(0) },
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
    extra: { approvedAt: at(-42, 12), approvedBy: contracts, deliveredAt: at(-6, 11), shippingCarrier: 'BRT', shippingTracking: 'DEMO0003921' },
    events: [
      { kind: 'created', to: 'draft', at: at(-44, 10), by: anna },
      { kind: 'submitted', from: 'draft', to: 'submitted', at: at(-44, 11), by: anna },
      { kind: 'status', from: 'submitted', to: 'under_review', at: at(-43, 9), by: contracts },
      { kind: 'status', from: 'under_review', to: 'approved', at: at(-42, 12), by: contracts },
      { kind: 'status', from: 'approved', to: 'in_production', at: at(-41, 9), by: contracts },
      { kind: 'status', from: 'in_production', to: 'ready_to_ship', at: at(-12, 15), by: contracts },
      { kind: 'status', from: 'ready_to_ship', to: 'shipped', at: at(-10, 10), by: contracts, data: { carrier: 'BRT', tracking: 'DEMO0003921' } },
      { kind: 'status', from: 'shipped', to: 'ready_for_delivery', at: at(-8, 9), by: contracts },
      { kind: 'status', from: 'ready_for_delivery', to: 'delivered', at: at(-6, 11), by: anna },
    ],
  });
  await docSet(pq.id, pasquale, pq.number!, at(-44, 10), () => ({ status: 'accepted' }));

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
