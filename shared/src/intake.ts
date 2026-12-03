/** Answer choices on the public client form (stored as codes; the web app shows them in Italian or English). */
export const INTAKE_BUSINESS_TYPES = ['hearing_care', 'optical', 'pharmacy_point', 'other_retail'] as const;
export const INTAKE_YEARS = ['lt2', '2to5', '5to10', 'gt10'] as const;
export const INTAKE_STAFF = ['1', '2to5', '6to10', 'gt10'] as const;
export const INTAKE_SHOPS = ['1', '2to3', 'gt3'] as const;
export const INTAKE_PREMISES = ['owned', 'rented', 'other'] as const;
export const INTAKE_ROLES = ['owner', 'partner', 'manager', 'other'] as const;
export const INTAKE_BEST_TIME = ['morning', 'afternoon', 'any'] as const;
export const INTAKE_INTERESTS = ['sell', 'franchise', 'hosted', 'info'] as const;
export const INTAKE_TIMING = ['now', 'within6m', 'later'] as const;

/** Premises on the form, mapped to the deal site's use rights. */
export const PREMISES_TO_USE_RIGHTS: Readonly<Record<(typeof INTAKE_PREMISES)[number], string>> = { owned: 'owned', rented: 'leased', other: 'other' };
