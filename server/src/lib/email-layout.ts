import { escapeHtml as e } from './mailer.js';

/**
 * The frame every Otofarma Holding email shares: a dark green band with the logo, a white card, a light footer.
 * Built from tables and inline styles, so it looks the same in Gmail, Outlook and phone mail apps. When images are
 * blocked, the logo's alternative text still reads "OTOFARMA HOLDING".
 */
export function brandedEmail(o: {
  lang: 'it' | 'en';
  subject: string;
  /** The grey line mail apps show next to the subject. */
  preheader: string;
  /** Already-escaped HTML for the body of the card. */
  body: string;
  /** Optional small print under the card (already escaped). */
  after?: string;
  appUrl: string;
}): string {
  const base = o.appUrl.replace(/\/$/, '');
  const band = o.lang === 'en' ? 'Business Development &amp; Acquisition' : 'Business Development &amp; Acquisizioni';
  const footer = o.lang === 'en' ? 'Otofarma Holding · Innovation, Healthcare and Shared Growth.' : 'Otofarma Holding · Innovazione, Salute e Crescita Condivisa.';
  return `<!doctype html>
<html lang="${o.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(o.subject)}</title></head>
<body style="margin:0;padding:0;background:#f2f5f3">
<div style="display:none;max-height:0;overflow:hidden">${e(o.preheader)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f2f5f3;padding:28px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#ffffff;border-radius:18px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<tr><td style="background:#0f3b24;padding:24px 32px 20px">
<img src="${e(base)}/brand/otofarma-logo-white.png" width="162" height="30" alt="OTOFARMA HOLDING" style="display:block;border:0;height:30px;width:162px;color:#ffffff;font-size:14px;line-height:30px;font-weight:800;letter-spacing:1px">
<span style="display:block;margin-top:10px;font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#a9d5b8">Holding · ${band}</span>
</td></tr>
<tr><td style="padding:32px 32px 12px">
${o.body}
</td></tr>
${o.after ? `<tr><td style="padding:6px 32px 26px">${o.after}</td></tr>` : ''}
<tr><td style="background:#f6f8f7;padding:14px 32px;font-size:11px;line-height:1.5;color:#8a948e">${footer}</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

/** A paragraph in the house style; the text is escaped and line breaks are kept. */
export const para = (text: string, style = '') =>
  `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#27302b;${style}">${e(text).replace(/\n/g, '<br>')}</p>`;

/** A green button that works in every mail app. */
export const button = (label: string, url: string) =>
  `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:6px 0 8px"><tr><td style="border-radius:12px;background:#1d7a45">
<a href="${e(url)}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:12px">${e(label)} &rarr;</a>
</td></tr></table>`;

/** A soft box of label / value rows (company, reference…). Rows without a value are left out. */
export const factBox = (rows: [string, string | null | undefined][]) => {
  const shown = rows.filter((r): r is [string, string] => !!r[1]);
  if (!shown.length) return '';
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:4px 0 18px;background:#f2f7f4;border-radius:12px">
${shown.map(([k, v]) => `<tr><td style="padding:10px 16px 0;font-size:12px;color:#5d6862">${e(k)}</td></tr><tr><td style="padding:2px 16px 10px;font-size:16px;font-weight:700;color:#0f3b24">${e(v)}</td></tr>`).join('\n')}
</table>`;
};
