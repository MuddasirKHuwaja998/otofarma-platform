/** Thin API client. Every state-changing call carries the CSRF header the server requires. */
import { toast } from 'sonner';
import i18n from './i18n';

// A request that takes long (usually the server waking up after a quiet period) gets a calm notice, so a slow
// screen is never mistaken for a broken one.
let pending = 0;
let slowTimer: ReturnType<typeof setTimeout> | null = null;
function started() {
  pending++;
  if (!slowTimer) slowTimer = setTimeout(() => toast.loading(i18n.t('common.slowServer'), { id: 'slow-server' }), 4500);
}
function finished() {
  pending = Math.max(0, pending - 1);
  if (pending === 0) {
    if (slowTimer) clearTimeout(slowTimer);
    slowTimer = null;
    toast.dismiss('slow-server');
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
    public details?: { unmet?: { code: string; message: string; count?: number }[] } & Record<string, unknown>,
  ) {
    super(message);
  }
}

type Json = Record<string, unknown> | unknown[];

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: Json;
  form?: FormData;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

let onAuthProblem: ((code: string) => void) | null = null;
export function setAuthProblemHandler(fn: (code: string) => void) {
  onAuthProblem = fn;
}

export async function api<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-requested-with': 'oto', accept: 'application/json' };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.idempotencyKey) headers['idempotency-key'] = opts.idempotencyKey;
  let res: Response;
  started();
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
      headers,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      credentials: 'same-origin',
      signal: opts.signal,
    });
  } catch (e) {
    finished();
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'network', 'Cannot reach the server. Check your connection and try again.');
  }
  let text = '';
  try {
    text = await res.text();
  } finally {
    finished();
  }
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; fields?: Record<string, string>; details?: ApiError['details'] } })?.error;
    const code = err?.code ?? 'error';
    if (['mfa_required', 'mfa_enrolment_required', 'unauthenticated'].includes(code) && onAuthProblem) onAuthProblem(code);
    throw new ApiError(res.status, code, err?.message ?? res.statusText, err?.fields, err?.details);
  }
  return data as T;
}

export const get = <T,>(path: string, signal?: AbortSignal) => api<T>(path, { signal });
export const post = <T,>(path: string, body: Json = {}, idempotencyKey?: string) => api<T>(path, { method: 'POST', body, idempotencyKey });
export const patch = <T,>(path: string, body: Json) => api<T>(path, { method: 'PATCH', body });
export const put = <T,>(path: string, body: Json) => api<T>(path, { method: 'PUT', body });
export const del = <T,>(path: string) => api<T>(path, { method: 'DELETE' });

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : '';
}
