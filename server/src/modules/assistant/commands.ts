import { randomUUID } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { App } from '../../context.js';
import { editDistance, fold } from './nlp.js';

/**
 * Oto's commands for the Owner (December 2026): spoken or typed, in Italian or English, Oto opens pages, finds deals
 * and shops, enters a shop, answers with live numbers (approvals, deals, takings, clinical, materials, contracts,
 * commissions, notifications) and gives a spoken summary of the day.
 *
 * Free and private: understood here, with rules written for the platform (concepts in both languages, typo and
 * mishearing tolerance, names of shops and deals found in the database), no outside service. Every number comes from
 * the platform's own pages, asked as the Owner (app.inject with the same session), so it always matches the screen and
 * the permissions are the very same. Changes that cannot be undone ask for a confirmation first; approvals and money
 * decisions are never taken by voice: Oto opens the right page for the decision.
 */

export type Lang = 'it' | 'en';
export type Tone = 'danger' | 'warning' | 'success' | 'accent' | 'neutral';

export interface CommandCard {
  label: string;
  value: string;
  tone?: Tone;
  to?: string;
}
export interface CommandItem {
  title: string;
  sub?: string;
  right?: string;
  tone?: Tone;
  /** Opens a page… */
  to?: string;
  /** …or says this to Oto (a choice: "entra nel negozio Farmacia San Gennaro"). */
  send?: string;
}
export interface CommandNote {
  id: string;
  kind: string | null;
  params: Record<string, unknown> | null;
  title: string;
  link: string | null;
  createdAt: string;
  readAt: string | null;
}
export type CommandEffect =
  | { type: 'navigate'; to: string }
  | { type: 'session' }
  | { type: 'appearance'; patch: Record<string, string> }
  | { type: 'back' }
  | { type: 'scroll'; to: 'down' | 'up' | 'top' | 'bottom' }
  | { type: 'refresh' }
  | { type: 'close' };
export interface CommandReply {
  intent: string;
  lang: Lang;
  /** Shown (with **bold**, "- " bullets). */
  text: string;
  cards?: CommandCard[];
  items?: CommandItem[];
  notes?: CommandNote[];
  more?: { label: string; to: string };
  confirm?: { token: string; title: string; detail?: string; confirmLabel: string; cancelLabel: string };
  effects?: CommandEffect[];
  /** Follow-ups offered as chips (said to Oto when tapped). */
  suggest?: string[];
  /** Shown but not said aloud (a scroll or a refresh needs no voice). */
  quiet?: boolean;
  /** "Intendevi «…»?": the command done when the person says "sì" (or taps it). */
  guess?: string;
}

export interface CommandPerson {
  firstName: string;
  inShopView: boolean;
  shopName: string | null;
}
export interface CommandContext {
  intent?: string | null;
  /** The pages of the last list, in order ("il secondo", "aprilo"). */
  items?: string[];
}

// ---------------------------------------------------------------------------------------------------------------
// Language

const EN_WORDS = new Set(
  'the what how many much show open go to my me is are any do does did please can could would should you your find search take bring deals approvals shops stores today this month last week there we our need have has had waiting for of all into back home settings sales give tell new add create mark read i it its where when why who which with from about want see get let make use done thanks thank yes up down scroll refresh page shop deal patient patients test tests contract contracts delivery deliveries hearing eye sign signature register booking appointment price prices how s what s it s don t can t i m there s'.split(' '),
);
const IT_WORDS = new Set(
  'il lo la le gli un una uno che cosa come quanti quante quanto mostra mostrami apri vai mi miei mio di del della delle dei degli negozi negozio oggi questo questa mese scorso per favore cerca trova portami ci sono devo nel nella entra torna sede trattative trattativa approvazioni incassi abbiamo ho fammi dimmi nuova nuovo aggiungi segna tutte e non si cos perche quando dove chi quale quali posso faccio fare serve devo con su al alla alle ai sul sulla pazienti paziente contratto contratti consegne consegna udito vista firma firmare registrare registro prenotazione appuntamento prezzi prezzo grazie scorri aggiorna pagina voglio vorrei puoi sai'.split(' '),
);

export function detectLang(text: string, fallback: Lang = 'it'): Lang {
  let en = 0;
  let it = 0;
  for (const w of fold(text).split(' ')) {
    if (EN_WORDS.has(w)) en++;
    if (IT_WORDS.has(w)) it++;
  }
  if (en > it) return 'en';
  if (it > en) return 'it';
  // Still even: the shape of the words ("utenti attivi" ends like Italian, "active users" like English).
  let itShape = 0;
  let enShape = 0;
  // Names ("San Gennaro", "Esposito") say nothing about the language: only words written in small letters count.
  for (const raw of text.split(/\s+/)) {
    if (/^\p{Lu}/u.test(raw)) continue;
    const w = fold(raw);
    if (w.length < 4 || /\d/.test(w)) continue;
    if (/[aio]$/.test(w) || /(zion|zz|gli|gn|cch)/.test(w)) itShape++;
    else if (/([bcdfghklmnprstvwxyz]$|th|sh|wh|ck|ing$|ed$)/.test(w)) enShape++;
  }
  if (itShape > enShape) return 'it';
  if (enShape > itShape) return 'en';
  return fallback;
}

const tr = (lang: Lang, it: string, en: string) => (lang === 'en' ? en : it);

// ---------------------------------------------------------------------------------------------------------------
// Concepts and places (both languages). Phrases are matched on folded text, whole words only.

const CONCEPTS = {
  open: ['apri', 'aprimi', 'apra', 'aprire', 'riapri', 'vai', 'andiamo', 'portami', 'porta', 'mostrami', 'mostra', 'mi mostri', 'fammi vedere', 'fai vedere', 'visualizza', 'voglio vedere', 'vorrei vedere', 'posso vedere', 'voglio aprire', 'vorrei aprire', 'fammi aprire', 'vedere', 'guardare', 'controllare', 'guarda', 'controlla', 'verifica', 'un occhiata', 'dai un occhiata', 'dare un occhiata', 'torna', 'ritorna', 'tornare', 'open', 'go to', 'go', 'show', 'show me', 'take me', 'bring up', 'navigate', 'display', 'view', 'pull up', 'let me see', 'i want to see', 'see', 'check', 'look at', 'go back to', 'back to', 'return to'],
  search: ['cerca', 'cercami', 'cercare', 'trova', 'trovami', 'ricerca', 'search', 'search for', 'find', 'look for', 'look up', 'lookup'],
  enter: ['entra', 'entrare', 'entriamo', 'lavora come', 'vista negozio', 'enter', 'go into', 'get into', 'switch to', 'shop view', 'work as', 'log into'],
  exit: ['esci dal negozio', 'esci dalla vista', 'esci dalla vista negozio', 'torna in sede', 'torna alla sede', 'tornare in sede', 'ritorna in sede', 'chiudi vista negozio', 'chiudi la vista negozio', 'back to head office', 'go back to head office', 'return to head office', 'exit the shop', 'exit shop', 'leave the shop', 'leave shop view', 'exit shop view'],
  count: ['quanti', 'quante', 'quanto', 'numero di', 'ci sono', 'c e', 'ce', 'ce ne sono', 'how many', 'how much', 'count', 'totale', 'total', 'any', 'are there', 'is there', 'do i have', 'do we have', 'abbiamo', 'ho'],
  todo: ['da decidere', 'da controllare', 'da approvare', 'da spedire', 'da pagare', 'da programmare', 'da guardare', 'to review', 'to approve', 'to decide', 'to ship', 'to pay', 'to schedule', 'cosa devo', 'che devo', 'cosa c e da', 'cosa ce da', 'cosa mi aspetta', 'che mi aspetta', 'cosa aspetta', 'in attesa', 'da fare', 'cosa resta', 'what do i need', 'what do i have', 'what s waiting', 'waiting for me', 'waiting', 'pending', 'to do', 'todo', 'needs my', 'need my', 'what should i do', 'what is waiting'],
  late: ['in ritardo', 'ritardo', 'ritardi', 'scadute', 'scaduta', 'scaduti', 'ferme', 'ferma', 'fermi', 'fermo', 'bloccate', 'bloccata', 'bloccati', 'bloccato', 'indietro con', 'overdue', 'late', 'behind', 'delayed', 'running late', 'stuck', 'stalled', 'blocked'],
  expiring: ['in scadenza', 'scadono', 'stanno scadendo', 'che scadono', 'expiring', 'expire', 'about to expire', 'expiring soon'],
  create: ['nuovo', 'nuova', 'nuovi', 'nuove', 'aggiungi', 'aggiungere', 'crea', 'creare', 'inserisci', 'registra', 'invita', 'invitare', 'new', 'add', 'create', 'invite'],
  progress: ['a che punto', 'come vanno', 'come va', 'come procede', 'come procedono', 'come stanno andando', 'come sta andando', 'novita su', 'how are', 'how is', 'how s', 'where are we with', 'status of', 'progress'],
  brief: ['riepilogo', 'riassunto', 'briefing', 'situazione', 'panoramica', 'com e andata', 'come e andata', 'come va la rete', 'come vanno i negozi', 'come va oggi', 'come stiamo andando', 'come sta andando', 'aggiornami', 'fammi il punto', 'il punto della situazione', 'cosa e successo', 'che e successo', 'che succede', 'cosa succede', 'che c e di nuovo', 'novita di oggi', 'come siamo messi', 'come siamo', 'dammi i numeri', 'i numeri di oggi', 'numeri di oggi', 'cose da sistemare', 'cosa c e da sistemare', 'any problems', 'any issues', 'the numbers', 'what happened', 'what s happening', 'what is happening', 'how are we doing', 'how is it going', 'how s it going', 'overview', 'summary', 'recap', 'status report', 'give me an update', 'update me', 'daily summary', 'how did today go', 'how was today'],
  money: ['did we take', 'have we taken', 'we took', 'did we make', 'did we earn', 'we made', 'incassato', 'incassati', 'incassi', 'incasso', 'guadagnato', 'fatturato', 'entrate', 'soldi', 'ricavi', 'revenue', 'takings', 'earned', 'made', 'income', 'collected', 'money'],
  notif: ['notifiche', 'notifica', 'novita', 'notifications', 'notification', 'anything new', 'messaggi nuovi', 'what s new', 'what is new', 'campanella'],
  readAll: ['segna come lette', 'segna tutte come lette', 'segnale come lette', 'segnale tutte come lette', 'segna le notifiche come lette', 'segna tutto come letto', 'mark as read', 'mark all as read', 'mark them as read', 'mark notifications as read', 'mark all notifications as read', 'clear notifications', 'clear all notifications'],
  back: ['torna indietro', 'indietro', 'pagina precedente', 'go back', 'back'],
  help: ['cosa puoi fare', 'cosa sai fare', 'che comandi', 'quali comandi', 'i comandi', 'comandi vocali', 'cosa posso dire', 'cosa posso chiederti', 'what can you do', 'commands', 'voice commands', 'what can i say', 'what can i ask', 'help me'],
  themeDark: ['tema scuro', 'modalita scura', 'modalita notte', 'sfondo scuro', 'tema notte', 'schermo scuro', 'tema nero', 'dark mode', 'dark theme', 'night mode', 'dark'],
  themeLight: ['tema chiaro', 'modalita chiara', 'sfondo chiaro', 'schermo chiaro', 'tema bianco', 'modalita giorno', 'light mode', 'light theme', 'day mode'],
  langEn: ['in inglese', 'passa all inglese', 'english'],
  langIt: ['in italiano', 'passa all italiano', 'italian'],
  soundOff: ['spegni il suono', 'spegni il carillon', 'togli il suono', 'togli il carillon', 'disattiva il suono', 'senza suono', 'turn off the sound', 'turn the sound off', 'mute the sound', 'sound off', 'disable the sound', 'mute the chime', 'turn off the chime'],
  soundOn: ['accendi il suono', 'riattiva il suono', 'attiva il suono', 'rimetti il suono', 'accendi il carillon', 'turn on the sound', 'turn the sound on', 'sound on', 'enable the sound', 'turn on the chime'],
  alerts: ['allarmi', 'allarme', 'avvisi rossi', 'avviso rosso', 'avvisi clinici', 'allarmi clinici', 'problemi clinici', 'alert', 'alerts', 'warnings', 'warning', 'segnalazioni cliniche', 'red flags', 'clinical alerts'],
  close: ['chiudi la chat', 'chiudi oto', 'chiudi l assistente', 'close the chat', 'close chat', 'close oto'],
  howto: ['come si', 'come faccio', 'come posso', 'come funziona', 'come funzionano', 'cos e', 'cosa e', 'che cos', 'che cosa e', 'perche', 'a cosa serve', 'spiegami', 'how do', 'how does', 'how can', 'how to', 'what is', 'what are', 'why', 'explain'],
  deal: ['trattativa', 'trattative', 'deal', 'deals', 'negoziazione'],
  shopWord: ['negozio', 'negozi', 'farmacia', 'shop', 'store', 'pharmacy'],
} satisfies Record<string, string[]>;
type Concept = keyof typeof CONCEPTS;

interface Place {
  id: string;
  it: string;
  en: string;
  /** Head-office page. */
  hq?: string;
  /** Shop page (needs a shop: shop view). */
  shop?: string;
  words: string[];
}

const PLACES: Place[] = [
  { id: 'home', it: 'la Home della sede', en: 'the head-office home', hq: '/hq', shop: '/centre', words: ['home', 'pagina iniziale', 'dashboard', 'inizio', 'homepage', 'home page', 'cruscotto', 'pagina principale'] },
  { id: 'buying', it: 'le Acquisizioni', en: "the shops we're buying", hq: '/hq/buying', words: ['acquisizioni', 'acquisizione', 'acquisendo', 'acquistando', 'comprando', 'acquiring', 'negozi che sto comprando', 'negozi che stiamo comprando', 'negozi da comprare', 'acquisitions', 'acquisition', 'buying', 'shops we re buying', 'shops i m buying'] },
  { id: 'deals', it: 'le Trattative', en: 'the deals', hq: '/hq/deals', words: ['trattative', 'trattativa', 'pipeline', 'deals', 'deal', 'negotiations', 'negoziazioni', 'tabellone'] },
  { id: 'approvals', it: 'le Approvazioni', en: 'your approvals', hq: '/hq/approvals', words: ['approvazioni', 'approvazione', 'approvare', 'approvals', 'approval', 'approve'] },
  { id: 'locations', it: 'i Negozi', en: 'the shops', hq: '/hq/locations', words: ['negozi', 'rete', 'elenco dei negozi', 'elenco negozi', 'punti vendita', 'farmacie', 'shops', 'stores', 'network', 'locations', 'shop list'] },
  { id: 'requests', it: 'le Richieste dei negozi', en: 'the shop requests', hq: '/hq/requests', shop: '/centre/requests', words: ['richieste dei negozi', 'richieste', 'richieste di materiale', 'materiale', 'materiali', 'ordini di materiale', 'ordini', 'toner', 'shop requests', 'requests', 'supplies', 'supply requests', 'materials'] },
  { id: 'catalogues', it: 'il Catalogo e magazzino', en: 'the catalogue and warehouse', hq: '/hq/catalogues', words: ['catalogo', 'magazzino', 'articoli', 'catalogue', 'catalog', 'warehouse', 'inventory'] },
  { id: 'tele', it: 'lo Sportello teleaudiologia', en: 'the teleaudiology desk', hq: '/hq/tele', shop: '/centre/tele', words: ['sportello teleaudiologia', 'teleaudiologia', 'consulti', 'consulto', 'televisite', 'televisita', 'teleaudiology', 'tele desk', 'consults', 'consultations', 'video visits'] },
  { id: 'screenings', it: 'gli Screening dell’udito', en: 'hearing screenings', hq: '/hq/screenings', shop: '/centre/audiotest', words: ['screening dell udito', 'screening udito', 'audiotest', 'audio test', 'risultati audiotest', 'test dell udito', 'test udito', 'hearing screenings', 'hearing tests', 'hearing test', 'screenings', 'screening'] },
  { id: 'vision', it: 'gli Screening della vista', en: 'vision screenings', hq: '/hq/vision', shop: '/centre/vista', words: ['screening vista', 'screening della vista', 'vistatest', 'vista test', 'test della vista', 'test vista', 'vision screenings', 'eye tests', 'eye test', 'vision tests', 'vision'] },
  { id: 'checkups', it: 'lo Screening 112', en: 'Screening 112', hq: '/hq/screening112', shop: '/centre/screening112', words: ['screening 112', 'screening112', 'check up', 'checkup', 'check-up', 'percorsi', '112'] },
  { id: 'clinical', it: 'le Impostazioni cliniche', en: 'clinical settings', hq: '/hq/clinical', words: ['impostazioni cliniche', 'protocollo clinico', 'clinical settings', 'protocol'] },
  { id: 'contracts', it: 'i Contratti', en: 'contracts', hq: '/hq/reservations', shop: '/centre/reservations', words: ['contratti', 'contratto', 'prenotazioni', 'ufficio contratti', 'odiens', 'contracts', 'contract', 'reservations'] },
  { id: 'sales', it: 'le Vendite', en: 'sales', hq: '/hq/sales', shop: '/centre/sales', words: ['vendite', 'venduto', 'sales'] },
  { id: 'deliveries', it: 'le Consegne', en: 'deliveries', hq: '/hq/deliveries', shop: '/centre/deliveries', words: ['consegne', 'consegna', 'deliveries', 'delivery'] },
  { id: 'commissions', it: 'le Provvigioni', en: 'commissions', hq: '/hq/commissions', shop: '/centre/commissions', words: ['provvigioni', 'provvigione', 'ufficio finanza', 'commissions', 'commission'] },
  { id: 'payments', it: 'i Pagamenti delle provvigioni', en: 'commission payments', hq: '/hq/commissions/payments', words: ['pagamenti', 'bonifici', 'pagamenti delle provvigioni', 'payments', 'transfers', 'payouts'] },
  { id: 'rules', it: 'le Regole e accordi', en: 'the rules and agreements', hq: '/hq/commissions/rules', words: ['regole e accordi', 'accordi', 'promozioni', 'regole delle provvigioni', 'commission rules', 'agreements', 'promotions'] },
  { id: 'takings', it: 'gli Incassi della telemedicina', en: 'telemedicine takings', hq: '/hq/telemedicina', shop: '/centre/incassi', words: ['incassi', 'incassi telemedicina', 'telemedicina', 'prezzi e incassi', 'takings', 'telemedicine takings', 'telemedicine', 'revenue'] },
  { id: 'shopview', it: 'la Vista negozio', en: 'shop view', hq: '/hq/shop-view', words: ['vista negozio', 'shop view', 'entra in un negozio'] },
  { id: 'users', it: 'la pagina Utenti e accessi', en: 'users and access', hq: '/hq/users', words: ['utenti', 'utenti e accessi', 'persone', 'accessi', 'users', 'people', 'team', 'staff', 'colleghi'] },
  { id: 'settings', it: 'le Impostazioni', en: 'settings', hq: '/hq/settings', words: ['impostazioni', 'settings', 'regole di approvazione', 'poteri di firma'] },
  { id: 'audit', it: 'il Registro attività', en: 'the activity log', hq: '/hq/audit', words: ['registro attivita', 'registro', 'audit', 'log', 'activity log'] },
  { id: 'assistant', it: 'le Domande all’assistente', en: 'assistant questions', hq: '/hq/assistant', words: ['domande all assistente', 'domande a oto', 'domande di oto', 'assistant questions'] },
  { id: 'account', it: 'il tuo Account', en: 'your account', hq: '/account', words: ['account', 'profilo', 'il mio account', 'my account', 'profile'] },
  { id: 'appearance', it: 'la pagina Aspetto', en: 'the appearance settings', hq: '/account#appearance', words: ['aspetto', 'appearance'] },
  { id: 'security', it: 'la pagina Sicurezza', en: 'the security settings', hq: '/account#security', words: ['sicurezza', 'password', 'security'] },
  // Shop pages only.
  { id: 'agenda', it: 'l’Agenda', en: 'the Agenda', shop: '/centre/agenda', words: ['agenda', 'appuntamenti', 'appuntamento', 'calendario', 'appointments', 'appointment', 'calendar', 'schedule', 'diary', 'bookings'] },
  { id: 'patients', it: 'i Pazienti', en: 'patients', shop: '/centre/patients', words: ['pazienti', 'paziente', 'clienti', 'patients', 'patient', 'clients'] },
  { id: 'stock', it: 'le Scorte del negozio', en: 'the shop stock', shop: '/centre/stock', words: ['scorte', 'scorte del negozio', 'giacenze', 'shop stock'] },
  { id: 'pricelist', it: 'il Listino vendita', en: 'the selling list', shop: '/centre/listino', words: ['listino', 'listino vendita', 'prezzi di vendita', 'price list', 'selling list', 'pricelist'] },
];

// ---------------------------------------------------------------------------------------------------------------
// Text helpers

const WORD_VOCAB = new Set<string>();
for (const list of Object.values(CONCEPTS)) for (const p of list) for (const w of p.split(' ')) WORD_VOCAB.add(w);
for (const pl of PLACES) for (const p of pl.words) for (const w of p.split(' ')) WORD_VOCAB.add(w);
// Words of the hands-free orders (kept as said, not "corrected" into another command: "ricarica" is not "ricerca").
for (const w of 'aggiorna ricarica scorri scendi sali fondo basso alto inizio pagina refresh reload scroll down bottom top dimmi dirmi dicci sapere quali quale quelle quelli sono firma firme firmare firmato lista elenco gestione successo succede'.split(' ')) WORD_VOCAB.add(w);

/**
 * What a spoken sentence says once the talk around it is gone: "ehm", "ok Oto", "ciao", "senti", "puoi…",
 * "…per favore", "…grazie" (speech is full of them; typed text rarely). Only at the edges, plus pure hesitations
 * anywhere, so names and real words are never touched.
 */
const HESITATION = /\b(?:e+h+m*|u+h*m+|u+h+|m{2,}|h+m+|er+m*|cioe)\b/g;
const OPENING = /^(?:(?:ok|okay|ehi|hey|hei|ciao|salve|buongiorno|buonasera|buon pomeriggio|oto|otto|hoto|allora|senti|ascolta|scusa|scusami|dai|ecco|bene|perfetto|benissimo|ottimo|good morning|good afternoon|hi|hello|so|well|right|alright|now|ora|adesso)\s+)+/;
const POLITE = /^(?:(?:mi |ci )?(?:puoi|potresti|riesci a|riesci ad|sapresti|vuoi|ti dispiace|per favore|per piacere|cortesemente|gentilmente|can you|could you|would you|will you|please|kindly|i need to|i want to|i d like to|i would like to|let s|lets|ho bisogno di|mi serve|vorrei|voglio)\s+)+/;
const CLOSING = /(?:\s+(?:per favore|per piacere|per cortesia|grazie mille|grazie|please|thanks|thank you|oto|otto|subito|adesso|ora|ok))+$/;
export function speechCore(text: string): string {
  let f = fold(text).replace(HESITATION, ' ').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i++) f = f.replace(OPENING, '').replace(POLITE, '').replace(CLOSING, '').trim();
  return f;
}

/** The same edges taken off the words as said (for names, which keep their spelling and capitals). */
function stripTalk(text: string): string {
  const words = text.replace(/[?!.,;:"«»“”]/g, ' ').split(/\s+/).filter(Boolean);
  const kept = speechCore(text).split(' ');
  // Keep the run of original words that folds to the kept core.
  for (let i = 0; i < words.length; i++) {
    for (let j = words.length; j > i; j--) {
      if (fold(words.slice(i, j).join(' ')).replace(HESITATION, ' ').replace(/\s+/g, ' ').trim() === kept.join(' ')) return words.slice(i, j).join(' ');
    }
  }
  return text;
}

/** "Scorri giù", "torna su", "vai in fondo", "scroll down": moving the page itself (null: not a scroll). */
function scrollOf(f: string): 'down' | 'up' | 'top' | 'bottom' | null {
  const g = f
    .replace(/\b(?:la pagina|alla pagina|della pagina|nella pagina|the page|of the page|un po|un pochino|un attimo|ancora|di piu|a bit|a little|some more|more)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^(?:vai |torna |go |scroll |jump )?(?:in fondo|alla fine|fine pagina|to the bottom|bottom|the bottom|all the way down)$/.test(g)) return 'bottom';
  if (/^(?:torna su|torna in alto|torna in cima|scorri in cima|torna all inizio|vai all inizio|vai in cima|in cima|inizio pagina|back to the top|back to top|to the top|scroll to the top|go to the top|top)$/.test(g)) return 'top';
  if (/^(?:scorri|scendi|scorri giu|scendi giu|vai giu|vai in basso|scorri in basso|scorri verso il basso|giu|scroll|scroll down|go down|page down|down|move down)$/.test(g)) return 'down';
  if (/^(?:sali|scorri su|vai su|vai in alto|scorri in alto|scorri verso l alto|sali su|su|scroll up|go up|page up|up|move up)$/.test(g)) return 'up';
  return null;
}
const refreshOf = (f: string) => /^(?:aggiorna|ricarica|refresh|reload)(?: la pagina| pagina| i dati| tutto| la schermata| the page| page| the data| data| everything)?$/.test(f);

/** Folded, with small slips corrected against the commands' own words ("approvazzioni" → "approvazioni"). */
export function normalise(text: string, keep: Set<string> = new Set()): string {
  const split = fold(text).split(' ').filter(Boolean);
  // A word the speech engine cut in two ("tratta tive", "approva zioni"): joined back when the two halves are not words.
  const words: string[] = [];
  for (let i = 0; i < split.length; i++) {
    const a = split[i]!;
    const b = split[i + 1];
    if (b && WORD_VOCAB.has(a + b) && !(WORD_VOCAB.has(a) && WORD_VOCAB.has(b)) && !keep.has(a) && !keep.has(b)) {
      words.push(a + b);
      i++;
    } else words.push(a);
  }
  return words
    .map((w) => {
      if (WORD_VOCAB.has(w) || keep.has(w) || w.length < 5 || /\d/.test(w)) return w;
      let best = w;
      let bestD = w.length >= 8 ? 2 : 1;
      for (const v of WORD_VOCAB) {
        if (Math.abs(v.length - w.length) > bestD) continue;
        const d = editDistance(w, v, bestD);
        if (d <= bestD && (d < bestD || best === w)) {
          best = v;
          bestD = d;
        }
      }
      return best;
    })
    .join(' ');
}

const has = (f: string, phrase: string) => ` ${f} `.includes(` ${phrase} `);
const LEAD = /^(?:(?:oto|ok|okay|dai|allora|ora|adesso|per favore|please|can you|could you|would you|puoi|potresti|mi|me|ehi|hey|e|and|then|poi)\s+)*/;
const hasConcept = (f: string, c: Concept) => {
  // "Open" is an order only at the start ("apri le trattative", "can you show me…"), not "how many shops are open".
  if (c === 'open') {
    const head = f.replace(LEAD, '');
    return CONCEPTS.open.some((p) => head === p || head.startsWith(`${p} `));
  }
  return CONCEPTS[c].some((p) => has(f, p));
};
/** "Turn off the opening sound", "spegni per favore il suono": a verb and a noun, anywhere in the sentence. */
const SOUND_NOUN = /\b(suono|suoni|carillon|musica|musichetta|sound|chime|jingle)\b/;
const soundOff = (f: string) => SOUND_NOUN.test(f) && /\b(spegni|togli|disattiva|disabilita|silenzia|muta|turn off|switch off|mute|disable|silence|stop)\b/.test(f);
/** "Segna tutte le notifiche come lette", "mark everything as read", "svuota le notifiche". */
const readAll = (f: string) => (/\b(segna|segnale|segnami|metti|mark)\b/.test(f) && /\b(lett[aeio]|letto|read)\b/.test(f)) || /\b(clear|cancella|svuota|azzera)\b.*\b(notifiche|notifications)\b/.test(f);
const soundOn = (f: string) => SOUND_NOUN.test(f) && /\b(accendi|riattiva|attiva|rimetti|abilita|turn on|switch on|enable|unmute)\b/.test(f);

function placeIn(f: string): Place | null {
  let best: { place: Place; len: number } | null = null;
  for (const pl of PLACES) {
    for (const w of pl.words) {
      if (has(f, w) && (!best || w.length > best.len)) best = { place: pl, len: w.length };
    }
  }
  return best?.place ?? null;
}

/** All the words of a sentence belong to one place ("trattative", "le approvazioni"): just a page name. */
const FILLER = new Set('il lo la le gli i un una di del della delle dei degli al alla alle ai a in nel nella per the my our to please per favore ora adesso subito grazie oto ok okay allora dai su e and then pagina page sezione section lista elenco gestione list risultati results tutti tutte all'.split(' '));
function onlyPlace(f: string, place: Place): boolean {
  let rest = ` ${f} `;
  const words = [...place.words].sort((a, b) => b.length - a.length);
  for (const w of words) rest = rest.split(` ${w} `).join(' ');
  return rest
    .split(' ')
    .filter(Boolean)
    .every((w) => FILLER.has(w));
}

/** Money as people say it: € 1.240 / €1,240. */
function money(cents: number, lang: Lang): string {
  const v = Math.round(cents / 100);
  return lang === 'en' ? `€${v.toLocaleString('en-GB')}` : `€ ${v.toLocaleString('it-IT')}`;
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const MONTHS_IT = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const MONTHS_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** "questo mese", "mese scorso", "a novembre", "in march 2026" → YYYY-MM (today's month when not said). */
export function monthOf(f: string, today: string): { month: string; said: boolean } {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const shift = (k: number) => {
    const d = new Date(Date.UTC(y, m - 1 + k, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  if (/\b(mese scorso|scorso mese|last month|previous month|il mese prima)\b/.test(f)) return { month: shift(-1), said: true };
  if (/\b(questo mese|mese corrente|this month|current month|del mese|nel mese)\b/.test(f)) return { month: shift(0), said: true };
  for (let i = 0; i < 12; i++) {
    const re = new RegExp(`\\b(${MONTHS_IT[i]}|${MONTHS_EN[i]})(?: (\\d{4}))?\\b`);
    const hit = re.exec(f);
    if (hit) {
      const year = hit[2] ? Number(hit[2]) : i + 1 > m ? y - 1 : y;
      return { month: `${year}-${String(i + 1).padStart(2, '0')}`, said: true };
    }
  }
  return { month: shift(0), said: false };
}
function monthName(month: string, lang: Lang): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const name = (lang === 'en' ? MONTHS_EN : MONTHS_IT)[m - 1]!;
  const cap = lang === 'en' ? name[0]!.toUpperCase() + name.slice(1) : name;
  return `${cap} ${y}`;
}

function relativeDays(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return '';
  const days = Math.round((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return tr(lang, 'oggi', 'today');
  if (days === 1) return tr(lang, 'da ieri', 'since yesterday');
  return tr(lang, `da ${days} giorni`, `${days} days`);
}

// ---------------------------------------------------------------------------------------------------------------
// Names in the database: shops (for shop view and shop pages).

interface Shop {
  id: string;
  code: string;
  name: string;
  town: string | null;
  status: string;
}
const GENERIC = new Set(['farmacia', 'parafarmacia', 'otofarma', 'centro', 'negozio', 'punto', 'store', 'shop', 'pharmacy', 'dott', 'dottor', 'dr', 'sanitaria', 'studio', 'acustico', 'srl', 'snc', 'sas', 'spa', 'di', 'del', 'della', 'dei', 'the', 'la', 'il']);

/** How well a sentence names a shop (0–1): its own words (not "farmacia"), its code or its town. */
export function shopScore(f: string, shop: { code: string; name: string; town: string | null }): number {
  const words = ` ${f} `;
  if (shop.code && words.includes(` ${fold(shop.code)} `)) return 1;
  const key = fold(shop.name)
    .split(' ')
    .filter((w) => w && !GENERIC.has(w));
  if (!key.length) return 0;
  const said = f.split(' ');
  let got = 0;
  let total = 0;
  for (const k of key) {
    total += k.length;
    if (said.some((s) => s === k || (k.length >= 5 && s.length >= 4 && editDistance(s, k, 1) <= 1))) got += k.length;
  }
  let score = got / total;
  if (score < 0.6 && shop.town && words.includes(` ${fold(shop.town)} `)) score = Math.max(score, 0.62);
  return score;
}

// ---------------------------------------------------------------------------------------------------------------
// Confirmations (kept a few minutes, for the person who asked only).

interface Pending {
  userId: string;
  action: 'notifications.readAll';
  lang: Lang;
  expires: number;
}
const pending = new Map<string, Pending>();
function ask(userId: string, action: Pending['action'], lang: Lang): string {
  const now = Date.now();
  for (const [k, v] of pending) if (v.expires < now) pending.delete(k);
  const token = randomUUID();
  pending.set(token, { userId, action, lang, expires: now + 5 * 60_000 });
  return token;
}

// ---------------------------------------------------------------------------------------------------------------
// The platform's own pages, asked as the person (same session, same permissions).

type Call = <T>(method: 'GET' | 'POST' | 'DELETE', url: string, body?: unknown) => Promise<{ ok: boolean; status: number; data: T }>;
export function caller(app: App, req: FastifyRequest): Call {
  return async (method, url, body) => {
    const res = await app.inject({
      method,
      url,
      headers: { cookie: req.headers.cookie ?? '', 'x-requested-with': 'oto', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      payload: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let data: unknown = null;
    try {
      data = res.body ? JSON.parse(res.body) : null;
    } catch {
      data = null;
    }
    return { ok: res.statusCode < 400, status: res.statusCode, data: data as never };
  };
}

interface Home {
  myActions: { id: string; name: string; nextActionText: string | null; nextActionDue: string | null }[];
  overdue: { id: string; name: string; number: string; nextActionText: string | null; nextActionDue: string | null; ownerName: string | null }[];
  expiring: { id: string; name: string; number: string; versionNo: number; validUntil: string }[];
  awaiting: { id: string; dealId: string; name: string; number: string; versionId: string; versionNo: number; amountCents: number | null; createdAt: string }[];
  totals: { working: number; newRegistrations: number; suspended: number; completed: number };
  supplies: { toDecide: number; toShip: number; issues: number } | null;
  shops: Record<string, number> | null;
  care: { teleWaiting: number; teleScheduled: number; teleInProgress: number; screeningsMonth: number; referMonth: number } | null;
  contracts: { toReview: number; docsRequired: number; inProgress: number; readyToShip: number; delayed: number } | null;
  commissions: { toApprove: number; toApproveCents: number; readyToPay: number; readyCents: number; awaitingCents: number } | null;
}
interface Buying {
  counts: { active: number; attention: number; paused: number; done: number; doneThisYear: number; byStep: Record<string, number> };
}
interface Takings {
  month: string;
  rows: { locationId: string; name: string; totalCents: number }[];
  totals: { tests: number; areas: number; bundles: number; consults: number; totalCents: number; paidCents: number; dueCents: number };
}
interface SearchResult {
  type: string;
  id: string;
  title: string;
  subtitle: string;
  link: string;
}

// ---------------------------------------------------------------------------------------------------------------
// Understanding

export interface Understood {
  intent: string;
  lang: Lang;
  f: string;
  place: Place | null;
  /** What is left after the command words: a name to look for. */
  rest: string;
}

const REMOVE_FOR_NAME = new Set(
  [
    ...CONCEPTS.open,
    ...CONCEPTS.search,
    ...CONCEPTS.enter,
    ...CONCEPTS.deal,
    ...CONCEPTS.shopWord,
    'per favore',
    'please',
    'il',
    'lo',
    'la',
    'le',
    'i',
    'gli',
    'di',
    'del',
    'della',
    'nel',
    'nella',
    'nei',
    'in',
    'a',
    'al',
    'alla',
    'the',
    'for',
    'me',
    'mi',
    'chiamata',
    'chiamato',
    'called',
    'named',
    'scheda',
    'details',
    'oto',
    'dati',
    'una',
    'un',
    'qualcosa',
    'something',
    'on',
    'of',
    'su',
    // Talk around the name: never part of it.
    'puoi',
    'potresti',
    'riesci',
    'ad',
    'grazie',
    'cortesia',
    'piacere',
    'ok',
    'okay',
    'ciao',
    'senti',
    'allora',
    'pagina',
    'page',
    'sezione',
    'delle',
    'dei',
    'degli',
    'alle',
    'ai',
    'agli',
    'sulla',
    'sul',
    'ora',
    'adesso',
    'subito',
    'vedere',
    'aprire',
    'thanks',
  ].flatMap((p) => p.split(' ')),
);

/** The name in a sentence ("apri la trattativa Farmacia Esposito" → "Farmacia Esposito"), in the person's own spelling. */
export function nameIn(text: string): string {
  const out: string[] = [];
  const raws = text.replace(/[?!.,;:"«»“”]/g, ' ').split(/\s+/).filter(Boolean);
  for (let i = 0; i < raws.length; i++) {
    const raw = raws[i]!;
    const f = fold(raw);
    if (!f || REMOVE_FOR_NAME.has(f) || REMOVE_FOR_NAME.has(normalise(f)) || !f.replace(HESITATION, '').trim()) continue;
    // A command word cut in two by the speech engine ("tratta tive") is not a name either.
    const next = raws[i + 1] ? fold(raws[i + 1]!) : '';
    if (next && REMOVE_FOR_NAME.has(normalise(`${f} ${next}`))) {
      i++;
      continue;
    }
    out.push(raw.replace(/^['’]+|['’]+$/g, ''));
  }
  return out.join(' ').trim();
}

/** The live numbers for a page ("quante trattative?", "a che punto sono i contratti?"). */
const STATUS_BY_PLACE: Record<string, string> = {
  approvals: 'status.approvals',
  deals: 'status.deals',
  buying: 'status.deals',
  locations: 'status.shops',
  requests: 'status.supplies',
  contracts: 'status.contracts',
  deliveries: 'status.contracts',
  commissions: 'status.commissions',
  payments: 'status.commissions',
  takings: 'status.takings',
  tele: 'status.clinical',
  screenings: 'status.clinical',
  checkups: 'status.clinical',
  vision: 'status.clinical',
};

/** What a sentence asks, by rules (null: not a command; the knowledge base answers it). */
export function understand(text: string, opts: { uiLang?: Lang; lang?: Lang; ctx?: CommandContext; shopWords?: Set<string> } = {}): Understood | null {
  const lang = opts.lang ?? detectLang(text, opts.uiLang ?? 'it');
  const core = speechCore(text);
  if (!core) return null;
  const f = normalise(core, opts.shopWords);
  if (!f) return null;
  const c = (k: Concept) => hasConcept(f, k);
  const place = placeIn(f);
  // The name in the person's own spelling, without the talk around it.
  const rest = nameIn(stripTalk(text));
  const u = (intent: string): Understood => ({ intent, lang, f, place, rest });

  // Hands-free: moving the page, refreshing it, going back.
  const scroll = scrollOf(core);
  if (scroll) return { ...u('scroll'), rest: scroll };
  if (refreshOf(core)) return u('refresh');
  if (/^(?:torna |vai |go |andiamo )?(?:indietro|back)(?: alla pagina precedente| di una pagina)?$|^(?:pagina precedente|previous page|go back)$/.test(core)) return u('back');

  // A choice from the last list: "aprilo", "il secondo", "open the first one".
  if (opts.ctx?.items?.length) {
    const ord: [RegExp, number][] = [
      [/^(apri(lo|la)?|aprilo|aprila|open it|that one|quello|quella|si apri|vai|go)$/, 0],
      [/^(apri )?(il |la |the )?(primo|prima|first|1)( one)?$/, 0],
      [/^(apri )?(il |la |the )?(secondo|seconda|second|2)( one)?$/, 1],
      [/^(apri )?(il |la |the )?(terzo|terza|third|3)( one)?$/, 2],
      [/^(apri )?(il |la |the )?(quarto|quarta|fourth|4)( one)?$/, 3],
      [/^(apri )?(l |the )?(ultimo|ultima|last)( one)?$/, -1],
    ];
    const hit = ord.find(([re]) => re.test(f));
    if (hit) return { ...u('pick'), rest: String(hit[1]) };
  }

  if (c('help') || /^(aiuto|aiutami|help|help me|sos)$/.test(f)) return u('help');
  // Before the "how / what is" questions: "cosa è successo oggi?", "what's new?".
  if (/^(?:(?:cosa|che) (?:e|c e) successo|(?:che|cosa) succede|what happened|what s happening)\b/.test(f)) return u('brief');
  if (/^(?:what s new|what is new|anything new|novita)\b/.test(f)) return u('notifications');
  // "How do I…", "what is…": an explanation, not an order (the knowledge base answers).
  if (c('howto')) return null;
  if (c('readAll') || readAll(f)) return u('notifications.readAll');
  if (c('themeDark')) return u('theme.dark');
  if (c('themeLight')) return u('theme.light');
  if (c('soundOff') || soundOff(f)) return u('sound.off');
  if (c('soundOn') || soundOn(f)) return u('sound.on');
  if ((c('langEn') || c('langIt')) && /\b(passa|metti|cambia|imposta|parla|parlami|rispondi|rispondimi|switch|change|set|lingua|language|speak|answer|talk)\b/.test(f)) return u(c('langEn') ? 'lang.en' : 'lang.it');
  if (c('exit')) return u('shop.exit');
  // "Esci" alone: out of the shop when in one, otherwise the chat or the bar closes (decided with the person).
  if (/^(esci|exit|leave|esci pure)$/.test(f)) return u('exit.any');
  if (c('close')) return u('close');
  // A shop's day and numbers ("appuntamenti di oggi", "chi viene domani", "come va il negozio", "quanti pazienti"): in
  // the shop the Owner is in, or the one named.
  const namesAShop = !!opts.shopWords && f.split(' ').some((w) => opts.shopWords!.has(w));
  const dayWord = /\b(oggi|domani|today|tomorrow|stamattina|stasera|pomeriggio)\b/.test(f);
  if (!c('open') && ((place?.id === 'agenda' && (dayWord || c('count') || /\?$/.test(text.trim()))) || /\b(chi (viene|arriva)|who s coming|who is coming)\b/.test(f))) return u('shop.agenda');
  const oneShop = /\b(negozio|farmacia|shop|store|pharmacy)\b/.test(f) && !/\b(negozi|farmacie|shops|stores|rete|network)\b/.test(f);
  if (!c('enter') && !c('open') && !c('create') && ((c('brief') || c('progress')) && (oneShop || namesAShop))) return u('shop.status');
  if (!c('open') && place?.id === 'patients' && (c('count') || /\?$/.test(text.trim()))) return u('shop.status');
  if (c('brief') && !(place && place.id !== 'locations' && STATUS_BY_PLACE[place.id])) return u('brief');

  // A follow-up on the takings: "e il mese scorso?", "and in November?".
  if (opts.ctx?.intent === 'status.takings' && monthOf(f, '2000-06-01').said) return u('status.takings');

  // Entering a shop ("entra nel negozio San Gennaro", "apri la farmacia San Gennaro", "go into the Esposito shop").
  const namesShop = !!opts.shopWords && f.split(' ').some((w) => opts.shopWords!.has(w));
  if (c('enter') && (!place || place.id === 'locations' || place.id === 'shopview' || namesShop)) return u(place && place.shop && place.id !== 'locations' && namesShop ? 'navigate' : 'shop.enter');
  if (c('open') && namesShop && !c('deal') && (!place || place.id === 'locations' || place.id === 'shopview')) return u('shop.enter');
  // "Dove sono le trattative?": the page itself.
  if (place && /\b(dove|where)\b/.test(f) && !c('count')) return u('navigate');

  if (c('notif')) return u('notifications');

  // Numbers and lists.
  const asking = c('count') || c('todo') || c('progress') || /\?$/.test(text.trim());
  if (c('expiring')) return u('status.expiring');
  if (c('late')) {
    if (place && ['contracts', 'deliveries'].includes(place.id)) return u('status.contracts');
    return u('status.overdue');
  }
  if (c('alerts')) return u('status.clinical');
  if (c('money') && (!(c('open') && place) || monthOf(f, '2000-06-01').said)) return u('status.takings');
  if (place?.id === 'approvals' && (asking || !c('open'))) {
    if (asking || /approvare|approve/.test(f)) return u('status.approvals');
  }
  if (c('todo') && (!place || place.id === 'home')) return u('status.today');
  if ((asking || c('brief')) && place) {
    const k = STATUS_BY_PLACE[place.id];
    if (k && !c('open')) return u(k);
  }

  // Creating: opens the right form, ready.
  if (c('create') && !c('search')) {
    if (c('deal') || place?.id === 'buying') return u('create.deal');
    if (place?.id === 'users' || /\b(utente|persona|collega|user|person|colleague|account)\b/.test(f)) return u('create.user');
    if (place?.id === 'requests') return u('create.request');
    if (c('shopWord') || place?.id === 'locations') return u('create.shop');
  }

  if (c('search')) return u('search');
  if (c('open') && c('deal') && rest.length >= 3) return u('open.deal');

  if (place && (c('open') || onlyPlace(f, place) || (opts.shopWords && [...opts.shopWords].some((w) => has(f, w))))) return u('navigate');
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Acting

export interface RunInput {
  text: string;
  person: CommandPerson;
  userId: string;
  uiLang: Lang;
  /** The language to answer in, when already decided (speech: the microphone's language). */
  lang?: Lang;
  today: string;
  /** Hour of the day where the platform works (for "Buongiorno"). */
  hour: number;
  ctx?: CommandContext;
  call: Call;
}

const greetingFor = (lang: Lang, hour: number) => (lang === 'en' ? (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening') : hour < 13 ? 'Buongiorno' : hour < 18 ? 'Buon pomeriggio' : 'Buonasera');

let shopCache: { at: number; list: Shop[] } | null = null;
async function shopsOf(call: Call): Promise<Shop[]> {
  if (shopCache && Date.now() - shopCache.at < 60_000) return shopCache.list;
  const r = await call<{ items: Shop[] }>('GET', '/api/shop-view/shops');
  const list = r.ok ? r.data.items : [];
  shopCache = { at: Date.now(), list };
  return list;
}
export function forgetShops() {
  shopCache = null;
}

function bestShops(f: string, shops: Shop[]): { shop: Shop; score: number }[] {
  return shops
    .map((shop) => ({ shop, score: shopScore(f, shop) }))
    .filter((x) => x.score >= 0.6)
    .sort((a, b) => b.score - a.score);
}

/** Words that belong to shop names (so they are not "corrected" into command words). */
export const shopWordsFor = (call: Call) => shopWordsOf(call);
async function shopWordsOf(call: Call): Promise<Set<string>> {
  const out = new Set<string>();
  for (const s of await shopsOf(call)) for (const w of fold(`${s.name} ${s.town ?? ''}`).split(' ')) if (w.length >= 3 && !GENERIC.has(w)) out.add(w);
  return out;
}

export async function runCommand(input: RunInput): Promise<CommandReply | null> {
  const shopWords = await shopWordsOf(input.call);
  const un = understand(input.text, { uiLang: input.uiLang, lang: input.lang, ctx: input.ctx, shopWords });
  if (!un) return null;
  return act(un, input);
}

function shopChoices(shops: Shop[], lang: Lang, say: (s: Shop) => string): CommandItem[] {
  return shops
    .filter((s) => s.status !== 'closed')
    .slice(0, 6)
    .map((s) => ({ title: s.name, sub: [s.code, s.town].filter(Boolean).join(' · '), send: say(s), tone: s.status === 'active' ? undefined : ('neutral' as Tone), right: s.status === 'onboarding' ? tr(lang, 'in apertura', 'opening') : undefined }));
}

interface AgendaDay {
  items: { date: string; time: string; status: string; service: string; firstName: string | null; lastName: string | null }[];
}
interface CentreDash {
  stats: { patients: number; screeningsMonth: number; teleOpen: number; reservationsAction: number; docsRequired: number; readyForDelivery: number };
}
interface CentreCharges {
  totals: { dueCents: number; todayCents: number; monthCents: number };
}
const SERVICE_NAMES: Record<string, [string, string]> = {
  hearing_test: ['Test dell’udito', 'Hearing test'],
  vision_test: ['Test della vista', 'Eye test'],
  hearing_bundle: ['Test dell’udito + consulto', 'Hearing test + consultation'],
  vision_bundle: ['Test della vista + consulto', 'Eye test + consultation'],
  checkup: ['Screening 112', 'Screening 112'],
  consult: ['Consulto con il medico', 'Doctor consultation'],
  fitting: ['Apparecchi: prova o consegna', 'Hearing aids: fitting or delivery'],
};
const STATUS_NAMES: Record<string, [string, string]> = { arrived: ['Arrivato', 'Arrived'], done: ['Fatto', 'Done'], no_show: ['Non presentato', 'Did not come'] };
function shiftDay(day: string, k: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + k);
  return d.toISOString().slice(0, 10);
}

/** The shop a sentence is about: the one named (entered for the Owner, like the shop-view button), else the one he is in. */
async function shopFor(un: Understood, input: RunInput, say: (s: Shop) => string): Promise<{ name: string; entered: boolean } | CommandReply> {
  const { person, call } = input;
  const lang = un.lang;
  const T = (it: string, en: string) => tr(lang, it, en);
  const shops = await shopsOf(call);
  const found = bestShops(un.f, shops);
  const named = found[0] && (found.length === 1 || found[0].score - found[1]!.score >= 0.15) ? found[0].shop : null;
  if (named && !(person.inShopView && person.shopName === named.name)) {
    const r = await call('POST', '/api/shop-view', { locationId: named.id });
    if (!r.ok) return { intent: un.intent, lang, text: T(`Non riesco a entrare in **${named.name}** in questo momento. Riprova tra poco.`, `I can't get into **${named.name}** right now. Try again shortly.`) };
    return { name: named.name, entered: true };
  }
  if (person.inShopView && person.shopName) return { name: person.shopName, entered: false };
  return { intent: 'shop.choose', lang, text: found.length > 1 ? T('Ho trovato più negozi con quel nome. Quale?', 'I found more than one shop with that name. Which one?') : T('Di quale negozio?', 'Which shop?'), items: shopChoices(found.length > 1 ? found.map((x) => x.shop) : shops, lang, say) };
}

async function act(un: Understood, input: RunInput): Promise<CommandReply | null> {
  const { lang, f, place } = un;
  const { person, call } = input;
  const name = person.firstName;
  const T = (it: string, en: string) => tr(lang, it, en);
  const hour = input.hour;
  const base = { intent: un.intent, lang };

  switch (un.intent) {
    case 'pick': {
      const items = input.ctx?.items ?? [];
      const i = Number(un.rest);
      const to = i < 0 ? items[items.length - 1] : items[i];
      if (!to) return { ...base, text: T('Non trovo quella voce nell’elenco: dimmi il nome e la apro.', "I can't find that one in the list: tell me the name and I'll open it.") };
      if (to.startsWith('say:')) return runCommand({ ...input, text: to.slice(4), ctx: {} });
      return { ...base, text: T('Ecco, te la apro.', 'Here it is.'), effects: [{ type: 'navigate', to }] };
    }

    case 'help':
      return {
        ...base,
        text: T(
          `Ecco cosa puoi chiedermi, ${name || 'Miko'}, a voce o per scritto, in italiano o in inglese:\n- **Aprire una pagina**: «apri le trattative», «portami alle approvazioni»\n- **Entrare in un negozio**: «entra nel negozio San Gennaro», «torna in sede»\n- **Numeri di adesso**: «cosa devo approvare?», «quante trattative abbiamo?», «quanto abbiamo incassato questo mese?»\n- **Il punto della giornata**: «com’è andata oggi?»\n- **In un negozio**: «appuntamenti di oggi», «chi viene domani?», «come va il negozio?», «quanti pazienti abbiamo?» (anche «appuntamenti di oggi a San Gennaro»)\n- **Cercare**: «cerca Esposito», «apri la trattativa Farmacia Rossi»\n- **Preparare**: «nuova trattativa», «aggiungi un negozio», «aggiungi una persona»\n- **Aspetto**: «tema scuro», «spegni il suono di avvio»\n- **A mani libere**: «scorri giù», «torna su», «torna indietro», «aggiorna», «ripeti»\n- **Più cose insieme**: «entra nel negozio San Gennaro e poi apri l’agenda»\nCon il microfono in alto ti ascolto di continuo: dimmi un comando dopo l’altro, e «basta» quando hai finito. Le decisioni (approvare, pagare) le prendi tu: io ti porto alla pagina giusta.`,
          `Here's what you can ask me, ${name || 'Miko'}, by voice or typing, in English or Italian:\n- **Open a page**: "open the deals", "take me to approvals"\n- **Enter a shop**: "go into the San Gennaro shop", "back to head office"\n- **Live numbers**: "what do I need to approve?", "how many deals do we have?", "how much did we take this month?"\n- **Today's summary**: "how did today go?"\n- **In a shop**: "appointments today", "who's coming tomorrow?", "how is the shop doing?", "how many patients do we have?" (also "appointments today at San Gennaro")\n- **Search**: "find Esposito", "open the Farmacia Rossi deal"\n- **Get things ready**: "new deal", "add a shop", "add a person"\n- **Appearance**: "dark mode", "turn off the opening sound"\n- **Hands-free**: "scroll down", "back to the top", "go back", "refresh", "repeat"\n- **Several at once**: "go into the San Gennaro shop and then open the agenda"\nWith the microphone at the top I keep listening: one command after another, and "that's all" when you're done. Decisions (approving, paying) stay with you: I take you to the right page.`,
        ),
        suggest: [T('Com’è andata oggi?', 'How did today go?'), T('Cosa devo approvare?', 'What do I need to approve?'), T('Entra in un negozio', 'Go into a shop')],
      };

    case 'close':
      return { ...base, text: T('A dopo!', 'See you later!'), effects: [{ type: 'close' }] };
    case 'back':
      return { ...base, quiet: true, text: T('Torno alla pagina di prima.', 'Going back.'), effects: [{ type: 'back' }] };
    case 'scroll': {
      const to = un.rest as 'down' | 'up' | 'top' | 'bottom';
      const text = { down: T('Scorro giù.', 'Scrolling down.'), up: T('Scorro su.', 'Scrolling up.'), top: T('Torno in cima.', 'Back to the top.'), bottom: T('Vado in fondo.', 'To the bottom.') }[to];
      return { ...base, quiet: true, text, effects: [{ type: 'scroll', to }] };
    }
    case 'refresh':
      return { ...base, quiet: true, text: T('Pagina aggiornata.', 'Page refreshed.'), effects: [{ type: 'refresh' }] };

    case 'theme.dark':
    case 'theme.light': {
      const dark = un.intent === 'theme.dark';
      return { ...base, text: dark ? T('Fatto: tema scuro. 🌙', 'Done: dark mode. 🌙') : T('Fatto: tema chiaro. ☀️', 'Done: light mode. ☀️'), effects: [{ type: 'appearance', patch: { theme: dark ? 'dark' : 'light' } }] };
    }
    case 'sound.off':
    case 'sound.on': {
      const on = un.intent === 'sound.on';
      return {
        ...base,
        text: on ? T('Ho riacceso il suono di avvio: lo sentirai alla prossima apertura.', 'The opening sound is back on: you will hear it next time.') : T('Ho spento il suono di avvio: da ora entri senza carillon e senza il pulsante Entra.', 'Opening sound off: from now on you go straight in, no chime and no Enter button.'),
        effects: [{ type: 'appearance', patch: { sound: on ? 'on' : 'off' } }],
      };
    }
    case 'lang.en':
    case 'lang.it': {
      const en = un.intent === 'lang.en';
      return { ...base, lang: en ? 'en' : 'it', text: en ? 'Done: the platform is now in English.' : 'Fatto: la piattaforma ora è in italiano.', effects: [{ type: 'appearance', patch: { locale: en ? 'en' : 'it' } }] };
    }

    case 'exit.any':
      if (!person.inShopView) return { ...base, intent: 'close', quiet: true, text: T('A dopo!', 'See you later!'), effects: [{ type: 'close' }] };
    // falls through: in a shop, "esci" leaves it
    case 'shop.exit': {
      if (!person.inShopView) return { ...base, text: T('Sei già in sede. 🙂', "You're already at head office. 🙂"), effects: [{ type: 'navigate', to: '/hq' }] };
      const r = await call('DELETE', '/api/shop-view');
      if (!r.ok) return { ...base, text: T('Non sono riuscito a farti tornare in sede: riprova tra un attimo.', "I couldn't take you back to head office: try again in a moment.") };
      return { ...base, text: T(`Fatto: sei di nuovo in sede${person.shopName ? `, fuori da **${person.shopName}**` : ''}.`, `Done: you're back at head office${person.shopName ? `, out of **${person.shopName}**` : ''}.`), effects: [{ type: 'session' }, { type: 'navigate', to: '/hq' }] };
    }

    case 'shop.enter':
    case 'navigate': {
      const shops = await shopsOf(call);
      const found = bestShops(f, shops);
      const wantsShop = un.intent === 'shop.enter' || (place && !place.hq && !!place.shop) || (place?.shop && found.length > 0);
      if (un.intent === 'navigate' && place && !wantsShop) {
        const to = person.inShopView && place.shop ? place.shop : place.hq!;
        return { ...base, text: T(`Ecco ${place.it}.`, `Opening ${place.en}.`), effects: [{ type: 'navigate', to }] };
      }
      // A shop page, or entering a shop.
      const target = place?.shop && place.id !== 'locations' && place.id !== 'shopview' ? place : null;
      if (!found.length) {
        if (person.inShopView && target) return { ...base, text: T(`Ecco ${target.it} di **${person.shopName}**.`, `Opening ${target.en} for **${person.shopName}**.`), effects: [{ type: 'navigate', to: target.shop! }] };
        const said = un.intent === 'shop.enter' ? un.rest : '';
        const lead = said
          ? T(`Non trovo un negozio che si chiami «${said}». In quale vuoi entrare?`, `I can't find a shop called "${said}". Which one do you want?`)
          : target
            ? T(`Per aprire ${target.it} scegli prima il negozio:`, `To open ${target.en}, pick the shop first:`)
            : T('In quale negozio vuoi entrare?', 'Which shop do you want to go into?');
        const say = (s: Shop) => (target ? `${T('apri', 'open')} ${target.words[0]} ${T('di', 'of')} ${s.name}` : T(`entra nel negozio ${s.name}`, `go into the shop ${s.name}`));
        return { ...base, intent: 'shop.choose', text: lead, items: shopChoices(shops, lang, say), more: { label: T('Tutti i negozi', 'All shops'), to: '/hq/shop-view' } };
      }
      if (found.length > 1 && found[0]!.score - found[1]!.score < 0.15) {
        const say = (s: Shop) => (target ? `${T('apri', 'open')} ${target.words[0]} ${T('di', 'of')} ${s.name}` : T(`entra nel negozio ${s.name}`, `go into the shop ${s.name}`));
        return { ...base, intent: 'shop.choose', text: T('Ho trovato più negozi con quel nome. Quale?', 'I found more than one shop with that name. Which one?'), items: shopChoices(found.map((x) => x.shop), lang, say) };
      }
      const shop = found[0]!.shop;
      const to = target?.shop ?? '/centre';
      if (person.inShopView && person.shopName === shop.name) {
        return { ...base, text: target ? T(`Ecco ${target.it} di **${shop.name}**.`, `Opening ${target.en} for **${shop.name}**.`) : T(`Sei già in **${shop.name}**.`, `You're already in **${shop.name}**.`), effects: [{ type: 'navigate', to }] };
      }
      const r = await call<{ ok: boolean }>('POST', '/api/shop-view', { locationId: shop.id });
      if (!r.ok) return { ...base, text: T(`Non riesco a entrare in **${shop.name}** in questo momento. Riprova tra poco.`, `I can't get into **${shop.name}** right now. Try again shortly.`) };
      return {
        ...base,
        intent: 'shop.enter',
        text: target
          ? T(`Fatto: sei in **${shop.name}** e ti apro ${target.it}. Per tornare dimmi «torna in sede».`, `Done: you're in **${shop.name}** and here's ${target.en}. Say "back to head office" to return.`)
          : T(`Fatto: sei in **${shop.name}** e lavori come il suo personale. Per tornare dimmi «torna in sede».`, `Done: you're in **${shop.name}**, working as its staff. Say "back to head office" to return.`),
        effects: [{ type: 'session' }, { type: 'navigate', to }],
        suggest: [T('Torna in sede', 'Back to head office'), T('Apri l’agenda', 'Open the agenda')],
      };
    }

    case 'search':
    case 'open.deal': {
      const q = un.rest;
      if (q.length < 2) return { ...base, intent: 'search.ask', text: T('Cosa cerco? Dimmi un nome: un negozio, una trattativa, un comune o un numero.', 'What should I look for? Give me a name: a shop, a deal, a town or a number.') };
      const r = await call<{ results: SearchResult[] }>('GET', `/api/search?q=${encodeURIComponent(q.slice(0, 100))}`);
      let results = r.ok ? r.data.results : [];
      if (un.intent === 'open.deal') results = results.filter((x) => x.type === 'deal');
      if (!results.length) {
        return {
          ...base,
          text: T(
            `Non trovo niente per «${q}». Prova con il nome del negozio, il comune o il numero della trattativa.`,
            `Nothing found for "${q}". Try the shop's name, the town or the deal number.`,
          ),
          suggest: [T('Apri le trattative', 'Open the deals'), T('Apri i negozi', 'Open the shops')],
        };
      }
      if (results.length === 1 || (un.intent === 'open.deal' && fold(results[0]!.title) === fold(q))) {
        const x = results[0]!;
        return { ...base, text: T(`Ecco **${x.title}**.`, `Here's **${x.title}**.`), effects: [{ type: 'navigate', to: x.link }] };
      }
      const kind: Record<string, [string, string]> = { deal: ['Trattativa', 'Deal'], party: ['Persona o società', 'Party'], site: ['Sede di una trattativa', 'Site'], location: ['Negozio', 'Shop'], supply: ['Richiesta', 'Request'], user: ['Persona', 'Person'] };
      return {
        ...base,
        text: T(`Ho trovato **${results.length}** risultati per «${q}». Quale apro?`, `I found **${results.length}** results for "${q}". Which one?`),
        items: results.slice(0, 6).map((x) => ({ title: x.title, sub: `${(kind[x.type] ?? ['', ''])[lang === 'en' ? 1 : 0]} · ${x.subtitle}`, to: x.link })),
      };
    }

    case 'create.deal':
      return { ...base, text: T('Ti apro il modulo per una nuova trattativa: bastano nome, comune e tipo di attività.', 'Opening the form for a new deal: name, town and type of business are enough.'), effects: [{ type: 'navigate', to: '/hq/deals?new=1' }] };
    case 'create.shop':
      return { ...base, text: T('Ti apro **Nuovo negozio**: scegli se aggiungerlo tu o mandargli un invito.', 'Opening **New shop**: add it yourself or send them an invitation.'), effects: [{ type: 'navigate', to: '/hq/locations?new=1' }] };
    case 'create.user':
      return { ...base, text: T('Ti apro **Aggiungi una persona** in Utenti e accessi.', 'Opening **Add a person** in Users and access.'), effects: [{ type: 'navigate', to: '/hq/users?new=1' }] };
    case 'create.request':
      return { ...base, text: T('Ti apro una nuova richiesta di materiale per un negozio.', 'Opening a new materials request for a shop.'), effects: [{ type: 'navigate', to: '/hq/requests?new=1' }] };

    case 'notifications': {
      const r = await call<{ items: CommandNote[]; unread: number }>('GET', '/api/notifications');
      if (!r.ok) return null;
      const unread = r.data.items.filter((n) => !n.readAt);
      if (!unread.length) return { ...base, text: T('Nessuna notifica nuova: sei in pari. ✅', 'No new notifications: you are all caught up. ✅') };
      return {
        ...base,
        text: T(`Hai **${plural(r.data.unread, 'notifica nuova', 'notifiche nuove')}**. Le più recenti:`, `You have **${plural(r.data.unread, 'new notification', 'new notifications')}**. The latest:`),
        notes: unread.slice(0, 5),
        suggest: [T('Segna tutte come lette', 'Mark all as read')],
      };
    }

    case 'notifications.readAll': {
      const r = await call<{ unread: number }>('GET', '/api/notifications');
      const n = r.ok ? r.data.unread : 0;
      if (!n) return { ...base, text: T('Non ci sono notifiche da segnare: sono già tutte lette.', 'Nothing to mark: they are all read already.') };
      return {
        ...base,
        text: T(`Segno come lette **${plural(n, 'notifica', 'notifiche')}**?`, `Mark **${plural(n, 'notification', 'notifications')}** as read?`),
        confirm: { token: ask(input.userId, 'notifications.readAll', lang), title: T('Segna tutte come lette', 'Mark all as read'), detail: T('Restano nella campanella, solo senza il pallino.', 'They stay in the bell, just without the dot.'), confirmLabel: T('Sì, segna', 'Yes, mark them'), cancelLabel: T('No', 'No') },
      };
    }

    case 'status.approvals': {
      const home = await call<Home>('GET', '/api/home');
      if (!home.ok) return null;
      const a = home.data.awaiting;
      if (!a.length) return { ...base, text: T(`Nessuna approvazione ti aspetta, ${name || 'Miko'}: tutto in ordine. ✅`, `Nothing is waiting for your approval, ${name || 'Miko'}. All clear. ✅`), more: { label: T('Apri le approvazioni', 'Open approvals'), to: '/hq/approvals' } };
      const oldest = a[0]!;
      const many = a.length >= 8 ? T('almeno 8', 'at least 8') : String(a.length);
      return {
        ...base,
        text: T(
          `Hai **${many} ${a.length === 1 ? 'approvazione' : 'approvazioni'}** in attesa. La più vecchia è **${oldest.name}** (versione ${oldest.versionNo}${oldest.amountCents ? `, ${money(oldest.amountCents, lang)}` : ''}), in attesa ${relativeDays(oldest.createdAt, lang)}.`,
          `You have **${many} ${a.length === 1 ? 'approval' : 'approvals'}** waiting. The oldest is **${oldest.name}** (version ${oldest.versionNo}${oldest.amountCents ? `, ${money(oldest.amountCents, lang)}` : ''}), waiting ${relativeDays(oldest.createdAt, lang)}.`,
        ),
        items: a.slice(0, 6).map((x) => ({ title: `${x.name} · v${x.versionNo}`, sub: x.number, right: x.amountCents ? money(x.amountCents, lang) : undefined, to: `/hq/approvals?version=${x.versionId}` })),
        more: { label: T('Apri le approvazioni', 'Open approvals'), to: '/hq/approvals' },
        suggest: [T('Trattative in ritardo', 'Overdue deals'), T('Com’è andata oggi?', 'How did today go?')],
      };
    }

    case 'status.overdue': {
      const home = await call<Home>('GET', '/api/home');
      if (!home.ok) return null;
      const o = home.data.overdue;
      if (!o.length) return { ...base, text: T('Nessuna trattativa in ritardo: tutte le prossime azioni sono in tempo. 👍', 'No overdue deals: every next action is on time. 👍'), more: { label: T('Apri le acquisizioni', 'Open acquisitions'), to: '/hq/buying' } };
      return {
        ...base,
        text:
          o.length === 1
            ? T('C’è **1 trattativa in ritardo** sulla prossima azione:', '**1 deal is overdue** on its next action:')
            : T(`Ci sono **${o.length} trattative in ritardo** sulla prossima azione. Eccole, dalla più indietro:`, `**${o.length} deals are overdue** on their next action. Most overdue first:`),
        items: o.slice(0, 6).map((d) => ({ title: d.name, sub: [d.nextActionText, d.ownerName].filter(Boolean).join(' · '), right: relativeDays(d.nextActionDue, lang), tone: 'danger' as Tone, to: `/hq/deals/${d.id}` })),
        more: { label: T('Apri le acquisizioni', 'Open acquisitions'), to: '/hq/buying' },
        suggest: [T('Cosa devo approvare?', 'What do I need to approve?')],
      };
    }

    case 'status.expiring': {
      const home = await call<Home>('GET', '/api/home');
      if (!home.ok) return null;
      const e = home.data.expiring;
      if (!e.length) return { ...base, text: T('Nessuna offerta in scadenza nei prossimi giorni.', 'No offers expiring in the coming days.') };
      return {
        ...base,
        text: T(`**${plural(e.length, 'offerta scade', 'offerte scadono')}** a breve:`, `**${plural(e.length, 'offer expires', 'offers expire')}** soon:`),
        items: e.map((x) => ({ title: `${x.name} · v${x.versionNo}`, sub: x.number, right: new Date(x.validUntil).toLocaleDateString(lang === 'en' ? 'en-GB' : 'it-IT', { day: 'numeric', month: 'short' }), tone: 'warning' as Tone, to: `/hq/deals/${x.id}?tab=offers` })),
      };
    }

    case 'status.today': {
      const home = await call<Home>('GET', '/api/home');
      if (!home.ok) return null;
      const h = home.data;
      const parts: string[] = [];
      if (h.awaiting.length) parts.push(T(`**${plural(h.awaiting.length, 'approvazione', 'approvazioni')}** da decidere`, `**${plural(h.awaiting.length, 'approval', 'approvals')}** to decide`));
      if (h.overdue.length) parts.push(T(`**${plural(h.overdue.length, 'trattativa', 'trattative')}** in ritardo`, `**${plural(h.overdue.length, 'deal', 'deals')}** overdue`));
      if (h.contracts?.toReview) parts.push(T(`**${plural(h.contracts.toReview, 'contratto', 'contratti')}** da controllare`, `**${plural(h.contracts.toReview, 'contract', 'contracts')}** to review`));
      if (h.supplies?.toDecide) parts.push(T(`**${plural(h.supplies.toDecide, 'richiesta', 'richieste')}** di materiale da decidere`, `**${plural(h.supplies.toDecide, 'materials request', 'materials requests')}** to decide`));
      const lead = parts.length ? T(`Oggi ti aspettano ${parts.join(', ')}.`, `Today you have ${parts.join(', ')}.`) : T('Niente di urgente oggi: nessuna decisione in attesa. ✅', 'Nothing urgent today: no decisions waiting. ✅');
      const next = h.myActions.slice(0, 5);
      return {
        ...base,
        text: next.length ? `${lead}\n${T('Le tue prossime azioni:', 'Your next actions:')}` : lead,
        items: next.map((d) => ({ title: d.nextActionText ?? d.name, sub: d.name, right: d.nextActionDue ? new Date(d.nextActionDue).toLocaleDateString(lang === 'en' ? 'en-GB' : 'it-IT', { day: 'numeric', month: 'short' }) : undefined, tone: d.nextActionDue && new Date(d.nextActionDue).getTime() < Date.now() ? ('danger' as Tone) : undefined, to: `/hq/deals/${d.id}` })),
        suggest: [T('Cosa devo approvare?', 'What do I need to approve?'), T('Com’è andata oggi?', 'How did today go?')],
      };
    }

    case 'status.deals': {
      const [buy, home] = await Promise.all([call<Buying>('GET', '/api/buying'), call<Home>('GET', '/api/home')]);
      if (!buy.ok) return null;
      const c = buy.data.counts;
      const s = c.byStep;
      const steps = [
        [s.registration, T('nuovi da guardare', 'new to look at')],
        [s.evaluation, T('in valutazione', 'in evaluation')],
        [s.mandate, T('al mandato', 'at the mandate')],
        [s.financial, T('sui numeri', 'on the numbers')],
        [s.agreement, T('all’accordo', 'at the agreement')],
      ].filter(([n]) => Number(n) > 0) as [number, string][];
      const overdue = home.ok ? home.data.overdue.length : 0;
      return {
        ...base,
        text: T(
          `Stai acquisendo **${plural(c.active, 'negozio', 'negozi')}**${steps.length ? `: ${steps.map(([n, l]) => `${n} ${l}`).join(', ')}` : ''}.${c.attention ? ` **${c.attention}** ${c.attention === 1 ? 'chiede' : 'chiedono'} attenzione.` : ''}${c.doneThisYear ? ` Quest’anno ne hai già chiusi **${c.doneThisYear}**. 🎉` : ''}`,
          `You're acquiring **${plural(c.active, 'shop', 'shops')}**${steps.length ? `: ${steps.map(([n, l]) => `${n} ${l}`).join(', ')}` : ''}.${c.attention ? ` **${c.attention}** need${c.attention === 1 ? 's' : ''} attention.` : ''}${c.doneThisYear ? ` You've already closed **${c.doneThisYear}** this year. 🎉` : ''}`,
        ),
        cards: [
          { label: T('In corso', 'In progress'), value: String(c.active), to: '/hq/buying' },
          { label: T('Da guardare', 'Need attention'), value: String(c.attention), tone: c.attention ? 'warning' : undefined, to: '/hq/buying?view=attention' },
          { label: T('In ritardo', 'Overdue'), value: String(overdue), tone: overdue ? 'danger' : undefined, to: '/hq/buying?view=attention' },
          { label: T('Conclusi quest’anno', 'Closed this year'), value: String(c.doneThisYear), tone: c.doneThisYear ? 'success' : undefined, to: '/hq/buying?view=done' },
        ],
        more: { label: T('Apri le acquisizioni', 'Open acquisitions'), to: '/hq/buying' },
        suggest: overdue ? [T('Quali sono in ritardo?', 'Which are overdue?')] : undefined,
      };
    }

    case 'status.shops': {
      const home = await call<Home>('GET', '/api/home');
      if (!home.ok || !home.data.shops) return null;
      const s = home.data.shops;
      const active = s.active ?? 0;
      const opening = s.onboarding ?? 0;
      const suspended = s.suspended ?? 0;
      return {
        ...base,
        text: T(
          `Nella rete ci sono **${plural(active, 'negozio aperto', 'negozi aperti')}**${opening ? ` e **${opening} in apertura**` : ''}${suspended ? `; ${suspended} ${suspended === 1 ? 'è sospeso' : 'sono sospesi'}` : ''}.`,
          `The network has **${plural(active, 'open shop', 'open shops')}**${opening ? ` and **${opening} opening**` : ''}${suspended ? `; ${suspended} suspended` : ''}.`,
        ),
        cards: [
          { label: T('Aperti', 'Open'), value: String(active), tone: 'success', to: '/hq/locations' },
          { label: T('In apertura', 'Opening'), value: String(opening), tone: opening ? 'accent' : undefined, to: '/hq/locations' },
        ],
        more: { label: T('Apri i negozi', 'Open shops'), to: '/hq/locations' },
        suggest: [T('Entra in un negozio', 'Go into a shop')],
      };
    }

    case 'status.supplies': {
      const home = await call<Home>('GET', '/api/home');
      if (!home.ok || !home.data.supplies) return null;
      const s = home.data.supplies;
      const total = s.toDecide + s.toShip + s.issues;
      return {
        ...base,
        text: total
          ? T(
              `Richieste di materiale: **${s.toDecide} da decidere**, **${s.toShip} da spedire**${s.issues ? ` e **${s.issues} con un problema** di consegna` : ''}.`,
              `Materials requests: **${s.toDecide} to decide**, **${s.toShip} to ship**${s.issues ? ` and **${s.issues} with a delivery problem**` : ''}.`,
            )
          : T('Nessuna richiesta di materiale in attesa. ✅', 'No materials requests waiting. ✅'),
        cards: [
          { label: T('Da decidere', 'To decide'), value: String(s.toDecide), tone: s.toDecide ? 'accent' : undefined, to: '/hq/requests' },
          { label: T('Da spedire', 'To ship'), value: String(s.toShip), to: '/hq/requests' },
          { label: T('Problemi', 'Problems'), value: String(s.issues), tone: s.issues ? 'danger' : undefined, to: '/hq/requests' },
        ],
        more: { label: T('Apri le richieste', 'Open requests'), to: '/hq/requests' },
      };
    }

    case 'status.contracts': {
      const home = await call<Home>('GET', '/api/home');
      if (!home.ok || !home.data.contracts) return null;
      const c = home.data.contracts;
      return {
        ...base,
        text: T(
          `Contratti ODIENS: **${c.toReview} da controllare**${c.docsRequired ? `, ${c.docsRequired} in attesa di documenti` : ''}, ${c.inProgress} in lavorazione${c.delayed ? ` e **${plural(c.delayed, 'consegna', 'consegne')} in ritardo**` : ''}.`,
          `ODIENS contracts: **${c.toReview} to review**${c.docsRequired ? `, ${c.docsRequired} waiting for documents` : ''}, ${c.inProgress} in progress${c.delayed ? ` and **${plural(c.delayed, 'late delivery', 'late deliveries')}**` : ''}.`,
        ),
        cards: [
          { label: T('Da controllare', 'To review'), value: String(c.toReview), tone: c.toReview ? 'accent' : undefined, to: '/hq/reservations' },
          { label: T('In lavorazione', 'In progress'), value: String(c.inProgress), to: '/hq/deliveries' },
          { label: T('Consegne in ritardo', 'Late deliveries'), value: String(c.delayed), tone: c.delayed ? 'danger' : undefined, to: '/hq/deliveries' },
        ],
        more: { label: T('Apri l’ufficio contratti', 'Open the contracts office'), to: '/hq/reservations' },
      };
    }

    case 'status.commissions': {
      const home = await call<Home>('GET', '/api/home');
      if (!home.ok || !home.data.commissions) return null;
      const c = home.data.commissions;
      return {
        ...base,
        text: T(
          `Provvigioni: **${c.toApprove} da approvare** (${money(c.toApproveCents, lang)})${c.readyToPay ? `, **${money(c.readyCents, lang)} pronti da pagare** a ${plural(c.readyToPay, 'negozio', 'negozi')}` : ''}${c.awaitingCents ? ` e ${money(c.awaitingCents, lang)} in attesa del bonifico` : ''}. Le approvi tu dalla pagina.`,
          `Commissions: **${c.toApprove} to approve** (${money(c.toApproveCents, lang)})${c.readyToPay ? `, **${money(c.readyCents, lang)} ready to pay** to ${plural(c.readyToPay, 'shop', 'shops')}` : ''}${c.awaitingCents ? ` and ${money(c.awaitingCents, lang)} waiting for the transfer` : ''}. You approve them on the page.`,
        ),
        cards: [
          { label: T('Da approvare', 'To approve'), value: money(c.toApproveCents, lang), tone: c.toApprove ? 'accent' : undefined, to: '/hq/commissions' },
          { label: T('Pronti da pagare', 'Ready to pay'), value: money(c.readyCents, lang), to: '/hq/commissions/payments' },
        ],
        more: { label: T('Apri le provvigioni', 'Open commissions'), to: '/hq/commissions' },
      };
    }

    case 'status.takings': {
      const { month, said } = monthOf(f, input.today);
      const r = await call<Takings>('GET', `/api/hq/telemed/summary?month=${month}`);
      if (!r.ok) return null;
      const t = r.data.totals;
      const when = said ? monthName(month, lang) : T('questo mese', 'this month');
      if (!t.totalCents) return { ...base, text: T(`Per ${when} non c’è ancora nessun incasso di telemedicina registrato.`, `No telemedicine takings recorded for ${when} yet.`), more: { label: T('Apri gli incassi', 'Open takings'), to: '/hq/telemedicina' } };
      const top = r.data.rows.filter((x) => x.totalCents > 0).slice(0, 3);
      const list = (xs: [number, string, string][]) => {
        const parts = xs.filter(([n]) => n > 0).map(([n, one, many]) => plural(n, one, many));
        return parts.length ? `${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} ${lang === 'en' ? 'and' : 'e'} ${parts[parts.length - 1]}` : parts[0]}.` : '';
      };
      const what = {
        it: list([[t.tests, 'test', 'test'], [t.bundles, 'test con consulto', 'test con consulto'], [t.areas, 'area di Screening 112', 'aree di Screening 112'], [t.consults, 'consulto', 'consulti']]).replace(/^./, (c) => c.toUpperCase()),
        en: list([[t.tests, 'test', 'tests'], [t.bundles, 'test with consultation', 'tests with consultation'], [t.areas, 'Screening 112 area', 'Screening 112 areas'], [t.consults, 'consultation', 'consultations']]).replace(/^./, (c) => c.toUpperCase()),
      };
      return {
        ...base,
        text: T(
          `${said ? `A ${when}` : 'Questo mese'} la telemedicina vale **${money(t.totalCents, lang)}**: **${money(t.paidCents, lang)} incassati**${t.dueCents ? ` e ${money(t.dueCents, lang)} ancora da incassare` : ', tutto incassato'}. ${what.it}${top[0] ? ` Il negozio più attivo è **${top[0].name}** (${money(top[0].totalCents, lang)}).` : ''}`,
          `${said ? `In ${when}` : 'This month'} telemedicine is worth **${money(t.totalCents, lang)}**: **${money(t.paidCents, lang)} collected**${t.dueCents ? ` and ${money(t.dueCents, lang)} still to collect` : ', all collected'}. ${what.en}${top[0] ? ` The busiest shop is **${top[0].name}** (${money(top[0].totalCents, lang)}).` : ''}`,
        ),
        cards: [
          { label: T('Totale', 'Total'), value: money(t.totalCents, lang), to: '/hq/telemedicina' },
          { label: T('Incassato', 'Collected'), value: money(t.paidCents, lang), tone: 'success', to: '/hq/telemedicina' },
          { label: T('Da incassare', 'To collect'), value: money(t.dueCents, lang), tone: t.dueCents ? 'warning' : undefined, to: '/hq/telemedicina' },
        ],
        items: top.length > 1 ? top.map((x, i) => ({ title: `${i + 1}. ${x.name}`, right: money(x.totalCents, lang), to: '/hq/telemedicina' })) : undefined,
        more: { label: T('Apri gli incassi', 'Open takings'), to: '/hq/telemedicina' },
        suggest: said ? undefined : [T('E il mese scorso?', 'And last month?')],
      };
    }

    case 'status.clinical': {
      const [home, alerts] = await Promise.all([call<Home>('GET', '/api/home'), call<{ items?: unknown[] }>('GET', '/api/hq/checkups?alerts=only')]);
      if (!home.ok || !home.data.care) return null;
      const c = home.data.care;
      const list = alerts.ok ? ((alerts.data as { items?: unknown[] }).items ?? []) : [];
      const n = list.length;
      return {
        ...base,
        text: T(
          `Area clinica: **${plural(c.teleWaiting, 'consulto', 'consulti')} da programmare**${c.teleScheduled ? `, ${c.teleScheduled} in programma` : ''}. Questo mese **${plural(c.screeningsMonth, 'AUDIOTEST', 'AUDIOTEST')}** completati${c.referMonth ? `, ${c.referMonth} da approfondire` : ''}.${n ? ` **${plural(n, 'Screening 112', 'Screening 112')}** con avvisi rossi da guardare.` : ''}`,
          `Clinical area: **${plural(c.teleWaiting, 'consultation', 'consultations')} to schedule**${c.teleScheduled ? `, ${c.teleScheduled} scheduled` : ''}. This month **${plural(c.screeningsMonth, 'AUDIOTEST', 'AUDIOTESTs')}** completed${c.referMonth ? `, ${c.referMonth} to look into` : ''}.${n ? ` **${plural(n, 'Screening 112 check-up', 'Screening 112 check-ups')}** with red warnings to look at.` : ''}`,
        ),
        cards: [
          { label: T('Consulti da programmare', 'Consults to schedule'), value: String(c.teleWaiting), tone: c.teleWaiting ? 'accent' : undefined, to: '/hq/tele' },
          { label: T('AUDIOTEST del mese', 'AUDIOTESTs this month'), value: String(c.screeningsMonth), to: '/hq/screenings' },
          { label: T('Avvisi Screening 112', 'Screening 112 warnings'), value: String(n), tone: n ? 'danger' : undefined, to: '/hq/screening112' },
        ],
        more: { label: T('Apri l’area clinica', 'Open the clinical area'), to: '/hq/tele' },
      };
    }

    case 'shop.agenda':
    case 'shop.status': {
      const agenda = un.intent === 'shop.agenda';
      const where = await shopFor(un, input, (sh) => (agenda ? T(`appuntamenti di oggi a ${sh.name}`, `appointments today at ${sh.name}`) : T(`come va ${sh.name}`, `how is ${sh.name} doing`)));
      if ('text' in where) return where;
      const enterFx: CommandEffect[] = where.entered ? [{ type: 'session' }] : [];
      if (agenda) {
        const tomorrow = /\b(domani|tomorrow)\b/.test(f);
        const day = tomorrow ? shiftDay(input.today, 1) : input.today;
        const r = await call<AgendaDay>('GET', `/api/centre/agenda?day=${day}`);
        if (!r.ok) return null;
        const list = r.data.items.filter((x) => x.date === day && x.status !== 'cancelled').sort((a, b) => a.time.localeCompare(b.time));
        const when = tomorrow ? T('Domani', 'Tomorrow') : T('Oggi', 'Today');
        const to = `/centre/agenda?day=${day}`;
        const fx: CommandEffect[] = [...enterFx, ...(where.entered ? [{ type: 'navigate' as const, to }] : [])];
        if (!list.length) return { ...base, text: T(`${when} a **${where.name}** non ci sono appuntamenti.`, `${when} there are no appointments at **${where.name}**.`), effects: fx, more: { label: T('Apri l’Agenda', 'Open the Calendar'), to } };
        const done = list.filter((x) => x.status === 'arrived' || x.status === 'done').length;
        const first = list[0]!.time.slice(0, 5);
        const lastT = list[list.length - 1]!.time.slice(0, 5);
        return {
          ...base,
          text: T(
            `${when} a **${where.name}** ${list.length === 1 ? `c’è **1 appuntamento**, alle ${first}` : `ci sono **${list.length} appuntamenti**, dalle ${first} alle ${lastT}`}.${done ? ` ${plural(done, 'paziente è già arrivato', 'pazienti sono già arrivati')}.` : ''}`,
            `${when} **${where.name}** has ${list.length === 1 ? `**1 appointment**, at ${first}` : `**${list.length} appointments**, from ${first} to ${lastT}`}.${done ? ` ${plural(done, 'patient has', 'patients have')} already arrived.` : ''}`,
          ),
          items: list.slice(0, 6).map((x) => ({
            title: `${x.time.slice(0, 5)} · ${[x.firstName, x.lastName].filter(Boolean).join(' ') || T('Paziente', 'Patient')}`,
            sub: SERVICE_NAMES[x.service]?.[lang === 'en' ? 1 : 0] ?? x.service,
            right: x.status === 'booked' ? undefined : (STATUS_NAMES[x.status]?.[lang === 'en' ? 1 : 0] ?? x.status),
            tone: x.status === 'no_show' ? ('warning' as Tone) : x.status === 'arrived' || x.status === 'done' ? ('success' as Tone) : undefined,
            to,
          })),
          more: { label: T('Apri l’Agenda', 'Open the Calendar'), to },
          effects: fx,
          suggest: tomorrow ? undefined : [T('E domani?', 'And tomorrow?')],
        };
      }
      const [dash, money2] = await Promise.all([call<CentreDash>('GET', '/api/centre/dashboard'), call<CentreCharges>('GET', '/api/centre/telemed/charges')]);
      if (!dash.ok) return null;
      const st = dash.data.stats;
      const tt = money2.ok ? money2.data.totals : null;
      const parts = {
        it: [
          `**${plural(st.patients, 'paziente', 'pazienti')}**`,
          `${plural(st.screeningsMonth, 'screening', 'screening')} questo mese`,
          st.teleOpen ? `${plural(st.teleOpen, 'consulto', 'consulti')} di teleaudiologia aperti` : '',
        ].filter(Boolean),
        en: [`**${plural(st.patients, 'patient', 'patients')}**`, `${plural(st.screeningsMonth, 'screening', 'screenings')} this month`, st.teleOpen ? `${plural(st.teleOpen, 'teleaudiology consultation', 'teleaudiology consultations')} open` : ''].filter(Boolean),
      };
      const todo = {
        it: [st.reservationsAction ? `${plural(st.reservationsAction, 'contratto ODIENS da sistemare', 'contratti ODIENS da sistemare')}${st.docsRequired ? ` (${st.docsRequired} con documenti chiesti dalla sede)` : ''}` : '', st.readyForDelivery ? `${plural(st.readyForDelivery, 'consegna pronta', 'consegne pronte')} da fare` : ''].filter(Boolean),
        en: [st.reservationsAction ? `${plural(st.reservationsAction, 'ODIENS contract to fix', 'ODIENS contracts to fix')}${st.docsRequired ? ` (${st.docsRequired} with documents asked for by head office)` : ''}` : '', st.readyForDelivery ? `${plural(st.readyForDelivery, 'delivery', 'deliveries')} ready to hand over` : ''].filter(Boolean),
      };
      const join = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} ${lang === 'en' ? 'and' : 'e'} ${xs[xs.length - 1]}` : (xs[0] ?? ''));
      const moneyLine = tt
        ? T(` Telemedicina: ${money(tt.monthCents, lang)} questo mese${tt.dueCents ? `, ${money(tt.dueCents, lang)} da incassare` : ''}.`, ` Telemedicine: ${money(tt.monthCents, lang)} this month${tt.dueCents ? `, ${money(tt.dueCents, lang)} to collect` : ''}.`)
        : '';
      return {
        ...base,
        intent: 'shop.status',
        text: T(
          `**${where.name}**: ${join(parts.it)}.${todo.it.length ? ` Da fare: ${join(todo.it)}.` : ' Niente in sospeso.'}${moneyLine}`,
          `**${where.name}**: ${join(parts.en)}.${todo.en.length ? ` To do: ${join(todo.en)}.` : ' Nothing pending.'}${moneyLine}`,
        ),
        cards: [
          { label: T('Pazienti', 'Patients'), value: String(st.patients), to: '/centre/patients' },
          { label: T('Screening del mese', 'Screenings this month'), value: String(st.screeningsMonth), to: '/centre/audiotest' },
          { label: T('Contratti da sistemare', 'Contracts to fix'), value: String(st.reservationsAction), tone: st.reservationsAction ? 'warning' : undefined, to: '/centre/reservations' },
          ...(tt ? [{ label: T('Da incassare', 'To collect'), value: money(tt.dueCents, lang), tone: tt.dueCents ? ('warning' as Tone) : undefined, to: '/centre/incassi' }] : []),
        ],
        more: { label: T('Apri la Dashboard del negozio', 'Open the shop dashboard'), to: '/centre' },
        effects: [...enterFx, ...(where.entered ? [{ type: 'navigate' as const, to: '/centre' }] : [])],
        suggest: [T('Appuntamenti di oggi', 'Appointments today'), T('Torna in sede', 'Back to head office')],
      };
    }

    case 'brief': {
      // In a shop, "com'è andata oggi?" is about that shop (the whole network when the sentence says so).
      if (person.inShopView && person.shopName && !/\b(rete|sede|network|negozi|shops|tutti|everything|head office)\b/.test(f)) return act({ ...un, intent: 'shop.status' }, input);
      const { month } = monthOf('', input.today);
      const [home, buy, takings] = await Promise.all([call<Home>('GET', '/api/home'), call<Buying>('GET', '/api/buying'), call<Takings>('GET', `/api/hq/telemed/summary?month=${month}`)]);
      if (!home.ok) return null;
      const h = home.data;
      const lines: string[] = [];
      const hello = `${greetingFor(lang, hour)}${name ? `, ${name}` : ''}! ${T('Ecco il punto di oggi:', "Here's today's picture:")}`;
      const decisions = h.awaiting.length;
      lines.push(
        decisions
          ? T(`**${plural(decisions, 'approvazione', 'approvazioni')}** ${decisions === 1 ? 'aspetta' : 'aspettano'} una tua decisione.`, `**${plural(decisions, 'approval', 'approvals')}** ${decisions === 1 ? 'is' : 'are'} waiting for your decision.`)
          : T('Nessuna approvazione in attesa.', 'No approvals waiting.'),
      );
      if (buy.ok) {
        const c = buy.data.counts;
        lines.push(T(`Stai acquisendo **${plural(c.active, 'negozio', 'negozi')}**${h.overdue.length ? `, **${h.overdue.length}** con un’azione in ritardo` : ', tutti in tempo'}.`, `You're acquiring **${plural(c.active, 'shop', 'shops')}**${h.overdue.length ? `, **${h.overdue.length}** with an overdue action` : ', all on time'}.`));
      }
      if (h.contracts && (h.contracts.toReview || h.contracts.delayed)) lines.push(T(`Ufficio contratti: **${h.contracts.toReview} da controllare**${h.contracts.delayed ? `, ${plural(h.contracts.delayed, 'consegna', 'consegne')} in ritardo` : ''}.`, `Contracts office: **${h.contracts.toReview} to review**${h.contracts.delayed ? `, ${plural(h.contracts.delayed, 'late delivery', 'late deliveries')}` : ''}.`));
      if (h.care?.teleWaiting) lines.push(T(`**${plural(h.care.teleWaiting, 'consulto', 'consulti')}** di teleaudiologia da programmare.`, `**${plural(h.care.teleWaiting, 'teleaudiology consultation', 'teleaudiology consultations')}** to schedule.`));
      if (h.supplies?.toDecide) lines.push(T(`**${plural(h.supplies.toDecide, 'richiesta', 'richieste')}** di materiale da decidere.`, `**${plural(h.supplies.toDecide, 'materials request', 'materials requests')}** to decide.`));
      if (takings.ok && takings.data.totals.totalCents) lines.push(T(`Telemedicina questo mese: **${money(takings.data.totals.totalCents, lang)}**, di cui ${money(takings.data.totals.paidCents, lang)} già incassati.`, `Telemedicine this month: **${money(takings.data.totals.totalCents, lang)}**, ${money(takings.data.totals.paidCents, lang)} already collected.`));
      return {
        ...base,
        text: `${hello}\n${lines.map((l) => `- ${l}`).join('\n')}`,
        cards: [
          { label: T('Da approvare', 'To approve'), value: String(decisions), tone: decisions ? 'accent' : undefined, to: '/hq/approvals' },
          { label: T('In ritardo', 'Overdue'), value: String(h.overdue.length), tone: h.overdue.length ? 'danger' : undefined, to: '/hq/buying?view=attention' },
          ...(h.contracts ? [{ label: T('Contratti da controllare', 'Contracts to review'), value: String(h.contracts.toReview), tone: h.contracts.toReview ? ('accent' as Tone) : undefined, to: '/hq/reservations' }] : []),
          ...(takings.ok ? [{ label: T('Telemedicina del mese', 'Telemedicine this month'), value: money(takings.data.totals.totalCents, lang), to: '/hq/telemedicina' }] : []),
        ],
        suggest: [decisions ? T('Cosa devo approvare?', 'What do I need to approve?') : T('Quante trattative abbiamo?', 'How many deals do we have?'), h.overdue.length ? T('Trattative in ritardo', 'Overdue deals') : T('Quanto abbiamo incassato?', 'How much did we take?')],
      };
    }
  }
  return null;
}

/** "Sì" to a confirmation card: does it, as the person (same session, same permissions). */
export async function confirmCommand(token: string, userId: string, yes: boolean, call: Call): Promise<CommandReply> {
  const p = pending.get(token);
  const lang: Lang = p?.lang ?? 'it';
  const T = (it: string, en: string) => tr(lang, it, en);
  if (!p || p.userId !== userId || p.expires < Date.now()) {
    return { intent: 'confirm.expired', lang, text: T('Questa richiesta è scaduta: ridimmela e la rifaccio.', 'That request has expired: ask me again and I will do it.') };
  }
  pending.delete(token);
  if (!yes) return { intent: 'confirm.no', lang, text: T('Va bene, non faccio niente.', "Okay, I won't do anything.") };
  if (p.action === 'notifications.readAll') {
    const r = await call('POST', '/api/notifications/read', {});
    if (!r.ok) return { intent: 'confirm.failed', lang, text: T('Non ci sono riuscito, riprova tra un attimo.', "That didn't work, try again in a moment.") };
    return { intent: 'notifications.readAll.done', lang, text: T('Fatto: tutte le notifiche sono segnate come lette. ✅', 'Done: all notifications are marked as read. ✅'), effects: [{ type: 'session' }] };
  }
  return { intent: 'confirm.unknown', lang, text: T('Non so più cosa dovevo fare: ridimmelo.', 'I lost track of that: ask me again.') };
}

/** The closest commands to a sentence nobody understood (for a kind "did you mean…?"). */
// ---------------------------------------------------------------------------------------------------------------
// The nearest command: when no rule fits, the sentence is compared with everything Oto can do, word by word (typos
// and word endings forgiven). Clearly one: done. Probably one: "Intendevi «…»?" ("sì" does it). Otherwise the closest
// few are offered.

interface Candidate {
  /** What it does (the intent the sentence below is understood as). */
  intent: string;
  /** The sentence that does it, in both languages (said to Oto when chosen). */
  it: string;
  en: string;
  /** Words that name it (any one is needed). */
  keys: string[];
  /** Words that fit it (help, never enough alone). */
  also?: string[];
  /** The pages it is about: a page and its numbers are the same thing ("apri le richieste" / "ci sono richieste?"). */
  family: string[];
  /** The page's own name, in both languages ("provvigioni", "commissions"): saying it points here first. */
  names?: string[];
}

const words = (list: string[]) => [...new Set(list.flatMap((p) => fold(p).split(' ')).filter((w) => w.length >= 3 && !FILLER.has(w)))];

const PLACE_KEY_SKIP: Record<string, string[]> = { settings: ['firma', 'poteri', 'approvazione', 'regole'], rules: ['regole'], shopview: ['entra'] };

let CANDIDATES: Candidate[] | null = null;
export function candidates(): Candidate[] {
  if (CANDIDATES) return CANDIDATES;
  const out: Candidate[] = [];
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  for (const pl of PLACES) {
    if (pl.id === 'appearance' || pl.id === 'security') continue;
    // Words that belong to another page's job are not this page's name ("poteri di firma" in Settings).
    const skip = PLACE_KEY_SKIP[pl.id] ?? [];
    const names = words([pl.words[0]!, pl.en.replace(/^(the|your)\s+/i, '')]).filter((w) => !['and', 'the', 'your', 'shop', 'head'].includes(w));
    out.push({ intent: 'navigate', it: `Apri ${pl.it}`, en: `Open ${pl.en}`, keys: words(pl.words).filter((w) => !skip.includes(w)), also: words(['pagina', 'sezione', 'page', 'vai', 'apri', 'mostra', 'open', 'show']), family: [pl.id], names });
  }
  const FAMILY: Record<string, string[]> = {
    'status.approvals': ['approvals'],
    'status.overdue': ['deals', 'buying'],
    'status.expiring': ['deals', 'approvals'],
    'status.deals': ['deals', 'buying'],
    'status.shops': ['locations'],
    'status.supplies': ['requests'],
    'status.contracts': ['contracts', 'deliveries'],
    'status.commissions': ['commissions', 'payments'],
    'status.takings': ['takings'],
    'status.clinical': ['tele', 'screenings', 'checkups', 'vision'],
    'create.deal': ['deals'],
    'create.shop': ['locations'],
    'create.user': ['users'],
  };
  const add = (intent: string, it: string, en: string, keys: string[], also: string[] = []) => out.push({ intent, it, en, keys: words(keys), also: words(also), family: FAMILY[intent] ?? [intent] });
  add('status.approvals', 'Cosa devo approvare?', 'What do I need to approve?', ['approvare', 'approvazioni', 'approvazione', 'approve', 'approvals', 'firmare', 'via libera', 'autorizzare', 'authorise', 'sign off'], ['attesa', 'devo', 'decidere', 'waiting', 'pending', 'need']);
  add('status.overdue', 'Quali trattative sono in ritardo?', 'Which deals are overdue?', ['ritardo', 'ritardi', 'ferme', 'bloccate', 'scadute', 'overdue', 'late', 'stuck', 'delayed'], ['trattative', 'deals', 'azioni']);
  add('status.expiring', 'Quali offerte stanno scadendo?', 'Which offers are expiring?', ['scadenza', 'scadono', 'scadendo', 'expiring', 'expire'], ['offerte', 'offers', 'lettere']);
  add('status.today', 'Cosa mi aspetta oggi?', "What's waiting for me today?", ['aspetta', 'impegni', 'fare oggi', 'todo', 'tasks', 'waiting'], ['oggi', 'today', 'giornata']);
  add('status.deals', 'Quante trattative abbiamo?', 'How many deals do we have?', ['trattative', 'acquisizioni', 'pipeline', 'deals', 'acquisitions'], ['quante', 'numero', 'many', 'punto', 'stato', 'andamento']);
  add('status.shops', 'Quanti negozi sono aperti?', 'How many shops are open?', ['negozi', 'farmacie', 'punti vendita', 'shops', 'stores'], ['aperti', 'attivi', 'quanti', 'open', 'active', 'many']);
  add('status.supplies', 'Ci sono richieste di materiale?', 'Any materials requests?', ['richieste', 'materiale', 'materiali', 'toner', 'ordini', 'spedire', 'supplies', 'requests', 'materials', 'orders'], ['negozi', 'shops']);
  add('status.contracts', 'Ci sono contratti da controllare?', 'Any contracts to check?', ['contratti', 'prenotazioni', 'consegne', 'odiens', 'contracts', 'reservations', 'deliveries'], ['controllare', 'documenti', 'check', 'documents']);
  add('status.commissions', 'Provvigioni da approvare', 'Commissions to approve', ['provvigioni', 'pagamenti', 'bonifici', 'commissions', 'payouts', 'transfers'], ['approvare', 'pagare', 'approve', 'pay']);
  add('status.takings', 'Quanto abbiamo incassato questo mese?', 'How much did we take this month?', ['incassato', 'incassi', 'soldi', 'guadagnato', 'fatturato', 'ricavi', 'euro', 'telemedicina', 'takings', 'money', 'revenue', 'earned', 'income'], ['mese', 'month', 'oggi', 'today']);
  add('status.clinical', 'Ci sono avvisi clinici?', 'Any clinical alerts?', ['avvisi', 'allarmi', 'clinici', 'clinica', 'consulti', 'teleaudiologia', 'screening', 'referti', 'alerts', 'clinical', 'consults'], ['medico', 'doctor']);
  add('brief', 'Com’è andata oggi?', 'How did today go?', ['riepilogo', 'riassunto', 'situazione', 'panoramica', 'giornata', 'andata', 'punto', 'problemi', 'sistemare', 'numeri', 'messi', 'summary', 'overview', 'recap', 'briefing', 'problems', 'issues', 'numbers'], ['oggi', 'today', 'rete', 'network']);
  add('notifications', 'Ho notifiche?', 'Any notifications?', ['notifiche', 'notifica', 'novita', 'messaggi', 'campanella', 'notifications', 'messages', 'bell'], ['nuove', 'new', 'leggi', 'read']);
  add('help', 'Cosa puoi fare?', 'What can you do?', ['comandi', 'aiuto', 'help', 'commands', 'capacita'], ['puoi', 'fare', 'can']);
  add('shop.agenda', 'Appuntamenti di oggi', 'Appointments today', ['appuntamenti', 'appuntamento', 'calendario', 'prenotati', 'visite', 'appointments', 'appointment', 'bookings'], ['oggi', 'domani', 'today', 'tomorrow', 'agenda']);
  add('shop.status', 'Come va il negozio?', 'How is the shop doing?', ['pazienti', 'patients', 'clienti'], ['negozio', 'farmacia', 'shop', 'numeri', 'situazione', 'quanti', 'many']);
  add('shop.enter', 'Entra in un negozio', 'Go into a shop', ['entra', 'entrare', 'dentro', 'enter', 'inside', 'vista negozio', 'shop view'], ['negozio', 'farmacia', 'shop', 'store']);
  add('shop.exit', 'Torna in sede', 'Back to head office', ['sede', 'head office', 'headquarters', 'esci', 'uscire', 'leave'], ['torna', 'back', 'centrale']);
  add('create.deal', 'Nuova trattativa', 'New deal', ['trattativa', 'deal'], ['nuova', 'nuovo', 'crea', 'aggiungi', 'new', 'add', 'create']);
  add('create.shop', 'Aggiungi un negozio', 'Add a shop', ['negozio', 'farmacia', 'shop', 'store'], ['nuovo', 'aggiungi', 'crea', 'new', 'add', 'create']);
  add('create.user', 'Aggiungi una persona', 'Add a person', ['persona', 'utente', 'collega', 'dipendente', 'person', 'user', 'colleague', 'staff'], ['nuovo', 'nuova', 'aggiungi', 'invita', 'new', 'add', 'invite']);
  add('theme.dark', 'Tema scuro', 'Dark mode', ['scuro', 'notte', 'nero', 'dark', 'night'], ['tema', 'schermo', 'theme', 'mode']);
  add('theme.light', 'Tema chiaro', 'Light mode', ['chiaro', 'giorno', 'bianco', 'light', 'day'], ['tema', 'schermo', 'theme', 'mode']);
  add('sound.off', 'Spegni il suono di avvio', 'Turn off the opening sound', ['suono', 'carillon', 'musica', 'musichetta', 'sound', 'chime'], ['spegni', 'togli', 'off']);
  CANDIDATES = out;
  return out;
}

/** Whether a word said fits a word of a command (same word, same root, or a slip of a letter or two). */
function fits(w: string, k: string): boolean {
  if (w === k) return true;
  const short = Math.min(w.length, k.length);
  // Same root: "richiesto" / "richieste", "firma" / "firmare" (not "settimana" / "settings").
  const root = Math.min(6, short);
  if (short >= 5 && w.slice(0, root) === k.slice(0, root) && Math.abs(w.length - k.length) <= 4) return true;
  if (short >= 4) return editDistance(w, k, 2) <= (short >= 9 ? 2 : 1);
  return false;
}

export interface Guess {
  /** The command to do now (clearly the one). */
  act?: Candidate;
  /** The command to offer as "Intendevi…?" (probably the one). */
  ask?: Candidate;
  /** The closest commands, best first. */
  near: Candidate[];
}

/** The nearest commands to a sentence the rules did not understand (null: nothing near, or a "how do I" question). */
export function guessCommand(text: string, opts: { shopWords?: Set<string> } = {}): Guess | null {
  const core = speechCore(text);
  if (!core) return null;
  // Filler words stay as they are (never "corrected" into a command word: "stuff" is not "staff").
  const f = normalise(core, new Set([...(opts.shopWords ?? []), ...LEAD_WORDS, ...NEUTRAL]));
  if (hasConcept(f, 'howto')) return null;
  // Words about when or which ("della settimana", "this month", "nuovi") do not name a command: left out.
  const said = f.split(' ').filter((w) => w.length >= 3 && !FILLER.has(w) && !/^\d+$/.test(w) && !LEAD_WORDS.has(w) && !NEUTRAL.has(w));
  if (!said.length) return null;
  // Adding something needs a word for adding ("utenti attivi" is not "add a user").
  const creating = hasConcept(f, 'create');
  const all = candidates().filter((c) => creating || !c.intent.startsWith('create.'));
  // A word that names many commands ("negozi") says less than one that names a single one ("bonifici").
  const weight = said.map((w) => {
    const n = all.filter((c) => c.keys.some((k) => fits(w, k))).length;
    return n ? 1 / Math.sqrt(n) : 0.6;
  });
  const total = weight.reduce((a, b) => a + b, 0);
  const scored = all
    .map((c) => {
      let got = 0;
      let keyHits = 0;
      let named = false;
      said.forEach((w, i) => {
        if (c.keys.some((k) => fits(w, k))) {
          got += weight[i]!;
          keyHits++;
          // The page's own name ("provvigioni" for Commissions, not for its Payments sub-page).
          if (c.names?.some((n) => fits(w, n))) named = true;
        } else if (c.also?.some((k) => fits(w, k))) got += weight[i]! * 0.5;
      });
      return { c, score: keyHits ? Math.min(1, got / total) + (named && c.intent === 'navigate' ? 0.12 : 0) : 0 };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  const same = (a: Candidate, b: Candidate) => a.family.some((x) => b.family.includes(x));
  // A page and its numbers about equally near: the numbers when the sentence asks, the page when it says "open".
  if (scored[1] && same(scored[0]!.c, scored[1].c) && scored[0]!.score - scored[1].score < 0.08) {
    const opening = hasConcept(f, 'open');
    const pick = scored.slice(0, 2).find((x) => (x.c.intent === 'navigate') === opening && (opening || x.c.intent.startsWith('status.')));
    if (pick && pick !== scored[0]) scored.splice(scored.indexOf(pick), 1), scored.unshift(pick);
  }
  const [top, ...rest] = scored;
  const second = rest.find((x) => !same(x.c, top!.c));
  const gap = top!.score - (second?.score ?? 0);
  // The closest few, one per page.
  const near: Candidate[] = [];
  for (const x of scored) if (x.score >= 0.3 && near.length < 3 && !near.some((n) => same(n, x.c))) near.push(x.c);
  if (top!.score >= 0.75 && gap >= 0.2) return { act: top!.c, near };
  if (top!.score >= 0.45 && gap >= 0.1) return { ask: top!.c, near };
  return near.length ? { near } : null;
}
const NEUTRAL = new Set(
  'oggi ieri domani settimana mese anno giorno giorni stamattina stasera adesso ora today yesterday tomorrow week month year day days now this that these those questa questo questi queste quella quello quelli quelle mio mia miei mie my our nostro nostra nostri nostre tutti tutte all every ultimo ultima ultimi last scorso scorsa previous'.split(' '),
);
const LEAD_WORDS = new Set('oto otto ok okay dai allora ora adesso per favore please can you could would puoi potresti mi me ehi hey and then poi vorrei voglio fammi dimmi dammi sapere quella quello cosa cose qualcosa thing things something the stuff about regarding riguardo circa roba tipo'.split(' '));

export function nearCommands(text: string, lang: Lang): string[] {
  const f = fold(text);
  const out: string[] = [];
  const add = (it: string, en: string) => out.push(tr(lang, it, en));
  const place = placeIn(normalise(text));
  if (place) {
    if (place.hq || place.shop) add(`Apri ${place.it}`, `Open ${place.en}`);
    if (['deals', 'buying'].includes(place.id)) add('Quante trattative abbiamo?', 'How many deals do we have?');
    if (place.id === 'approvals') add('Cosa devo approvare?', 'What do I need to approve?');
    if (place.id === 'takings') add('Quanto abbiamo incassato questo mese?', 'How much did we take this month?');
  }
  if (/negozi|shop|store|farmacia/.test(f)) add('Entra in un negozio', 'Go into a shop');
  for (const [it, en] of [
    ['Com’è andata oggi?', 'How did today go?'],
    ['Cosa devo approvare?', 'What do I need to approve?'],
    ['Cosa puoi fare?', 'What can you do?'],
  ] as const)
    if (out.length < 3 && !out.includes(tr(lang, it, en))) add(it, en);
  return out.slice(0, 3);
}
