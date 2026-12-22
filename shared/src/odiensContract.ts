/**
 * The ODIENS contract's own words (2027 form "Commissione di prenotazione e acquisto apparecchi acustici"), shown to the
 * patient on the screen before each signature and printed on the PDF, word for word as on the paper.
 */

export const CONDITIONS: string[] = [
  '1) Previa Consulenza con il Tecnico Audioprotesista la Società si riserva il diritto di accettare le proposte di commissione entro e non oltre sette giorni dalla sottoscrizione. In caso di diniego esso sarà comunicato anche telefonicamente, mentre il silenzio varrà come assenso alla proposta;',
  '2) La presente richiesta di commissione diviene vincolante per l’acquirente anche nel caso in cui la venditrice non possa rispettare i termini di consegna per fatto a lei non imputabile;',
  '3) La vendita si intende effettuata con patto di riservato dominio per cui nel caso di pagamento rateale il bene diverrà dell’acquirente solo con il versamento dell’ultima rata;',
  '4) Il contraente è obbligato a comunicare alla venditrice qualsiasi cambiamento di indirizzo e di contatto;',
  '5) In caso di pagamento rateale, la morosità nel pagamento anche di una sola rata comporterà la decadenza dal beneficio del termine ai sensi e per gli effetti di cui all’art. 1186 c.c.. In tal caso la venditrice sarà abilitata a procedere per il recupero forzoso della rata scaduta e del capitale residuo;',
  '6) Il cliente sottoscrivendo il presente prende atto che l’apparecchio protesico sarà efficace solo se si seguiranno le procedure di adattamento graduale indicate nel Modulo Riabilitazione compilato dall’Audioprotesista. Le eventuali modifiche successive alla protesizzazione ritenute opportune dall’Audioprotesista rientrano nelle normali procedure di personalizzazione dell’apparecchio medesimo;',
  '7) Personalizzazione Protesi - Con la sottoscrizione del presente contratto le protesi commissionate vengono affidate alla ODIENS SRL per la personalizzazione;',
  '8) Il paziente, con la sottoscrizione del presente atto, trattandosi di dispositivo medico personalizzato soggetto a normativa del Ministero della Sanità potrà utilizzare il presidio protesico solo ed esclusivamente per se stesso. Il periodo di riabilitazione audioprotesico è strettamente legato alla situazione ipoacusica del paziente, il quale si obbliga ad eseguire le procedure graduali di adattamento precisate dalla ODIENS SRL al fine di conseguire il risultato ottimale;',
  '9) Ricevo gli apparecchi acustici sopra descritti con mia piena soddisfazione e sotto la mia esclusiva responsabilità;',
  '10) Per i contratti negoziati fuori dai locali commerciali il consumatore ha diritto di recedere dal contratto senza specificare il motivo entro il termine di quattordici giorni lavorativi da comunicarsi mediante lettera raccomandata con avviso di ricevimento. In tal caso il compratore dovrà rimborsare le sole spese vive sostenute e documentate in tal periodo dalla fornitrice ed a seguito della impronta presa al momento della sottoscrizione della proposta contrattuale. La somma sin da ora si quantifica nell’importo pari al 30% del prezzo pattuito per la vendita.',
  '11) Il Foro competente per qualsiasi controversia sarà quello di Napoli;',
  '12) Per quanto altro qui non previsto le parti si richiamano al codice civile e al codice del consumatore.',
];
export const APPROVE_ALL = 'Ai sensi e per gli effetti di cui all’art. 1341 approvo specificatamente le norme contenute negli artt. 1,2,3,4,5,6,7,8,9,10,11,12.';
export const APPROVE_7_10 = 'Dichiaro di aver preso visione e di approvare specificatamente le clausole 7 e 10 delle condizioni generali di vendita';
export const PRIVACY = 'Il Consumatore autorizza ODIENS SRL al trattamento dei dati come per legge';
export const FINANCE_CLAUSE =
  'Se il pagamento avviene tramite finanziaria il Cliente, in caso di mancata accettazione della stessa per cause a noi non imputabili, si impegna a concordare con la ODIENS SRL, entro e non oltre 5 gg. dalla mancata accettazione, una diversa forma di pagamento tra quelle predisposte dall’azienda.';

/** What the patient reads before each signature line. */
export const SIGNATURE_TEXTS = {
  clause7: [CONDITIONS[6]!],
  conditions: [...CONDITIONS, APPROVE_ALL],
  clauses7and10: [CONDITIONS[6]!, CONDITIONS[9]!, APPROVE_7_10],
  privacy: [PRIVACY],
  financing: [FINANCE_CLAUSE],
} as const;
