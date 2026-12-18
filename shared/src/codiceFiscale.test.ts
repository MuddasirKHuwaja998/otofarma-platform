import { describe, expect, it } from 'vitest';
import { ageOn, codiceFiscaleMatches, computeCodiceFiscale, decodeCodiceFiscale, nameCode, patientMissing, signatureLooksReal, surnameCode } from './codiceFiscale.js';
import { codiceFiscaleCheck, isValidCodiceFiscale } from './validators.js';

describe('codice fiscale', () => {
  it('builds the three-letter parts as the rules say', () => {
    expect(surnameCode('Rossi')).toBe('RSS');
    expect(surnameCode('Fo')).toBe('FOX');
    expect(surnameCode("D'Amico")).toBe('DMC');
    expect(nameCode('Mario')).toBe('MRA');
    expect(nameCode('Gianfranco')).toBe('GFR'); // 4+ consonants: 1st, 3rd, 4th
    expect(nameCode('Nicolò')).toBe('NCL');
    expect(nameCode('Ai')).toBe('AIX');
  });

  it('matches the Agenzia delle Entrate examples', () => {
    // Mario Rossi, born in Rome (H501) on 1 January 1980.
    expect(computeCodiceFiscale({ lastName: 'Rossi', firstName: 'Mario', sex: 'M', birthDate: '1980-01-01', placeCode: 'H501' })).toBe('RSSMRA80A01H501U');
    // A woman adds 40 to the day.
    const f = computeCodiceFiscale({ lastName: 'Bianchi', firstName: 'Anna', sex: 'F', birthDate: '1975-07-12', placeCode: 'F839' })!;
    expect(f.slice(0, 15)).toBe('BNCNNA75L52F839');
    expect(isValidCodiceFiscale(f)).toBe(true);
    // Born abroad: the country's Z code.
    expect(computeCodiceFiscale({ lastName: 'Khan', firstName: 'Ali', sex: 'M', birthDate: '1990-03-15', placeCode: 'Z236' })!.slice(11, 15)).toBe('Z236');
  });

  it('accepts the omocodia version of the same code and nothing else', () => {
    const d = { lastName: 'Rossi', firstName: 'Mario', sex: 'M' as const, birthDate: '1980-01-01', placeCode: 'H501' };
    expect(codiceFiscaleMatches('rssmra80a01h501u', d)).toBe(true);
    // Last digit of the place code swapped for its letter (1 → M), with its own check letter.
    const omo = 'RSSMRA80A01H50M';
    expect(codiceFiscaleMatches(omo + codiceFiscaleCheck(omo), d)).toBe(true);
    expect(codiceFiscaleMatches('RSSMRA80A01H501X', d)).toBe(false);
    expect(codiceFiscaleMatches('RSSMRA81A01H501U', d)).toBe(false);
    expect(decodeCodiceFiscale('BNCNNA75L52F839S')).toMatchObject({ sex: 'F', day: 12, month: 7, year2: 75, placeCode: 'F839' });
  });

  it('says what a patient still needs, and works out age', () => {
    const base = { firstName: 'Mario', lastName: 'Rossi', sex: 'M', birthDate: '1980-01-01', birthPlaceCode: 'H501', taxCode: 'RSSMRA80A01H501U', formSignedAt: new Date() };
    expect(patientMissing(base)).toEqual([]);
    expect(patientMissing({ ...base, taxCode: 'RSSMRA80A01H501X', formSignedAt: null })).toEqual(['taxCode', 'signature']);
    expect(patientMissing({ ...base, sex: null, birthDate: null, birthPlaceCode: null, taxCode: null, formSignedAt: null })).toEqual(['sex', 'birthDate', 'birthPlace', 'taxCode', 'signature']);
    expect(ageOn('1980-06-15', '2026-06-14')).toBe(45);
    expect(ageOn('1980-06-15', '2026-06-15')).toBe(46);
  });

  it('accepts a real signature, not a dot', () => {
    const line = Array.from({ length: 30 }, (_, i) => [20 + i * 10, 80 + Math.sin(i) * 20] as [number, number]);
    expect(signatureLooksReal({ width: 600, height: 200, strokes: [line] })).toBe(true);
    expect(signatureLooksReal({ width: 600, height: 200, strokes: [[[10, 10], [11, 11]]] })).toBe(false);
  });
});
