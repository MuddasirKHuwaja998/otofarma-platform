import i18n from './i18n';
import { date, money } from './format';

/**
 * The server records activity entries and notifications with a message code and raw values
 * (stage codes, roles, ISO dates). This turns them into a sentence in the reader's language,
 * falling back to the English text the server stored.
 */
type Params = Record<string, string | number> | null | undefined;

const VALUE_NAMESPACE: Record<'log' | 'notif', Record<string, string>> = {
  log: { from: 'stage', to: 'stage', role: 'partyRole', status: 'diligence.status', fromStatus: 'diligence.status', kind: 'offerKind', prev: 'dealStatus', next: 'dealStatus' },
  notif: { status: 'offer.status', kind: 'offerKind', decision: 'duplicate', dealStatus: 'dealStatus', reservationStatus: 'res.status' },
};

export function message(scope: 'log' | 'notif', code: string | undefined, params: Params, fallback: string): string {
  // Plural messages exist only as key_one / key_other, so check with the count when there is one.
  const count = params && 'count' in params ? Number(params.count) : undefined;
  if (!code || !params || !i18n.exists(`${scope}.${code}`, count === undefined ? undefined : { count })) return fallback;
  const t = i18n.t.bind(i18n);
  const values: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    const ns = VALUE_NAMESPACE[scope][k];
    if (ns) values[k] = t(`${ns}.${v}`, { defaultValue: String(v) });
    else if (k === 'date') values[k] = /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? date(String(v)) : v;
    else if (k === 'fields') values[k] = String(v).split(',').map((f) => t(`field.${f}`, { defaultValue: f })).join(', ');
    else if (k === 'count') values[k] = Number(v);
    // Amounts travel in cents and are written in the reader's format.
    else if (k === 'cents') values.amount = money(Number(v));
    else values[k] = v;
  }
  return t(`${scope}.${code}`, values);
}
