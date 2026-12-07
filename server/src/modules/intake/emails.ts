import { brandedEmail, button, factBox, para } from '../../lib/email-layout.js';
import { escapeHtml as e } from '../../lib/mailer.js';

/** Italian names of the business categories and space answers, for emails (the web app has its own copies). */
export const BUSINESS_LABEL_IT: Record<string, string> = {
  pharmacy: 'Farmacia',
  parapharmacy: 'Parafarmacia',
  orthopedic_store: 'Ortopedia e sanitaria',
  optical: 'Ottica',
  hearing_care: 'Centro acustico',
  nursing_clinic: 'Ambulatorio infermieristico',
  medical_clinic: 'Ambulatorio medico',
  specialist_practice: 'Studio medico specialistico',
  multispecialty_center: 'Poliambulatorio',
  healthcare_facility: 'Struttura sanitaria',
  diagnostic_center: 'Centro diagnostico',
  clinical_lab: 'Laboratorio di analisi cliniche',
  rehab_center: 'Centro di riabilitazione e fisioterapia',
  private_hospital: 'Casa di cura privata',
  nursing_home: 'Casa di riposo',
  rsa: 'RSA – Residenza sanitaria assistenziale',
  dental_clinic: 'Studio dentistico',
  wellness_center: 'Centro benessere',
  caf: 'CAF – Centro di assistenza fiscale',
  patronato: 'Patronato',
  other_healthcare: 'Altra attività sanitaria',
  other_retail: 'Altra attività commerciale',
  pharmacy_point: 'Punto in farmacia',
};
const SPACE_TYPE_IT: Record<string, string> = {
  booth: 'cabina dedicata',
  private_room: 'stanza riservata',
  exam_room: 'ambulatorio medico',
  commercial_area: 'area commerciale dedicata',
  multiple_rooms: 'più locali',
  other: 'altro tipo di spazio',
};

export interface SpaceAnswer {
  availability?: string;
  type?: string;
  typeOther?: string;
  areaM2?: number;
  premisesAreaM2?: number;
}

/** "Sì, uno spazio dedicato (cabina dedicata, 12 m²)" — for staff, in Italian. */
export function spaceSummaryIt(s: SpaceAnswer | undefined): string | null {
  if (!s?.availability) return null;
  if (s.availability === 'dedicated') {
    const kind = s.type === 'other' && s.typeOther ? s.typeOther : s.type ? SPACE_TYPE_IT[s.type] : null;
    const extra = [kind, s.areaM2 ? `${s.areaM2} m²` : null].filter(Boolean).join(', ');
    return `Sì, uno spazio dedicato${extra ? ` (${extra})` : ''}`;
  }
  if (s.availability === 'entire') return `Sì, l’intero locale${s.premisesAreaM2 ? ` (${s.premisesAreaM2} m²)` : ''}`;
  if (s.availability === 'none') return 'Nessuno spazio dedicato al momento';
  return 'Da valutare durante la trattativa';
}

/**
 * The thank-you email sent after every registration that leaves an email address (Miko's text, brief section 10).
 * Italian is the formal "Lei"; the English version is Miko's original wording.
 */
export function registrationThanksEmail(i: { locale: string; firstName?: string; lastName?: string; company?: string; reference: string; appUrl: string }) {
  const en = i.locale === 'en';
  const name = [i.firstName, i.lastName].filter(Boolean).join(' ');
  const subject = en ? `Your registration has been received – Otofarma Holding (${i.reference})` : `Registrazione ricevuta – Otofarma Holding (${i.reference})`;
  const t = en
    ? {
        greeting: name ? `Dear ${name},` : 'Dear Sir or Madam,',
        p: [
          'Thank you for your interest in joining Otofarma Holding and for completing our preliminary business registration form.',
          'We are pleased to have the opportunity to explore a potential collaboration with your company as part of our national expansion strategy in the healthcare, telemedicine and personalized medical device sectors.',
          'Your information has been successfully received and forwarded to our business development team for preliminary evaluation.',
        ],
        company: 'Company',
        ref: 'Registration reference',
        q: [
          'You will shortly receive a new personalized link to complete the Affiliation and Acquisition Mandate with Otofarma Holding.',
          'This next stage will allow us to define the proposed collaboration in greater detail, including the financial, commercial, operational and contractual terms of the agreement.',
          'We believe that innovation, professional collaboration and shared growth are the foundations of a successful and sustainable healthcare network.',
          'We look forward to building new opportunities together.',
        ],
        regards: 'Kind regards,',
        dept: 'Business Development Department',
        motto: 'Innovation, Healthcare and Shared Growth.',
        reply: 'For any question, simply reply to this email.',
      }
    : {
        greeting: name ? `Gentile ${name},` : 'Gentile Cliente,',
        p: [
          'La ringraziamo per l’interesse dimostrato verso Otofarma Holding e per aver compilato il nostro modulo di registrazione aziendale preliminare.',
          'Siamo lieti di poter valutare una possibile collaborazione con la Sua azienda, nell’ambito della nostra strategia di espansione nazionale nei settori della sanità, della telemedicina e dei dispositivi medici personalizzati.',
          'Le Sue informazioni sono state ricevute correttamente e inoltrate al nostro team di sviluppo commerciale per una prima valutazione.',
        ],
        company: 'Azienda',
        ref: 'Codice di registrazione',
        q: [
          'A breve riceverà un nuovo link personalizzato per completare il Mandato di Affiliazione e Acquisizione con Otofarma Holding.',
          'Questa fase successiva ci permetterà di definire nel dettaglio la collaborazione proposta, comprese le condizioni economiche, commerciali, operative e contrattuali dell’accordo.',
          'Crediamo che innovazione, collaborazione professionale e crescita condivisa siano le basi di una rete sanitaria solida e sostenibile.',
          'Saremo lieti di costruire insieme nuove opportunità.',
        ],
        regards: 'Cordiali saluti,',
        dept: 'Ufficio Business Development',
        motto: 'Innovazione, Salute e Crescita Condivisa.',
        reply: 'Per qualsiasi domanda può rispondere direttamente a questa email.',
      };
  const body = [
    para(t.greeting),
    ...t.p.map((x) => para(x)),
    factBox([
      [t.company, i.company],
      [t.ref, i.reference],
    ]),
    ...t.q.map((x) => para(x)),
    `<p style="margin:22px 0 4px;font-size:15px;line-height:1.6;color:#27302b">${e(t.regards)}<br><br><strong>${e(t.dept)}</strong><br><strong>OTOFARMA HOLDING</strong><br><em style="color:#5d6862">${e(t.motto)}</em></p>`,
  ].join('\n');
  const html = brandedEmail({
    lang: en ? 'en' : 'it',
    subject,
    preheader: `${t.ref}: ${i.reference}`,
    body,
    after: `<p style="margin:0;font-size:12px;line-height:1.5;color:#7a857f">${e(t.reply)}</p>`,
    appUrl: i.appUrl,
  });
  const text = [
    t.greeting,
    '',
    ...t.p.flatMap((x) => [x, '']),
    ...(i.company ? [`${t.company}: ${i.company}`] : []),
    `${t.ref}: ${i.reference}`,
    '',
    ...t.q.flatMap((x) => [x, '']),
    t.regards,
    '',
    t.dept,
    'OTOFARMA HOLDING',
    t.motto,
    '',
    t.reply,
  ].join('\n');
  return { subject, html, text };
}

/** The short email the business development team gets for each new registration (Italian: the team works in Italian). */
export function registrationTeamEmail(i: {
  recipientName: string;
  reference: string;
  name: string;
  businessType?: string | null;
  businessTypeOther?: string;
  town?: string | null;
  province?: string | null;
  contactName?: string;
  phone?: string;
  email?: string;
  space?: SpaceAnswer;
  via: 'form' | 'invite';
  url: string;
  appUrl: string;
}) {
  const subject = `Nuova registrazione: ${i.name} (${i.reference})`;
  const first = i.recipientName.split(' ')[0] || i.recipientName;
  const type = i.businessType ? (i.businessTypeOther ? `${BUSINESS_LABEL_IT[i.businessType] ?? i.businessType}: ${i.businessTypeOther}` : BUSINESS_LABEL_IT[i.businessType]) : null;
  const where = [i.town, i.province ? `(${i.province})` : null].filter(Boolean).join(' ') || null;
  const rows: [string, string | null | undefined][] = [
    ['Azienda', i.name],
    ['Codice di registrazione', i.reference],
    ['Tipo di attività', type],
    ['Città', where],
    ['Referente', i.contactName],
    ['Telefono', i.phone],
    ['Email', i.email],
    ['Spazio disponibile', spaceSummaryIt(i.space)],
  ];
  const intro = i.via === 'invite' ? 'è stato compilato un modulo inviato con link personale. Ecco i dati principali:' : 'è arrivata una nuova registrazione dal modulo Otofarma Holding. Ecco i dati principali:';
  const body = [para(`Ciao ${first},`), para(intro), factBox(rows), button('Apri la registrazione', i.url)].join('\n');
  const html = brandedEmail({
    lang: 'it',
    subject,
    preheader: `${i.name} · ${i.reference}`,
    body,
    after: `<p style="margin:0;font-size:12px;line-height:1.5;color:#7a857f">Ricevi questa email perché sei tra le persone avvisate di ogni nuova registrazione (Impostazioni → Modulo clienti).</p>`,
    appUrl: i.appUrl,
  });
  const text = [`Ciao ${first},`, '', intro, '', ...rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), '', `Apri la registrazione: ${i.url}`].join('\n');
  return { subject, html, text };
}
