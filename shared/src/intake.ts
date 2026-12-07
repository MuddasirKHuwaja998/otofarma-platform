/** Answer choices on the public client form (stored as codes; the web app shows them in Italian or English). */
/** Business categories on the registration form (Otofarma Holding brief, section 5), in the brief's order. */
export const INTAKE_BUSINESS_TYPES = [
  'pharmacy',
  'parapharmacy',
  'orthopedic_store',
  'optical',
  'hearing_care',
  'nursing_clinic',
  'medical_clinic',
  'specialist_practice',
  'multispecialty_center',
  'healthcare_facility',
  'diagnostic_center',
  'clinical_lab',
  'rehab_center',
  'private_hospital',
  'nursing_home',
  'rsa',
  'dental_clinic',
  'wellness_center',
  'caf',
  'patronato',
  'other_healthcare',
  'other_retail',
] as const;
/** Choosing one of these asks the visitor to describe the business in their own words. */
export const BUSINESS_TYPES_WITH_DETAIL: readonly string[] = ['other_healthcare', 'other_retail'];
/** Healthcare businesses first on the form, then the rest (used to group the list). */
export const HEALTHCARE_BUSINESS_TYPES: readonly string[] = INTAKE_BUSINESS_TYPES.slice(0, 18).concat('other_healthcare');

/** Section B: space the business could give to Otofarma Holding's activities and services. */
export const INTAKE_SPACE = ['dedicated', 'entire', 'none', 'tbd'] as const;
export const INTAKE_SPACE_TYPES = ['booth', 'private_room', 'exam_room', 'commercial_area', 'multiple_rooms', 'other'] as const;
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
