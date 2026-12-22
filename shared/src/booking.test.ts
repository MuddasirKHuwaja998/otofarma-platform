import { describe, expect, it } from 'vitest';
import { DEFAULT_HOURS, chargePrice, easterSunday, freeSlots, hoursProblems, italianHoliday, openOn, weekdayOf, zonedParts, zonedToUtc } from './booking.js';

describe('booking and telemedicine prices', () => {
  it('prices: test €20, consultation after +€29, both together €49', () => {
    expect(chargePrice('hearing_test')).toBe(2000);
    expect(chargePrice('vision_test')).toBe(2000);
    expect(chargePrice('consult')).toBe(2900);
    expect(chargePrice('vision_bundle')).toBe(4900);
  });

  it('converts Italian wall-clock time, in winter and in summer', () => {
    expect(zonedToUtc('2026-12-22', '09:30', 'Europe/Rome').toISOString()).toBe('2026-12-22T08:30:00.000Z');
    expect(zonedToUtc('2027-07-01', '09:30', 'Europe/Rome').toISOString()).toBe('2027-07-01T07:30:00.000Z');
    expect(zonedParts(new Date('2027-07-01T07:30:00Z'), 'Europe/Rome')).toEqual({ date: '2027-07-01', time: '09:30' });
    expect(weekdayOf('2026-12-22')).toBe('tue');
  });

  it('offers free times inside the opening hours, where the whole service fits and the shop is not full', () => {
    const base = { date: '2026-12-22', hours: DEFAULT_HOURS, slot: 30, timeZone: 'Europe/Rome', now: new Date('2026-12-01T00:00:00Z') };
    const all = freeSlots({ ...base, minutes: 30, capacity: 1, busy: [] });
    expect(all[0]).toBe('09:00');
    expect(all).toContain('12:30');
    expect(all).not.toContain('13:00');
    expect(all).toContain('15:30');
    // A 60-minute test + consultation cannot start at 12:30 (the morning closes at 13:00).
    expect(freeSlots({ ...base, minutes: 60, capacity: 1, busy: [] })).not.toContain('12:30');
    // 10:00–10:30 taken: gone for a 30-minute service, and 09:30 is gone for a 60-minute one.
    const busy = [{ start: zonedToUtc('2026-12-22', '10:00', 'Europe/Rome'), end: zonedToUtc('2026-12-22', '10:30', 'Europe/Rome') }];
    expect(freeSlots({ ...base, minutes: 30, capacity: 1, busy })).not.toContain('10:00');
    expect(freeSlots({ ...base, minutes: 60, capacity: 1, busy })).not.toContain('09:30');
    expect(freeSlots({ ...base, minutes: 30, capacity: 2, busy })).toContain('10:00');
    // Sunday closed; times already past are not offered.
    expect(freeSlots({ ...base, date: '2026-12-27', minutes: 30, capacity: 1, busy: [] })).toEqual([]);
    expect(freeSlots({ ...base, minutes: 30, capacity: 1, busy: [], now: zonedToUtc('2026-12-22', '12:10', 'Europe/Rome') })[0]).toBe('12:30');
  });

  it('checks opening hours', () => {
    expect(hoursProblems(DEFAULT_HOURS)).toEqual([]);
    expect(hoursProblems({ ...DEFAULT_HOURS, mon: [['13:00', '09:00']] })).toEqual(['mon']);
  });

  it('knows the Italian national holidays, Easter Monday included', () => {
    expect(easterSunday(2026)).toBe('2026-04-05');
    expect(easterSunday(2027)).toBe('2027-03-28');
    expect(italianHoliday('2026-12-25')).toBe('natale');
    expect(italianHoliday('2026-12-26')).toBe('stefano');
    expect(italianHoliday('2027-03-29')).toBe('pasquetta');
    expect(italianHoliday('2026-04-06')).toBe('pasquetta');
    expect(italianHoliday('2026-12-24')).toBeNull();
    const hours = { ...DEFAULT_HOURS };
    expect(openOn('2026-12-25', hours)).toBe(false);
    expect(openOn('2026-12-25', hours, false)).toBe(true);
    expect(freeSlots({ date: '2026-12-25', hours, slot: 30, minutes: 30, capacity: 1, busy: [], timeZone: 'Europe/Rome', now: new Date('2026-12-01T00:00:00Z') })).toEqual([]);
    expect(freeSlots({ date: '2026-12-25', hours, slot: 30, minutes: 30, capacity: 1, busy: [], timeZone: 'Europe/Rome', now: new Date('2026-12-01T00:00:00Z'), closedOnHolidays: false })[0]).toBe('09:00');
  });
});
