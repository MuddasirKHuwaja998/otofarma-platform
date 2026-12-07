import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Titles that come before a name ("Dott.ssa Valeria Conte" → "Valeria"). */
const TITLE = /^(dott\.?(ssa)?|dr\.?|prof\.?(ssa)?|sig\.?(ra)?|ing\.?|avv\.?|arch\.?|rag\.?)$/i;

/** The first name to greet someone with, skipping a title. */
export function firstName(name: string | null | undefined): string {
  const parts = (name ?? '').split(/\s+/).filter(Boolean);
  return parts.find((p) => !TITLE.test(p)) ?? parts[0] ?? '';
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

/** Stable pleasant colour per person, for avatars. */
export function hueFor(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
  return h;
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function euroInputToCents(v: string): number | null {
  const clean = v.replace(/[^\d,.-]/g, '');
  if (!clean) return null;
  // Accept Italian (1.234,56) and English (1,234.56) formats.
  const normalised = clean.includes(',') && clean.lastIndexOf(',') > clean.lastIndexOf('.') ? clean.replace(/\./g, '').replace(',', '.') : clean.replace(/,/g, '');
  const n = Number(normalised);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export function centsToInput(c: number | null | undefined): string {
  if (c == null) return '';
  return (c / 100).toFixed(2).replace(/\.00$/, '');
}
