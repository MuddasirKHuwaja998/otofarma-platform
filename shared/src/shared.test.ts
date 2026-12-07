import { describe, expect, it } from 'vitest';
import {
  agreedPriceCents,
  isValidCodiceFiscale,
  isValidIban,
  isValidPartitaIva,
  normaliseCompanyName,
  ROLE_PERMISSIONS,
  ROLES,
  PERMISSIONS,
  visibleDocClasses,
  canSeeTerms,
} from './index.js';

describe('Italian identifiers', () => {
  it('accepts a valid Partita IVA and rejects a wrong check digit', () => {
    expect(isValidPartitaIva('01234567897')).toBe(true);
    expect(isValidPartitaIva('IT 01234567897')).toBe(true);
    expect(isValidPartitaIva('01234567890')).toBe(false);
    expect(isValidPartitaIva('00000000000')).toBe(false);
    expect(isValidPartitaIva('1234')).toBe(false);
  });

  it('accepts a valid personal codice fiscale and a company one', () => {
    expect(isValidCodiceFiscale('RSSMRA85T10A562S')).toBe(true);
    expect(isValidCodiceFiscale('rssmra85t10a562s')).toBe(true);
    expect(isValidCodiceFiscale('RSSMRA85T10A562T')).toBe(false);
    expect(isValidCodiceFiscale('01234567897')).toBe(true);
    expect(isValidCodiceFiscale('ABC')).toBe(false);
  });

  it('checks IBAN length and mod-97', () => {
    expect(isValidIban('IT60X0542811101000000123456')).toBe(true);
    expect(isValidIban('IT60 X054 2811 1010 0000 0123 456')).toBe(true);
    expect(isValidIban('IT61X0542811101000000123456')).toBe(false);
    expect(isValidIban('IT60X054281110100000012345')).toBe(false);
  });

  it('normalises company names for duplicate checks', () => {
    expect(normaliseCompanyName('Centro Udito Rossi S.r.l.')).toBe(normaliseCompanyName('CENTRO UDITO ROSSI srl'));
  });
});

describe('agreed price (scenario S7)', () => {
  it('reports €50,000 when €10,000 of assumed debt is included', () => {
    expect(
      agreedPriceCents({
        fixedConsiderationCents: 5_000_000,
        payableToSellersCents: 4_000_000,
        payableTreatment: 'included',
        debtAssumedCents: 1_000_000,
        debtTreatment: 'included',
      }),
    ).toBe(5_000_000);
  });
  it('adds components marked additional', () => {
    expect(
      agreedPriceCents({
        fixedConsiderationCents: 5_000_000,
        payableToSellersCents: 0,
        payableTreatment: 'included',
        debtAssumedCents: 1_000_000,
        debtTreatment: 'additional',
      }),
    ).toBe(6_000_000);
  });
});

describe('permission matrix', () => {
  it('covers every role with known permissions only', () => {
    for (const role of ROLES) {
      for (const p of ROLE_PERMISSIONS[role]) expect(PERMISSIONS).toContain(p);
    }
  });
  it('never lets the same role both submit and approve offers except through separate people', () => {
    // Separation of duties is enforced per person on the server; here we check the matrix intent.
    expect(ROLE_PERMISSIONS.deal_manager).toContain('offer.submit');
    expect(ROLE_PERMISSIONS.deal_manager).not.toContain('offer.approve');
  });
  it('keeps admins out of deal data unless also assigned a deal role', () => {
    expect(ROLE_PERMISSIONS.hq_admin).not.toContain('deal.view');
  });
  it('limits reviewers to their assigned restricted sections', () => {
    expect(visibleDocClasses('hq_reviewer', 'finance')).toEqual(['general', 'finance', 'payroll']);
    expect(visibleDocClasses('hq_reviewer', 'legal')).toEqual(['general', 'legal', 'identity']);
    expect(canSeeTerms('hq_reviewer', 'legal')).toBe(false);
    expect(canSeeTerms('hq_reviewer', 'finance')).toBe(true);
  });
});

describe('provinces', () => {
  it('maps province codes to regions', async () => {
    const { regionForProvince, PROVINCE_REGION } = await import('./provinces.js');
    expect(regionForProvince('na')).toBe('Campania');
    expect(regionForProvince(' MI ')).toBe('Lombardia');
    expect(regionForProvince('XX')).toBeNull();
    expect(Object.keys(PROVINCE_REGION)).toHaveLength(107);
    const { PROVINCE_NAMES, ITALIAN_REGIONS } = await import('./provinces.js');
    expect(Object.keys(PROVINCE_NAMES).sort()).toEqual(Object.keys(PROVINCE_REGION).sort());
    expect(new Set(Object.values(PROVINCE_REGION))).toEqual(new Set(ITALIAN_REGIONS.map((r) => r.name)));
  });
});

describe('registration form categories', () => {
  it('are all known business types, so deals and shops can use them', async () => {
    const { BUSINESS_TYPES, INTAKE_BUSINESS_TYPES, LOCATION_TYPES } = await import('./index.js');
    expect(INTAKE_BUSINESS_TYPES).toHaveLength(22);
    for (const b of INTAKE_BUSINESS_TYPES) expect(BUSINESS_TYPES).toContain(b);
    expect(LOCATION_TYPES).toBe(BUSINESS_TYPES);
  });
});

describe('negotiation statuses', () => {
  it('has Miko’s twelve statuses, each in exactly one phase, and maps every stage to one', async () => {
    const { DEAL_STATUSES, STAGES, STATUS_PHASES, statusForStage, laterStatus, completedStatusFor } = await import('./index.js');
    expect(DEAL_STATUSES).toHaveLength(12);
    expect(STATUS_PHASES.flatMap((p) => p.statuses).sort()).toEqual([...DEAL_STATUSES].sort());
    for (const s of STAGES) expect(DEAL_STATUSES).toContain(statusForStage(s));
    expect(statusForStage('closed_won', 'share_purchase')).toBe('acquisition_completed');
    expect(completedStatusFor('franchise')).toBe('affiliation_completed');
    expect(laterStatus('negotiation', 'financial_review')).toBe('financial_review');
    expect(laterStatus('agreement_approved', 'financial_review')).toBe('agreement_approved');
  });
});
