import type { AppConfig } from '../config.js';

/**
 * Outgoing email.
 *
 * Mail goes through Brevo's web API over HTTPS rather than SMTP: free hosting (Render) blocks the SMTP ports,
 * while ordinary HTTPS is always allowed. Without BREVO_API_KEY and MAIL_FROM nothing is sent, and every feature
 * that would email a link shows the link instead, to copy or share by hand.
 */

export interface MailAddress {
  email: string;
  name?: string;
}

export interface MailMessage {
  to: MailAddress;
  subject: string;
  html: string;
  text: string;
  replyTo?: MailAddress;
  /** Sender name for this message only (the address stays MAIL_FROM). */
  fromName?: string;
  /** Shown in Brevo's logs, to tell kinds of email apart. */
  tag?: string;
}

export type MailResult = { status: 'sent'; messageId: string | null } | { status: 'not_configured' } | { status: 'failed'; error: string };

export interface Mailer {
  /** True when an API key and a sender address are set. */
  readonly configured: boolean;
  readonly from: MailAddress | null;
  send(message: MailMessage): Promise<MailResult>;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

/** Brevo explains a refusal in JSON ({ code, message }); keep it short and readable for head office. */
function describeFailure(status: number, body: string): string {
  let message = '';
  try {
    const parsed = JSON.parse(body) as { message?: string; code?: string };
    message = parsed.message || parsed.code || '';
  } catch {
    message = body.slice(0, 200);
  }
  // Brevo's IP blocking refuses a valid key from a server address it has not seen before.
  if (/\bIP\b|unrecogni[sz]ed/i.test(message)) return `Brevo blocked this server's address: in Brevo, Settings → Security → Authorized IPs, deactivate blocking for API keys (${message})`;
  if (status === 401) return 'The email service rejected the API key (check BREVO_API_KEY on Render)';
  if (/sender/i.test(message)) return `The sender address is not confirmed in Brevo yet (${message})`;
  return message ? `Email service error ${status}: ${message}` : `Email service error ${status}`;
}

export function createMailer(config: Pick<AppConfig, 'BREVO_API_KEY' | 'MAIL_FROM' | 'MAIL_FROM_NAME'>, fetchImpl: FetchLike = fetch as unknown as FetchLike): Mailer {
  const apiKey = config.BREVO_API_KEY;
  const from = config.MAIL_FROM ? { email: config.MAIL_FROM, name: config.MAIL_FROM_NAME } : null;
  const configured = Boolean(apiKey && from);
  return {
    configured,
    from,
    async send(m) {
      if (!configured || !apiKey || !from) return { status: 'not_configured' };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15_000);
      try {
        const res = await fetchImpl(BREVO_URL, {
          method: 'POST',
          headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            sender: m.fromName ? { email: from.email, name: m.fromName } : from,
            to: [m.to.name ? { email: m.to.email, name: m.to.name } : { email: m.to.email }],
            ...(m.replyTo ? { replyTo: m.replyTo } : {}),
            subject: m.subject,
            htmlContent: m.html,
            textContent: m.text,
            ...(m.tag ? { tags: [m.tag] } : {}),
          }),
          signal: controller.signal,
        });
        const body = await res.text();
        if (!res.ok) return { status: 'failed', error: describeFailure(res.status, body) };
        let messageId: string | null = null;
        try {
          messageId = (JSON.parse(body) as { messageId?: string }).messageId ?? null;
        } catch {
          // A success without a readable body is still a success.
        }
        return { status: 'sent', messageId };
      } catch (e) {
        const aborted = (e as { name?: string }).name === 'AbortError';
        return { status: 'failed', error: aborted ? 'The email service did not answer in time' : `Could not reach the email service (${(e as Error).message})` };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** A mailer that keeps messages in memory: for tests, and for trying flows without sending anything. */
export function createMemoryMailer(opts: { configured?: boolean; fail?: string } = {}): Mailer & { outbox: MailMessage[] } {
  const outbox: MailMessage[] = [];
  const configured = opts.configured ?? true;
  return {
    configured,
    from: configured ? { email: 'test@otofarma.test', name: 'Otofarma' } : null,
    outbox,
    async send(m) {
      if (!configured) return { status: 'not_configured' };
      if (opts.fail) return { status: 'failed', error: opts.fail };
      outbox.push(m);
      return { status: 'sent', messageId: `test-${outbox.length}` };
    },
  };
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!);
