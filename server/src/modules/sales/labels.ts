import type { Labels, Lang } from '../../lib/labels.js';

/** Wording of the sales register and delivery receipt exports, in the same words as the web app. */

export const RES_STATUS: Labels = {
  draft: { it: 'Bozza', en: 'Draft' },
  submitted: { it: 'Inviata', en: 'Submitted' },
  under_review: { it: 'In verifica', en: 'Under verification' },
  docs_required: { it: 'Documenti richiesti', en: 'Documents required' },
  approved: { it: 'Approvata', en: 'Approved' },
  payment_pending: { it: 'In attesa di pagamento', en: 'Payment pending' },
  in_production: { it: 'In produzione', en: 'In production' },
  ready_to_ship: { it: 'Pronta per la spedizione', en: 'Ready to ship' },
  shipped: { it: 'Spedita', en: 'Shipped' },
  ready_for_delivery: { it: 'Pronta per il paziente', en: 'Ready for the patient' },
  delivered: { it: 'Consegnata', en: 'Delivered' },
  cancelled: { it: 'Annullata', en: 'Cancelled' },
};

export const SALE_STAGE: Labels = {
  reserved: { it: 'Prenotazione in verifica', en: 'Reservation being checked' },
  confirmed: { it: 'Vendita confermata', en: 'Confirmed sale' },
  cancelled: { it: 'Contratto annullato', en: 'Cancelled contract' },
};

export const DELIVERY_STAGE: Labels = {
  awaiting_production: { it: 'In attesa di produzione', en: 'Awaiting production' },
  in_production: { it: 'In produzione', en: 'In production' },
  shipped: { it: 'Spedita', en: 'Shipped' },
  ready: { it: 'Pronta per il paziente', en: 'Ready for the patient' },
  delivered: { it: 'Consegnata', en: 'Delivered' },
};

export const PAY_METHOD: Labels = {
  cash: { it: 'Contanti', en: 'Cash' },
  bank_transfer: { it: 'Bonifico', en: 'Bank transfer' },
  cheque: { it: 'Assegno', en: 'Cheque' },
  installments: { it: 'Rateale', en: 'Installments' },
  other: { it: 'Altro', en: 'Other' },
};

export const PAY_STATUS: Labels = {
  unpaid: { it: 'Non pagato', en: 'Not paid' },
  deposit: { it: 'Acconto versato', en: 'Deposit paid' },
  paid: { it: 'Saldato', en: 'Paid in full' },
};

export const EAR: Labels = {
  right: { it: 'Destro', en: 'Right' },
  left: { it: 'Sinistro', en: 'Left' },
  both: { it: 'Entrambe', en: 'Both' },
};

export const T = {
  delayed: { it: 'In ritardo', en: 'Late' },
  awaitingApproval: { it: 'In attesa di approvazione', en: 'Awaiting approval' },
} satisfies Labels;

export const tr = (map: Labels, code: string | null | undefined, lang: Lang) => (code ? (map[code]?.[lang] ?? code) : '');
