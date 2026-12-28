import type { Engine, Hit } from './engine.js';
import { decide, linesFor, say, sayOne, THRESHOLDS } from './fallback.js';
import type { Audience, KbEntry } from './knowledge.js';
import type { CommandReply, Lang } from './commands.js';
import { fold } from './nlp.js';
import { fillSmallTalk, greetingNow, matchSmallTalk, stripGreeting } from './smalltalk.js';

/**
 * One turn of the conversation: small talk, choices from the previous turn ("il secondo", "sì"), follow-ups
 * ("spiegami meglio", "e poi?", "e quanto dura?"), then the knowledge base with the confidence rules of fallback.ts.
 * Pure: no database, so every rule is tested directly.
 */

export interface Person {
  firstName: string;
  fullName: string;
  audience: Audience;
  isOwner: boolean;
  inShopView: boolean;
  shopName: string | null;
  roleLabels: string[];
  /** Can open the shop pages (shop staff, or the Owner while in shop view). */
  canCentre: boolean;
  canHq: boolean;
  /** The language to answer in (what the person wrote or said; Italian when not given). */
  lang?: Lang;
}

/** Italian or English, for this person. */
const en = (p: Person) => p.lang === 'en';
const T = (p: Person, it: string, eng: string) => (en(p) ? eng : it);

export interface TurnContext {
  /** The entry answered last time. */
  last?: string | null;
  /** The entries offered as choices last time. */
  options?: string[];
}

export interface Choice {
  id: string;
  title: string;
}

export type ReplyKind = 'answer' | 'clarify' | 'suggest' | 'none' | 'out_of_scope' | 'smalltalk' | 'more' | 'related' | 'command';

export interface Reply {
  kind: ReplyKind;
  text: string;
  entryId?: string;
  confidence?: number;
  options?: Choice[];
  actions?: { label: string; to: string }[];
  related?: Choice[];
  /** Whether 👍/👎 is offered (answers only). */
  feedback: boolean;
  /** Words read as something else ("audiotes" → "audiotest"). */
  corrected?: [string, string][];
  /** There is a longer explanation ("Spiegami meglio" is offered). */
  more?: boolean;
  /** Things to say next, offered as chips (the Owner's commands). */
  suggest?: string[];
  /** An Owner's command, done or answered (commands.ts). */
  command?: CommandReply;
  /** The language the reply is written in (the voice speaks it in that language). */
  lang?: Lang;
}

export const ROLE_LABELS: Record<string, string> = {
  owner: 'Titolare',
  hq_admin: 'Amministratore',
  deal_manager: 'Responsabile trattative',
  hq_approver: 'Approvatore sede',
  hq_reviewer: 'Revisore sede',
  network_ops: 'Operazioni rete',
  warehouse: 'Magazzino',
  centre_manager: 'Responsabile del negozio',
  centre_staff: 'Personale del negozio',
  hq_clinical: 'Responsabile clinico',
  hq_contracts: 'Ufficio contratti',
  hq_finance: 'Amministrazione',
};

export const ROLE_LABELS_EN: Record<string, string> = {
  owner: 'Owner',
  hq_admin: 'Administrator',
  deal_manager: 'Deal manager',
  hq_approver: 'Head-office approver',
  hq_reviewer: 'Head-office reviewer',
  network_ops: 'Network operations',
  warehouse: 'Warehouse',
  centre_manager: 'Shop manager',
  centre_staff: 'Shop staff',
  hq_clinical: 'Clinical lead',
  hq_contracts: 'Contracts office',
  hq_finance: 'Finance office',
};

const AREA_RULES: [RegExp, string, string, string][] = [
  [/^\/centre\/patients/, 'patients', 'Pazienti', 'Patients'],
  [/^\/centre\/audiotest/, 'audiotest', 'AUDIOTEST', 'AUDIOTEST'],
  [/^\/centre\/vista/, 'vista', 'VISTATEST', 'VISTATEST'],
  [/^\/centre\/tele/, 'tele', 'Teleaudiologia', 'Teleaudiology'],
  [/^\/centre\/reservations/, 'odiens', 'Contratti ODIENS', 'ODIENS contracts'],
  [/^\/centre\/deliveries/, 'deliveries', 'Consegne', 'Deliveries'],
  [/^\/centre\/sales/, 'sales', 'Vendite', 'Sales'],
  [/^\/centre\/commissions/, 'commissions', 'Provvigioni', 'Commissions'],
  [/^\/centre\/(requests|stock|listino)/, 'materials', 'Materiali', 'Materials'],
  [/^\/centre\/agenda/, 'agenda', 'Agenda', 'Agenda'],
  [/^\/centre\/screening112/, 'screening112', 'Screening 112', 'Screening 112'],
  [/^\/centre\/incassi/, 'charges', 'Prezzi e incassi', 'Prices and takings'],
  [/^\/centre\/?$/, 'home', 'Dashboard', 'Dashboard'],
  [/^\/hq/, 'hq', 'Sede', 'Head office'],
  [/^\/account/, 'account', 'Account', 'Account'],
];

export function areaOf(page?: string | null, lang: Lang = 'it'): { id: string; label: string } | null {
  if (!page) return null;
  const r = AREA_RULES.find(([re]) => re.test(page));
  return r ? { id: r[1], label: lang === 'en' ? r[3] : r[2] } : null;
}

const STARTERS: Record<string, string[]> = {
  home: ['patients.register', 'audiotest.start', 'vista.start', 'odiens.new'],
  patients: ['patients.register', 'patients.cf', 'patients.sign_paper', 'patients.not_ready'],
  audiotest: ['audiotest.start', 'audiotest.headphones', 'audiotest.result', 'audiotest.duration'],
  vista: ['vista.start', 'vista.calibration', 'vista.answer', 'vista.result'],
  tele: ['tele.request', 'tele.status', 'tele.overview'],
  odiens: ['odiens.new', 'odiens.sign', 'odiens.documents', 'odiens.send'],
  deliveries: ['deliveries.handover', 'deliveries.overview', 'odiens.after_send'],
  sales: ['sales.overview', 'commissions.shop', 'deliveries.overview'],
  commissions: ['commissions.shop', 'sales.overview'],
  materials: ['materials.request', 'materials.stock', 'materials.pricelist'],
  account: ['general.password_change', 'general.language', 'general.mfa'],
  agenda: ['agenda.new', 'agenda.link', 'agenda.hours', 'agenda.arrived'],
  charges: ['telemed.pay', 'telemed.prices', 'telemed.consult_addon'],
  screening112: ['s112.start', 's112.areas', 's112.price', 's112.report'],
  ownerHq: ['hq.shop_view', 'hq.buying', 'hq.home', 'hq.users_invite'],
  hq: ['hq.home', 'hq.contracts_review', 'hq.users_password', 'hq.commissions'],
};

/** Head-office pages: what people ask most on each one. */
const HQ_PAGE_STARTERS: [RegExp, string[]][] = [
  [/^\/hq\/(buying|deals|offers)/, ['hq.buying', 'hq.deals', 'hq.offers', 'hq.invites']],
  [/^\/hq\/approvals/, ['hq.approvals', 'hq.offers', 'hq.settings']],
  [/^\/hq\/locations/, ['hq.locations', 'hq.shop_view', 'hq.users_invite']],
  [/^\/hq\/(requests|catalogues)/, ['hq.requests', 'hq.catalogue', 'hq.locations']],
  [/^\/hq\/(tele|screenings|vision|screening112|clinical)/, ['hq.screenings', 's112.hq', 'hq.clinical', 'hq.tele_desk']],
  [/^\/hq\/(reservations|sales|deliveries)/, ['hq.contracts_review', 'hq.deliveries', 'hq.sales']],
  [/^\/hq\/(commissions|telemedicina)/, ['hq.commissions', 'hq.telemed_takings', 'hq.sales']],
  [/^\/hq\/shop-view/, ['hq.shop_view', 'hq.change_shop']],
  [/^\/hq\/users/, ['hq.users_invite', 'hq.users_password', 'hq.make_owner', 'hq.users_remove']],
  [/^\/hq\/settings/, ['hq.settings', 'hq.approvals', 'hq.invites']],
  [/^\/hq\/(audit|assistant)/, ['hq.audit', 'hq.assistant_questions', 'hq.roles']],
];

export function starters(engine: Engine, person: Person, page?: string | null): Choice[] {
  const area = areaOf(page)?.id;
  let ids: string[];
  const hqPage = page ? HQ_PAGE_STARTERS.find(([re]) => re.test(page))?.[1] : undefined;
  if (hqPage) ids = hqPage;
  else if (area === 'hq' || (!area && !person.canCentre)) ids = person.isOwner ? STARTERS.ownerHq! : STARTERS.hq!;
  else ids = STARTERS[area ?? 'home'] ?? STARTERS.home!;
  return ids.map((id) => engine.byId.get(id)).filter((e): e is KbEntry => !!e && suits(e, person)).map(choiceOf(person));
}

/** An entry offered as a choice, with its title in the person's language. */
const titleOf = (e: KbEntry, p: Person) => (en(p) && e.en?.title) || e.title;
const choiceOf =
  (p: Person) =>
  (e: KbEntry): Choice => ({ id: e.id, title: titleOf(e, p) });

/** Whether an entry is for this person (the Owner is shown everything). */
const suits = (e: KbEntry, p: Person) => p.isOwner || !e.aud.length || e.aud.includes(p.audience);

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

/** The Owner's first message: what Oto can do for him, by voice or typing, in his language. */
function ownerHello(person: Person, now: Date, lang: Lang): Reply {
  const name = person.firstName;
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hour12: false }).format(now));
  if (lang === 'en') {
    const g = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    return {
      kind: 'smalltalk',
      text: [`${g}${name ? `, ${name}` : ''}! 👋 I'm **Oto**.`, 'Tell me what you need, by voice 🎤 or typing, in English or Italian: I open pages, go into shops, find deals and give you the numbers of the moment.', person.inShopView && person.shopName ? `You're in **${person.shopName}** right now.` : ''].filter(Boolean).join('\n'),
      suggest: ['How did today go?', 'What do I need to approve?', 'Go into a shop', 'What can you do?'],
      feedback: false,
    };
  }
  return {
    kind: 'smalltalk',
    text: [`${greetingNow(now)}${name ? `, ${name}` : ''}! 👋 Sono **Oto**.`, 'Dimmi cosa ti serve, a voce 🎤 o per scritto, in italiano o in inglese: apro le pagine, entro nei negozi, trovo le trattative e ti do i numeri del momento.', person.inShopView && person.shopName ? `Adesso sei in **${person.shopName}**.` : ''].filter(Boolean).join('\n'),
    suggest: ['Com’è andata oggi?', 'Cosa devo approvare?', 'Entra in un negozio', 'Cosa puoi fare?'],
    feedback: false,
  };
}

/** The first message when the chat opens: by name, by role, and with what people ask most on this page. */
export function hello(engine: Engine, person: Person, page?: string | null, now = new Date(), lang?: Lang): Reply {
  if (person.isOwner && lang) return ownerHello(person, now, lang);
  const p = lang ? { ...person, lang } : person;
  const area = areaOf(page, p.lang);
  const name = person.firstName;
  const lines = [T(p, `${greetingNow(now)}${name ? `, ${name}` : ''}! 👋 Sono **Oto**, l’assistente della piattaforma.`, `${greetingNow(now, 'en')}${name ? `, ${name}` : ''}! 👋 I'm **Oto**, the platform's assistant.`)];
  if (person.isOwner) lines.push(T(p, 'Come **Titolare** puoi chiedermi di tutta la sede e anche di come lavora un negozio.', 'As the **Owner** you can ask me about all of head office, and about how a shop works too.'));
  else if (person.shopName && person.canCentre) lines.push(T(p, `Ti aiuto con il lavoro del negozio **${person.shopName}**: pazienti, test, contratti ODIENS e consegne.`, `I help you with the work of **${person.shopName}**: patients, tests, ODIENS contracts and deliveries.`));
  else lines.push(T(p, 'Ti spiego ogni sezione e ti porto alla pagina giusta.', 'I explain every section and take you to the right page.'));
  lines.push(T(p, 'Scrivi una domanda o premi il microfono 🎤 e parlami.', 'Type a question, or press the microphone 🎤 and talk to me.'));
  if (area && area.id !== 'hq') lines.push(T(p, `Sei in **${area.label}**: ecco cosa chiedono più spesso qui.`, `You're in **${area.label}**: here's what people ask most here.`));
  return { kind: 'smalltalk', text: lines.join('\n'), options: starters(engine, p, page), feedback: false };
}

/** The button under an answer, if this person can open that page (the Owner gets there through shop view). */
function actionFor(e: KbEntry, p: Person): { label: string; to: string } | null {
  if (!e.go) return null;
  const go = { label: (en(p) && e.en?.go) || e.go.label, to: e.go.to };
  if (go.to.startsWith('/centre')) {
    if (p.canCentre) return go;
    if (p.isOwner) return { label: go.label, to: `/hq/shop-view?next=${encodeURIComponent(go.to)}` };
    return null;
  }
  if (go.to.startsWith('/hq')) return p.canHq ? go : null;
  return go;
}

function dynamic(e: KbEntry, p: Person): string {
  if (en(p)) {
    if (e.dyn === 'whoami') {
      const roles = p.roleLabels.length ? p.roleLabels.join(', ') : 'no role';
      const parts = [`You're **${p.fullName}**, with the role of **${roles}**.`];
      if (p.isOwner) parts.push('As the Owner you see all of head office and can go into any shop with **Shop view**.');
      if (p.shopName && p.canCentre) parts.push(p.inShopView ? `Right now you're in **Shop view** on **${p.shopName}**.` : `You work in the shop **${p.shopName}**.`);
      return parts.join(' ');
    }
    if (e.dyn === 'whichshop') {
      if (p.inShopView && p.shopName) return `You're in **Shop view** on **${p.shopName}**. To leave, press **Back to head office** in the green banner; to switch, **Change shop**.`;
      if (p.shopName && p.canCentre) return `You're in the shop **${p.shopName}**.`;
      if (p.isOwner) return "Right now you're at **head office**, not in a shop. To go into one: **Shop view → Enter a shop**.";
      return "You work at **head office**: you're not linked to a shop.";
    }
    return e.en?.a ?? e.a;
  }
  if (e.dyn === 'whoami') {
    const roles = p.roleLabels.length ? p.roleLabels.join(', ') : 'nessun ruolo';
    const parts = [`Sei **${p.fullName}**, con il ruolo di **${roles}**.`];
    if (p.isOwner) parts.push('Come Titolare vedi tutta la sede e puoi entrare in qualsiasi negozio con **Vista negozio**.');
    if (p.shopName && p.canCentre) parts.push(p.inShopView ? `Adesso sei in **Vista negozio** su **${p.shopName}**.` : `Lavori nel negozio **${p.shopName}**.`);
    return parts.join(' ');
  }
  if (e.dyn === 'whichshop') {
    if (p.inShopView && p.shopName) return `Sei in **Vista negozio** su **${p.shopName}**. Per uscire premi **Torna alla sede** nel banner verde, per passare a un altro **Cambia negozio**.`;
    if (p.shopName && p.canCentre) return `Sei nel negozio **${p.shopName}**.`;
    if (p.isOwner) return 'In questo momento sei in **sede**, non in un negozio. Per entrare in uno: **Vista negozio → Entra in un negozio**.';
    return 'Lavori in **sede**: non sei collegato a un negozio.';
  }
  return e.a;
}

/** The answer to an entry, written for this person. */
export function answer(engine: Engine, e: KbEntry, p: Person, opts: { confidence?: number; lead?: boolean; corrected?: [string, string][]; prefix?: string } = {}): Reply {
  let text = e.dyn ? dynamic(e, p) : (en(p) && e.en?.a) || e.a;
  text = text.replace(/\{name\}/g, p.firstName || '').replace(/\{shop\}/g, p.shopName ?? T(p, 'il tuo negozio', 'your shop'));
  const notes: string[] = [];
  const shopOnly = e.aud.length > 0 && !e.aud.includes('hq') && e.aud.includes('shop');
  if (p.isOwner && !p.inShopView && shopOnly && e.go?.to.startsWith('/centre'))
    notes.push(T(p, 'Come Titolare, prima entri in un negozio da **Vista negozio → Entra in un negozio**: il pulsante qui sotto ti ci porta.', 'As the Owner, first go into a shop from **Shop view → Enter a shop**: the button below takes you there.'));
  if (!p.isOwner && e.aud.length && !e.aud.includes(p.audience)) notes.push(p.audience === 'shop' ? T(p, 'Questa parte la gestisce la **sede**.', 'This part is handled by **head office**.') : T(p, 'Questa parte la usano i **negozi**.', 'This part is used by the **shops**.'));
  let lead = '';
  if (opts.prefix) lead = opts.prefix;
  else if (opts.lead && p.firstName && Math.random() < 0.3) lead = sayOne(linesFor(p.lang).answerLead, p.firstName);
  const action = actionFor(e, p);
  const related = e.rel.map((id) => engine.byId.get(id)).filter((r): r is KbEntry => !!r && suits(r, p)).slice(0, 3).map(choiceOf(p));
  return {
    kind: 'answer',
    text: [lead, text, ...notes].filter(Boolean).join('\n'),
    entryId: e.id,
    confidence: opts.confidence,
    actions: action ? [action] : [],
    related,
    feedback: true,
    corrected: opts.corrected?.length ? opts.corrected : undefined,
    more: e.more ? true : undefined,
  };
}

const MORE = /^(spiegami meglio|spiega meglio|spiegamelo meglio|non ho capito|non capisco|non e chiaro|piu dettagli|dammi piu dettagli|in dettaglio|approfondisci|dimmi di piu|cioe|in che senso|puoi spiegare|puoi ripetere|ripeti|explain|explain more|explain better|explain it|tell me more|more details|more detail|in detail|what do you mean|can you explain|i don t understand|i didn t understand|more info|go on)( per favore| please)?$/;
const NEXT = /^(e poi|e dopo|poi|dopo|altro|e altro|cos altro|che altro|e ora|e adesso|e quindi|next|cosa faccio dopo|e dopo cosa faccio|cosa devo fare dopo|poi cosa faccio|and then|then what|what next|what s next|what now|next step|and after that|what do i do next|what else)$/;
const YES = /^(si|esatto|giusto|proprio quello|proprio questo|quello|quella|questo|questa|yes|certo|esattamente|esatto quello|si quello|si quella|ok quello|yeah|yep|that one|exactly|correct|right|sure|yes that one|that s it|that s right)$/;
const NO = /^(no|nessuno|nessuna|niente|nessuna delle due|nessuno di questi|no grazie|non e questo|non e quello|sbagliato|nope|altro ancora|neither|none|none of them|neither of them|no thanks|not that|not that one|wrong)$/;
const ORDINAL: [RegExp, number][] = [
  [/^(1|uno|il primo|la prima|primo|prima|the first|first|one|the first one|first one)$/, 0],
  [/^(2|due|il secondo|la seconda|secondo|seconda|the second|second|two|the second one|second one)$/, 1],
  [/^(3|tre|il terzo|la terza|terzo|terza|the third|third|three|the third one|third one)$/, 2],
];
/** Short follow-up questions that lean on the previous answer ("e quanto dura?", "e per il sinistro?"). */
const FOLLOW_UP_HINT = /^(e |ma |invece |anche |poi |e se |e per |e come |e dove |e quanto |e quando |e chi |e il |e la |e i |e le |come mai |perche )/;

export function respond(engine: Engine, person: Person, message: string, ctx: TurnContext = {}, page?: string | null): Reply {
  const name = person.firstName;
  const area = areaOf(page)?.id ?? null;
  const f = fold(message);
  const L = linesFor(person.lang);
  const choice = choiceOf(person);
  const options = (ctx.options ?? []).map((id) => engine.byId.get(id)).filter((e): e is KbEntry => !!e);
  const last = ctx.last ? engine.byId.get(ctx.last) ?? null : null;

  if (!f) return { kind: 'smalltalk', text: L.empty, feedback: false, options: starters(engine, person, page) };

  // A choice from the previous turn: "2", "il secondo", "sì".
  if (options.length) {
    const ord = ORDINAL.find(([re]) => re.test(f));
    if (ord && options[ord[1]]) return answer(engine, options[ord[1]]!, person, { confidence: 1 });
    if (YES.test(f)) return answer(engine, options[0]!, person, { confidence: 1 });
    if (NO.test(f)) return { kind: 'smalltalk', text: L.rejected, feedback: false };
    // The person typed the title of one of the choices.
    const byTitle = options.find((o) => fold(o.title) === f || (!!o.en && fold(o.en.title) === f));
    if (byTitle) return answer(engine, byTitle, person, { confidence: 1 });
  }

  // Follow-ups on the previous answer.
  if (last && MORE.test(f)) {
    const moreText = (en(person) && last.en?.more) || last.more;
    if (moreText) return { kind: 'more', text: say(moreText, name), entryId: last.id, feedback: true, actions: answer(engine, last, person).actions };
    const rel = last.rel.map((id) => engine.byId.get(id)).filter((r): r is KbEntry => !!r && suits(r, person)).map(choice);
    const first = stripFormatting((en(person) && last.en?.a) || last.a).split('\n')[0];
    return {
      kind: 'more',
      text: T(person, `Certo. In pratica: ${first}${rel.length ? '\nSe vuoi, ti spiego nel dettaglio una di queste parti:' : ''}`, `Sure. In short: ${first}${rel.length ? '\nIf you like, I can explain one of these parts in detail:' : ''}`),
      entryId: last.id,
      options: rel,
      feedback: true,
    };
  }
  if (last && NEXT.test(f)) {
    const rel = last.rel.map((id) => engine.byId.get(id)).filter((r): r is KbEntry => !!r && suits(r, person)).map(choice);
    return rel.length ? { kind: 'related', text: L.next, options: rel, feedback: false } : { kind: 'smalltalk', text: L.nothingMore, feedback: false };
  }
  if (!options.length && YES.test(f)) return { kind: 'smalltalk', text: say(T(person, 'Perfetto, {name}! Dimmi pure cosa ti serve.', 'Great, {name}! Tell me what you need.'), name), feedback: false };
  if (!options.length && NO.test(f)) return { kind: 'smalltalk', text: T(person, 'Va bene! Se ti serve altro, sono qui.', "All right! If you need anything else, I'm here."), feedback: false };

  // A greeting in front of a question: greet back, then answer the question.
  const g = stripGreeting(message);
  const greet = g.greeted ? `${g.word ?? greetingNow(new Date(), person.lang)}${name ? `, ${name}` : ''}! 😊` : '';
  const text = g.greeted ? g.rest : message;

  // Small talk (only when there is no real question in it).
  // Small talk counts only if what is left is not a real question the knowledge base can answer.
  const isQuestion = (rest: string) => {
    const ra = engine.analyse(rest);
    const top = engine.search(ra, { audience: person.audience, limit: 1 })[0]?.score ?? 0;
    // One stray word ("domani") does not make a question; two meaningful words, or one very clear one, do.
    return ra.tokens.length > 0 && (ra.tokens.length >= 2 ? top >= 0.5 : ra.tokens[0]!.startsWith('_') && top >= 0.8);
  };
  // A clear question about the platform is never taken for small talk ("voglio la piattaforma in inglese").
  const whole = engine.analyse(text);
  const clearQuestion = whole.tokens.length >= 2 && (engine.search(whole, { audience: person.audience, limit: 1 })[0]?.score ?? 0) >= THRESHOLDS.sure;
  const st = clearQuestion ? null : matchSmallTalk(text, isQuestion);
  if (st) {
    if (!isQuestion(st.rest)) {
      const line = fillSmallTalk(pick((en(person) && st.rule.replies_en) || st.rule.replies), name, new Date(), person.lang);
      const reply: Reply = { kind: st.rule.id === 'offtopic' ? 'out_of_scope' : 'smalltalk', text: line, feedback: false };
      if (st.rule.id === 'offtopic' || st.rule.id === 'insult' || st.rule.id === 'capabilities') reply.options = starters(engine, person, page);
      return reply;
    }
  }
  if (g.greeted && !fold(text).split(' ').filter(Boolean).length) {
    return { kind: 'smalltalk', text: fillSmallTalk(`${g.word ?? '{greeting}'}, {name}! 👋 ${T(person, 'Come posso aiutarti con la piattaforma?', 'How can I help you with the platform?')}`, name, new Date(), person.lang), feedback: false, options: starters(engine, person, page) };
  }

  const a = engine.analyse(text);
  // Only numbers left ("quanto fa 2 più 2"): nothing about the platform to answer.
  if (a.tokens.length && a.tokens.every((tk) => /^\d+$/.test(tk))) {
    return { kind: 'out_of_scope', text: [greet, sayOne(L.outOfScope, name)].filter(Boolean).join(' '), options: starters(engine, person, page), feedback: false, confidence: 0 };
  }
  let hits = engine.search(a, { audience: person.audience, area });
  let decision = decide(hits);

  // A short follow-up ("e quanto dura?") read together with the topic of the previous answer.
  // A short follow-up ("e quanto costa?") is read together with the topic of the previous answer. The reading in
  // context wins when the question alone is unsure, or when it alone would jump to a different topic.
  if (last && (a.tokens.length <= 3 || FOLLOW_UP_HINT.test(fold(text)))) {
    const a2 = engine.analyse(`${text} ${last.title}`);
    // The previous answer itself is not a candidate: a follow-up asks for something new about the same topic.
    const hits2 = engine.search(a2, { audience: person.audience, area: last.area }).filter((h) => h.entry.id !== last.id);
    const d2 = decide(hits2);
    const sameTopic = d2.kind === 'answer' && d2.hit.entry.id !== last.id && d2.hit.entry.area === last.area;
    if (d2.kind === 'answer' && d2.hit.entry.id !== last.id && (decision.kind !== 'answer' || (sameTopic && decision.hit.entry.area !== last.area))) {
      hits = hits2;
      decision = d2;
    }
  }

  // One word that several answers fit well ("firma": the patient's or the contract's?) is a choice, not a guess; one
  // word naming a section ("agenda", "pazienti") gets that section's overview.
  if (a.tokens.length === 1 && !last) {
    const strong = hits.filter((h) => h.score >= 0.8);
    const overview = strong.find((h) => h.entry.id.endsWith('.overview'));
    if (overview) decision = { kind: 'answer', hit: overview };
    else if (decision.kind === 'answer' && strong.length >= 3) decision = { kind: 'suggest', options: strong.slice(0, 3) };
  }
  // Between two close answers, one meant for this person and one for others (a shop asking about takings: the shop's
  // page or head office's), the person's own one is the answer.
  if (decision.kind === 'clarify' && !person.isOwner) {
    const mine = decision.options.filter((h) => suits(h.entry, person));
    if (mine.length === 1 && mine[0]!.score >= THRESHOLDS.low) decision = { kind: 'answer', hit: mine[0]! };
  }
  // Suggestions meant for this person come first.
  if (decision.kind === 'suggest' && !person.isOwner) decision.options.sort((x, y) => Number(suits(y.entry, person)) - Number(suits(x.entry, person)));

  const corrected = a.corrected;
  switch (decision.kind) {
    case 'answer':
      return answer(engine, decision.hit.entry, person, { confidence: round(decision.hit.score), lead: !greet, corrected, prefix: greet || undefined });
    case 'clarify':
      return { kind: 'clarify', text: [greet, sayOne(L.clarify, name)].filter(Boolean).join(' '), options: decision.options.map((h: Hit) => choice(h.entry)), confidence: round(decision.options[0]!.score), feedback: false, corrected: corrected.length ? corrected : undefined };
    case 'suggest':
      return { kind: 'suggest', text: [greet, sayOne(L.suggest, name)].filter(Boolean).join(' '), options: decision.options.map((h: Hit) => choice(h.entry)), confidence: round(decision.options[0]?.score ?? 0), feedback: false, corrected: corrected.length ? corrected : undefined };
    case 'none': {
      if (!engine.knowsAny(a)) return { kind: 'out_of_scope', text: [greet, sayOne(L.outOfScope, name)].filter(Boolean).join(' '), options: starters(engine, person, page), feedback: false, confidence: 0 };
      const near = decision.options.map((h: Hit) => choice(h.entry));
      return {
        kind: 'none',
        text: [greet, sayOne(L.none, name), L.noneLogged, L.noneHelp].filter(Boolean).join('\n'),
        options: near.length ? near : starters(engine, person, page),
        confidence: round(hits[0]?.score ?? 0),
        feedback: false,
      };
    }
  }
}

const round = (n: number) => Math.round(n * 100) / 100;

/** The sections of the "Argomenti" list, in the order of the menu. */
const TOPIC_SECTIONS: [string, string, string][] = [
  ['home', 'Dashboard e Telemedicina', 'Dashboard and Telemedicine'],
  ['agenda', 'Agenda', 'Agenda'],
  ['patients', 'Pazienti', 'Patients'],
  ['audiotest', 'AUDIOTEST', 'AUDIOTEST'],
  ['vista', 'VISTATEST', 'VISTATEST'],
  ['screening112', 'Screening 112', 'Screening 112'],
  ['tele', 'Teleaudiologia', 'Teleaudiology'],
  ['charges', 'Prezzi e incassi', 'Prices and takings'],
  ['odiens', 'Contratti ODIENS', 'ODIENS contracts'],
  ['deliveries', 'Consegne', 'Deliveries'],
  ['sales', 'Vendite', 'Sales'],
  ['commissions', 'Provvigioni', 'Commissions'],
  ['materials', 'Materiali', 'Materials'],
  ['hq', 'Sede', 'Head office'],
  ['general', 'Uso della piattaforma', 'Using the platform'],
  ['account', 'Il tuo account', 'Your account'],
  ['assistant', 'Oto, l’assistente', 'Oto, the assistant'],
];

export interface TopicSection {
  id: string;
  label: string;
  topics: Choice[];
}

/**
 * Everything Oto knows, for this person, by section ("Argomenti" in the chat). The section of the current page comes
 * first; head office's own section comes first for head-office people.
 */
export function topics(engine: Engine, person: Person, page?: string | null): TopicSection[] {
  const here = areaOf(page)?.id ?? (person.canCentre ? 'home' : 'hq');
  const known = new Set(TOPIC_SECTIONS.map(([id]) => id));
  const choice = choiceOf(person);
  const sections: TopicSection[] = TOPIC_SECTIONS.map(([id, label, labelEn]) => ({
    id,
    label: en(person) ? labelEn : label,
    topics: engine.entries.filter((e) => e.area === id && suits(e, person) && e.id !== 'medical.advice').map(choice),
  }));
  const other = engine.entries.filter((e) => !known.has(e.area) && suits(e, person)).map(choice);
  if (other.length) sections.find((x) => x.id === 'general')!.topics.push(...other);
  const shown = sections.filter((x) => x.topics.length);
  const i = shown.findIndex((x) => x.id === here);
  if (i > 0) shown.unshift(...shown.splice(i, 1));
  return shown;
}

/** Plain text of an answer (for the voice and for summaries). */
export function stripFormatting(s: string): string {
  return s.replace(/\*\*/g, '').replace(/^\s*[-•]\s+/gm, '').replace(/^\s*\d+\.\s+/gm, '').trim();
}

export { THRESHOLDS };
