/**
 * Shops (network locations), the item catalogue, shop stock and supply requests.
 * Reference keys stay in English; labels live in the web app's translation files.
 */
import { BUSINESS_TYPES } from './enums.js';

/** A shop's trading status. Only HQ changes it (brief section 1). */
export const LOCATION_STATUSES = ['onboarding', 'active', 'suspended', 'closed'] as const;
export type LocationStatus = (typeof LOCATION_STATUSES)[number];

/** A shop can be any kind of business that joins the network. */
export const LOCATION_TYPES = BUSINESS_TYPES;
export type LocationType = (typeof LOCATION_TYPES)[number];

/**
 * Two kinds of item: materials the shops use (paper, pens, printers, PCs…) and products the shops sell.
 * Products make up the selling list (listino) and carry a retail price.
 */
export const ITEM_KINDS = ['supply', 'product'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const ITEM_CATEGORIES = [
  'stationery',
  'it_equipment',
  'printing',
  'cleaning',
  'display',
  'hearing_aids',
  'hearing_accessories',
  'batteries',
  'hearing_care',
  'equipment',
  'other',
] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

/** Whether a product can be reserved: available, on order (longer wait) or unavailable. */
export const ITEM_AVAILABILITY = ['available', 'on_order', 'unavailable'] as const;
export type ItemAvailability = (typeof ITEM_AVAILABILITY)[number];

/** Hearing-aid styles, used to filter the selling list. */
export const FORM_FACTORS = ['cic', 'endo', 'ric', 'bte', 'open_fit', 'cros'] as const;
export type FormFactor = (typeof FORM_FACTORS)[number];

/** Italian VAT rates a list price can be quoted without (4% applies to hearing aids). */
export const VAT_RATES = [4, 5, 10, 22] as const;

/** Price bands for filtering the selling list, in cents: [from, to). */
export const PRICE_BANDS = [
  { id: 'lt50', from: 0, to: 5_000 },
  { id: '50_500', from: 5_000, to: 50_000 },
  { id: '500_1000', from: 50_000, to: 100_000 },
  { id: '1000_3000', from: 100_000, to: 300_000 },
  { id: 'gte3000', from: 300_000, to: Number.MAX_SAFE_INTEGER },
] as const;

/** Suggested units; any short unit is accepted. */
export const ITEM_UNITS = ['pz', 'conf', 'risma', 'scatola', 'kit', 'rotolo', 'litro'] as const;

/**
 * A supply request moves: submitted → approved (or rejected) → in delivery → delivered.
 * It can be cancelled until something has been shipped.
 */
export const SUPPLY_STATUSES = ['submitted', 'approved', 'in_delivery', 'delivered', 'rejected', 'cancelled'] as const;
export type SupplyStatus = (typeof SUPPLY_STATUSES)[number];
export const OPEN_SUPPLY_STATUSES: readonly SupplyStatus[] = ['submitted', 'approved', 'in_delivery'];

export const SUPPLY_PRIORITIES = ['normal', 'urgent'] as const;
export type SupplyPriority = (typeof SUPPLY_PRIORITIES)[number];

export const MAX_LINES_PER_REQUEST = 40;
export const MAX_QTY_PER_LINE = 9999;

export function supplyNumber(n: number): string {
  return `RM-${String(n).padStart(4, '0')}`;
}

export function shipmentNumber(n: number): string {
  return `SP-${String(n).padStart(4, '0')}`;
}

export function locationCode(n: number): string {
  return `NEG-${String(n).padStart(3, '0')}`;
}

export function itemCode(n: number): string {
  return `ART-${String(n).padStart(4, '0')}`;
}

/**
 * A starter list HQ can add in one click when the catalogue is empty: common office and shop
 * materials, and typical hearing-care products sold over the counter (prices left for HQ to set).
 */
export const STARTER_ITEMS: { kind: ItemKind; category: ItemCategory; unit: string; name: { it: string; en: string } }[] = [
  { kind: 'supply', category: 'stationery', unit: 'risma', name: { it: 'Carta A4 (500 fogli)', en: 'A4 paper (500 sheets)' } },
  { kind: 'supply', category: 'stationery', unit: 'conf', name: { it: 'Penne a sfera blu (conf. 10)', en: 'Blue ballpoint pens (pack of 10)' } },
  { kind: 'supply', category: 'stationery', unit: 'conf', name: { it: 'Blocchi per appunti (conf. 5)', en: 'Notepads (pack of 5)' } },
  { kind: 'supply', category: 'stationery', unit: 'conf', name: { it: 'Buste intestate (conf. 50)', en: 'Letterhead envelopes (pack of 50)' } },
  { kind: 'supply', category: 'stationery', unit: 'conf', name: { it: 'Cartelline per clienti (conf. 25)', en: 'Customer folders (pack of 25)' } },
  { kind: 'supply', category: 'printing', unit: 'pz', name: { it: 'Toner per stampante', en: 'Printer toner' } },
  { kind: 'supply', category: 'printing', unit: 'rotolo', name: { it: 'Rotolo carta per cassa', en: 'Till receipt roll' } },
  { kind: 'supply', category: 'it_equipment', unit: 'pz', name: { it: 'Stampante multifunzione', en: 'Multifunction printer' } },
  { kind: 'supply', category: 'it_equipment', unit: 'pz', name: { it: 'PC desktop', en: 'Desktop PC' } },
  { kind: 'supply', category: 'it_equipment', unit: 'pz', name: { it: 'Monitor', en: 'Monitor' } },
  { kind: 'supply', category: 'it_equipment', unit: 'pz', name: { it: 'Mouse', en: 'Mouse' } },
  { kind: 'supply', category: 'it_equipment', unit: 'pz', name: { it: 'Tastiera', en: 'Keyboard' } },
  { kind: 'supply', category: 'it_equipment', unit: 'pz', name: { it: 'Cuffie con microfono', en: 'Headset with microphone' } },
  { kind: 'supply', category: 'cleaning', unit: 'conf', name: { it: 'Salviette igienizzanti (conf. 100)', en: 'Sanitising wipes (pack of 100)' } },
  { kind: 'supply', category: 'display', unit: 'conf', name: { it: 'Volantini informativi (conf. 100)', en: 'Information leaflets (pack of 100)' } },
  { kind: 'supply', category: 'display', unit: 'pz', name: { it: 'Espositore da banco', en: 'Counter display stand' } },
  { kind: 'product', category: 'batteries', unit: 'conf', name: { it: 'Batterie per apparecchi acustici 312 (conf. 6)', en: 'Hearing-aid batteries size 312 (pack of 6)' } },
  { kind: 'product', category: 'batteries', unit: 'conf', name: { it: 'Batterie per apparecchi acustici 13 (conf. 6)', en: 'Hearing-aid batteries size 13 (pack of 6)' } },
  { kind: 'product', category: 'batteries', unit: 'conf', name: { it: 'Batterie per apparecchi acustici 10 (conf. 6)', en: 'Hearing-aid batteries size 10 (pack of 6)' } },
  { kind: 'product', category: 'hearing_care', unit: 'pz', name: { it: 'Spray detergente per apparecchi acustici', en: 'Hearing-aid cleaning spray' } },
  { kind: 'product', category: 'hearing_care', unit: 'kit', name: { it: 'Kit pulizia apparecchi acustici', en: 'Hearing-aid cleaning kit' } },
  { kind: 'product', category: 'hearing_care', unit: 'pz', name: { it: 'Deumidificatore per apparecchi acustici', en: 'Hearing-aid dryer' } },
  { kind: 'product', category: 'hearing_accessories', unit: 'conf', name: { it: 'Filtri paracerume (conf. 8)', en: 'Wax guards (pack of 8)' } },
  { kind: 'product', category: 'hearing_accessories', unit: 'conf', name: { it: 'Cupolini di ricambio (conf. 10)', en: 'Replacement domes (pack of 10)' } },
  { kind: 'product', category: 'hearing_care', unit: 'conf', name: { it: 'Tappi antirumore (conf. 2)', en: 'Noise earplugs (pair)' } },
];
