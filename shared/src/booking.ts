/**
 * Telemedicine prices and shop appointments (Miko, December 2026).
 *
 * Prices for every screening: the test alone €20; a live consultation with the doctor afterwards +€29; or the test and
 * the consultation booked together from the start €49. Each shop has its own calendar inside the platform: staff book
 * directly, and patients book through the shop's own link (also on a tablet in the shop).
 */

export const TELEMED_PRICES = {
  /** Any screening test alone. */
  test: 2000,
  /** A live consultation with the doctor after a test. */
  consultAddon: 2900,
  /** Test and consultation booked together from the start. */
  bundle: 4900,
} as const;

/** What a shop charges for: each test, the consultation added after it, or the two together. */
export const CHARGE_SERVICES = ['hearing_test', 'vision_test', 'hearing_bundle', 'vision_bundle', 'checkup_area', 'consult'] as const;
export type ChargeService = (typeof CHARGE_SERVICES)[number];
export const CHARGE_STATUSES = ['due', 'paid', 'cancelled'] as const;
export type ChargeStatus = (typeof CHARGE_STATUSES)[number];
export const PAY_METHODS = ['cash', 'card', 'other'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

export const chargePrice = (s: ChargeService): number => (s === 'consult' ? TELEMED_PRICES.consultAddon : s.endsWith('_bundle') ? TELEMED_PRICES.bundle : TELEMED_PRICES.test);
export const isBundle = (s: string) => s === 'hearing_bundle' || s === 'vision_bundle';

/**
 * What can be booked in a shop's calendar. Patients can book the tests and Screening 112 through the shop's link.
 * `perArea`: the price is for each area (Screening 112, €20 per area with its tests).
 */
export const BOOKING_SERVICES = {
  hearing_test: { minutes: 30, price: TELEMED_PRICES.test, publicLink: true, perArea: false },
  vision_test: { minutes: 30, price: TELEMED_PRICES.test, publicLink: true, perArea: false },
  hearing_bundle: { minutes: 60, price: TELEMED_PRICES.bundle, publicLink: true, perArea: false },
  vision_bundle: { minutes: 60, price: TELEMED_PRICES.bundle, publicLink: true, perArea: false },
  checkup: { minutes: 60, price: TELEMED_PRICES.test, publicLink: true, perArea: true },
  consult: { minutes: 30, price: TELEMED_PRICES.consultAddon, publicLink: false, perArea: false },
  fitting: { minutes: 45, price: null, publicLink: false, perArea: false },
} as const satisfies Record<string, { minutes: number; price: number | null; publicLink: boolean; perArea: boolean }>;
export type BookingService = keyof typeof BOOKING_SERVICES;
export const BOOKING_SERVICE_KEYS = Object.keys(BOOKING_SERVICES) as BookingService[];
export const PUBLIC_BOOKING_SERVICES = BOOKING_SERVICE_KEYS.filter((k) => BOOKING_SERVICES[k].publicLink);

export const APPOINTMENT_STATUSES = ['booked', 'arrived', 'done', 'no_show', 'cancelled'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
export const APPOINTMENT_SOURCES = ['staff', 'link'] as const;

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];
/** Opening hours: up to two ranges a day, "HH:MM". */
export type OpeningHours = Record<Weekday, [string, string][]>;

export const DEFAULT_HOURS: OpeningHours = {
  mon: [['09:00', '13:00'], ['15:30', '19:30']],
  tue: [['09:00', '13:00'], ['15:30', '19:30']],
  wed: [['09:00', '13:00'], ['15:30', '19:30']],
  thu: [['09:00', '13:00'], ['15:30', '19:30']],
  fri: [['09:00', '13:00'], ['15:30', '19:30']],
  sat: [['09:00', '13:00']],
  sun: [],
};
export const SLOT_MINUTES = [15, 20, 30, 45, 60] as const;
/** How far ahead patients can book through the link. */
export const BOOKING_DAYS_AHEAD = 30;

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
};
export const fromMin = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

/** The weekday of a calendar date ("2026-12-22"). */
export function weekdayOf(date: string): Weekday {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return WEEKDAYS[(d + 6) % 7]!;
}

/** Wall-clock time in a time zone → the real instant ("2026-12-22", "09:30", "Europe/Rome" → 08:30Z). */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y!, mo! - 1, d!, h!, mi!);
  const offsetAt = (ms: number) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        .formatToParts(new Date(ms))
        .map((x) => [x.type, x.value]),
    );
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute)) - ms;
  };
  let utc = guess - offsetAt(guess);
  utc = guess - offsetAt(utc);
  return new Date(utc);
}

/** The calendar date and time of an instant in a time zone. */
export function zonedParts(at: Date, timeZone: string): { date: string; time: string } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Easter Sunday of a year (Gregorian calendar), as "YYYY-MM-DD". */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export const ITALIAN_HOLIDAYS = ['capodanno', 'epifania', 'pasquetta', 'liberazione', 'lavoro', 'repubblica', 'ferragosto', 'santi', 'immacolata', 'natale', 'stefano'] as const;
export type ItalianHoliday = (typeof ITALIAN_HOLIDAYS)[number];

/** The Italian national holiday on a date, if any (Easter Sunday is a Sunday, closed already; Easter Monday counts). */
export function italianHoliday(date: string): ItalianHoliday | null {
  const md = date.slice(5);
  const fixed: Record<string, ItalianHoliday> = { '01-01': 'capodanno', '01-06': 'epifania', '04-25': 'liberazione', '05-01': 'lavoro', '06-02': 'repubblica', '08-15': 'ferragosto', '11-01': 'santi', '12-08': 'immacolata', '12-25': 'natale', '12-26': 'stefano' };
  if (fixed[md]) return fixed[md]!;
  const easter = easterSunday(Number(date.slice(0, 4)));
  const monday = new Date(`${easter}T12:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() + 1);
  return monday.toISOString().slice(0, 10) === date ? 'pasquetta' : null;
}

/** Whether a shop takes appointments on a date: open that weekday, and not a national holiday unless it opens then. */
export function openOn(date: string, hours: OpeningHours, closedOnHolidays = true): boolean {
  return (hours[weekdayOf(date)] ?? []).length > 0 && !(closedOnHolidays && italianHoliday(date));
}

export interface BusySpan {
  start: Date;
  end: Date;
}

/**
 * The start times still free on a day for a service: inside the opening hours, every `slot` minutes, where the whole
 * service fits before the range closes and fewer than `capacity` appointments overlap it. Past times are left out.
 */
export function freeSlots(opts: { date: string; hours: OpeningHours; slot: number; minutes: number; capacity: number; busy: BusySpan[]; timeZone: string; now?: Date; leadMinutes?: number; closedOnHolidays?: boolean }): string[] {
  if (!openOn(opts.date, opts.hours, opts.closedOnHolidays ?? true)) return [];
  const ranges = opts.hours[weekdayOf(opts.date)] ?? [];
  const earliest = (opts.now ?? new Date()).getTime() + (opts.leadMinutes ?? 0) * 60_000;
  const out: string[] = [];
  for (const [from, to] of ranges) {
    for (let t = toMin(from); t + opts.minutes <= toMin(to); t += opts.slot) {
      const start = zonedToUtc(opts.date, fromMin(t), opts.timeZone);
      const end = new Date(start.getTime() + opts.minutes * 60_000);
      if (start.getTime() < earliest) continue;
      const overlapping = opts.busy.filter((b) => b.start < end && b.end > start).length;
      if (overlapping < opts.capacity) out.push(fromMin(t));
    }
  }
  return out;
}

/** Whether opening hours are usable: "HH:MM", start before end, ranges in order and not overlapping. */
export function hoursProblems(h: OpeningHours): string[] {
  const problems: string[] = [];
  for (const d of WEEKDAYS) {
    let last = -1;
    for (const [a, b] of h[d] ?? []) {
      if (!/^\d{2}:\d{2}$/.test(a) || !/^\d{2}:\d{2}$/.test(b) || toMin(a) >= toMin(b) || toMin(a) < last || toMin(b) > 24 * 60) problems.push(d);
      last = toMin(b);
    }
  }
  return [...new Set(problems)];
}
