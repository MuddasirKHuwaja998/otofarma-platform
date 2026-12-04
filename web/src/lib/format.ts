import { formatDistanceToNowStrict, format, isToday, isTomorrow, isYesterday, parseISO } from 'date-fns';
import { enGB, it } from 'date-fns/locale';
import i18n from './i18n';

const TZ = 'Europe/Rome';

function locale() {
  return i18n.language === 'it' ? it : enGB;
}

export function intlLocale() {
  return i18n.language === 'it' ? 'it-IT' : 'en-GB';
}

export function money(cents: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (cents === null || cents === undefined) return '—';
  const base: Intl.NumberFormatOptions = {
    style: 'currency',
    currency: 'EUR',
    notation: opts.compact ? 'compact' : 'standard',
    maximumFractionDigits: opts.compact ? 1 : cents % 100 === 0 ? 0 : 2,
  };
  try {
    // Italian leaves 4-digit amounts ungrouped by default ("3900 €"); price lists write "3.900 €".
    return new Intl.NumberFormat(intlLocale(), { ...base, useGrouping: 'always' } as Intl.NumberFormatOptions).format(cents / 100);
  } catch {
    return new Intl.NumberFormat(intlLocale(), base).format(cents / 100);
  }
}

const toDate = (v: string | Date) => (typeof v === 'string' ? (v.length === 10 ? parseISO(v) : new Date(v)) : v);

/** Calendar date shown in the business time zone (pilot: Europe/Rome). */
export function date(v: string | Date | null | undefined, style: 'short' | 'long' = 'short'): string {
  if (!v) return '—';
  const d = toDate(v);
  if (typeof v === 'string' && v.length === 10) return format(d, style === 'long' ? 'd MMMM yyyy' : 'd MMM yyyy', { locale: locale() });
  return new Intl.DateTimeFormat(intlLocale(), { timeZone: TZ, day: 'numeric', month: style === 'long' ? 'long' : 'short', year: 'numeric' }).format(d);
}

export function dateTime(v: string | Date | null | undefined): string {
  if (!v) return '—';
  return new Intl.DateTimeFormat(intlLocale(), { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(toDate(v));
}

export function relative(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const d = toDate(v);
  return formatDistanceToNowStrict(d, { addSuffix: true, locale: locale() });
}

/** "Today 14:00", "Tomorrow", "3 Dec" — compact due labels for next actions. */
export function due(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const d = toDate(v);
  const t = i18n.t.bind(i18n);
  if (isToday(d)) return t('common.today');
  if (isTomorrow(d)) return t('common.tomorrow');
  if (isYesterday(d)) return t('common.yesterday');
  return format(d, 'd MMM', { locale: locale() });
}

export function isPast(v: string | Date | null | undefined): boolean {
  if (!v) return false;
  return toDate(v).getTime() < Date.now();
}

export function toDateInput(v: string | Date | null | undefined): string {
  if (!v) return '';
  if (typeof v === 'string' && v.length === 10) return v;
  const d = toDate(v);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function toDateTimeInput(v: string | Date | null | undefined): string {
  if (!v) return '';
  const d = toDate(v);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`;
}

/** Converts a datetime-local value (interpreted in Europe/Rome) to an ISO string. */
export function fromDateTimeInput(v: string): string | null {
  if (!v) return null;
  const [d, time] = v.split('T');
  const guess = new Date(`${d}T${time}:00Z`);
  const shown = new Date(toDateTimeInput(guess) + ':00Z');
  const offset = shown.getTime() - guess.getTime();
  return new Date(guess.getTime() - offset).toISOString();
}

export function percentBp(bp: number | null | undefined): string {
  if (bp == null) return '—';
  return `${(bp / 100).toLocaleString(intlLocale())}%`;
}
