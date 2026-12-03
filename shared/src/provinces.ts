/**
 * Italian province codes (sigle automobilistiche) and the region each belongs to.
 * Used to suggest the region when a province is entered.
 */
const BY_REGION: Record<string, string[]> = {
  Abruzzo: ['AQ', 'CH', 'PE', 'TE'],
  Basilicata: ['MT', 'PZ'],
  Calabria: ['CS', 'CZ', 'KR', 'RC', 'VV'],
  Campania: ['AV', 'BN', 'CE', 'NA', 'SA'],
  'Emilia-Romagna': ['BO', 'FC', 'FE', 'MO', 'PC', 'PR', 'RA', 'RE', 'RN'],
  'Friuli-Venezia Giulia': ['GO', 'PN', 'TS', 'UD'],
  Lazio: ['FR', 'LT', 'RI', 'RM', 'VT'],
  Liguria: ['GE', 'IM', 'SP', 'SV'],
  Lombardia: ['BG', 'BS', 'CO', 'CR', 'LC', 'LO', 'MB', 'MI', 'MN', 'PV', 'SO', 'VA'],
  Marche: ['AN', 'AP', 'FM', 'MC', 'PU'],
  Molise: ['CB', 'IS'],
  Piemonte: ['AL', 'AT', 'BI', 'CN', 'NO', 'TO', 'VB', 'VC'],
  Puglia: ['BA', 'BR', 'BT', 'FG', 'LE', 'TA'],
  Sardegna: ['CA', 'NU', 'OR', 'SS', 'SU'],
  Sicilia: ['AG', 'CL', 'CT', 'EN', 'ME', 'PA', 'RG', 'SR', 'TP'],
  Toscana: ['AR', 'FI', 'GR', 'LI', 'LU', 'MS', 'PI', 'PO', 'PT', 'SI'],
  'Trentino-Alto Adige': ['BZ', 'TN'],
  Umbria: ['PG', 'TR'],
  "Valle d'Aosta": ['AO'],
  Veneto: ['BL', 'PD', 'RO', 'TV', 'VE', 'VI', 'VR'],
};

/** Province names by code, for pickers. */
export const PROVINCE_NAMES: Readonly<Record<string, string>> = {
  AG: 'Agrigento', AL: 'Alessandria', AN: 'Ancona', AO: 'Aosta', AP: 'Ascoli Piceno', AQ: "L'Aquila", AR: 'Arezzo', AT: 'Asti',
  AV: 'Avellino', BA: 'Bari', BG: 'Bergamo', BI: 'Biella', BL: 'Belluno', BN: 'Benevento', BO: 'Bologna', BR: 'Brindisi',
  BS: 'Brescia', BT: 'Barletta-Andria-Trani', BZ: 'Bolzano', CA: 'Cagliari', CB: 'Campobasso', CE: 'Caserta', CH: 'Chieti',
  CL: 'Caltanissetta', CN: 'Cuneo', CO: 'Como', CR: 'Cremona', CS: 'Cosenza', CT: 'Catania', CZ: 'Catanzaro', EN: 'Enna',
  FC: 'Forlì-Cesena', FE: 'Ferrara', FG: 'Foggia', FI: 'Firenze', FM: 'Fermo', FR: 'Frosinone', GE: 'Genova', GO: 'Gorizia',
  GR: 'Grosseto', IM: 'Imperia', IS: 'Isernia', KR: 'Crotone', LC: 'Lecco', LE: 'Lecce', LI: 'Livorno', LO: 'Lodi', LT: 'Latina',
  LU: 'Lucca', MB: 'Monza e Brianza', MC: 'Macerata', ME: 'Messina', MI: 'Milano', MN: 'Mantova', MO: 'Modena', MS: 'Massa-Carrara',
  MT: 'Matera', NA: 'Napoli', NO: 'Novara', NU: 'Nuoro', OR: 'Oristano', PA: 'Palermo', PC: 'Piacenza', PD: 'Padova', PE: 'Pescara',
  PG: 'Perugia', PI: 'Pisa', PN: 'Pordenone', PO: 'Prato', PR: 'Parma', PT: 'Pistoia', PU: 'Pesaro e Urbino', PV: 'Pavia',
  PZ: 'Potenza', RA: 'Ravenna', RC: 'Reggio Calabria', RE: 'Reggio Emilia', RG: 'Ragusa', RI: 'Rieti', RM: 'Roma', RN: 'Rimini',
  RO: 'Rovigo', SA: 'Salerno', SI: 'Siena', SO: 'Sondrio', SP: 'La Spezia', SR: 'Siracusa', SS: 'Sassari', SU: 'Sud Sardegna',
  SV: 'Savona', TA: 'Taranto', TE: 'Teramo', TN: 'Trento', TO: 'Torino', TP: 'Trapani', TR: 'Terni', TS: 'Trieste', TV: 'Treviso',
  UD: 'Udine', VA: 'Varese', VB: 'Verbano-Cusio-Ossola', VC: 'Vercelli', VE: 'Venezia', VI: 'Vicenza', VR: 'Verona', VT: 'Viterbo',
  VV: 'Vibo Valentia',
};

/** The twenty Italian regions with short codes, in alphabetical order. */
export const ITALIAN_REGIONS: readonly { code: string; name: string }[] = [
  { code: 'ABR', name: 'Abruzzo' }, { code: 'BAS', name: 'Basilicata' }, { code: 'CAL', name: 'Calabria' }, { code: 'CAM', name: 'Campania' },
  { code: 'EMR', name: 'Emilia-Romagna' }, { code: 'FVG', name: 'Friuli-Venezia Giulia' }, { code: 'LAZ', name: 'Lazio' }, { code: 'LIG', name: 'Liguria' },
  { code: 'LOM', name: 'Lombardia' }, { code: 'MAR', name: 'Marche' }, { code: 'MOL', name: 'Molise' }, { code: 'PIE', name: 'Piemonte' },
  { code: 'PUG', name: 'Puglia' }, { code: 'SAR', name: 'Sardegna' }, { code: 'SIC', name: 'Sicilia' }, { code: 'TOS', name: 'Toscana' },
  { code: 'TAA', name: 'Trentino-Alto Adige' }, { code: 'UMB', name: 'Umbria' }, { code: 'VDA', name: "Valle d'Aosta" }, { code: 'VEN', name: 'Veneto' },
];

/** Provinces grouped by region (for a grouped picker). */
export const PROVINCES_BY_REGION: readonly { region: string; provinces: { code: string; name: string }[] }[] = Object.entries(BY_REGION).map(([region, codes]) => ({
  region,
  provinces: codes.map((c) => ({ code: c, name: PROVINCE_NAMES[c]! })).sort((a, b) => a.name.localeCompare(b.name, 'it')),
}));

export const PROVINCE_REGION: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(BY_REGION).flatMap(([region, codes]) => codes.map((c) => [c, region])),
);

/** The region name for a province code, or null if the code is not a known province. */
export function regionForProvince(code: string | null | undefined): string | null {
  if (!code) return null;
  return PROVINCE_REGION[code.trim().toUpperCase()] ?? null;
}
