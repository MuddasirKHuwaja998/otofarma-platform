/**
 * Human names for the codes the server writes into emails and exports. The web app has its own translations;
 * these copies exist because a spreadsheet or an email is read outside the app.
 */
export type Lang = 'it' | 'en';
export type Labels = Record<string, { it: string; en: string }>;

export const STATUS_LABELS: Labels = {
  new: { it: 'Nuova registrazione ricevuta', en: 'New registration received' },
  evaluation: { it: 'In valutazione preliminare', en: 'Under preliminary evaluation' },
  contacted: { it: 'Referente contattato', en: 'Contact person contacted' },
  negotiation: { it: 'Trattativa in corso', en: 'Negotiation in progress' },
  mandate_sent: { it: 'Mandato di affiliazione e acquisizione inviato', en: 'Affiliation and Acquisition Mandate sent' },
  mandate_completed: { it: 'Mandato completato', en: 'Mandate completed' },
  financial_review: { it: 'Accordo economico in valutazione', en: 'Financial agreement under evaluation' },
  agreement_approved: { it: 'Accordo approvato', en: 'Agreement approved' },
  affiliation_completed: { it: 'Affiliazione completata', en: 'Affiliation completed' },
  acquisition_completed: { it: 'Acquisizione completata', en: 'Acquisition completed' },
  suspended: { it: 'Trattativa sospesa', en: 'Negotiation suspended' },
  closed: { it: 'Trattativa chiusa', en: 'Negotiation closed' },
};

export const BUSINESS_LABELS: Labels = {
  pharmacy: { it: 'Farmacia', en: 'Pharmacy' },
  parapharmacy: { it: 'Parafarmacia', en: 'Parapharmacy' },
  orthopedic_store: { it: 'Ortopedia e sanitaria', en: 'Orthopedic and medical supply store' },
  optical: { it: 'Ottica', en: 'Optical store' },
  hearing_care: { it: 'Centro acustico', en: 'Hearing aid center' },
  nursing_clinic: { it: 'Ambulatorio infermieristico', en: 'Nursing clinic' },
  medical_clinic: { it: 'Ambulatorio medico', en: 'Medical clinic' },
  specialist_practice: { it: 'Studio medico specialistico', en: 'Specialist medical practice' },
  multispecialty_center: { it: 'Poliambulatorio', en: 'Multispecialty medical center' },
  healthcare_facility: { it: 'Struttura sanitaria', en: 'Healthcare facility' },
  diagnostic_center: { it: 'Centro diagnostico', en: 'Diagnostic center' },
  clinical_lab: { it: 'Laboratorio di analisi cliniche', en: 'Clinical analysis laboratory' },
  rehab_center: { it: 'Centro di riabilitazione e fisioterapia', en: 'Rehabilitation and physiotherapy center' },
  private_hospital: { it: 'Casa di cura privata', en: 'Private hospital' },
  nursing_home: { it: 'Casa di riposo', en: 'Nursing home' },
  rsa: { it: 'RSA – Residenza sanitaria assistenziale', en: 'Residential healthcare facility (RSA)' },
  dental_clinic: { it: 'Studio dentistico', en: 'Dental clinic' },
  wellness_center: { it: 'Centro benessere', en: 'Wellness center' },
  caf: { it: 'CAF – Centro di assistenza fiscale', en: 'Tax assistance center (CAF)' },
  patronato: { it: 'Patronato', en: 'Patronato / Social security assistance office' },
  other_healthcare: { it: 'Altra attività sanitaria', en: 'Other healthcare-related business' },
  other_retail: { it: 'Altra attività commerciale', en: 'Other commercial business' },
  pharmacy_point: { it: 'Punto in farmacia', en: 'Pharmacy point' },
};

export const SPACE_LABELS: Labels = {
  dedicated: { it: 'Sì, uno spazio dedicato', en: 'Yes, a dedicated space' },
  entire: { it: 'Sì, l’intero locale', en: 'Yes, the entire premises' },
  none: { it: 'Nessuno spazio dedicato al momento', en: 'No dedicated space at the moment' },
  tbd: { it: 'Da valutare durante la trattativa', en: 'To be evaluated during the negotiation' },
};

export const SPACE_TYPE_LABELS: Labels = {
  booth: { it: 'Cabina dedicata', en: 'Dedicated booth or cabin' },
  private_room: { it: 'Stanza riservata', en: 'Private room' },
  exam_room: { it: 'Ambulatorio medico', en: 'Medical examination room' },
  commercial_area: { it: 'Area commerciale dedicata', en: 'Dedicated commercial area' },
  multiple_rooms: { it: 'Più locali', en: 'Multiple rooms' },
  other: { it: 'Altro tipo di spazio', en: 'Other type of space' },
};

export const DEAL_MODEL_LABELS: Labels = {
  share_purchase: { it: 'Acquisto quote', en: 'Share purchase' },
  asset_purchase: { it: 'Acquisto ramo d’azienda', en: 'Asset purchase' },
  franchise: { it: 'Franchising', en: 'Franchise' },
  hosted: { it: 'Punto ospitato', en: 'Hosted point' },
};

/** The label of a code in a language, or the code itself when unknown (never an empty cell for a real value). */
export function label(map: Labels, code: string | null | undefined, lang: Lang = 'it'): string | null {
  if (!code) return null;
  return map[code]?.[lang] ?? code;
}
