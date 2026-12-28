/** What Oto's server answers for an Owner's command (server/src/modules/assistant/commands.ts). */
export type Tone = 'danger' | 'warning' | 'success' | 'accent' | 'neutral';
/** An Owner's command, done or answered by the server (server/src/modules/assistant/commands.ts). */
export interface CommandReply {
  intent: string;
  lang: 'it' | 'en';
  text: string;
  cards?: { label: string; value: string; tone?: Tone; to?: string }[];
  items?: { title: string; sub?: string; right?: string; tone?: Tone; to?: string; send?: string }[];
  notes?: { id: string; kind: string | null; params: Record<string, unknown> | null; title: string; link: string | null; createdAt: string; readAt: string | null }[];
  more?: { label: string; to: string };
  confirm?: { token: string; title: string; detail?: string; confirmLabel: string; cancelLabel: string };
  effects?: ({ type: 'navigate'; to: string } | { type: 'session' } | { type: 'appearance'; patch: Record<string, string> } | { type: 'back' } | { type: 'close' })[];
  suggest?: string[];
}

export const TONE_TEXT: Record<Tone, string> = { danger: 'text-danger', warning: 'text-warning', success: 'text-success', accent: 'text-accent-text', neutral: 'text-muted' };

/** "Sì" / "No" to a confirmation, typed or said. */
// (Not \b at the end: for \b in JavaScript "ì" is not a letter, so "sì" would never match.)
export const YES = /^(si|sì|yes|ok|okay|conferma|confermo|procedi|vai pure|fallo|certo|sure|do it|go ahead|yep|yeah|confirm)(?=$|[\s.,!?])/i;
export const NO = /^(no|annulla|lascia stare|lascia perdere|cancel|stop|non farlo|nope|niente)(?=$|[\s.,!?])/i;

/** Oto's reply to a question or command (the fields the voice caption uses). */
export interface OtoReply {
  kind: 'answer' | 'clarify' | 'suggest' | 'none' | 'out_of_scope' | 'smalltalk' | 'more' | 'related' | 'command';
  text: string;
  actions?: { label: string; to: string }[];
  suggest?: string[];
  command?: CommandReply;
}
