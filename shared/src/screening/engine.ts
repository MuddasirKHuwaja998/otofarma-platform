// @ts-nocheck
/* eslint-disable */
/**
 * Screening 112 · engine (Otofarma Screening 112, Rev.05, by Ing. Miko Cataldo, December 2026).
 *
 * This is Miko's own logic, taken unchanged from his offline app: the 112 tests, their questions and forms, who each
 * test is for, the calculations, the readings, the charts and the reference sources. Only his screens were left out
 * (the platform has its own). Do not edit by hand: a new revision of his app replaces this file as a whole.
 * The typed entry point is ./index.ts.
 */
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn2, res) =>
  function __init() {
    return (fn2 && (res = (0, fn2[__getOwnPropNames(fn2)[0]])((fn2 = 0))), res);
  };
var __export = (target, all) => {
  for (var name in all) __defProp(target, name, { get: all[name], enumerable: true });
};
function add(k3, a3, name, kind, min, desc, info3, ref3, fields, example, entry) {
  extra[k3] = {
    a: a3,
    name,
    kind,
    min,
    desc,
    info: info3,
    ref: ref3,
    note: entry.warning || "Prova illustrativa per adulti. Usa dati di fantasia e porta gli esiti al medico.",
    links: entry.links || [],
    tags: entry.tags || "",
  };
  extraForms[k3] = fields;
  extraExamples[k3] = example;
  extraInfo[k3] = entry;
}
function extraRule(k3, d4) {
  if (k3 === "M06" && d4.moderate + d4.intense > 10080) return "La somma supera i minuti di una settimana. Controlla le durate.";
  if (k3 === "C03" && d4.tc <= d4.hdl) return "Il totale deve essere superiore all’HDL. Controlla che il prelievo sia lo stesso.";
  if (k3 === "B03" && d4.site === 0 && yes(["leg", "bend", "move"], d4))
    return "Hai indicato assenza di fastidio e un disturbo della schiena. Rivedi le risposte.";
  return "";
}
function extraSolve(k3, d4, fmt2) {
  const meta = extraInfo[k3],
    fields = fieldsFor(k3, d4);
  const item = (f4) => (f4.choices ? f4.choices.find((c4) => c4[0] === d4[f4.key])[1] : fmt2(d4[f4.key], Number.isInteger(d4[f4.key]) ? 0 : 2) + " " + f4.unit);
  const ynFields = fields.filter((f4) => f4.yn);
  const tally = (fs3) => [0, 1, 2].map((n4) => fs3.filter((f4) => d4[f4.key] === n4).length);
  const [no3, count, unknown] = tally(ynFields);
  const mentions = ynFields.filter((f4) => d4[f4.key] === 1).map((f4) => f4.short.toLowerCase());
  const info3 = mentions.length
    ? "La scheda riporta " + mentions.join(", ") + "."
    : no3
      ? "Tra le risposte disponibili non ci sono segnalazioni per le voci elencate."
      : "Gli aspetti indicati restano da chiarire.";
  const line3 = info3 + (unknown && no3 + count ? " Qualche risposta è incerta." : "");
  const rs3 = fields.map((f4) => [f4.short || f4.label, item(f4)]);
  const chartRow = (label, value, total2, pretty = String(value)) => ({ label, value, total: total2, pretty: String(pretty) });
  const proportions = (pairs, unit) =>
    pairs.map(([s3, n4]) => chartRow(s3, n4, Math.max(1, ...pairs.map(([, v4]) => v4)), fmt2(n4, Number.isInteger(n4) ? 0 : 1) + " " + unit));
  const graph = (title, caption, rows) => ({ title, caption, rows });
  const ans = [
    chartRow("Sì", count, ynFields.length),
    chartRow("No", no3, ynFields.length),
    ...(unknown ? [chartRow("Non so", unknown, ynFields.length)] : []),
  ];
  const result = (label, value, unit, rows, title, summary, action2, plot, refs = [], alert = meta.alert?.(d4) || "") => ({
    label,
    value: String(value),
    unit,
    rows,
    text: meta.note,
    alert,
    plot,
    refs,
    interpretation: {
      title,
      summary,
      action: alert ? "Segui l’indicazione evidenziata e mostra questa scheda al professionista." : action2,
      short: meta.short,
    },
    basis: { brief: meta.brief, note: meta.note, ticks: null, value: null },
  });
  if (k3 === "M05") {
    const convert = (x4) => (d4.scale === 0 ? [x4, 0.09148 * x4 + 2.152] : [(x4 - 2.152) / 0.09148, x4]);
    const [now, pct2] = convert(d4.scale ? d4.ap : d4.ac);
    const [old, oldPct] = d4.prior ? convert(d4.scale ? d4.pp : d4.pc) : [null, null];
    const pairs = [...(d4.prior ? [["Precedente", oldPct]] : []), ["Attuale", pct2]];
    const rows = [
      ["Glicata attuale · IFCC", fmt2(now) + " mmol/mol"],
      ["Glicata attuale · NGSP", fmt2(pct2, 1) + "%"],
      ...(d4.prior
        ? [
            ["Glicata precedente · IFCC", fmt2(old) + " mmol/mol"],
            ["Glicata precedente · NGSP", fmt2(oldPct, 1) + "%"],
          ]
        : []),
    ];
    const diff = Number((pct2 - oldPct).toFixed(1));
    const outcome = d4.prior
      ? diff === 0
        ? "Stabile a una cifra decimale"
        : (diff > 0 ? "Aumento di " : "Calo di ") + fmt2(Math.abs(diff), 1) + " punti %"
      : "Due unità di misura";
    return result(
      "Glicata · NGSP",
      fmt2(pct2, 1),
      "%",
      rows,
      outcome,
      "Il valore attuale equivale a " + fmt2(now) + " mmol/mol." + (d4.prior ? " " + outcome + "." : ""),
      "Confronta le date dei prelievi e concorda con il medico il tuo obiettivo personale.",
      graph(
        "La glicata nel tempo",
        "Le barre usano la stessa unità. Ogni misura descrive l’andamento della glicemia negli ultimi mesi.",
        pairs.map(([l4, n4]) => chartRow(l4, n4, Math.max(10, pct2, oldPct || 0), fmt2(n4, 1) + "%")),
      ),
      [
        d4.scale ? "Convertita" : "Da referto",
        d4.scale ? "Da referto" : "Convertita",
        d4.scale ? "Convertita" : "Da referto",
        d4.scale ? "Da referto" : "Convertita",
      ],
    );
  }
  if (k3 === "M06") {
    const total2 = d4.moderate + 2 * d4.intense;
    return result(
      "Attività moderata equivalente",
      fmt2(total2),
      "min",
      rs3,
      total2 >= 150 ? "Da 150 minuti equivalenti" : "Fino a 149 minuti equivalenti",
      "Hai registrato " + total2 + " minuti equivalenti e " + d4.strength + " giorni di esercizi di forza.",
      "Definisci insieme al medico attività adatte alla mobilità e alla forma fisica. Anche piccole quantità di movimento contano.",
      graph("Il movimento nella settimana", "Ogni minuto intenso equivale a circa due minuti moderati. Le barre mostrano il contributo di ciascuna attività.", [
        chartRow("Moderata", d4.moderate, Math.max(150, total2), d4.moderate + " min"),
        chartRow("Intensa × 2", 2 * d4.intense, Math.max(150, total2), 2 * d4.intense + " min"),
      ]),
      ["Minuti in 7 giorni", "Minuti in 7 giorni", "Almeno 2 giorni"],
    );
  }
  if (k3 === "C02") {
    const band = d4.pulse < 60 ? "Sotto la fascia abituale" : d4.pulse > 100 ? "Sopra la fascia abituale" : "Nella fascia abituale";
    return result(
      "Frequenza a riposo",
      d4.pulse,
      "bpm",
      rs3,
      d4.rhythm === 1 ? "Ritmo riferito irregolare" : band,
      "La frequenza è " + d4.pulse + " battiti al minuto. " + band + ". Ritmo riferito " + rs3[1][1].toLowerCase() + ".",
      d4.rhythm === 1 || d4.palp === 1 || d4.pulse < 60 || d4.pulse > 100
        ? "Condividi prontamente il dato con il medico, soprattutto se nuovo o associato a disturbi."
        : "Annota frequenza, orario e circostanze per il prossimo controllo.",
      graph(
        "Quanti battiti in un minuto",
        "Le tre barre confrontano la misura con i due estremi della fascia abituale a riposo.",
        proportions(
          [
            ["Il tuo polso", d4.pulse],
            ["Estremo basso", 60],
            ["Estremo alto", 100],
          ],
          "bpm",
        ),
      ),
      ["60–100 bpm a riposo", "Osservazione personale", "Sintomo riferito"],
      d4.palp === 1 || d4.rhythm === 1 || d4.pulse > 100 || d4.pulse < 60 ? meta.warning : "",
    );
  }
  if (k3 === "C03") {
    const non = d4.tc - d4.hdl;
    return result(
      "Colesterolo non HDL",
      fmt2(non, 1),
      "mg/dL",
      [...rs3, ["Non HDL calcolato", fmt2(non, 1) + " mg/dL"]],
      "Profilo del prelievo",
      "Tolto l’HDL, rimangono " + fmt2(non, 1) + " mg/dL di colesterolo nelle altre particelle.",
      "Condividi il profilo completo con il medico per capire quale obiettivo è adatto a te.",
      graph(
        "Come si divide il totale",
        "Il totale comprende la parte HDL e la parte non HDL. Le due componenti sommate danno il valore del prelievo.",
        proportions(
          [
            ["Totale", d4.tc],
            ["HDL", d4.hdl],
            ["Non HDL", non],
          ],
          "mg/dL",
        ),
      ),
      ["Intervallo del laboratorio", "Intervallo del laboratorio", "Totale meno HDL"],
    );
  }
  if (k3 === "K02") {
    const raw = (100 * d4.albumin) / d4.urineCr;
    const cls = raw < 30 ? "A1" : raw <= 300 ? "A2" : "A3";
    const value = raw > 0 && raw < 0.01 ? "< 0,01" : raw < 30 && raw >= 29.995 ? "< 30" : raw > 300 && raw < 300.005 ? "> 300" : fmt2(raw, 2);
    const chartVal = raw > 300 ? Math.ceil(raw / 100) * 100 : 300;
    return result(
      "Rapporto albumina / creatinina",
      value,
      "mg/g",
      rs3,
      "Fascia di albuminuria " + cls,
      "Il rapporto nel campione rientra nella fascia " + cls + ". È un dato complementare alla filtrazione stimata dal sangue.",
      raw >= 30
        ? "Condividi il referto con il medico per confermare il risultato, di solito su un campione delle prime urine del mattino."
        : "Confronta il risultato con il medico insieme alla filtrazione e agli esami precedenti.",
      graph("Albumina nel campione", "Le barre confrontano il rapporto calcolato con i due punti di passaggio delle fasce KDIGO.", [
        chartRow("Rapporto", raw, chartVal, value),
        chartRow("Inizio A2", 30, chartVal, "30 mg/g"),
        chartRow("Fine A2", 300, chartVal, "300 mg/g"),
      ]),
      ["Albumina nelle urine", "Creatinina nelle urine"],
    );
  }
  if (k3 === "G05") {
    const bins = [0, 1, 2, 3].map((n4) => fields.filter((f4) => d4[f4.key] === n4).length);
    return result(
      "Attività con aiuto personale",
      bins[2],
      "su 6",
      rs3,
      bins[2] ? "Aiuto personale riferito" : bins[3] ? "Profilo parziale" : "Autonomia riferita",
      "Per " +
        bins[2] +
        " attività è indicato l’aiuto di una persona. In " +
        bins[1] +
        " attività usi un ausilio. Restano da valutare " +
        bins[3] +
        " attività.",
      "Concorda con il medico e con chi ti assiste quali attività rendere più semplici e sicure.",
      graph(
        "Autonomia e supporti",
        "Ogni barra conta le attività svolte nella stessa modalità. Usare un ausilio è distinto dal ricevere aiuto personale.",
        bins.map((v4, i4) => chartRow(["Da solo", "Con ausilio", "Con aiuto", "Da valutare"][i4], v4, 6)),
      ),
    );
  }
  if (k3 === "GP1") {
    return result(
      "Evacuazioni in 7 giorni",
      d4.stools,
      "volte",
      rs3,
      d4.stools < 3 ? "Meno di tre evacuazioni" : "Ritmo settimanale",
      "Nella settimana hai registrato " + d4.stools + " evacuazioni. " + line3,
      "Confronta il ritmo attuale con quello abituale e riferisci al medico cambiamenti persistenti o fastidi.",
      graph("Come funziona l’intestino", "Le barre riassumono le tre risposte su consistenza, sforzo e sensazione di svuotamento.", ans),
      ["Frequenza settimanale"],
    );
  }
  if (k3 === "V04") {
    const right = ynFields.slice(0, 2),
      left = ynFields.slice(2);
    return result(
      "Aspetti della griglia riferiti",
      count,
      "su 4",
      rs3,
      count ? "Cambiamenti da verificare" : unknown ? "Osservazione parziale" : "Nessuna variazione riferita",
      line3,
      meta.action,
      graph(
        meta.title,
        meta.caption,
        ["Destro", "Sinistro"].map((l4, i4) => {
          const a3 = tally(i4 ? left : right);
          return chartRow(l4, a3[1], 2, a3[2] ? a3[1] + " sì, " + a3[2] + " incerti" : a3[1] + " su 2");
        }),
      ),
    );
  }
  if (k3 === "UR2" && d4.leak === 0) {
    return result(
      "Perdite nella vita quotidiana",
      "Nessuna",
      "",
      rs3,
      "Nessuna perdita riferita",
      "Hai risposto di non avere perdite involontarie. Le domande sulle circostanze sono state omesse.",
      "Se i sintomi cambiano, annota orari e circostanze per parlarne con il medico.",
      graph("Il controllo della vescica", "Hai risposto alla domanda sulle perdite. Le altre voci si applicano in caso di episodi.", ans),
      ["Osservazione personale"],
    );
  }
  if (k3 === "UR2" && d4.leak === 1) {
    const [none, n4, u4] = tally(ynFields.slice(1));
    return result(
      "Situazioni con perdite",
      n4,
      "su 4",
      rs3,
      "Perdite riferite",
      "Sono segnalate perdite involontarie. " +
        (n4 ? "Circostanze indicate, " + mentions.slice(1).join(", ") + "." : "Da chiarire in quali circostanze compaiono."),
      meta.action,
      graph(meta.title, meta.caption, [chartRow("Sì", n4, 4), chartRow("No", none, 4), chartRow("Non so", u4, 4)]),
    );
  }
  return result(
    "Risposte affermative",
    count,
    "su " + ynFields.length,
    rs3,
    count ? "Aspetti da approfondire" : unknown ? "Voci da chiarire" : "Nessuna voce segnalata",
    line3,
    meta.action,
    graph(meta.title, meta.caption, ans),
  );
}
var yn, choice, num, nhs, niddk, yes, extra, extraForms, extraExamples, extraInfo, urgentEye, urgentBreath, diabetes, activity, fieldsFor;
var init_extra = __esm({
  "../../../sites/otofarma-screening/dist/extra.js"() {
    yn = (key, label, short, opts2 = {}) => ({
      key,
      label,
      short,
      choices: [
        [0, "No"],
        [1, "Sì"],
        [2, "Non so"],
      ],
      compact: true,
      yn: true,
      ...opts2,
    });
    choice = (key, label, short, values, opts2 = {}) => ({ key, label, short, choices: values.map((v4, i4) => [i4, v4]), ...opts2 });
    num = (key, label, unit, min, max, ex, whole = false, opts2 = {}) => ({ key, label, unit, min, max, ex, whole, ...opts2 });
    nhs = "https://www.nhs.uk/";
    niddk = "https://www.niddk.nih.gov/health-information/";
    yes = (keys, d4) => keys.some((k3) => d4[k3] === 1);
    extra = {};
    extraForms = {};
    extraExamples = {};
    extraInfo = {};
    urgentEye = "Se la vista cambia improvvisamente, vedi lampi o compare una nuova zona mancante, chiedi subito assistenza oculistica.";
    urgentBreath = "Con grave difficoltà respiratoria, dolore toracico o una crisi in peggioramento, interrompi la prova e chiama il 112.";
    diabetes = choice("dm", "Hai già una diagnosi di diabete?", "Diabete noto", ["No", "Sì", "Non so"], { compact: true });
    add(
      "U06",
      "ear",
      "Rumore e ascolto sicuro",
      "Abitudini",
      1,
      "Osserva l’uso delle cuffie e l’esposizione a suoni intensi.",
      "Pensa a una settimana abituale. Il telefono non misura il livello sonoro.",
      ["OMS · Ascolto sicuro", "https://www.who.int/news-room/questions-and-answers/item/deafness-and-hearing-loss-safe-listening"],
      [
        [
          "Ascolto e protezioni",
          yn("volume", "In cuffia superi di solito il 60% del volume?", "Volume oltre il 60%"),
          yn("breaks", "Ascolti a lungo senza fare pause?", "Ascolto senza pause"),
          yn("noise", "Frequenti luoghi rumorosi senza protezioni?", "Rumori intensi senza protezioni"),
          yn("ring", "Dopo il rumore avverti fischi o udito ovattato?", "Fischi o udito ovattato"),
        ],
      ],
      { volume: 0, breaks: 1, noise: 0, ring: 0 },
      {
        title: "Le abitudini di ascolto",
        caption: "Le barre riassumono quattro aspetti tra volume, pause e protezione dai rumori.",
        brief: "Volume fino al 60% · OMS",
        note: "Il 60% è un suggerimento pratico per regolare il dispositivo. Contano anche durata e intensità del suono.",
        action: "Fai pause frequenti e scegli un volume confortevole. Per fischi persistenti o difficoltà di ascolto, concorda un controllo uditivo.",
        short: "Proteggere l’udito",
        warning: "In caso di calo improvviso dell’udito chiedi subito una valutazione medica.",
      },
    );
    add(
      "V03",
      "eye",
      "Secchezza e fastidio oculare",
      "Sintomi",
      1,
      "Descrivi come stanno gli occhi durante la lettura e l’uso di schermi.",
      "Considera gli ultimi sette giorni e indica anche eventuali fastidi legati alle lenti.",
      ["NHS · Occhio secco", nhs + "symptoms/dry-eyes/"],
      [
        [
          "Comfort degli occhi",
          yn("dry", "Senti bruciore o sabbia negli occhi?", "Bruciore o sabbia"),
          yn("screen", "Il fastidio aumenta leggendo o usando schermi?", "Disturbo con gli schermi"),
          yn("tears", "Gli occhi lacrimano più del solito?", "Lacrimazione"),
          yn("red", "Hai un occhio rosso doloroso o rosso mentre usi lenti a contatto?", "Rossore con dolore o lenti"),
        ],
      ],
      { dry: 1, screen: 1, tears: 0, red: 0 },
      {
        title: "Come stanno gli occhi",
        caption: "Le risposte descrivono fastidi oculari e situazioni in cui li noti.",
        brief: "Sintomi degli ultimi 7 giorni",
        note: "Il questionario descrive il fastidio. Il professionista può esaminare la superficie oculare.",
        action: "Fai pause regolari dagli schermi. Se il fastidio persiste, mostra la scheda al medico o all’oculista.",
        short: "Rivedere i sintomi",
        warning: urgentEye,
        alert: (d4) => (d4.red === 1 ? "Se l’occhio è rosso e dolente o è rosso con lenti a contatto, richiedi una valutazione oculistica urgente." : ""),
      },
    );
    add(
      "V04",
      "eye",
      "Visione centrale · griglia",
      "Prova visiva",
      2,
      "Osserva una griglia simile a quella di Amsler, un occhio alla volta.",
      "Con gli occhiali abituali da lettura, tieni lo schermo a circa 30–40 cm. Fissa il punto al centro, senza premere sull’occhio coperto. Griglia illustrativa su schermo non calibrato.",
      ["NHS · Griglia di Amsler", "https://www.worcsacute.nhs.uk/leaflets/age-related-macular-degeneration-amd-and-eye-injections/"],
      [
        [
          "Occhio destro",
          yn("rightLine", "Le linee ti appaiono ondulate o piegate?", "Destro · linee alterate"),
          yn("rightGap", "Vedi parti mancanti o zone sfocate?", "Destro · zone mancanti"),
        ],
        [
          "Occhio sinistro",
          yn("leftLine", "Le linee ti appaiono ondulate o piegate?", "Sinistro · linee alterate"),
          yn("leftGap", "Vedi parti mancanti o zone sfocate?", "Sinistro · zone mancanti"),
        ],
      ],
      { rightLine: 0, rightGap: 0, leftLine: 0, leftGap: 0 },
      {
        title: "Le linee al centro dello sguardo",
        caption: "Per ogni occhio hai osservato sia la forma delle linee sia eventuali zone mancanti.",
        brief: "Linee dritte e continue",
        note: "Una griglia domestica è un supporto all’osservazione. Ogni occhio viene descritto separatamente.",
        action: "Riferisci i cambiamenti all’oculista e conserva la data della prova per il confronto.",
        short: "Confrontare i due occhi",
        warning: urgentEye,
        alert: (d4) =>
          yes(["rightLine", "rightGap", "leftLine", "leftGap"], d4)
            ? "Fai valutare le alterazioni dall’oculista. Se sono nuove o peggiorano, richiedi assistenza oculistica immediata."
            : "",
      },
    );
    add(
      "M05",
      "met",
      "Emoglobina glicata · HbA1c",
      "Confronto di laboratorio",
      1,
      "Leggi la glicata nelle due unità usate dai laboratori e confrontala con un eventuale valore precedente.",
      "Trascrivi la misura dal referto. Usa la stessa unità per entrambi i prelievi. La glicata descrive la glicemia media degli ultimi mesi.",
      ["NGSP · Equazione IFCC", "https://ngsp.org/ifcc.asp"],
      [
        [
          "Glicata nel sangue",
          choice("scale", "Unità riportata", "Unità", ["mmol/mol", "%"], { refresh: true }),
          num("ac", "Glicata attuale", "mmol/mol", 1, 250, 42, false, { when: (d4) => d4.scale === 0 }),
          num("ap", "Glicata attuale", "%", 2.3, 25, 6, false, { when: (d4) => d4.scale === 1 }),
          choice("prior", "Hai una glicata precedente nella stessa unità?", "Confronto", ["No", "Sì"], { refresh: true }),
          num("pc", "Glicata precedente", "mmol/mol", 1, 250, 45, false, { when: (d4) => d4.scale === 0 && d4.prior === 1 }),
          num("pp", "Glicata precedente", "%", 2.3, 25, 6.3, false, { when: (d4) => d4.scale === 1 && d4.prior === 1 }),
        ],
      ],
      { scale: 0, ac: 42, prior: 1, pc: 45 },
      {
        brief: "Obiettivo individuale",
        note: "Equazione NGSP. Percentuale = 0,09148 × mmol/mol + 2,152. Il valore viene convertito e arrotondato, senza formulare una diagnosi.",
        short: "Confrontare i prelievi",
        links: [["NIDDK · A1c", niddk + "diabetes/overview/tests-diagnosis/a1c-test"]],
      },
    );
    add(
      "M06",
      "met",
      "Movimento settimanale",
      "Attività fisica",
      1,
      "Riunisci i minuti di attività moderata e intensa e i giorni dedicati alla forza.",
      "Considera gli ultimi sette giorni. Inserisci zero se non hai svolto un’attività. Conta ogni minuto una volta sola.",
      ["OMS · Attività fisica", "https://www.who.int/europe/news-room/fact-sheets/item/physical-activity/"],
      [
        [
          "La tua settimana",
          num("moderate", "Attività moderata, come camminare a passo svelto", "min", 0, 10080, 120, true),
          num("intense", "Attività intensa, come correre", "min", 0, 10080, 15, true),
          num("strength", "Giorni di esercizi di forza", "giorni", 0, 7, 2, true),
        ],
      ],
      { moderate: 120, intense: 15, strength: 2 },
      {
        brief: "150–300 min equivalenti",
        note: "OMS, adulti. 150–300 minuti moderati o l’equivalente e rinforzo almeno due giorni a settimana, secondo capacità e indicazioni personali.",
        short: "Pianificare il movimento",
        links: [["CDC · Minuti equivalenti", "https://www.cdc.gov/physical-activity-basics/adding-adults/what-counts.html"]],
      },
    );
    add(
      "C02",
      "heart",
      "Polso a riposo e ritmo",
      "Valore misurato",
      1,
      "Registra la frequenza e la regolarità percepita a riposo.",
      "Trascrivi i battiti al minuto da una rilevazione a riposo o il conteggio di 60 secondi. Il telefono non effettua un ECG.",
      ["AHA · Polso a riposo", "https://www.heart.org/en/health-topics/high-blood-pressure/the-facts-about-high-blood-pressure/all-about-heart-rate-pulse"],
      [
        [
          "Il battito",
          num("pulse", "Battiti al minuto a riposo", "bpm", 1, 300, 72, true),
          choice("rhythm", "Come hai avvertito il ritmo?", "Ritmo", ["Regolare", "Irregolare", "Non so"]),
          yn("palp", "Avverti palpitazioni ricorrenti?", "Palpitazioni"),
        ],
      ],
      { pulse: 72, rhythm: 0, palp: 0 },
      {
        brief: "Spesso 60–100 bpm",
        note: "Riferimento generale a riposo negli adulti. Allenamento, farmaci e condizioni individuali possono modificare la frequenza. Per valutare il ritmo può servire un ECG.",
        short: "Controllare il ritmo",
        warning: "Se le palpitazioni continuano o si accompagnano a dolore toracico, affanno o svenimento, chiama subito il 112.",
        links: [["NHS · Palpitazioni", nhs + "symptoms/heart-palpitations/"]],
      },
    );
    add(
      "C03",
      "heart",
      "Profilo lipidico · non HDL",
      "Calcolo da referto",
      1,
      "Calcola il colesterolo non HDL a partire dal totale e dall’HDL.",
      "Trascrivi i due valori dello stesso prelievo, entrambi in mg/dL.",
      ["NHS · Colesterolo non HDL", "https://www.uhnm.nhs.uk/hospitals-and-services/pathology/tests/non-hdl-cholesterol/"],
      [["Colesterolo nel sangue", num("tc", "Colesterolo totale", "mg/dL", 1, 1200, 202), num("hdl", "Colesterolo HDL", "mg/dL", 1, 400, 51)]],
      { tc: 202, hdl: 51 },
      {
        brief: "Obiettivo individuale",
        note: "Il colesterolo non HDL è la differenza tra colesterolo totale e HDL. Il riferimento dipende dal rischio cardiovascolare personale.",
        short: "Rivedere il profilo lipidico",
      },
    );
    add(
      "K02",
      "kidney",
      "Albumina nelle urine · uACR",
      "Calcolo da referto",
      1,
      "Confronta l’albumina con la creatinina nelle urine dello stesso campione.",
      "Verifica le unità. Qui servono albumina urinaria in mg/L e creatinina urinaria in mg/dL. Usa soltanto esami delle urine.",
      ["KDIGO 2024 · Albuminuria", "https://kdigo.org/wp-content/uploads/2024/03/KDIGO-2024-CKD-Guideline.pdf#page=22"],
      [["Stesso campione di urina", num("albumin", "Albumina urinaria", "mg/L", 0, 5e4, 15), num("urineCr", "Creatinina urinaria", "mg/dL", 0.1, 2e3, 100)]],
      { albumin: 15, urineCr: 100 },
      {
        brief: "A1 sotto 30 mg/g",
        note: "KDIGO in mg/g. A1 sotto 30, A2 da 30 a 300 inclusi, A3 oltre 300. Il rapporto usa due misure urinarie. Un singolo risultato va contestualizzato e confermato.",
        short: "Rivedere l’esame urine",
        links: [
          [
            "NIDDK · Rapporto urinario",
            niddk + "professionals/clinical-tools-patient-management/kidney-disease/identify-manage-patients/evaluate-ckd/assess-urine-albumin",
          ],
        ],
      },
    );
    activity = (key, label) => choice(key, label, label, ["Da solo", "Con ausilio", "Con una persona", "Non valutato"], { compact: true });
    add(
      "G05",
      "walk",
      "Autonomia quotidiana",
      "Attività abituali",
      2,
      "Individua le attività che svolgi in autonomia e quelle per cui usi un supporto.",
      "Considera come svolgi abitualmente ogni attività. Nessun movimento è richiesto.",
      ["NIA · Autonomia a casa", "https://www.nia.nih.gov/health/caregiving/services-older-adults-living-home"],
      [
        ["Cura personale", activity("wash", "Lavarsi"), activity("dress", "Vestirsi"), activity("meal", "Mangiare")],
        ["Muoversi e organizzarsi", activity("toilet", "Usare il bagno"), activity("chair", "Passare dal letto alla sedia"), activity("shop", "Fare la spesa")],
      ],
      { wash: 0, dress: 0, meal: 0, toilet: 0, chair: 1, shop: 2 },
      {
        brief: "Sei attività quotidiane",
        note: "Profilo descrittivo di autonomia, ausili e aiuto personale. Ogni attività ha un significato diverso. La scheda non stima una percentuale di disabilità.",
        short: "Pianificare i supporti",
      },
    );
    add(
      "G06",
      "walk",
      "Capogiri quando ti alzi",
      "Episodi riferiti",
      1,
      "Raccogli i disturbi legati ai cambiamenti di posizione.",
      "Resta seduto. Ricorda gli episodi dell’ultimo mese senza provare ad alzarti per il test.",
      ["CDC · Capogiri posturali", "https://www.cdc.gov/steadi/pdf/STEADI-Brochure-Postural-Hypotension-508.pdf"],
      [
        [
          "Negli ultimi 30 giorni",
          yn("dizzyUp", "Alzandoti hai avuto capogiri?", "Capogiri al passaggio in piedi"),
          yn("blur", "Hai visto annebbiato alzandoti?", "Vista annebbiata"),
          yn("sway", "Hai dovuto aggrapparti a qualcosa?", "Bisogno di appoggio"),
          yn("faint", "Hai perso conoscenza in un episodio?", "Perdita di conoscenza"),
        ],
      ],
      { dizzyUp: 1, blur: 0, sway: 0, faint: 0 },
      {
        title: "Quando cambi posizione",
        caption: "Queste risposte descrivono episodi passati al momento di alzarsi.",
        brief: "Episodi negli ultimi 30 giorni",
        note: "Una valutazione della pressione nelle diverse posizioni richiede una procedura dedicata in sicurezza.",
        action: "Annota quando compaiono i disturbi e rivedi con il medico misure di pressione e terapie.",
        short: "Rivedere gli episodi",
        alert: (d4) =>
          d4.faint === 1
            ? "Riferisci prontamente al medico la perdita di conoscenza. Se la persona non si riprende o ha difficoltà a respirare, chiama subito il 112."
            : "",
      },
    );
    add(
      "D02",
      "skin",
      "Prurito e secchezza della pelle",
      "Sintomi",
      1,
      "Esplora durata, diffusione e conseguenze del prurito.",
      "Pensa agli ultimi sette giorni. Considera anche se il disturbo è già comparso altre volte.",
      ["NHS · Prurito", nhs + "symptoms/itchy-skin/"],
      [
        [
          "Pelle e riposo",
          yn("drySkin", "La pelle appare secca o screpolata?", "Cute secca"),
          yn("itch", "Il prurito persiste o si ripresenta?", "Prurito ricorrente"),
          yn("spread", "Il prurito interessa gran parte del corpo?", "Prurito diffuso"),
          yn("rest", "Il prurito disturba il sonno o le attività?", "Impatto sul riposo o attività"),
        ],
      ],
      { drySkin: 1, itch: 0, spread: 0, rest: 0 },
      {
        title: "Il comfort della pelle",
        caption: "Osserva se il prurito si estende o condiziona il sonno e la giornata.",
        brief: "Sintomi e diffusione",
        note: "Il numero di sintomi è descrittivo. Intensità, durata e diffusione orientano il colloquio.",
        action:
          "Per la pelle secca preferisci acqua tiepida e un idratante senza profumo. Per prurito persistente, intenso o diffuso chiedi consiglio al medico.",
        short: "Seguire i cambiamenti",
      },
    );
    add(
      "D03",
      "skin",
      "Pelle e sensibilità dei piedi",
      "Osservazione guidata",
      2,
      "Rileva ferite, variazioni di colore o sensazione nei piedi, anche in presenza di diabete.",
      "Resta in una posizione stabile. Per la pianta puoi usare uno specchio o chiedere aiuto. Nessuna prova con oggetti caldi o appuntiti.",
      ["CDC · Piedi e diabete", "https://www.cdc.gov/diabetes/diabetes-complications/diabetes-and-your-feet.html"],
      [
        [
          "Osservazione dei piedi",
          diabetes,
          yn("wound", "Vedi un taglio, una ferita o una vescica?", "Ferite o vesciche"),
          yn("colour", "Noti un nuovo cambiamento di colore, calore o gonfiore?", "Colore, calore o gonfiore"),
          yn("numb", "Hai formicolio o minore sensibilità?", "Sensibilità ridotta o formicolio"),
        ],
      ],
      { dm: 0, wound: 0, colour: 0, numb: 0 },
      {
        title: "La pelle dei piedi",
        caption: "Si contano solo le tre osservazioni sui piedi. Il diabete è un dato di contesto.",
        brief: "Osservazione dei piedi",
        note: "Il controllo visivo integra la visita. Per circolazione e sensibilità servono esami dedicati.",
        action: "Osserva anche la pianta e gli spazi tra le dita. Descrivi al medico le variazioni di colore, sensibilità o pelle.",
        short: "Controllare i piedi",
        alert: (d4) =>
          yes(["wound", "colour", "numb"], d4) && d4.dm === 1
            ? "Se hai il diabete, contatta subito il medico per i cambiamenti segnalati ai piedi, anche in assenza di dolore."
            : yes(["wound", "colour"], d4)
              ? "Fai valutare prontamente la ferita o il cambiamento osservato al piede."
              : "",
      },
    );
    add(
      "R08",
      "lungs",
      "Russamento e pause respiratorie",
      "Sonno",
      1,
      "Collega i segnali notturni alla sonnolenza durante il giorno.",
      "Se dormi da solo, scegli “Non so” per ciò che non hai potuto osservare.",
      ["NHS · Apnee del sonno", nhs + "conditions/sleep-apnoea/"],
      [
        [
          "Durante il sonno e di giorno",
          yn("snore", "Ti riferiscono un russamento forte?", "Russamento forte"),
          yn("pause", "Qualcuno ha osservato pause nella respirazione?", "Pause osservate"),
          yn("gasp", "Ti svegli con la sensazione che manchi aria?", "Risvegli con fame d’aria"),
          yn("sleepy", "Di giorno avverti spesso forte sonnolenza?", "Sonnolenza diurna"),
        ],
      ],
      { snore: 1, pause: 2, gasp: 0, sleepy: 0 },
      {
        title: "Respiro e riposo",
        caption: "Le risposte incerte restano separate. La qualità del sonno si valuta anche durante la giornata.",
        brief: "Segnali notturni e diurni",
        note: "La presenza di apnee e la loro frequenza si valutano con una registrazione specifica del sonno.",
        action: "Mostra al medico eventuali pause, risvegli con affanno o sonnolenza persistente per valutare uno studio del sonno.",
        short: "Rivedere il riposo",
        alert: (d4) => (d4.sleepy === 1 ? "Quando hai sonnolenza evita di guidare. Condividi presto questi episodi con il medico." : ""),
      },
    );
    add(
      "R09",
      "lungs",
      "Asma e sintomi bronchiali",
      "Diario respiratorio",
      1,
      "Osserva come i sintomi respiratori incidono su sonno e attività.",
      "Pensa agli ultimi sette giorni. La scheda è utile anche per chi ha già una diagnosi di asma.",
      ["NHS · Asma", nhs + "conditions/asthma/"],
      [
        [
          "Nell’ultima settimana",
          yn("wheeze", "Respirando hai sentito un fischio?", "Fischio respiratorio"),
          yn("chest", "Hai avvertito senso di costrizione al petto?", "Costrizione al petto"),
          yn("awake", "Tosse o affanno ti hanno svegliato di notte?", "Risvegli per tosse o affanno"),
          yn("limits", "Il respiro ha limitato le attività abituali?", "Limiti nelle attività"),
        ],
      ],
      { wheeze: 0, chest: 0, awake: 0, limits: 1 },
      {
        title: "Il respiro nella settimana",
        caption: "I sintomi notturni e i limiti nelle attività aiutano a descrivere l’andamento del respiro.",
        brief: "Sintomi in 7 giorni",
        note: "Il conteggio non è una scala validata di controllo dell’asma. Per valutare la funzione respiratoria servono esami mirati.",
        action: "Porta il diario al medico per scegliere i controlli opportuni e verificare insieme l’eventuale piano di cura.",
        short: "Mostrare il diario",
        warning: urgentBreath,
        alert: (d4) => (d4.chest === 1 ? "Se la costrizione al petto è in corso, intensa o associata a difficoltà respiratoria, chiama subito il 112." : ""),
      },
    );
    add(
      "OD2",
      "mouth",
      "Bocca secca e salivazione",
      "Sintomi",
      1,
      "Valuta le conseguenze della secchezza della bocca nella vita quotidiana.",
      "Considera anche l’eventuale effetto dei farmaci e i fastidi durante i pasti.",
      ["NIDCR · Bocca secca", "https://www.nidcr.nih.gov/health-info/dry-mouth"],
      [
        [
          "Salivazione e pasti",
          yn("mouthDry", "Senti spesso la bocca secca o appiccicosa?", "Bocca secca"),
          yn("drink", "Ti serve bere per riuscire a mangiare cibi asciutti?", "Acqua durante i pasti"),
          yn("speech", "La secchezza rende difficile parlare?", "Difficoltà a parlare"),
          yn("swallow", "La secchezza rende difficile deglutire?", "Difficoltà a deglutire"),
        ],
      ],
      { mouthDry: 1, drink: 0, speech: 0, swallow: 0 },
      {
        title: "Saliva, parola e pasti",
        caption: "La saliva aiuta a parlare, mangiare e deglutire. Le barre riepilogano le situazioni descritte.",
        brief: "Disturbi riferiti",
        note: "La quantità di saliva richiede una misura dedicata. I farmaci e diverse condizioni possono influire sulla secchezza.",
        action: "Se il fastidio persiste, porta l’elenco dei medicinali al medico o al dentista e concorda come proteggere denti e gengive.",
        short: "Confronto con il dentista",
        alert: (d4) => (d4.swallow === 1 ? "Segnala tempestivamente al medico le difficoltà a deglutire." : ""),
      },
    );
    add(
      "OD3",
      "mouth",
      "Masticazione e protesi dentarie",
      "Funzione orale",
      1,
      "Osserva quali cibi eviti e come si comporta un’eventuale protesi.",
      "Le domande sulla stabilità della protesi si attivano se la utilizzi.",
      ["NHS · Protesi dentarie", nhs + "tests-and-treatments/dentures/"],
      [
        [
          "Mangiare con comodità",
          yn("hard", "Eviti cibi duri per difficoltà nel masticare?", "Cibi duri evitati"),
          yn("side", "Per un fastidio mastichi da un solo lato?", "Masticazione da un lato"),
          choice("denture", "Porti una protesi dentaria mobile?", "Protesi mobile", ["No", "Sì"], { refresh: true }),
          yn("slip", "La protesi scivola mentre mangi o parli?", "Protesi instabile", { when: (d4) => d4.denture === 1 }),
          yn("rub", "La protesi provoca dolore o sfregamento?", "Dolore con la protesi", { when: (d4) => d4.denture === 1 }),
        ],
      ],
      { hard: 1, side: 0, denture: 1, slip: 1, rub: 0 },
      {
        title: "Mangiare con comodità",
        caption: "Il grafico conta le difficoltà di masticazione e, se presente, i disturbi legati alla protesi.",
        brief: "Funzione masticatoria",
        note: "Il numero di aspetti osservati cambia in base all’uso della protesi. Ogni sintomo va considerato singolarmente.",
        action: "Se eviti alcuni cibi o la protesi si muove o fa male, concorda con il dentista un controllo della bocca e dell’appoggio.",
        short: "Verificare la masticazione",
      },
    );
    add(
      "B03",
      "bone",
      "Schiena e mobilità",
      "Sintomi e funzione",
      1,
      "Descrivi dove senti dolore e quali movimenti ne risentono.",
      "Resta seduto e considera gli ultimi sette giorni. Puoi rispondere senza eseguire esercizi.",
      ["NHS · Schiena", nhs + "conditions/back-pain/"],
      [
        [
          "Schiena e movimenti",
          choice("site", "Dove hai sentito fastidio?", "Sede", ["Nessun fastidio", "In alto", "In basso", "Più zone"], { compact: true }),
          yn("leg", "Il dolore si è esteso a una gamba?", "Dolore verso la gamba"),
          yn("bend", "Hai avuto difficoltà a piegarti?", "Difficoltà a piegarsi"),
          yn("move", "La schiena ha limitato il cammino o i movimenti?", "Mobilità limitata"),
        ],
      ],
      { site: 2, leg: 0, bend: 1, move: 0 },
      {
        title: "Schiena e movimento",
        caption: "La sede è riportata a parte. Le tre risposte riguardano il dolore verso la gamba e le attività.",
        brief: "Ultimi 7 giorni",
        note: "La scheda aiuta a descrivere i sintomi durante le attività quotidiane. La causa si verifica con una visita.",
        action: "Condividi con il medico le attività più difficili, da quanto dura il disturbo e come cambia nel tempo.",
        short: "Valutare i movimenti",
        warning:
          "Con mal di schiena dopo un grave trauma, nuovi problemi di vescica o intestino, perdita di sensibilità ai genitali o debolezza in entrambe le gambe, chiama subito il 112.",
      },
    );
    add(
      "GP1",
      "general",
      "Intestino e stitichezza",
      "Abitudini intestinali",
      1,
      "Registra la frequenza e i sintomi durante l’evacuazione.",
      "Considera gli ultimi sette giorni. Il tuo ritmo abituale è importante per il confronto.",
      ["NIDDK · Stitichezza", niddk + "digestive-diseases/constipation/symptoms-causes"],
      [
        [
          "Ultimi sette giorni",
          num("stools", "Quante volte sei andato di corpo?", "volte", 0, 100, 4, true),
          yn("hard", "Hai notato feci dure o a palline?", "Feci dure"),
          yn("strain", "Hai dovuto sforzarti o hai avuto dolore?", "Sforzo o dolore"),
          yn("incomplete", "Hai percepito uno svuotamento incompleto?", "Svuotamento incompleto"),
        ],
      ],
      { stools: 4, hard: 1, strain: 0, incomplete: 0 },
      {
        brief: "Meno di 3 volte a settimana",
        note: "Una frequenza inferiore a tre evacuazioni a settimana è uno degli elementi da considerare insieme a consistenza, sforzo e abitudini personali.",
        short: "Rivedere le abitudini",
        warning:
          "Con stitichezza e sangue, dolore addominale continuo, impossibilità di emettere gas, vomito, febbre o perdita di peso involontaria richiedi subito assistenza medica.",
      },
    );
    add(
      "GP2",
      "general",
      "Memoria e organizzazione",
      "Vita quotidiana",
      1,
      "Individua i cambiamenti che incidono sulle attività di tutti i giorni.",
      "Pensa agli ultimi mesi e, se desideri, confrontati con una persona che ti conosce bene.",
      ["NHS · Memoria", nhs + "symptoms/memory-loss-amnesia/"],
      [
        [
          "Cambiamenti che hai notato",
          yn("events", "Ti capita più spesso di dimenticare appuntamenti?", "Appuntamenti dimenticati"),
          yn("repeat", "Ti riferiscono che ripeti le stesse domande?", "Domande ripetute"),
          yn("tasks", "Hai più difficoltà a seguire attività familiari?", "Attività familiari"),
          yn("help", "Hai iniziato a chiedere aiuto per organizzare la giornata?", "Aiuto per organizzarti"),
        ],
      ],
      { events: 1, repeat: 0, tasks: 0, help: 0 },
      {
        title: "L’organizzazione della giornata",
        caption: "Sono situazioni riferite dalla persona. Il grafico mostra le risposte, senza assegnare un voto alla memoria.",
        brief: "Cambiamenti riferiti",
        note: "Questa scheda descrive l’impatto delle dimenticanze. Le capacità cognitive si valutano con strumenti dedicati e un colloquio.",
        action: "Se il cambiamento persiste o modifica la routine, porta al medico esempi concreti e l’elenco dei medicinali.",
        short: "Annotare gli episodi",
        warning: "In caso di confusione comparsa improvvisamente chiama subito il 112.",
        links: [["NHS · Confusione improvvisa", nhs + "symptoms/confusion/"]],
      },
    );
    add(
      "UR2",
      "bladder",
      "Continenza e perdite urinarie",
      "Situazioni quotidiane",
      1,
      "Descrivi in quali circostanze si presentano eventuali perdite.",
      "Pensa alle ultime settimane. Puoi segnare i casi incerti e discuterli con il medico.",
      ["NIDDK · Controllo della vescica", niddk + "urologic-diseases/bladder-control-problems/symptoms-causes"],
      [
        [
          "Quando capita",
          yn("leak", "Noti perdite involontarie di urina?", "Perdite riferite", { refresh: true }),
          yn("effort", "Capita con tosse, risate o sforzi?", "Con sforzo", { when: (d4) => d4.leak === 1 }),
          yn("rush", "Capita mentre corri in bagno per uno stimolo improvviso?", "Con urgenza", { when: (d4) => d4.leak === 1 }),
          yn("unexpected", "Capita senza preavviso?", "Senza preavviso", { when: (d4) => d4.leak === 1 }),
          yn("asleep", "Capita durante il sonno?", "Nel sonno", { when: (d4) => d4.leak === 1 }),
        ],
      ],
      { leak: 0 },
      {
        title: "Il controllo della vescica",
        caption: "Le risposte mostrano le situazioni in cui avvengono le perdite. Il numero di episodi si annota nel diario.",
        brief: "Circostanze riferite",
        note: "Le circostanze possono coesistere. Il tipo di incontinenza richiede una valutazione clinica.",
        action: "Annota per alcuni giorni orari, stimoli e perdite e porta il diario al medico.",
        short: "Condividere il diario",
        warning: "Per sangue nelle urine o dolore alla minzione contatta prontamente un medico. Se non riesci a urinare, cerca assistenza immediata.",
      },
    );
    fieldsFor = (k3, d4) => extraForms[k3].flatMap(([, ...items]) => items).filter((f4) => !f4.when || f4.when(d4));
  },
});
var atlas;
var init_atlas = __esm({
  "../../../sites/otofarma-screening/dist/atlas.js"() {
    atlas = {
      U03: {
        title: "Consonanti nel rumore · SUN",
        mode: "F",
        child: false,
        enhance: null,
        instrument: { title: "Consonanti nel rumore · SUN · Atlante U03", url: "https://pubmed.ncbi.nlm.nih.gov/23800813/" },
        method: { short: "PMID 23800813", title: "Consonanti nel rumore · SUN · PMID 23800813 · 2013", url: "https://pubmed.ncbi.nlm.nih.gov/23800813/" },
        reading: {
          short: "Criteri U03",
          title: "SUN · Riconoscimento di consonanti nel rumore · PMID 23800813",
          url: "https://pubmed.ncbi.nlm.nih.gov/23800813/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      U04: {
        title: "Screening tonale per orecchio",
        mode: "D",
        child: false,
        enhance: null,
        instrument: {
          title: "Screening tonale per orecchio · Atlante U04",
          url: "https://www.who.int/teams/noncommunicable-diseases/sensory-functions-disability-and-rehabilitation/ear-and-hearing-care/whoears",
        },
        method: {
          short: "who.int",
          title: "Screening tonale per orecchio · who.int",
          url: "https://www.who.int/teams/noncommunicable-diseases/sensory-functions-disability-and-rehabilitation/ear-and-hearing-care/whoears",
        },
        reading: {
          short: "asha.org",
          title: "ASHA · Adult Hearing Screening, esito per orecchio · asha.org",
          url: "https://www.asha.org/practice-portal/professional-issues/adult-hearing-screening/",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      U07: {
        title: "Video-otoscopia differita",
        mode: "D",
        child: false,
        enhance: null,
        instrument: { title: "Video-otoscopia differita · Atlante U07", url: "https://pubmed.ncbi.nlm.nih.gov/33486567/" },
        method: { short: "PMID 33486567", title: "Video-otoscopia differita · PMID 33486567 · 2021", url: "https://pubmed.ncbi.nlm.nih.gov/33486567/" },
        reading: {
          short: "Criteri U07",
          title: "Video-otoscopia · accuratezza e limiti della lettura a distanza · PMID 33486567",
          url: "https://pubmed.ncbi.nlm.nih.gov/33486567/",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      V03: {
        title: "Sensibilità al contrasto",
        mode: "F",
        child: false,
        enhance: null,
        instrument: { title: "Sensibilità al contrasto · Atlante V03", url: "https://michaelbach.de/fract/index.html" },
        method: { short: "michaelbach.de", title: "Sensibilità al contrasto · michaelbach.de", url: "https://michaelbach.de/fract/index.html" },
        reading: {
          short: "Criteri V03",
          title: "FrACT · Sensibilità al contrasto e calibrazione · michaelbach.de",
          url: "https://michaelbach.de/fract/index.html",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      V05: {
        title: "Discriminazione cromatica",
        mode: "F",
        child: false,
        enhance: null,
        instrument: { title: "Discriminazione cromatica · Atlante V05", url: "https://pubmed.ncbi.nlm.nih.gov/27092927/" },
        method: { short: "PMID 27092927", title: "Discriminazione cromatica · PMID 27092927 · 2016", url: "https://pubmed.ncbi.nlm.nih.gov/27092927/" },
        reading: {
          short: "Criteri V05",
          title: "Confronto tra tavole di Ishihara e prove su schermo · PMID 27092927",
          url: "https://pubmed.ncbi.nlm.nih.gov/27092927/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      V08: {
        title: "Stereopsi su schermo 3D",
        mode: "D",
        child: false,
        enhance: null,
        instrument: { title: "Stereopsi su schermo 3D · Atlante V08", url: "https://pubmed.ncbi.nlm.nih.gov/30834173/" },
        method: { short: "PMID 30834173", title: "Stereopsi su schermo 3D · PMID 30834173 · 2019", url: "https://pubmed.ncbi.nlm.nih.gov/30834173/" },
        reading: {
          short: "Criteri V08",
          title: "ASTEROID · stereopsi da tablet 3D nell’adulto · PMID 30834173",
          url: "https://pubmed.ncbi.nlm.nih.gov/30834173/",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      V10: {
        title: "Retinopatia diabetica · fondo oculare",
        mode: "D",
        child: false,
        enhance: null,
        instrument: { title: "Retinopatia diabetica · fondo oculare · Atlante V10", url: "https://pubmed.ncbi.nlm.nih.gov/31304320/" },
        method: {
          short: "PMID 31304320",
          title: "Retinopatia diabetica · fondo oculare · PMID 31304320 · 2018",
          url: "https://pubmed.ncbi.nlm.nih.gov/31304320/",
        },
        reading: {
          short: "Criteri V10",
          title: "Valutazione della retinopatia su immagini del fondo · PMID 31304320",
          url: "https://pubmed.ncbi.nlm.nih.gov/31304320/",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      M06: {
        title: "Ipercolesterolemia familiare · DLCN",
        mode: "L",
        child: false,
        enhance: null,
        instrument: { title: "Ipercolesterolemia familiare · DLCN · Atlante M06", url: "https://pubmed.ncbi.nlm.nih.gov/33199307/" },
        method: {
          short: "PMID 33199307",
          title: "Ipercolesterolemia familiare · DLCN · PMID 33199307 · 2021",
          url: "https://pubmed.ncbi.nlm.nih.gov/33199307/",
        },
        reading: {
          short: "pmc",
          title: "Criteri del Dutch Lipid Clinic Network · classificazione · pmc.ncbi.nlm.nih.gov",
          url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8170595/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      M10: {
        title: "Fibrosi epatica · FIB-4",
        mode: "L",
        child: false,
        enhance: null,
        instrument: { title: "Fibrosi epatica · FIB-4 · Atlante M10", url: "https://www.hepatitisc.uw.edu/page/clinical-calculators/fib-4" },
        method: {
          short: "hepatitisc",
          title: "Fibrosi epatica · FIB-4 · hepatitisc.uw.edu",
          url: "https://www.hepatitisc.uw.edu/page/clinical-calculators/fib-4",
        },
        reading: {
          short: "aasld.org",
          title: "FIB-4 · calcolo e interpretazione per popolazione · aasld.org",
          url: "https://www.aasld.org/liver-fellow-network/core-series/why-series/why-are-non-invasive-risk-scores-such-fib-4-used",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      C03: {
        title: "Fibrillazione atriale · ECG a una derivazione",
        mode: "D",
        child: false,
        enhance: null,
        instrument: { title: "Fibrillazione atriale · ECG a una derivazione · Atlante C03", url: "https://pubmed.ncbi.nlm.nih.gov/34469764/" },
        method: {
          short: "PMID 34469764",
          title: "Fibrillazione atriale · ECG a una derivazione · PMID 34469764 · 2021",
          url: "https://pubmed.ncbi.nlm.nih.gov/34469764/",
        },
        reading: {
          short: "escardio.org",
          title: "ESC · Fibrillazione atriale e conferma con ECG · escardio.org",
          url: "https://www.escardio.org/guidelines/clinical-practice-guidelines/all-esc-practice-guidelines/atrial-fibrillation",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      C05: {
        title: "Indice caviglia-braccio · ABI",
        mode: "D",
        child: false,
        enhance: null,
        instrument: { title: "Indice caviglia-braccio · ABI · Atlante C05", url: "https://pubmed.ncbi.nlm.nih.gov/40717253/" },
        method: { short: "PMID 40717253", title: "Indice caviglia-braccio · ABI · PMID 40717253 · 2025", url: "https://pubmed.ncbi.nlm.nih.gov/40717253/" },
        reading: {
          short: "cvquality",
          title: "ACC · Indice pressorio caviglia-braccio · cvquality.acc.org",
          url: "https://cvquality.acc.org/docs/default-source/ncdr/Data-Collection/pvi-registry_datadictionary.pdf#page=200",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      C06: {
        title: "Aneurisma dell’aorta addominale",
        mode: "D",
        child: false,
        enhance: null,
        instrument: {
          title: "Aneurisma dell’aorta addominale · Atlante C06",
          url: "https://www.uspreventiveservicestaskforce.org/uspstf/recommendation/abdominal-aortic-aneurysm-screening",
        },
        method: {
          short: "uspreventives",
          title: "Aneurisma dell’aorta addominale · uspreventiveservicestaskforce.org",
          url: "https://www.uspreventiveservicestaskforce.org/uspstf/recommendation/abdominal-aortic-aneurysm-screening",
        },
        reading: {
          short: "nice.org.uk",
          title: "NICE NG156 · diametro aortico e metodo di misura · nice.org.uk",
          url: "https://www.nice.org.uk/guidance/ng156/resources/abdominal-aortic-aneurysm-diagnosisand-management-pdf-66141843642565#page=9",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      C07: {
        title: "Saturazione periferica · pulsossimetria",
        mode: "D",
        child: false,
        enhance: null,
        instrument: {
          title: "Saturazione periferica · pulsossimetria · Atlante C07",
          url: "https://www.fda.gov/consumers/consumer-updates/pulse-oximeter-basics",
        },
        method: {
          short: "fda.gov",
          title: "Saturazione periferica · pulsossimetria · fda.gov",
          url: "https://www.fda.gov/consumers/consumer-updates/pulse-oximeter-basics",
        },
        reading: {
          short: "Criteri C07",
          title: "FDA · Pulsossimetri, accuratezza e limiti · fda.gov",
          url: "https://www.fda.gov/medical-devices/products-and-medical-procedures/pulse-oximeters",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      R02: {
        title: "Sonnolenza diurna · Epworth",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Sonnolenza diurna · Epworth · Atlante R02", url: "https://epworthsleepinessscale.com/about-the-ess/" },
        method: {
          short: "epworthsleepi",
          title: "Sonnolenza diurna · Epworth · epworthsleepinessscale.com",
          url: "https://epworthsleepinessscale.com/about-the-ess/",
        },
        reading: {
          short: "Criteri R02",
          title: "Epworth · Interpretazione dell’ESS negli adulti · epworthsleepinessscale.com",
          url: "https://epworthsleepinessscale.com/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      R03: {
        title: "Insonnia · ISI",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Insonnia · ISI · Atlante R03", url: "https://pubmed.ncbi.nlm.nih.gov/21532953/" },
        method: { short: "PMID 21532953", title: "Insonnia · ISI · PMID 21532953 · 2011", url: "https://pubmed.ncbi.nlm.nih.gov/21532953/" },
        reading: {
          short: "healthquality",
          title: "VA · Insonnia, valutazione delle fasce ISI · healthquality.va.gov",
          url: "https://www.healthquality.va.gov/HEALTHQUALITY/guidelines/CD/insomnia/CST-03-Insomnia-Disorder-Screening-Guide-Final-508.pdf#page=5",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      R05: {
        title: "Studio respiratorio domiciliare · HSAT",
        mode: "D",
        child: false,
        enhance: null,
        instrument: { title: "Studio respiratorio domiciliare · HSAT · Atlante R05", url: "https://pubmed.ncbi.nlm.nih.gov/28162150/" },
        method: {
          short: "PMID 28162150",
          title: "Studio respiratorio domiciliare · HSAT · PMID 28162150 · 2017",
          url: "https://pubmed.ncbi.nlm.nih.gov/28162150/",
        },
        reading: { short: "Criteri R05", title: "AASM · Diagnostica del sonno negli adulti · PMID 28162150", url: "https://pubmed.ncbi.nlm.nih.gov/28162150/" },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      P01: {
        title: "Sintomi depressivi · PHQ-2 e PHQ-9",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Sintomi depressivi · PHQ-2 e PHQ-9 · Atlante P01", url: "https://pubmed.ncbi.nlm.nih.gov/32515813/" },
        method: {
          short: "PMID 32515813",
          title: "Sintomi depressivi · PHQ-2 e PHQ-9 · PMID 32515813 · 2020",
          url: "https://pubmed.ncbi.nlm.nih.gov/32515813/",
        },
        reading: {
          short: "hss.gov.nt.ca",
          title: "PHQ · Guida all’assegnazione dei punti e alla lettura · hss.gov.nt.ca",
          url: "https://www.hss.gov.nt.ca/professionals/en/instructions-patient-health-questionnaire-phq-and-gad-7-measures#page=3",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      P02: {
        title: "Ansia · GAD-2 e GAD-7",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Ansia · GAD-2 e GAD-7 · Atlante P02", url: "https://pubmed.ncbi.nlm.nih.gov/40130828/" },
        method: { short: "PMID 40130828", title: "Ansia · GAD-2 e GAD-7 · PMID 40130828 · 2025", url: "https://pubmed.ncbi.nlm.nih.gov/40130828/" },
        reading: {
          short: "hss.gov.nt.ca",
          title: "GAD · Guida per i moduli breve ed esteso · hss.gov.nt.ca",
          url: "https://www.hss.gov.nt.ca/professionals/en/instructions-patient-health-questionnaire-phq-and-gad-7-measures#page=3",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      P03: {
        title: "Benessere soggettivo · WHO-5",
        mode: "W",
        child: false,
        enhance: null,
        instrument: {
          title: "Benessere soggettivo · WHO-5 · Atlante P03",
          url: "https://cdn.who.int/media/docs/default-source/mental-health/five-well-being-index-%28who-5%29/who-5_italian.pdf#page=3",
        },
        method: {
          short: "who.int",
          title: "Benessere soggettivo · WHO-5 · who.int · 2024",
          url: "https://www.who.int/publications/m/item/WHO-UCN-MSD-MHE-2024.01",
        },
        reading: {
          short: "cdn.who.int",
          title: "OMS · WHO-5, indice italiano e trasformazione del punteggio · cdn.who.int",
          url: "https://cdn.who.int/media/docs/default-source/mental-health/five-well-being-index-%28who-5%29/who-5_italian.pdf#page=3",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      P04: {
        title: "Disagio perinatale · EPDS",
        mode: "W",
        child: false,
        enhance: null,
        instrument: {
          title: "Disagio perinatale · EPDS · Atlante P04",
          url: "https://www.cope.org.au/uploads/images/Health-professionals/Screening-and-assessment-tools/EPDS-Scoring-Guide.pdf",
        },
        method: {
          short: "cope.org.au",
          title: "Disagio perinatale · EPDS · cope.org.au",
          url: "https://www.cope.org.au/uploads/images/Health-professionals/Screening-and-assessment-tools/EPDS-Scoring-Guide.pdf",
        },
        reading: {
          short: "Criteri P04",
          title: "COPE · EPDS e gestione della voce 10 · cope.org.au",
          url: "https://www.cope.org.au/uploads/images/Health-professionals/Screening-and-assessment-tools/EPDS-Scoring-Guide.pdf",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      P05: {
        title: "Sintomi post-traumatici · PC-PTSD-5",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Sintomi post-traumatici · PC-PTSD-5 · Atlante P05", url: "https://www.ptsd.va.gov/professional/assessment/screens/pc-ptsd.asp" },
        method: {
          short: "ptsd.va.gov",
          title: "Sintomi post-traumatici · PC-PTSD-5 · ptsd.va.gov",
          url: "https://www.ptsd.va.gov/professional/assessment/screens/pc-ptsd.asp",
        },
        reading: {
          short: "Criteri P05",
          title: "VA · PC-PTSD-5, modalità di lettura · ptsd.va.gov",
          url: "https://www.ptsd.va.gov/professional/assessment/screens/pc-ptsd.asp",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      P06: {
        title: "ADHD adulto · ASRS v1.1 breve",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "ADHD adulto · ASRS v1.1 breve · Atlante P06", url: "https://www.hcp.med.harvard.edu/ncs/ftpdir/adhd/6Q_Italian_final.pdf" },
        method: { short: "PMID 15841682", title: "ADHD adulto · ASRS v1.1 breve · PMID 15841682 · 2005", url: "https://pubmed.ncbi.nlm.nih.gov/15841682/" },
        reading: {
          short: "hcp",
          title: "Harvard · ASRS v1.1 originale a sei domande · hcp.med.harvard.edu",
          url: "https://www.hcp.med.harvard.edu/ncs/ftpdir/adhd/ASRS_v1.1_screener%286Q%29_scoring_update.pdf",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      P07: {
        title: "Disturbi alimentari · SCOFF",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Disturbi alimentari · SCOFF · Atlante P07", url: "https://pubmed.ncbi.nlm.nih.gov/24230955/" },
        method: { short: "PMID 24230955", title: "Disturbi alimentari · SCOFF · PMID 24230955 · 2013", url: "https://pubmed.ncbi.nlm.nih.gov/24230955/" },
        reading: { short: "bmj.com", title: "Morgan et al. · SCOFF e conteggio delle risposte · bmj.com", url: "https://www.bmj.com/content/319/7223/1467" },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      P08: {
        title: "Consumo di alcol · AUDIT",
        mode: "W",
        child: false,
        enhance: null,
        instrument: {
          title: "Consumo di alcol · AUDIT · Atlante P08",
          url: "https://iris.who.int/bitstream/handle/10665/107310/9789289002905-ita.pdf?sequence=4#page=27",
        },
        method: {
          short: "iris.who.int",
          title: "Consumo di alcol · AUDIT · iris.who.int · 2001",
          url: "https://iris.who.int/bitstream/handle/10665/67210/WHO_MSD_MSB_01.6b-eng.pdf",
        },
        reading: {
          short: "Criteri P08",
          title: "OMS · AUDIT, codici e fasce di punteggio · iris.who.int",
          url: "https://iris.who.int/bitstream/handle/10665/67210/WHO_MSD_MSB_01.6b-eng.pdf",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      P09: {
        title: "Uso di sostanze · ASSIST",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Uso di sostanze · ASSIST · Atlante P09", url: "https://iris.who.int/bitstream/handle/10665/44320/9789241599382_eng.pdf#page=37" },
        method: {
          short: "who.int",
          title: "Uso di sostanze · ASSIST · who.int",
          url: "https://www.who.int/activities/screening-and-brief-interventions-for-substance-use-problems",
        },
        reading: {
          short: "iris.who.int",
          title: "OMS · ASSIST, punteggi per sostanza · iris.who.int",
          url: "https://iris.who.int/bitstream/handle/10665/44320/9789241599382_eng.pdf#page=52",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      P10: {
        title: "Sostanze e uso improprio di farmaci · TAPS",
        mode: "W",
        child: false,
        enhance: null,
        instrument: {
          title: "Sostanze e uso improprio di farmaci · TAPS · Atlante P10",
          url: "https://datashare.nida.nih.gov/instrument/tobacco-alcohol-prescription-medication-and-other-substance-use-screening",
        },
        method: {
          short: "datashare",
          title: "Sostanze e uso improprio di farmaci · TAPS · datashare.nida.nih.gov",
          url: "https://datashare.nida.nih.gov/instrument/tobacco-alcohol-prescription-medication-and-other-substance-use-screening",
        },
        reading: { short: "pmc", title: "NIDA · TAPS, versione a due stadi · pmc.ncbi.nlm.nih.gov", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5377907/" },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      P11: {
        title: "Dipendenza da nicotina · FTND",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Dipendenza da nicotina · FTND · Atlante P11", url: "https://pubmed.ncbi.nlm.nih.gov/10396794/" },
        method: { short: "PMID 10396794", title: "Dipendenza da nicotina · FTND · PMID 10396794 · 1999", url: "https://pubmed.ncbi.nlm.nih.gov/10396794/" },
        reading: {
          short: "smettodifumar",
          title: "ISS · Test di Fagerström, assegnazione dei punti · smettodifumare.iss.it",
          url: "https://smettodifumare.iss.it/public-caf/Files/Guida-Smetto-di-Fumare-A5-V07.pdf#page=12",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      P12: {
        title: "Sicurezza e rischio suicidario · ASQ",
        mode: "W",
        child: false,
        enhance: null,
        instrument: {
          title: "Sicurezza e rischio suicidario · ASQ · Atlante P12",
          url: "https://www.nimh.nih.gov/sites/default/files/documents/research/research-conducted-at-nimh/asq-toolkit-materials/asqtranslations/asq-italian.pdf",
        },
        method: {
          short: "nimh.nih.gov",
          title: "Sicurezza e rischio suicidario · ASQ · nimh.nih.gov",
          url: "https://www.nimh.nih.gov/research/research-conducted-at-nimh/asq-toolkit-materials",
        },
        reading: {
          short: "Criteri P12",
          title: "NIMH · ASQ, percorso clinico e valutazione della sicurezza · nimh.nih.gov",
          url: "https://www.nimh.nih.gov/sites/default/files/documents/research/research-conducted-at-nimh/asq-toolkit-materials/asq-tool/screening-tool-asq-nimh-toolkit.pdf",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      N09: {
        title: "Emicrania · ID Migraine",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Emicrania · ID Migraine · Atlante N09", url: "https://pubmed.ncbi.nlm.nih.gov/12913201/" },
        method: { short: "PMID 12913201", title: "Emicrania · ID Migraine · PMID 12913201 · 2003", url: "https://pubmed.ncbi.nlm.nih.gov/12913201/" },
        reading: {
          short: "pmc",
          title: "ID Migraine · criteri del test breve · pmc.ncbi.nlm.nih.gov",
          url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8567924/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      G02: {
        title: "Fragilità · FRAIL",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Fragilità · FRAIL · Atlante G02", url: "https://pubmed.ncbi.nlm.nih.gov/22836700/" },
        method: { short: "PMID 22836700", title: "Fragilità · FRAIL · PMID 22836700 · 2012", url: "https://pubmed.ncbi.nlm.nih.gov/22836700/" },
        reading: {
          short: "pmc",
          title: "FRAIL · Intervalli di fragilità per le persone anziane · pmc.ncbi.nlm.nih.gov",
          url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC9812423/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      G03: {
        title: "Sarcopenia · SARC-F",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Sarcopenia · SARC-F · Atlante G03", url: "https://pmc.ncbi.nlm.nih.gov/articles/mid/EMS80409/" },
        method: { short: "pmc", title: "Sarcopenia · SARC-F · pmc.ncbi.nlm.nih.gov · 2019", url: "https://pmc.ncbi.nlm.nih.gov/articles/mid/EMS80409/" },
        reading: {
          short: "Criteri G03",
          title: "SARC-F · Punteggio e approfondimento della forza · pmc.ncbi.nlm.nih.gov",
          url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC9228620/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      G05: {
        title: "Mobilità · Timed Up and Go",
        mode: "F",
        child: false,
        enhance: null,
        instrument: { title: "Mobilità · Timed Up and Go · Atlante G05", url: "https://www.cdc.gov/steadi/media/pdfs/STEADI-Assessment-TUG-508.pdf" },
        method: { short: "cdc.gov", title: "Mobilità · Timed Up and Go · cdc.gov", url: "https://www.cdc.gov/steadi/media/pdfs/STEADI-Assessment-TUG-508.pdf" },
        reading: {
          short: "Criteri G05",
          title: "CDC STEADI · Timed Up and Go, adulti anziani · cdc.gov",
          url: "https://www.cdc.gov/steadi/media/pdfs/STEADI-Assessment-TUG-508.pdf",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      G06: {
        title: "Forza funzionale · alzate in 30 secondi",
        mode: "F",
        child: false,
        enhance: null,
        instrument: {
          title: "Forza funzionale · alzate in 30 secondi · Atlante G06",
          url: "https://www.cdc.gov/steadi/media/pdfs/STEADI-Assessment-30Sec-508.pdf",
        },
        method: {
          short: "cdc.gov",
          title: "Forza funzionale · alzate in 30 secondi · cdc.gov",
          url: "https://www.cdc.gov/steadi/media/pdfs/STEADI-Assessment-30Sec-508.pdf",
        },
        reading: {
          short: "Criteri G06",
          title: "CDC STEADI · 30-Second Chair Stand, tabella per età e sesso · cdc.gov",
          url: "https://www.cdc.gov/steadi/media/pdfs/STEADI-Assessment-30Sec-508.pdf",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      G11: {
        title: "Fragilità ossea · ecografia del calcagno",
        mode: "D",
        child: false,
        enhance: null,
        instrument: { title: "Fragilità ossea · ecografia del calcagno · Atlante G11", url: "https://pubmed.ncbi.nlm.nih.gov/35508869/" },
        method: {
          short: "PMID 35508869",
          title: "Fragilità ossea · ecografia del calcagno · PMID 35508869 · 2022",
          url: "https://pubmed.ncbi.nlm.nih.gov/35508869/",
        },
        reading: { short: "iscd.org", title: "ISCD · Ultrasuoni quantitativi del calcagno · iscd.org", url: "https://iscd.org/official-positions-2023/" },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      G12: {
        title: "Rischio di disfagia · EAT-10",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Rischio di disfagia · EAT-10 · Atlante G12", url: "https://pubmed.ncbi.nlm.nih.gov/35849209/" },
        method: { short: "PMID 35849209", title: "Rischio di disfagia · EAT-10 · PMID 35849209 · 2023", url: "https://pubmed.ncbi.nlm.nih.gov/35849209/" },
        reading: { short: "PMID 19140539", title: "EAT-10 · Interpretazione del punteggio · PMID 19140539", url: "https://pubmed.ncbi.nlm.nih.gov/19140539/" },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      T03: {
        title: "Carie da fotografie intraorali",
        mode: "C",
        child: false,
        enhance: null,
        instrument: { title: "Carie da fotografie intraorali · Atlante T03", url: "https://pubmed.ncbi.nlm.nih.gov/43082365/" },
        method: { short: "PMID 43082365", title: "Carie da fotografie intraorali · PMID 43082365 · 2026", url: "https://pubmed.ncbi.nlm.nih.gov/43082365/" },
        reading: {
          short: "Criteri T03",
          title: "Teleodontoiatria · immagini dentali e accuratezza della lettura · PMID 43082365",
          url: "https://pubmed.ncbi.nlm.nih.gov/43082365/",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      A04: {
        title: "Perdite mestruali · PBAC",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Perdite mestruali · PBAC · Atlante A04", url: "https://pubmed.ncbi.nlm.nih.gov/32041594/" },
        method: { short: "PMID 32041594", title: "Perdite mestruali · PBAC · PMID 32041594 · 2020", url: "https://pubmed.ncbi.nlm.nih.gov/32041594/" },
        reading: {
          short: "Criteri A04",
          title: "PBAC · Limiti dei diari illustrati per il flusso mestruale · PMID 32041594",
          url: "https://pubmed.ncbi.nlm.nih.gov/32041594/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      O01: {
        title: "Mammella · rischio assoluto BCRAT",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Mammella · rischio assoluto BCRAT · Atlante O01", url: "https://bcrisktool.cancer.gov/index.html" },
        method: { short: "bcrisktool", title: "Mammella · rischio assoluto BCRAT · bcrisktool.cancer.gov", url: "https://bcrisktool.cancer.gov/index.html" },
        reading: {
          short: "Criteri O01",
          title: "NCI · BCRAT, modello di Gail e popolazione di riferimento · bcrisktool.cancer.gov",
          url: "https://bcrisktool.cancer.gov/index.html",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      O02: {
        title: "Predisposizione ereditaria · BRCA",
        mode: "W",
        child: false,
        enhance: null,
        instrument: {
          title: "Predisposizione ereditaria · BRCA · Atlante O02",
          url: "https://www.uspreventiveservicestaskforce.org/uspstf/recommendation/brca-related-cancer-risk-assessment-genetic-counseling-and-genetic-testing",
        },
        method: {
          short: "uspreventives",
          title: "Predisposizione ereditaria · BRCA · uspreventiveservicestaskforce.org",
          url: "https://www.uspreventiveservicestaskforce.org/uspstf/recommendation/brca-related-cancer-risk-assessment-genetic-counseling-and-genetic-testing",
        },
        reading: {
          short: "Criteri O02",
          title: "USPSTF · Anamnesi familiare e consulenza genetica · uspreventiveservicestaskforce.org",
          url: "https://www.uspreventiveservicestaskforce.org/uspstf/recommendation/brca-related-cancer-risk-assessment-genetic-counseling-and-genetic-testing",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      O03: {
        title: "Polmone · PLCOm2012",
        mode: "W",
        child: false,
        enhance: null,
        instrument: { title: "Polmone · PLCOm2012 · Atlante O03", url: "https://pubmed.ncbi.nlm.nih.gov/28249359/" },
        method: { short: "PMID 28249359", title: "Polmone · PLCOm2012 · PMID 28249359 · 2017", url: "https://pubmed.ncbi.nlm.nih.gov/28249359/" },
        reading: { short: "Criteri O03", title: "PLCOm2012 · Rischio polmonare a sei anni · PMID 28249359", url: "https://pubmed.ncbi.nlm.nih.gov/28249359/" },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      O04: {
        title: "Prostata · rischio con PSA e altri dati",
        mode: "L",
        child: false,
        enhance: null,
        instrument: {
          title: "Prostata · rischio con PSA e altri dati · Atlante O04",
          url: "https://uroweb.org/guidelines/prostatecancer/chapter/diagnostic-evaluation",
        },
        method: {
          short: "uroweb.org",
          title: "Prostata · rischio con PSA e altri dati · uroweb.org",
          url: "https://uroweb.org/guidelines/prostatecancer/chapter/diagnostic-evaluation",
        },
        reading: {
          short: "Criteri O04",
          title: "EAU · Calcolatori per la valutazione prostatica · uroweb.org",
          url: "https://uroweb.org/guidelines/prostatecancer/chapter/diagnostic-evaluation",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      O08: {
        title: "Mammografia con supporto algoritmico",
        mode: "D",
        child: false,
        enhance: null,
        instrument: { title: "Mammografia con supporto algoritmico · Atlante O08", url: "https://pubmed.ncbi.nlm.nih.gov/39904652/" },
        method: {
          short: "PMID 39904652",
          title: "Mammografia con supporto algoritmico · PMID 39904652 · 2025",
          url: "https://pubmed.ncbi.nlm.nih.gov/39904652/",
        },
        reading: {
          short: "acr.org",
          title: "ACR · Sistema BI-RADS per il referto mammografico · acr.org",
          url: "https://www.acr.org/Clinical-Resources/Clinical-Tools-and-Reference/Reporting-and-Data-Systems/BI-RADS",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      O10: {
        title: "Tubercolosi · radiografia assistita",
        mode: "D",
        child: false,
        enhance: null,
        instrument: { title: "Tubercolosi · radiografia assistita · Atlante O10", url: "https://www.who.int/publications/i/item/9789240110373/" },
        method: {
          short: "who.int",
          title: "Tubercolosi · radiografia assistita · who.int · 2025",
          url: "https://www.who.int/publications/i/item/9789240110373/",
        },
        reading: {
          short: "Criteri O10",
          title: "OMS · Lettura assistita delle radiografie per la tubercolosi · who.int",
          url: "https://www.who.int/publications/i/item/9789240110373",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      U06: {
        title: "Vertigini e limitazioni · DHI",
        mode: "W",
        child: false,
        enhance: "G06",
        instrument: { title: "Vertigini e limitazioni · DHI · Atlante U06", url: "https://pubmed.ncbi.nlm.nih.gov/29066999/" },
        method: { short: "PMID 29066999", title: "Vertigini e limitazioni · DHI · PMID 29066999 · 2017", url: "https://pubmed.ncbi.nlm.nih.gov/29066999/" },
        reading: {
          short: "frontiersin",
          title: "DHI italiano · Impatto delle vertigini nella vita quotidiana · frontiersin.org",
          url: "https://www.frontiersin.org/journals/neurology/articles/10.3389/fneur.2017.00528/full",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      V11: {
        title: "Sintomi di occhio secco · DEQ-5",
        mode: "W",
        child: false,
        enhance: "V03",
        instrument: { title: "Sintomi di occhio secco · DEQ-5 · Atlante V11", url: "https://pubmed.ncbi.nlm.nih.gov/20093066/" },
        method: { short: "PMID 20093066", title: "Sintomi di occhio secco · DEQ-5 · PMID 20093066 · 2010", url: "https://pubmed.ncbi.nlm.nih.gov/20093066/" },
        reading: {
          short: "tfosdewsrepor",
          title: "TFOS DEWS II · DEQ-5, criterio di approfondimento · tfosdewsreport.org",
          url: "https://www.tfosdewsreport.org/report-diagnostic_methodology/131_36/en/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      M02: {
        title: "Prediabete · test CDC e ADA",
        mode: "W",
        child: false,
        enhance: "M01",
        instrument: { title: "Prediabete · test CDC e ADA · Atlante M02", url: "https://www.cdc.gov/prediabetes/pdf/Prediabetes-Risk-Test-Final.pdf" },
        method: {
          short: "cdc.gov",
          title: "Prediabete · test CDC e ADA · cdc.gov",
          url: "https://www.cdc.gov/prediabetes/pdf/Prediabetes-Risk-Test-Final.pdf",
        },
        reading: {
          short: "Criteri M02",
          title: "CDC · Assegnazione dei punti di rischio di prediabete · cdc.gov",
          url: "https://www.cdc.gov/diabetes/widgets/risktest/how-your-test-is-scored.html",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      M05: {
        title: "Rischio europeo · SCORE2 e SCORE2-OP",
        mode: "L",
        child: false,
        enhance: "M04",
        instrument: {
          title: "Rischio europeo · SCORE2 e SCORE2-OP · Atlante M05",
          url: "https://www.escardio.org/guidelines/practice-tools/cvd-prevention-toolbox/score-risk-charts/",
        },
        method: {
          short: "escardio.org",
          title: "Rischio europeo · SCORE2 e SCORE2-OP · escardio.org · 2021",
          url: "https://www.escardio.org/guidelines/practice-tools/cvd-prevention-toolbox/score-risk-charts/",
        },
        reading: {
          short: "Criteri M05",
          title: "ESC · SCORE2 e SCORE2-OP, età e aree di rischio · escardio.org",
          url: "https://www.escardio.org/guidelines/practice-tools/cvd-prevention-toolbox/score-risk-charts/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      M09: {
        title: "Albuminuria con lettura da smartphone",
        mode: "D",
        child: false,
        enhance: "K02",
        instrument: { title: "Albuminuria con lettura da smartphone · Atlante M09", url: "https://pubmed.ncbi.nlm.nih.gov/40643007/" },
        method: {
          short: "PMID 40643007",
          title: "Albuminuria con lettura da smartphone · PMID 40643007 · 2025",
          url: "https://pubmed.ncbi.nlm.nih.gov/40643007/",
        },
        reading: {
          short: "kdigo.org",
          title: "KDIGO 2024 · Classi di albuminuria e conferma del dato · kdigo.org",
          url: "https://kdigo.org/wp-content/uploads/2024/03/KDIGO-2024-CKD-Guideline.pdf#page=22",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      M11: {
        title: "Glicemia e HbA1c",
        mode: "D",
        child: false,
        enhance: "M05",
        instrument: { title: "Glicemia e HbA1c · Atlante M11", url: "https://diabetesjournals.org/care/article/49/Supplement_1/S27/163926" },
        method: {
          short: "diabetesjourn",
          title: "Glicemia e HbA1c · diabetesjournals.org · 2026",
          url: "https://diabetesjournals.org/care/article/49/Supplement_1/S27/163926",
        },
        reading: {
          short: "Criteri M11",
          title: "ADA · Glicemia e HbA1c, contesto e conferma del dato · diabetesjournals.org",
          url: "https://diabetesjournals.org/care/article-pdf/49/Supplement_1/S27/848854/dc26s002.pdf#page=2",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      M12: {
        title: "Piede diabetico · sensibilità protettiva",
        mode: "D",
        child: false,
        enhance: "D03",
        instrument: {
          title: "Piede diabetico · sensibilità protettiva · Atlante M12",
          url: "https://diabetesjournals.org/care/article-lookup/doi/10.2337/dc26-S012",
        },
        method: {
          short: "diabetesjourn",
          title: "Piede diabetico · sensibilità protettiva · diabetesjournals.org · 2026",
          url: "https://diabetesjournals.org/care/article-lookup/doi/10.2337/dc26-S012",
        },
        reading: {
          short: "Criteri M12",
          title: "ADA · Monofilamento ed esame del piede nel diabete · diabetesjournals.org",
          url: "https://diabetesjournals.org/care/article-lookup/doi/10.2337/dc26-S012",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      C02: {
        title: "Polso irregolare · fotopletismografia",
        mode: "C",
        child: false,
        enhance: "C02",
        instrument: { title: "Polso irregolare · fotopletismografia · Atlante C02", url: "https://pubmed.ncbi.nlm.nih.gov/36031651/" },
        method: {
          short: "PMID 36031651",
          title: "Polso irregolare · fotopletismografia · PMID 36031651 · 2022",
          url: "https://pubmed.ncbi.nlm.nih.gov/36031651/",
        },
        reading: { short: "Criteri C02", title: "Segnale PPG e verifica clinica del ritmo · PMID 36031651", url: "https://pubmed.ncbi.nlm.nih.gov/36031651/" },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      R01: {
        title: "Rischio di apnee · STOP-Bang",
        mode: "F",
        child: false,
        enhance: "R08",
        instrument: { title: "Rischio di apnee · STOP-Bang · Atlante R01", url: "https://www.stopbang.ca/osa/screening.html" },
        method: { short: "stopbang.ca", title: "Rischio di apnee · STOP-Bang · stopbang.ca", url: "https://www.stopbang.ca/osa/screening.html" },
        reading: {
          short: "Criteri R01",
          title: "STOP-Bang · Regole di interpretazione del test · stopbang.ca",
          url: "https://www.stopbang.ca/osa/screening.html",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      R06: {
        title: "Ricerca mirata di BPCO · CAPTURE",
        mode: "D",
        child: false,
        enhance: "R07",
        instrument: { title: "Ricerca mirata di BPCO · CAPTURE · Atlante R06", url: "https://pubmed.ncbi.nlm.nih.gov/36786790/" },
        method: { short: "PMID 36786790", title: "Ricerca mirata di BPCO · CAPTURE · PMID 36786790 · 2023", url: "https://pubmed.ncbi.nlm.nih.gov/36786790/" },
        reading: {
          short: "Criteri R06",
          title: "CAPTURE · Lettura combinata di questionario e PEF · PMID 36786790",
          url: "https://pubmed.ncbi.nlm.nih.gov/36786790/",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      R10: {
        title: "Controllo dell’asma · ACT",
        mode: "W",
        child: false,
        enhance: "R09",
        instrument: {
          title: "Controllo dell’asma · ACT · Atlante R10",
          url: "https://www.thoracic.org/members/assemblies/assemblies/srn/questionaires/act.php",
        },
        method: {
          short: "thoracic.org",
          title: "Controllo dell’asma · ACT · thoracic.org",
          url: "https://www.thoracic.org/members/assemblies/assemblies/srn/questionaires/act.php",
        },
        reading: {
          short: "Criteri R10",
          title: "ATS · Asthma Control Test, interpretazione del punteggio · thoracic.org",
          url: "https://www.thoracic.org/members/assemblies/assemblies/srn/questionaires/act.php",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      N01: {
        title: "Cambiamento cognitivo · AD8",
        mode: "W",
        child: false,
        enhance: "GP2",
        instrument: {
          title: "Cambiamento cognitivo · AD8 · Atlante N01",
          url: "https://knightadrc.wustl.edu/app/uploads/2021/06/AD8-Worksheet-English-2005.pdf#page=2",
        },
        method: { short: "PMID 30828783", title: "Cambiamento cognitivo · AD8 · PMID 30828783 · 2019", url: "https://pubmed.ncbi.nlm.nih.gov/30828783/" },
        reading: {
          short: "knightadrc",
          title: "Washington University · AD8, valutazione delle risposte · knightadrc.wustl.edu",
          url: "https://knightadrc.wustl.edu/app/uploads/2021/06/AD8-Worksheet-English-2005.pdf#page=2",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      N02: {
        title: "Memoria e disegno · Mini-Cog",
        mode: "F",
        child: false,
        enhance: "GP2",
        instrument: { title: "Memoria e disegno · Mini-Cog · Atlante N02", url: "https://mini-cog.com/" },
        method: { short: "mini-cog.com", title: "Memoria e disegno · Mini-Cog · mini-cog.com", url: "https://mini-cog.com/" },
        reading: { short: "Criteri N02", title: "Mini-Cog · Richiamo, orologio e totale · mini-cog.com", url: "https://mini-cog.com/scoring-the-mini-cog/" },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      N10: {
        title: "Componente neuropatica del dolore · painDETECT",
        mode: "W",
        child: false,
        enhance: "DOL",
        instrument: { title: "Componente neuropatica del dolore · painDETECT · Atlante N10", url: "https://pubmed.ncbi.nlm.nih.gov/17022849/" },
        method: {
          short: "PMID 17022849",
          title: "Componente neuropatica del dolore · painDETECT · PMID 17022849 · 2006",
          url: "https://pubmed.ncbi.nlm.nih.gov/17022849/",
        },
        reading: {
          short: "pmc",
          title: "painDETECT · Fasce del modulo completo · pmc.ncbi.nlm.nih.gov",
          url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4968983/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      G01: {
        title: "Capacità della persona anziana · ICOPE",
        mode: "F",
        child: false,
        enhance: "G05",
        instrument: { title: "Capacità della persona anziana · ICOPE · Atlante G01", url: "https://www.who.int/publications/i/item/9789240103726" },
        method: {
          short: "who.int",
          title: "Capacità della persona anziana · ICOPE · who.int · 2025",
          url: "https://www.who.int/publications/i/item/9789240103726",
        },
        reading: {
          short: "Criteri G01",
          title: "OMS · ICOPE, valutazione multidimensionale · who.int",
          url: "https://www.who.int/publications/i/item/9789240103726",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      G08: {
        title: "Malnutrizione nell’anziano · MNA-SF",
        mode: "F",
        child: false,
        enhance: "NUT",
        instrument: { title: "Malnutrizione nell’anziano · MNA-SF · Atlante G08", url: "https://www.mna-elderly.com/mna-forms" },
        method: { short: "mna-elderly", title: "Malnutrizione nell’anziano · MNA-SF · mna-elderly.com", url: "https://www.mna-elderly.com/mna-forms" },
        reading: {
          short: "Criteri G08",
          title: "MNA-SF · Guida alla lettura del punteggio · mna-elderly.com",
          url: "https://www.mna-elderly.com/sites/default/files/2021-10/mna-guide-english-sf.pdf#page=3",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      G09: {
        title: "Malnutrizione nell’adulto · MUST",
        mode: "F",
        child: false,
        enhance: "NUT",
        instrument: { title: "Malnutrizione nell’adulto · MUST · Atlante G09", url: "https://bapen.org.uk/pdfs/must/must_full.pdf" },
        method: { short: "bapen.org.uk", title: "Malnutrizione nell’adulto · MUST · bapen.org.uk", url: "https://bapen.org.uk/pdfs/must/must_full.pdf" },
        reading: {
          short: "Criteri G09",
          title: "BAPEN · MUST, categorie di rischio nutrizionale · bapen.org.uk",
          url: "https://www.bapen.org.uk/images/pdfs/must/italian/must-toolkit.pdf#page=2",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      G10: {
        title: "Rischio di frattura · FRAX",
        mode: "F",
        child: false,
        enhance: "OST",
        instrument: { title: "Rischio di frattura · FRAX · Atlante G10", url: "https://fraxplus.org/en/calculation-tool" },
        method: { short: "fraxplus.org", title: "Rischio di frattura · FRAX · fraxplus.org", url: "https://www.fraxplus.org/index.php/faq" },
        reading: { short: "Criteri G10", title: "FRAXplus · Rischio di frattura a dieci anni · fraxplus.org", url: "https://fraxplus.org/en/calculation-tool" },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      T01: {
        title: "Lesioni cutanee · teledermatologia",
        mode: "C",
        child: false,
        enhance: "DER",
        instrument: { title: "Lesioni cutanee · teledermatologia · Atlante T01", url: "https://pubmed.ncbi.nlm.nih.gov/30521686/" },
        method: {
          short: "PMID 30521686",
          title: "Lesioni cutanee · teledermatologia · PMID 30521686 · 2018",
          url: "https://pubmed.ncbi.nlm.nih.gov/30521686/",
        },
        reading: {
          short: "Criteri T01",
          title: "Teledermatologia · accuratezza e limiti delle immagini · PMID 30521686",
          url: "https://pubmed.ncbi.nlm.nih.gov/30521686/",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      T04: {
        title: "Lesioni della mucosa orale",
        mode: "C",
        child: false,
        enhance: "DEN",
        instrument: { title: "Lesioni della mucosa orale · Atlante T04", url: "https://pubmed.ncbi.nlm.nih.gov/37651222/" },
        method: { short: "PMID 37651222", title: "Lesioni della mucosa orale · PMID 37651222 · 2024", url: "https://pubmed.ncbi.nlm.nih.gov/37651222/" },
        reading: {
          short: "Criteri T04",
          title: "Teleodontoiatria · lettura della mucosa orale · PMID 37651222",
          url: "https://pubmed.ncbi.nlm.nih.gov/37651222/",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      T05: {
        title: "Rischio parodontale · PESS",
        mode: "W",
        child: false,
        enhance: "DEN",
        instrument: { title: "Rischio parodontale · PESS · Atlante T05", url: "https://pubmed.ncbi.nlm.nih.gov/29611224/" },
        method: { short: "PMID 29611224", title: "Rischio parodontale · PESS · PMID 29611224 · 2018", url: "https://pubmed.ncbi.nlm.nih.gov/29611224/" },
        reading: {
          short: "PMID 38430050",
          title: "PESS · Validazione e impiego epidemiologico · PMID 38430050",
          url: "https://pubmed.ncbi.nlm.nih.gov/38430050/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      A01: {
        title: "Sintomi urinari maschili · IPSS",
        mode: "W",
        child: false,
        enhance: "URI",
        instrument: {
          title: "Sintomi urinari maschili · IPSS · Atlante A01",
          url: "https://uroweb.org/guidelines/management-of-non-neurogenic-male-luts/chapter/diagnostic-evaluation",
        },
        method: {
          short: "uroweb.org",
          title: "Sintomi urinari maschili · IPSS · uroweb.org",
          url: "https://uroweb.org/guidelines/management-of-non-neurogenic-male-luts/chapter/diagnostic-evaluation",
        },
        reading: {
          short: "Criteri A01",
          title: "EAU · IPSS e valutazione dei sintomi urinari maschili · uroweb.org",
          url: "https://uroweb.org/guidelines/management-of-non-neurogenic-male-luts/chapter/diagnostic-evaluation",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      A02: {
        title: "Incontinenza · ICIQ-UI SF",
        mode: "W",
        child: false,
        enhance: "UR2",
        instrument: { title: "Incontinenza · ICIQ-UI SF · Atlante A02", url: "https://iciq.net/iciq-ui-sf" },
        method: { short: "iciq.net", title: "Incontinenza · ICIQ-UI SF · iciq.net", url: "https://iciq.net/iciq-ui-sf" },
        reading: { short: "Criteri A02", title: "ICIQ-UI SF · Punteggio e impatto delle perdite · iciq.net", url: "https://iciq.net/iciq-ui-sf" },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      U08: {
        title: "Udito neonatale · OAE e AABR",
        mode: "D",
        child: true,
        enhance: null,
        instrument: {
          title: "Udito neonatale · OAE e AABR · Atlante U08",
          url: "https://www.cdc.gov/hearing-loss-children-guide/parents-guide/newborn-hearing-screening.html",
        },
        method: {
          short: "cdc.gov",
          title: "Udito neonatale · OAE e AABR · cdc.gov · 2024",
          url: "https://www.cdc.gov/hearing-loss-children-guide/parents-guide/newborn-hearing-screening.html",
        },
        reading: {
          short: "asha.org",
          title: "ASHA · Screening neonatale dell’udito · asha.org",
          url: "https://www.asha.org/practice-portal/professional-issues/newborn-hearing-screening/",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      V09: {
        title: "Rischio di ambliopia · fotoscreening",
        mode: "D",
        child: true,
        enhance: null,
        instrument: { title: "Rischio di ambliopia · fotoscreening · Atlante V09", url: "https://pubmed.ncbi.nlm.nih.gov/35522228/" },
        method: {
          short: "PMID 35522228",
          title: "Rischio di ambliopia · fotoscreening · PMID 35522228 · 2023",
          url: "https://pubmed.ncbi.nlm.nih.gov/35522228/",
        },
        reading: { short: "aapos.org", title: "AAPOS · Fotoscreening in età pediatrica · aapos.org", url: "https://www.aapos.org/glossary/photoscreening" },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      C08: {
        title: "Cardiopatie congenite critiche",
        mode: "D",
        child: true,
        enhance: null,
        instrument: { title: "Cardiopatie congenite critiche · Atlante C08", url: "https://www.cdc.gov/heart-defects/hcp/screening/" },
        method: { short: "cdc.gov", title: "Cardiopatie congenite critiche · cdc.gov", url: "https://www.cdc.gov/heart-defects/hcp/screening/" },
        reading: {
          short: "Criteri C08",
          title: "CDC · Algoritmo neonatale CCHD e differenza fra sedi · cdc.gov",
          url: "https://www.cdc.gov/heart-defects/hcp/screening/",
        },
        scope: "Trascrizione da strumento o referto. La demo non acquisisce segnali e non analizza le immagini.",
      },
      R11: {
        title: "Sintomi suggestivi di asma in età scolare",
        mode: "W",
        child: true,
        enhance: null,
        instrument: { title: "Sintomi suggestivi di asma in età scolare · Atlante R11", url: "https://pubmed.ncbi.nlm.nih.gov/15281470/" },
        method: {
          short: "PMID 15281470",
          title: "Sintomi suggestivi di asma in età scolare · PMID 15281470 · 2004",
          url: "https://pubmed.ncbi.nlm.nih.gov/15281470/",
        },
        reading: {
          short: "Criteri R11",
          title: "Questionari scolastici per sintomi di asma · PMID 15281470",
          url: "https://pubmed.ncbi.nlm.nih.gov/15281470/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      N07: {
        title: "Sviluppo sociale · M-CHAT-R/F",
        mode: "W",
        child: true,
        enhance: null,
        instrument: {
          title: "Sviluppo sociale · M-CHAT-R/F · Atlante N07",
          url: "https://www.mchatscreen.com/wp-content/uploads/2025/03/M-CHAT-R_F_Rev_March2025.pdf",
        },
        method: {
          short: "mchatscreen",
          title: "Sviluppo sociale · M-CHAT-R/F · mchatscreen.com · 2025",
          url: "https://www.mchatscreen.com/wp-content/uploads/2025/03/M-CHAT-R_F_Rev_March2025.pdf",
        },
        reading: {
          short: "Criteri N07",
          title: "M-CHAT-R/F · Punteggio e colloquio di approfondimento · mchatscreen.com",
          url: "https://www.mchatscreen.com/mchat-rf/scoring/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
      N08: {
        title: "Tappe dello sviluppo · ASQ-3",
        mode: "F",
        child: true,
        enhance: null,
        instrument: { title: "Tappe dello sviluppo · ASQ-3 · Atlante N08", url: "https://agesandstages.com/wp-content/uploads/2020/06/ASQ3-Parent-Guide.pdf" },
        method: {
          short: "agesandstages",
          title: "Tappe dello sviluppo · ASQ-3 · agesandstages.com",
          url: "https://agesandstages.com/wp-content/uploads/2020/06/ASQ3-Parent-Guide.pdf",
        },
        reading: {
          short: "support",
          title: "ASQ-3 · Punteggi per dominio e versione per età · support.agesandstages.com",
          url: "https://support.agesandstages.com/kb/article/159-what-are-valid-scores-for-asq3-questionnaires-do-the-scores-in-all-different-age-intervals-range-from-0-to-60/",
        },
        scope: "Prova illustrativa. Usare il protocollo originale e la versione autorizzata per i valori e i criteri di lettura.",
      },
    };
  },
});
function activeFields(k3, d4) {
  return protocols[k3].fields.filter((f4) => (!f4.when || f4.when(d4)) && !(f4.optional && isblank(d4[f4.key])));
}
function add2(code, a3, name, info3, fields, brief, note, action2, opt = {}) {
  const id2 = atlasId(code),
    source2 = atlas[code];
  if (!source2 || protocols[id2]) throw Error("Codice " + id2);
  const device = source2.mode === "D",
    manual = device || source2.mode === "C" || opt.manual;
  const meta = manual ? manuals : [];
  const list = [...fields, ...meta];
  const ref3 = [source2.method.title, source2.method.url];
  const t4 = {
    code,
    a: a3,
    name,
    device,
    manual,
    child: source2.child,
    enhance: source2.enhance,
    fields: list,
    brief,
    explain: note,
    action: action2,
    min: opt.min || 2,
    kind: opt.kind || types[source2.mode],
    ref: ref3,
    desc:
      opt.desc ||
      source2.title + ". " + (device ? "Inserimento manuale delle misure o del giudizio strumentale." : "Scheda dimostrativa del metodo di riferimento."),
    info: info3,
    tags: [
      code,
      source2.title,
      source2.instrument.title,
      device ? "strumento valori manuali" : "",
      source2.child ? "pediatria bambini neonati" : "",
      opt.tags || "",
    ].join(" "),
    note: opt.notice || (device ? "Trascrivi i risultati del referto. Puoi allegare il documento originale. Il telefono non esegue l’esame." : safeNote),
    links: [[source2.reading.title, source2.reading.url]],
    ...opt,
  };
  t4.manual = !!manual;
  protocols[id2] = t4;
  byCode[code] = t4;
  protocolForms[id2] = [[opt.heading || (device ? "Valori dello strumento" : t4.manual ? "Dati rilevati" : "Compila la scheda"), ...list]];
  const values = {};
  for (const f4 of list) if ((!f4.when || f4.when(values)) && !isblank(f4.ex)) values[f4.key] = f4.ex;
  protocolExamples[id2] = values;
}
function pair(d4, key = "dx", other = "sx", heading2 = "Esito per lato") {
  const values = [d4[key], d4[other]],
    n4 = values.filter((v4) => v4 === 0).length;
  return {
    label: heading2,
    value: String(n4),
    unit: "su 2",
    summary: "Esito favorevole riportato per " + n4 + " lati su due. Controlla separatamente le due risposte e gli eventuali dati mancanti.",
    graph: tags([
      ["Destro", d4[key] === 0 ? "Pass" : d4[key] === 1 ? "Verifica" : "Incompleto"],
      ["Sinistro", d4[other] === 0 ? "Pass" : d4[other] === 1 ? "Verifica" : "Incompleto"],
    ]),
    status: true,
  };
}
function protocolRule(k3, d4) {
  const t4 = protocols[k3];
  if (!t4) return "";
  for (const f4 of activeFields(k3, d4)) {
    const v4 = d4[f4.key];
    if (v4 != null && f4.step && (v4 - f4.min) % f4.step !== 0) return "Per " + f4.label + " usa valori a passi di " + f4.step + ".";
  }
  return t4.check?.(d4) || "";
}
function chunkWords(s3, n4 = 19) {
  const out = [];
  let x4 = String(s3).trim();
  while (x4.length > n4) {
    let j4 = x4.lastIndexOf(" ", n4);
    if (j4 < 6) j4 = n4;
    out.push(x4.slice(0, j4));
    x4 = x4.slice(j4).trim();
  }
  if (x4) out.push(x4);
  return out;
}
function protocolSolve(k3, d4) {
  const t4 = protocols[k3],
    all = activeFields(k3, d4),
    visible = all.filter((f5) => !f5.free && !f5.skip);
  const out = t4.read?.(d4) || {},
    f4 = visible.find((x4) => x4.key === (out.main || t4.main)) || visible[0];
  if (!f4) throw Error("Dati mancanti");
  const raw = d4[f4.key],
    val = out.value ?? (f4.choices ? labelFor(f4, raw) : it(raw)),
    value = String(val);
  const unit = out.unit ?? parsedUnit(f4, d4);
  const result = value + (unit ? " " + unit : "");
  const title = out.title || (t4.device ? "Dato strumentale" : t4.manual ? "Dato riportato" : "Esito del modulo");
  const label = out.label || t4.label || f4.short || f4.label;
  const brief = out.brief || t4.brief;
  const note = out.note || t4.explain;
  const action2 = out.action || t4.action,
    short = out.short || t4.short || "Confronto con il medico";
  const context = visible
    .filter((x4) => x4.key !== f4.key && !["care", "mode"].includes(x4.key))
    .slice(0, 2)
    .map((x4) => (x4.short || x4.label) + " · " + describe(x4, d4))
    .join(". ");
  const summary = out.summary || [label + " · " + result, out.comment || t4.comment || context].filter(Boolean).join(". ").replace(/[.]*$/, ".");
  const basis = { brief, note, ...(out.ticks ? { ticks: out.ticks, value: out.num } : {}) };
  const rows = [],
    refs = [];
  const row = (l4, v4, ref3 = "") => {
    rows.push([l4, v4]);
    refs.push(ref3);
  };
  for (const x4 of all) {
    if (x4.skip || (x4.when && !x4.when(d4))) continue;
    let v4 = describe(x4, d4);
    if (x4.datetime) {
      const [date, time2] = v4.split("T");
      v4 = date.split("-").reverse().join("/") + " " + time2;
    }
    const ref3 =
      x4.ref ||
      (x4.free
        ? "Trascrizione"
        : x4.choices
          ? "Voce selezionata"
          : x4.limit || (x4.key === f4.key && t4.device && d4.range ? "Vedi riferimento" : x4.key === f4.key ? brief : "Dato riportato"));
    if (x4.key === "care") {
      row("Contesto assistito", "Confermato", "Operatore presente");
      continue;
    }
    if (x4.free) {
      chunkWords(v4).forEach((piece, i4) => row(i4 ? "" : x4.label, piece, i4 ? "" : ref3));
    } else if (x4.choices && v4.length > 21) chunkWords(v4, 21).forEach((piece, i4) => row(i4 ? "" : x4.short || x4.label, piece, i4 ? "" : ref3));
    else row(x4.short || x4.label, v4, ref3);
  }
  for (const rr3 of out.rows || []) row(...rr3);
  const status = out.status ?? (!out.graph && !!f4.choices);
  const graph =
    out.graph ||
    (f4.choices
      ? tags(
          visible
            .filter((x4) => x4.choices && x4.key !== "care")
            .slice(0, 4)
            .map((x4) => [x4.abbr || x4.short || x4.label, labelFor(x4, d4[x4.key])]),
        )
      : numberChart([[f4.abbr || "Valore", raw]], unit));
  const plot = {
    title: out.graphTitle || t4.chart || label,
    caption:
      out.caption ||
      t4.caption ||
      (status
        ? "Le voci mostrano gli esiti trascritti. Ogni riga si legge separatamente."
        : "La barra rappresenta il dato riportato. La sua lunghezza non esprime il rischio."),
    rows: graph,
    kind: status ? "tags" : "bars",
  };
  return {
    label,
    value,
    unit,
    rows,
    refs,
    plot,
    basis,
    text: t4.info,
    interpretation: { title, summary, action: action2, short },
    alert: out.alert || "",
    urgent: !!out.urgent,
    manual: t4.manual,
  };
}
function scale(code, a3, name, scaleName, hi3, ex, items, note, action2, interpret, opt = {}) {
  const lo3 = opt.lo || 0,
    rangeText = range(lo3, hi3) + " punti";
  const fields = items.length
    ? [
        change(choose("mode", "Come vuoi inserire i dati?", "Per voce|Punteggio totale", opt.totalFirst ? 1 : 0)),
        ...items.map((f4) => when(f4, (d4) => d4.mode === 0 && (!f4.when || f4.when(d4)))),
        when(int("score", scaleName + " · totale", "pt", lo3, hi3, ex, { step: opt.step || 1, ref: rangeText }), (d4) => d4.mode === 1),
      ]
    : [int("score", scaleName + " · totale", "pt", lo3, hi3, ex, { step: opt.step || 1, ref: rangeText })];
  const total2 = (d4) => (!items.length || d4.mode === 1 ? d4.score : sum(items.filter((f4) => !f4.when || f4.when(d4)).map((f4) => d4[f4.key])));
  const info3 =
    opt.help ||
    "Usa il modulo originale " +
      scaleName +
      ". " +
      (items.length
        ? "Riporta i punti già attribuiti a ciascuna voce, oppure trascrivi il totale."
        : "Trascrivi il punteggio completo, controllando la versione.") +
      " " +
      (opt.period || "");
  add2(code, a3, name, info3, [...(opt.before || []), ...fields, ...(opt.after || [])], rangeText, note, action2, {
    ...opt,
    kind: opt.kind || "Scala · " + scaleName,
    heading: "Punteggio " + scaleName,
    check: (d4) => {
      const n4 = total2(d4);
      return n4 < lo3 || n4 > hi3 ? "Controlla i valori rispetto al modulo originale." : opt.validate?.(n4, d4) || "";
    },
    read: (d4) => {
      const n4 = total2(d4),
        part = interpret(n4, d4),
        comment = typeof part === "string" ? part : part.comment;
      return scoreResult(scaleName, n4, lo3, hi3, comment, { ...(typeof part === "string" ? {} : part), ...(opt.extra?.(n4, d4) || {}) });
    },
  });
}
var newAreas,
  protocols,
  protocolForms,
  protocolExamples,
  byCode,
  atlasId,
  types,
  fnum,
  int,
  choose,
  yn2,
  free,
  maybe,
  when,
  change,
  side,
  sex,
  age,
  pct,
  pulse,
  it,
  show,
  sum,
  round,
  range,
  isblank,
  parsedUnit,
  labelFor,
  describe,
  safeNote,
  caution,
  manuals,
  bar,
  scaled,
  numberChart,
  tags,
  validSignal,
  mono,
  underReview,
  reportOnly,
  sidesData,
  namesSide,
  bilat,
  requireSide,
  needOne,
  good,
  tones,
  db,
  ankle,
  fund,
  childNote,
  months,
  neoAlert,
  ageForms,
  asqDomains,
  points,
  yespts,
  labels,
  opts,
  scoreResult,
  flagRead,
  safeguard,
  priority,
  protectedStep,
  impact,
  domains;
var init_protocols = __esm({
  "../../../sites/otofarma-screening/dist/protocols.js"() {
    init_atlas();
    newAreas = {
      brain: ["Cervello e memoria", "Neurologia cognizione sviluppo emicrania"],
      mind: ["Salute mentale", "Psicologia umore ansia benessere comportamento"],
      habits: ["Alcol, fumo e sostanze", "Dipendenze stili di vita uso di farmaci"],
      women: ["Salute femminile", "Mammella seno ginecologia maternità prevenzione"],
    };
    protocols = {};
    protocolForms = {};
    protocolExamples = {};
    byCode = {};
    atlasId = (code) => (["U06", "V03", "M05", "M06", "C02", "C03", "G05", "G06"].includes(code) ? "X" + code : code);
    types = { D: "Strumento · dati manuali", F: "Prova assistita", L: "Valori da referto", W: "Modulo guidato", C: "Rilevazione esterna" };
    fnum = (key, label, unit, min, max, ex, opts2 = {}) => ({ key, label, unit, min, max, ex, ...opts2 });
    int = (key, label, unit, min, max, ex, opts2 = {}) => fnum(key, label, unit, min, max, ex, { whole: true, ...opts2 });
    choose = (key, label, opts2, ex = 0, more = {}) => ({ key, label, choices: opts2.split("|").map((x4, i4) => [i4, x4]), ex, compact: true, ...more });
    yn2 = (key, label, ex = 0, opt = {}) => choose(key, label, "No|Sì", ex, opt);
    free = (key, label, ex = "", length = 36) => ({ key, label, ex, free: true, length, optional: true, unit: "" });
    maybe = (f4, when2 = void 0) => ({ ...f4, optional: true, when: when2 });
    when = (f4, fn2) => ({ ...f4, when: fn2 });
    change = (f4) => ({ ...f4, refresh: true });
    side = (pair2 = true) => choose("side", "Lato esaminato", pair2 ? "Destro|Sinistro|Entrambi" : "Destro|Sinistro");
    sex = () => ({
      key: "sex",
      label: "Sesso per il protocollo",
      choices: [
        ["F", "Donna"],
        ["M", "Uomo"],
      ],
      ex: "F",
    });
    age = (a3 = 18, b4 = 110) => int("age", "Età", "anni", a3, b4, 67);
    pct = (k3, l4, v4) => fnum(k3, l4, "%", 0, 100, v4);
    pulse = () => int("bpm", "Frequenza cardiaca", "bpm", 1, 350, 73);
    it = (n4) => Number(n4).toLocaleString("it-IT", { maximumFractionDigits: 5, useGrouping: false });
    show = (n4, unit = "") => it(n4) + (unit ? " " + unit : "");
    sum = (arr) => arr.reduce((s3, n4) => s3 + n4, 0);
    round = (n4, z4 = 2) => Number(n4.toFixed(z4));
    range = (min, max) => it(min) + "–" + it(max);
    isblank = (x4) => x4 == null || String(x4).trim() === "";
    parsedUnit = (f4, d4) => (f4.units ? f4.units(d4) : f4.unit || "");
    labelFor = (f4, v4) => f4.choices?.find((x4) => x4[0] === v4)?.[1] ?? String(v4 ?? "");
    describe = (f4, d4) => (f4.choices ? labelFor(f4, d4[f4.key]) : f4.free ? d4[f4.key] : show(d4[f4.key], parsedUnit(f4, d4)));
    safeNote = "Demo con dati fittizi. Per i casi reali segui il protocollo del professionista che ha eseguito la prova.";
    caution = "Se la situazione è reale, richiedi subito una valutazione sanitaria. In caso di emergenza chiama il 112.";
    manuals = [
      free("model", "Strumento o kit e versione", "Modello demo", 38),
      { key: "taken", label: "Data e ora della rilevazione", free: true, optional: true, ex: "", datetime: true },
      free("range", "Riferimento o limite del referto", "", 36),
      free("reportNote", "Nota o indicazione del professionista", "", 90),
    ];
    bar = (label, value, total2, unit = "", pretty) => ({ label, value, total: Math.max(total2, 1e-6), pretty: pretty || show(value, unit) });
    scaled = (label, v4, max, u4) => bar(label, v4, max, u4);
    numberChart = (values, unit = "") => {
      const items = values.filter((x4) => Number.isFinite(x4[1])),
        max = Math.max(0.001, ...items.map((x4) => Math.abs(x4[1])));
      return items.map(([l4, v4]) => bar(l4, Math.abs(v4), max, unit, show(v4, unit)));
    };
    tags = (rows) => rows.map(([label, pretty]) => bar(label, 1, 1, "", pretty));
    validSignal = () => choose("qa", "Qualità della registrazione", "Adeguata|Limitata|Non valutabile");
    mono = (key, name) => choose(key, name, "Pass|Refer|Non valido|Non eseguito");
    underReview = "Chiedi al professionista di verificare la qualità o completare la registrazione.";
    reportOnly = "Usa il giudizio originale";
    sidesData = ["dx", "sx"];
    namesSide = ["Destro", "Sinistro"];
    bilat = (keys, title, fn2) => keys.map((k3, i4) => fn2(k3, namesSide[i4] + " · " + title));
    requireSide = (d4) => (d4.dx === 3 && d4.sx === 3 ? "Indica almeno un lato esaminato oppure salta questa prova." : "");
    needOne = (d4, keys) => (keys.every((k3) => isblank(d4[k3])) ? "Inserisci almeno una delle misure disponibili sul documento." : "");
    good = (d4, chart) =>
      d4.qa
        ? {
            ...chart,
            action: chart.urgent ? chart.action : underReview,
            title: "Qualità da verificare",
            summary: "Registrazione di qualità limitata o non valutabile. Il dato è riportato solo come promemoria.",
          }
        : chart;
    tones = [500, 1e3, 2e3, 4e3];
    db = tones.flatMap((h3) =>
      sidesData.map((k3, i4) =>
        maybe(fnum(k3 + h3, namesSide[i4] + " · " + h3 + " Hz", "dB HL", -20, 140, 15 + 5 * i4, { ref: "Soglia riportata" }), (d4) => d4.mode === 1),
      ),
    );
    add2(
      "U04",
      "ear",
      "Audiometria tonale",
      "Scegli il tipo di referto. Trascrivi l’esito dello screening oppure le soglie disponibili per ogni orecchio. Lascia vuoti i valori assenti.",
      [
        change(choose("mode", "Tipo di documento", "Screening a livello fisso|Soglie per frequenza", 1)),
        ...bilat(sidesData, "screening", (k3, l4) => when(mono(k3, l4), (d4) => d4.mode === 0)),
        when(fnum("level", "Livello di presentazione", "dB HL", -10, 130, 25), (d4) => d4.mode === 0),
        when(int("hz", "Frequenza applicata", "Hz", 125, 16e3, 1e3), (d4) => d4.mode === 0),
        ...db,
      ],
      "Esito per orecchio",
      "Pass e Refer indicano l’esito del protocollo in uso. Il livello di presentazione è l’intensità del tono usato per lo screening.",
      "Conserva l’audiogramma e mostra i due lati al professionista.",
      {
        min: 4,
        check: (d4) =>
          d4.mode === 1
            ? needOne(
                d4,
                db.map((f4) => f4.key),
              )
            : requireSide(d4),
        read: (d4) => {
          if (d4.mode === 0)
            return {
              ...pair(d4, void 0, void 0, "Lati con esito Pass"),
              ...(d4.dx || d4.sx ? { action: "Segui il richiamo del centro audiologico per i lati da verificare." } : {}),
            };
          const numbers = sidesData.map((k3) => tones.filter((h3) => !isblank(d4[k3 + h3])).length);
          return {
            label: "Soglie trascritte",
            value: String(numbers[0] + numbers[1]),
            unit: "su 8",
            title: "Soglie per frequenza",
            brief: "Audiogramma · dB HL",
            summary:
              "Numero di soglie riportate per orecchio. Destro " +
              numbers[0] +
              ", sinistro " +
              numbers[1] +
              ". Il conteggio indica solo quanti dati sono disponibili.",
            note: "La soglia indica il suono più debole percepito alla frequenza indicata. Ogni orecchio e ogni frequenza hanno un proprio valore.",
            graph: tones
              .filter((h3) => sidesData.some((k3) => !isblank(d4[k3 + h3])))
              .map((h3) => bar(h3 + " Hz", 1, 1, "", sidesData.map((k3) => (d4[k3 + h3] == null ? "–" : it(d4[k3 + h3]))).join(" / "))),
            caption: "Valori in dB HL. Il primo è dell’orecchio destro, il secondo del sinistro. Il trattino indica un dato assente.",
            graphTitle: "Soglie destra / sinistra",
            status: true,
          };
        },
      },
    );
    add2(
      "U07",
      "ear",
      "Video-otoscopia",
      "Allega le immagini e indica cosa il professionista ha potuto osservare nel condotto e sul timpano.",
      [
        side(),
        choose("canal", "Visibilità del condotto", "Completa|Parziale|Assente"),
        choose("drum", "Visibilità del timpano", "Completa|Parziale|Assente", 1),
        choose("finding", "Lettura ORL", "In attesa|Controllo abituale|Approfondire|Non valutabile"),
      ],
      reportOnly,
      "La qualità dell’inquadratura può limitare la lettura del condotto e del timpano.",
      "Condividi immagini e giudizio con lo specialista ORL.",
      {
        main: "finding",
        read: (d4) => ({
          title: "Lettura del timpano",
          action:
            d4.drum || d4.canal
              ? "Chiedi allo specialista se occorre completare le immagini."
              : "Conserva il giudizio dello specialista e segui le sue indicazioni.",
        }),
      },
    );
    add2(
      "C03",
      "heart",
      "ECG a una derivazione",
      "Riporta il responso del dispositivo e conserva il tracciato per la lettura del medico.",
      [
        int("dur", "Durata del tracciato", "s", 1, 86400, 30),
        maybe(pulse()),
        validSignal(),
        choose("finding", "Responso dello strumento", "Ritmo sinusale|Possibile FA|Altro esito|Non classificato"),
        choose("review", "Revisione del medico", "Da eseguire|Eseguita"),
      ],
      "Conferma sul tracciato",
      "La frequenza cardiaca da sola non identifica un’aritmia. FA indica fibrillazione atriale.",
      "Fai leggere al medico il tracciato originale.",
      {
        main: "finding",
        tags: "fibrillazione atriale ritmo monoderivazione",
        read: (d4) =>
          good(d4, {
            action: d4.finding ? "Sottoponi il tracciato al medico per chiarire la segnalazione." : "Conserva la registrazione e riferisci eventuali disturbi.",
            graph: tags([
              ["Tracciato", d4.dur + " s"],
              ["Frequenza", d4.bpm ? d4.bpm + " bpm" : "–"],
              ["Lettura", d4.review ? "Eseguita" : "Da eseguire"],
            ]),
            status: true,
          }),
      },
    );
    add2(
      "C07",
      "lungs",
      "Pulsossimetria",
      "Copia la saturazione periferica e, se presente, la frequenza. Considera il segnale e le indicazioni già ricevute.",
      [
        pct("sat", "Saturazione SpO2", 97),
        maybe(pulse()),
        validSignal(),
        choose("support", "Condizioni della misura", "Aria ambiente|Ossigenoterapia|Non indicato"),
        maybe(pct("target", "Limite inferiore prescritto", null)),
      ],
      "Obiettivo individuale",
      "Movimento, perfusione e pigmentazione possono alterare la lettura. I sintomi vanno sempre considerati.",
      "Rivedi con il medico il valore rispetto al tuo obiettivo. Non modificare la terapia in autonomia.",
      {
        read: (d4) => {
          const low = d4.sat < 90 || d4.sat < d4.target;
          return good(d4, {
            summary:
              "Saturazione registrata " +
              it(d4.sat) +
              "%." +
              (d4.target != null
                ? d4.sat < d4.target
                  ? " Al di sotto del limite trascritto."
                  : " Almeno pari al limite trascritto."
                : " La lettura va confrontata con il contesto clinico."),
            graph: [scaled("SpO2", d4.sat, 100, "%"), ...(d4.target != null ? [scaled("Limite", d4.target, 100, "%")] : [])],
            caption: "Quota percentuale indicata dal pulsossimetro. Il limite è quello personale, se inserito.",
            ...(low ? { alert: caution, urgent: true, action: caution } : {}),
          });
        },
        notice: "In caso di grave difficoltà respiratoria richiedi subito assistenza di emergenza, qualunque sia il numero.",
      },
    );
    add2(
      "M11",
      "met",
      "Glicemia e HbA1c",
      "Trascrivi uno o entrambi i risultati, rispettando le unità del laboratorio o dell’analizzatore.",
      [
        change(choose("mode", "Esami riportati", "Entrambi|Glicemia|Solo HbA1c")),
        when(choose("sample", "Campione per glicemia", "Plasma venoso|Sangue capillare|Altro"), (d4) => d4.mode !== 2),
        when(choose("fast", "Momento della misura", "Digiuno|Dopo pasto|Occasionale"), (d4) => d4.mode !== 2),
        when(change(choose("gu", "Unità della glicemia", "mg/dL|mmol/L")), (d4) => d4.mode !== 2),
        when(
          fnum("sugar", "Glicemia", "mg/dL", 0.1, 2500, 98, { units: (d4) => (d4.gu ? "mmol/L" : "mg/dL"), ref: "Metodo del centro" }),
          (d4) => d4.mode !== 2,
        ),
        when(change(choose("hu", "Unità della glicata", "%|mmol/mol")), (d4) => d4.mode !== 1),
        when(
          fnum("hba", "Emoglobina glicata", "%", 0.1, 500, 5.6, { units: (d4) => (d4.hu ? "mmol/mol" : "%"), ref: "Metodo del centro" }),
          (d4) => d4.mode !== 1,
        ),
      ],
      "Riferimento del centro",
      "La glicemia descrive il momento del prelievo. La glicata riflette l’andamento dei mesi precedenti.",
      "Confronta il risultato con il laboratorio e il medico, indicando il tipo di campione.",
      {
        check: (d4) =>
          (d4.mode !== 2 && d4.gu === 1 && d4.sugar > 140) || (d4.mode !== 1 && d4.hu === 0 && d4.hba > 30)
            ? "Verifica l’unità selezionata e il valore trascritto."
            : "",
        read: (d4) => {
          const glucose = d4.mode !== 2,
            h3 = d4.mode !== 1,
            g4 = d4.gu ? "mmol/L" : "mg/dL",
            u4 = d4.hu ? "mmol/mol" : "%";
          const critical = glucose && (d4.sugar < (d4.gu ? 3.9 : 70) || d4.sugar >= (d4.gu ? 16.7 : 300));
          return {
            main: glucose ? "sugar" : "hba",
            graph: tags([...(glucose ? [["Glicemia", show(d4.sugar, g4)]] : []), ...(h3 ? [["HbA1c", show(d4.hba, u4)]] : [])]),
            status: true,
            caption: "Le due misure descrivono tempi diversi. Ogni dato conserva la propria unità.",
            ...(critical ? { alert: caution, urgent: true, action: caution } : {}),
          };
        },
      },
    );
    add2(
      "M12",
      "skin",
      "Piede diabetico · sensibilità",
      "Riporta l’esame eseguito dall’operatore con monofilamento da 10 g e la seconda prova. Indica le sedi nella nota.",
      [
        ...bilat(sidesData, "sensibilità", (k3, l4) => choose(k3, l4, "Presente|Ridotta o assente|Non esaminato")),
        choose("second", "Seconda prova neurologica", "Vibrazione|Temperatura|Puntura|Altra|Non eseguita"),
        choose("finding", "Esito seconda prova", "Conservata|Da approfondire|Non valutata"),
        yn2("wound", "Ferita attiva segnalata"),
      ],
      "Monofilamento da 10 g",
      "Il peso identifica lo strumento. La sensibilità protettiva va valutata per ciascun piede.",
      "Porta il risultato alla visita dedicata al piede diabetico.",
      {
        check: (d4) =>
          d4.dx === 2 && d4.sx === 2
            ? "Seleziona almeno un piede esaminato."
            : d4.second === 4 && d4.finding !== 2
              ? "Per la seconda prova indica Non valutata."
              : "",
        read: (d4) => ({
          label: "Lati con sensibilità presente",
          value: String([d4.dx, d4.sx].filter((v4) => v4 === 0).length),
          unit: "su 2",
          summary: "Il dato riguarda i siti esaminati. La seconda prova e le eventuali ferite sono riportate a parte.",
          graph: tags([
            ["Destro", ["Presente", "Da verificare", "Non valutato"][d4.dx]],
            ["Sinistro", ["Presente", "Da verificare", "Non valutato"][d4.sx]],
            ["Ferita", d4.wound ? "Segnalata" : "No"],
          ]),
          status: true,
          ...(d4.wound
            ? {
                alert: "Per una ferita attiva del piede nel diabete contatta oggi stesso il team di cura.",
                urgent: true,
                action: "Rivolgiti subito al servizio per il piede diabetico.",
              }
            : {}),
        }),
      },
    );
    add2(
      "R06",
      "lungs",
      "BPCO · CAPTURE",
      "Usa il punteggio del modulo CAPTURE. Tra 2 e 4 punti completa i dati con il picco di flusso misurato.",
      [
        change(int("score", "Punteggio CAPTURE", "pt", 0, 6, 3, { ref: "0–6 punti" })),
        when(sex(), (d4) => d4.score >= 2 && d4.score <= 4),
        when(int("pef", "Picco di flusso PEF", "L/min", 1, 1600, 370), (d4) => d4.score >= 2 && d4.score <= 4),
      ],
      "0–6 pt e PEF se previsto",
      "A 2–4 punti è previsto il PEF. Il criterio dello studio è sotto 250 L/min per le donne o 350 per gli uomini. Da 5 punti si approfondisce.",
      "Valuta con il medico se occorre una spirometria.",
      {
        read: (d4) => {
          const more = d4.score >= 5 || (d4.score >= 2 && d4.score <= 4 && d4.pef < (d4.sex === "F" ? 250 : 350));
          return {
            summary:
              "CAPTURE " +
              d4.score +
              " su 6. " +
              (more
                ? "È soddisfatto il criterio di approfondimento del protocollo."
                : "Il criterio non è raggiunto. I sintomi persistenti meritano comunque attenzione."),
            title: more ? "Approfondire il respiro" : "Criterio non raggiunto",
            graph: [bar("CAPTURE", d4.score, 6, "pt")],
            caption: "Punti su 6. Il picco di flusso, quando richiesto, si legge separatamente.",
          };
        },
      },
    );
    ankle = [
      ["br", "Braccio destro"],
      ["bl", "Braccio sinistro"],
      ["pr", "Pedidia destra"],
      ["tr", "Tibiale post. destra"],
      ["pl", "Pedidia sinistra"],
      ["tl", "Tibiale post. sinistra"],
    ].map(([k3, l4], i4) => when(int(k3, l4, "mmHg", 1, 400, [122, 126, 133, 131, 129, 130][i4]), (d4) => d4.mode === 1));
    add2(
      "C05",
      "heart",
      "Indice caviglia-braccio · ABI",
      "Copia gli indici o usa tutte e sei le pressioni sistoliche del protocollo Doppler. Per arterie non comprimibili usa solo il giudizio originale.",
      [
        change(choose("mode", "Dati disponibili", "Indici del referto|Pressioni Doppler|Non comprimibile")),
        ...sidesData.map((k3, i4) => maybe(fnum(k3, "ABI " + namesSide[i4].toLowerCase(), "", 0, 5, i4 ? 1.03 : 1.04), (d4) => d4.mode === 0)),
        ...ankle,
        when(side(), (d4) => d4.mode === 2),
      ],
      "Rapporto per lato",
      "Per lato si divide la pressione più alta alla caviglia per la più alta delle due braccia. Servono arterie comprimibili e letture valide.",
      "Rivedi i due lati con il medico che segue la circolazione.",
      {
        check: (d4) => (d4.mode === 0 ? needOne(d4, sidesData) : ""),
        read: (d4) => {
          if (d4.mode === 2)
            return {
              label: "Comprimibilità",
              value: "Non comprimibile",
              unit: "",
              summary: "Il referto segnala una limitazione della misura. Non è stato prodotto un indice.",
              status: true,
              graph: tags([["ABI", "Non calcolato"]]),
            };
          const den = Math.max(d4.br, d4.bl),
            right = d4.mode ? round(Math.max(d4.pr, d4.tr) / den) : d4.dx,
            left = d4.mode ? round(Math.max(d4.pl, d4.tl) / den) : d4.sx;
          return {
            label: "ABI destro / sinistro",
            value: [right, left].map((x4) => (x4 == null ? "–" : it(x4))).join(" / "),
            unit: "",
            graph: numberChart([
              ["Destro", right],
              ["Sinistro", left],
            ]),
            caption: "Confronto fra i lati sulla stessa scala. Il trattino indica un lato senza misura.",
            summary:
              "ABI destro " +
              (right == null ? "non riportato" : it(right)) +
              ", sinistro " +
              (left == null ? "non riportato" : it(left)) +
              ". " +
              (d4.mode ? "Calcolo sulle pressioni inserite." : "Valori del referto."),
          };
        },
      },
    );
    add2(
      "M09",
      "kidney",
      "Albuminuria · kit uACR",
      "Riporta la classe o la misura del kit autorizzato per il telefono. Puoi registrare codice del lotto e riferimento del kit.",
      [
        change(choose("mode", "Tipo di risultato", "mg/g|mg/mmol|Categoria|Lettura non valida")),
        when(fnum("acr", "Albumina / creatinina", "mg/g", 0, 1e5, 14, { units: (d4) => (d4.mode ? "mg/mmol" : "mg/g") }), (d4) => d4.mode < 2),
        when(choose("cat", "Categoria del kit", "A1|A2|A3|Altra, vedi nota"), (d4) => d4.mode === 2),
        free("lot", "Lotto del kit", "L-01", 18),
      ],
      "Classe o unità del kit",
      "La classe è quella indicata dal sistema. Un dato isolato va verificato con il medico e confrontato nel tempo.",
      "Porta l’esito e il riferimento del kit al tuo medico.",
      {
        read: (d4) =>
          d4.mode === 3
            ? {
                value: "Non valida",
                label: "Lettura",
                action: underReview,
                summary: "Il kit non ha fornito un dato utilizzabile. Nessun valore è stato attribuito.",
              }
            : { main: d4.mode === 2 ? "cat" : "acr" },
      },
    );
    add2(
      "R05",
      "lungs",
      "Studio del sonno · HSAT",
      "Riporta il nome dell’indice dal referto domiciliare e la durata utile. Mantieni distinta la lettura dello specialista.",
      [
        change(choose("mode", "Indice disponibile", "REI|AHI|Non conclusivo")),
        when(fnum("index", "Indice del referto", "eventi/h", 0, 300, 8.5), (d4) => d4.mode !== 2),
        maybe(int("dur", "Tempo utile", "min", 1, 2400, 405)),
        maybe(pct("nadir", "SpO2 minima", 91)),
        validSignal(),
      ],
      "Indice del referto",
      "Il REI usa il tempo di monitoraggio, l’AHI il tempo di sonno. Il medico valuta anche la qualità del segnale.",
      "Condividi con lo specialista del sonno l’intera registrazione.",
      {
        read: (d4) =>
          good(
            d4,
            d4.mode === 2
              ? { label: "Studio domiciliare", value: "Non conclusivo", action: underReview, summary: "Il referto non fornisce un indice utilizzabile." }
              : {
                  label: d4.mode ? "AHI" : "REI",
                  main: "index",
                  graph: tags([["Indice", show(d4.index, "/h")], ...(d4.nadir != null ? [["SpO2 min.", d4.nadir + "%"]] : [])]),
                  status: true,
                },
          ),
      },
    );
    add2(
      "G11",
      "bone",
      "Ultrasuoni del calcagno",
      "Trascrivi almeno uno dei dati QUS dello stesso calcagno. Per confronti nel tempo specifica modello e riferimento.",
      [
        side(false),
        maybe(fnum("sos", "Velocità SOS", "m/s", 1, 5e3, 1530)),
        maybe(fnum("bua", "Attenuazione BUA", "dB/MHz", -100, 1e3, 85)),
        maybe(fnum("stiff", "Indice di rigidità", "", -100, 1e3, 91)),
        maybe(fnum("ts", "T-score QUS", "", -20, 20, -1.3)),
      ],
      "Riferimento QUS",
      "Gli ultrasuoni del tallone hanno riferimenti specifici per modello. Le soglie della densitometria DXA non si applicano qui.",
      "Valuta con il medico se occorrono altri esami per la salute ossea.",
      {
        check: (d4) => needOne(d4, ["sos", "bua", "stiff", "ts"]),
        read: (d4) => ({
          main: ["sos", "bua", "stiff", "ts"].find((k3) => d4[k3] != null),
          status: true,
          graph: tags(
            [
              ["SOS", d4.sos],
              ["BUA", d4.bua],
              ["Rigidità", d4.stiff],
              ["T-score", d4.ts],
            ]
              .filter((x4) => x4[1] != null)
              .map(([l4, x4]) => [l4, it(x4)]),
          ),
          caption: "I valori del calcagno usano unità diverse. Il T-score si riferisce solo al dispositivo QUS.",
        }),
      },
    );
    add2(
      "V08",
      "eye",
      "Stereopsi 3D · ASTEROID",
      "Inserisci la soglia già rilevata su tablet 3D dedicato e la distanza. Scegli la scala indicata dallo strumento.",
      [
        change(choose("mode", "Unità di lettura", "Secondi d’arco|Log10 arcsec|Non valida")),
        when(fnum("depth", "Soglia di stereopsi", "arcsec", -5, 5e4, 65, { units: (d4) => (d4.mode ? "log arcsec" : "arcsec") }), (d4) => d4.mode !== 2),
        maybe(fnum("dist", "Distanza", "cm", 1, 600, 42)),
      ],
      "Versione e distanza",
      "Il test riguarda la percezione della profondità. La soglia dipende dagli stimoli e dalla configurazione dello schermo 3D.",
      "Mostra il test all’ortottista o all’oculista.",
      {
        main: "depth",
        check: (d4) => ((d4.mode === 0 && d4.depth <= 0) || (d4.mode === 1 && d4.depth > 6) ? "Controlla la scala e la soglia trascritta." : ""),
        read: (d4) =>
          d4.mode === 2
            ? { label: "Qualità della misura", action: underReview, summary: "Non è disponibile una soglia di stereopsi utilizzabile." }
            : {
                graph: tags([
                  ["Soglia", it(d4.depth)],
                  ["Scala", d4.mode ? "log arcsec" : "arcsec"],
                ]),
                status: true,
              },
      },
    );
    fund = (k3, l4) => choose(k3, l4, "Controllo abituale|Approfondire|Non graduabile|Non esaminato");
    add2(
      "V10",
      "eye",
      "Retinopatia · fondo oculare",
      "Allega il documento del retinografo. Conserva un esito globale se il centro ha fornito un solo giudizio.",
      [
        change(choose("mode", "Formato della lettura", "Globale|Per occhio")),
        when(fund("global", "Esito globale"), (d4) => d4.mode === 0),
        ...bilat(sidesData, "giudizio", (k3, l4) => when(fund(k3, l4), (d4) => d4.mode === 1)),
        choose("reader", "Lettura del fondo", "Specialista|Software del centro|Entrambi"),
      ],
      reportOnly,
      "Il referto del fondo riguarda le persone con diabete. Un’immagine non graduabile richiede una nuova lettura.",
      "Segui le indicazioni del centro oculistico.",
      {
        check: (d4) => (d4.mode ? requireSide(d4) : d4.global === 3 ? "Indica il giudizio disponibile oppure salta la prova." : ""),
        read: (d4) => {
          const sides = d4.mode ? [d4.dx, d4.sx] : [d4.global],
            issues = sides.some((v4) => v4 > 0);
          return {
            label: "Lettura del fondo",
            value: issues ? "Da verificare" : "Controllo abituale",
            unit: "",
            summary: issues
              ? "Il documento indica un approfondimento o una lettura parziale. Verifica le singole voci."
              : "Il documento riporta il controllo abituale per la lettura disponibile.",
            graph: tags(sides.map((v4, i4) => [d4.mode ? namesSide[i4] : "Globale", ["Controllo", "Approfondire", "Non leggibile", "Non esaminato"][v4]])),
            status: true,
          };
        },
      },
    );
    add2(
      "C06",
      "heart",
      "Ecografia aorta addominale",
      "Copia il diametro massimo dal referto ecografico e specifica come è stato misurato.",
      [
        change(choose("mode", "Unità o qualità", "mm|cm|Non leggibile")),
        when(fnum("diam", "Diametro massimo", "mm", 0.01, 400, 21, { units: (d4) => (d4.mode ? "cm" : "mm") }), (d4) => d4.mode < 2),
        choose("axis", "Metodo di misura", "Interno-interno|Esterno-esterno|Altro|Non riportato"),
        free("site", "Sede della misura", "Infrarenale"),
      ],
      "Metodo ecografico",
      "Il diametro dipende dalla sede e dal modo in cui sono posizionati i riferimenti. Confronta misure eseguite con lo stesso metodo.",
      "Verifica tempi e modalità del controllo con il medico.",
      {
        main: "diam",
        check: (d4) => (d4.mode === 1 && d4.diam > 40 ? "Controlla l’unità del diametro." : ""),
        read: (d4) =>
          d4.mode === 2
            ? { action: underReview, label: "Visualizzazione", summary: "Il referto non permette una misura attendibile." }
            : { summary: "Diametro massimo trascritto di " + show(d4.diam, d4.mode ? "cm" : "mm") + ". Fa fede il giudizio del medico ecografista." },
      },
    );
    add2(
      "O08",
      "women",
      "Mammografia assistita",
      "Registra la conclusione radiologica e, se presente, la classificazione BI-RADS. Il punteggio software rimane separato.",
      [
        side(),
        choose("finding", "Indicazione del radiologo", "Controllo abituale|Richiamo|Approfondire|Da completare"),
        choose("rad", "BI-RADS", "Non riportato|0 · incompleto|1|2|3|4|5|6", 3),
        maybe(fnum("cad", "Punteggio software", "", -1e5, 1e5, null, { ref: "Scala del prodotto" })),
      ],
      "Categoria del centro",
      "BI-RADS indica una categoria del referto, non una percentuale. La categoria 0 richiede il completamento della valutazione.",
      "Segui il percorso indicato dal servizio di senologia.",
      {
        sexOnly: "F",
        main: "finding",
        read: (d4) =>
          d4.rad === 1
            ? {
                label: "BI-RADS 0",
                value: "Da completare",
                summary: "Il referto è incompleto. Verifica le indicazioni specifiche del radiologo.",
                action: "Concorda il completamento con il centro di senologia.",
              }
            : {},
      },
    );
    add2(
      "O10",
      "lungs",
      "Radiografia torace · TBC",
      "Trascrivi il giudizio radiologico e l’eventuale risultato del sistema CAD. Indica programma, versione e soglia locale.",
      [
        choose("finding", "Indicazione del centro", "Controllo abituale|Approfondire|Non leggibile|In valutazione"),
        free("program", "Programma del centro", "Demo TB"),
        maybe(fnum("cad", "Punteggio CAD", "", -1e5, 1e5, 28, { ref: "Scala del programma" })),
        maybe(fnum("threshold", "Soglia del programma", "", -1e5, 1e5, 50, { ref: "Scala del programma" })),
      ],
      "Protocollo locale",
      "Il sistema di lettura assistita orienta gli accertamenti. Il punteggio ha significato solo nel programma di riferimento.",
      "Condividi il risultato con il centro che segue il percorso per la tubercolosi.",
      {
        read: (d4) =>
          d4.cad != null && d4.threshold != null && Math.min(d4.cad, d4.threshold) >= 0
            ? {
                graph: numberChart([
                  ["CAD", d4.cad],
                  ["Soglia", d4.threshold],
                ]),
                status: false,
                caption: "Valore e soglia trascritti per lo stesso sistema. La lettura clinica resta al centro.",
              }
            : {},
      },
    );
    childNote = "Prova pediatrica con dati fittizi. Riporta il documento del centro insieme al genitore o al professionista.";
    months = (a3, b4, n4) => int("monthsOld", "Età in mesi compiuti", "mesi", a3, b4, n4);
    add2(
      "U08",
      "ear",
      "Udito neonatale · OAE e AABR",
      "Trascrivi i risultati della stessa seduta per le due orecchie e l’eventuale richiamo del programma neonatale.",
      [
        int("daysOld", "Età alla rilevazione", "giorni", 0, 90, 2),
        choose("method", "Tecnica utilizzata", "OAE|A-ABR|Entrambe"),
        ...bilat(sidesData, "esito", mono),
        choose("recall", "Richiamo", "Non indicato|Programmato|Da concordare"),
      ],
      "Pass bilaterale",
      "Pass indica prova superata nel programma. Refer invita a ripetere o completare il controllo, senza indicare una diagnosi.",
      "Conserva l’esito e segui le verifiche di udito e linguaggio con il pediatra.",
      {
        daysMax: 90,
        notice: childNote,
        check: requireSide,
        read: (d4) => ({
          ...pair(d4, void 0, void 0, "Orecchie con Pass"),
          action:
            d4.dx || d4.sx
              ? "Segui il richiamo del centro neonatale per completare il controllo dei due lati."
              : "Condividi l’esito con il pediatra ai controlli dello sviluppo.",
        }),
      },
    );
    add2(
      "V09",
      "eye",
      "Fotoscreening pediatrico",
      "Riporta l’esito del fotorefrattometro. Se disponibili, trascrivi i parametri ottici di ciascun occhio.",
      [
        months(1, 215, 48),
        choose("finding", "Esito strumentale", "Pass|Refer|Non leggibile"),
        free("flags", "Fattore segnalato", ""),
        ...sidesData.flatMap((k3, i4) => [
          maybe(fnum(k3 + "s", namesSide[i4] + " · sfera", "D", -40, 40, 0.5)),
          maybe(fnum(k3 + "c", namesSide[i4] + " · cilindro", "D", -20, 20, -0.25)),
          maybe(int(k3 + "a", namesSide[i4] + " · asse", "°", 0, 180, 90)),
        ]),
      ],
      "Età e dispositivo",
      "Il controllo individua fattori associati all’ambliopia. Le diottrie riportate non costituiscono una prescrizione.",
      "Condividi il risultato con il pediatra.",
      {
        monthsMin: 1,
        monthsMax: 215,
        main: "finding",
        notice: childNote,
        read: (d4) => ({
          summary: [
            "Il dispositivo riporta Pass. Restano utili i controlli visivi per età.",
            "Il dispositivo indica un invio per approfondire i fattori segnalati.",
            "Lettura incompleta. Occorre verificarla con il centro.",
          ][d4.finding],
          action: d4.finding ? "Concorda con il pediatra il controllo oculistico indicato." : "Segui i controlli visivi previsti per età.",
        }),
      },
    );
    neoAlert = "Verifica subito con il team neonatale. Questa schermata non sostituisce la valutazione del centro nascita.";
    add2(
      "C08",
      "heart",
      "Saturazione neonatale · CCHD",
      "Solo per il centro nascita. Riporta le misure simultanee o della stessa fase e il responso ufficiale.",
      [
        int("hours", "Età alla misura", "ore", 0, 672, 30),
        choose("phase", "Fase del protocollo", "Prima misura|Ripetizione"),
        pct("hand", "SpO2 mano destra", 98),
        pct("foot", "SpO2 piede", 97),
        choose("official", "Esito del centro", "Pass|Ripetere|Valutazione urgente|Incompleto"),
      ],
      "Protocollo neonatale",
      "Nel protocollo CDC entrambe le letture devono essere almeno 95% e differire al massimo di 3 punti per il passaggio. Decide il centro.",
      "Segui le indicazioni del team neonatale anche in presenza di un esito Pass.",
      {
        daysMax: 28,
        notice: neoAlert,
        main: "official",
        read: (d4) => {
          const diff = round(Math.abs(d4.hand - d4.foot), 4),
            flag = d4.official !== 0 || Math.min(d4.hand, d4.foot) < 95 || diff > 3;
          return {
            label: "Esito dichiarato dal centro",
            summary:
              "Scarto fra le sedi di " +
              it(diff) +
              " punti percentuali. " +
              (flag ? "È necessaria la verifica diretta del team neonatale." : "Il risultato è quello del centro. Da solo non esclude tutte le cardiopatie."),
            rows: [["Scarto assoluto", it(diff) + " punti", "Fino a 3 punti"]],
            graph: [bar("Mano destra", d4.hand, 100, "%"), bar("Piede", d4.foot, 100, "%")],
            caption: "Saturazione nelle due sedi nella stessa fase. Il divario si misura in punti percentuali.",
            ...(flag && d4.official === 0 ? { label: "Concordanza dei dati", value: "Da verificare" } : {}),
            ...(flag ? { alert: neoAlert, urgent: true, action: neoAlert, title: "Verifica immediata", short: "Team neonatale subito" } : {}),
          };
        },
      },
    );
    add2(
      "R11",
      "lungs",
      "Respiro in età scolare",
      "Raccogli con il genitore i sintomi da mostrare al pediatra e l’eventuale esito del questionario scolastico.",
      [
        int("age", "Età", "anni", 5, 17, 9),
        yn2("wheeze", "Fischi respiratori riferiti"),
        yn2("night", "Disturbi respiratori di notte", 1),
        yn2("move", "Limitazioni durante il gioco"),
        yn2("school", "Assenze legate ai disturbi"),
        choose("doc", "Esito del modulo originale", "Non disponibile|Nessun invio|Da approfondire"),
      ],
      "Sintomi riferiti",
      "Raccolta descrittiva. I segnali non si sommano per diagnosticare l’asma. Usa il modulo scolastico del programma.",
      "Riferisci al pediatra in quali occasioni compaiono i sintomi.",
      {
        minAge: 5,
        maxAge: 17,
        notice: childNote,
        read: (d4) => {
          const count = d4.wheeze + d4.night + d4.move + d4.school;
          return {
            label: "Situazioni riferite",
            value: String(count),
            unit: "su 4",
            summary: count
              ? "Sono segnalate " + count + " situazioni su quattro da descrivere al pediatra."
              : "Non sono state riferite le quattro situazioni considerate.",
            graph: [bar("Segnalate", count, 4), bar("Altre", 4 - count, 4)],
            caption: "Conteggio delle sole osservazioni del genitore. Il giudizio del programma è riportato a parte.",
          };
        },
      },
    );
    add2(
      "N07",
      "brain",
      "Sviluppo sociale · M-CHAT-R/F",
      "Usa il modulo originale da 16 a 30 mesi. Fra 3 e 7 voci iniziali, riporta anche lo stato del colloquio di approfondimento.",
      [
        months(16, 30, 22),
        change(int("score", "Voci iniziali", "pt", 0, 20, 4)),
        when(change(yn2("done", "Colloquio completato?", 1)), (d4) => d4.score >= 3 && d4.score <= 7),
        when(int("second", "Voci confermate", "pt", 0, 7, 1), (d4) => d4.score >= 3 && d4.score <= 7 && d4.done === 1),
      ],
      "0–20 · due fasi",
      "Da 3 a 7 è previsto il colloquio originale. Da 8 iniziali o da 2 voci confermate si avvia l’approfondimento dello sviluppo.",
      "Chiedi al pediatra come proseguire il monitoraggio.",
      {
        monthsMin: 16,
        monthsMax: 30,
        notice: childNote,
        main: "score",
        check: (d4) => (d4.score >= 3 && d4.score <= 7 && d4.done && d4.second > d4.score ? "Le voci confermate non possono superare quelle iniziali." : ""),
        read: (d4) => {
          const follow = d4.score >= 3 && d4.score <= 7,
            later = follow && d4.done === 0,
            more = d4.score >= 8 || (follow && d4.done && d4.second >= 2);
          return {
            title: later ? "Seconda fase da completare" : more ? "Approfondimento indicato" : "Sorveglianza evolutiva",
            summary: later
              ? "Serve il colloquio per completare la lettura."
              : more
                ? "Il protocollo orienta a una valutazione dello sviluppo."
                : "Prosegui le osservazioni dello sviluppo. Segnala al pediatra anche eventuali dubbi indipendenti dal punteggio.",
            action: later
              ? "Concorda il colloquio di follow-up con il pediatra."
              : more
                ? "Concorda con il pediatra la valutazione specialistica dello sviluppo."
                : "Conserva il modulo per la visita pediatrica.",
            graph: [bar("Iniziali", d4.score, 20), ...(follow && d4.done ? [bar("Confermate", d4.second, 20)] : [])],
            caption: "La seconda fase rivaluta solo le voci iniziali emerse. I due risultati non si sommano.",
          };
        },
      },
    );
    ageForms = [2, 4, 6, 8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 27, 30, 33, 36, 42, 48, 54, 60];
    asqDomains = ["Comunicazione", "Motricità globale", "Motricità fine", "Soluzione di problemi", "Personale e sociale"];
    add2(
      "N08",
      "brain",
      "Sviluppo · ASQ-3",
      "Scegli il modulo con il professionista, controllando età corretta e fascia. Trascrivi i cinque punteggi per dominio.",
      [
        months(1, 66, 24),
        int("version", "Modulo utilizzato", "mesi", 2, 60, 24),
        ...asqDomains.map((l4, i4) => fnum("part" + i4, l4, "pt", 0, 60, [50, 55, 45, 50, 45][i4], { ref: "0–60 · modulo per età" })),
        choose("finding", "Indicazione del professionista", "Monitoraggio|Approfondimento|In attesa"),
      ],
      "0–60 per dominio",
      "Ogni settore ha soglie proprie per il modulo d’età. I punteggi restano separati.",
      "Leggi le cinque aree con il pediatra usando il modulo originale.",
      {
        main: "finding",
        monthsMin: 1,
        monthsMax: 66,
        notice: childNote,
        check: (d4) => (ageForms.includes(d4.version) ? "" : "Verifica di aver indicato il numero del modulo ASQ-3 originale."),
        read: (d4) => ({
          graph: ["Comunicaz.", "Motricità", "Motricità fine", "Problemi", "Socialità"].map((l4, i4) => bar(l4, d4["part" + i4], 60)),
          caption: "Ogni riga rappresenta un settore distinto. I limiti per età sono nel modulo del pediatra.",
        }),
      },
    );
    points = (key, label, max, ex = 0, min = 0, step = 1) => ({
      ...choose(key, label, Array.from({ length: Math.floor((max - min) / step) + 1 }, (_4, i4) => min + i4 * step).join("|"), ex),
      choices: Array.from({ length: Math.floor((max - min) / step) + 1 }, (_4, i4) => [min + i4 * step, String(min + i4 * step)]),
      points: true,
      ref: range(min, max) + " pt",
    });
    yespts = (key, label, ex = 0) => ({ ...yn2(key, label, ex), ref: "No 0 · Sì 1" });
    labels = (s3, max, init = [], min = 0) => s3.split("|").map((l4, i4) => points("i" + i4, l4, max, init[i4] ?? min, min));
    opts = (s3, init = []) => s3.split("|").map((l4, i4) => yespts("i" + i4, l4, init[i4] || 0));
    scoreResult = (name, n4, lo3, hi3, comment, more = {}) => ({
      label: name,
      value: it(n4),
      unit: "pt",
      num: n4,
      title: "Punteggio del modulo",
      summary: name + " · " + it(n4) + " punti. " + comment,
      brief: range(lo3, hi3) + " punti",
      graph: [bar("Punteggio", n4 - lo3, hi3 - lo3, "pt", n4 + " / " + hi3)],
      caption: lo3
        ? "La scala parte da " + it(lo3) + " e arriva a " + it(hi3) + ". La barra mostra la posizione fra i due estremi."
        : "La barra indica quanti punti sono stati registrati sul totale previsto dalla scala.",
      ...(lo3 === 0 ? { ticks: [0, hi3] } : {}),
      ...more,
    });
    flagRead = (over, positive, negative) => (over ? { title: "Da approfondire", comment: positive } : negative);
    scale(
      "U06",
      "walk",
      "Vertigini e limitazioni",
      "DHI",
      100,
      24,
      [],
      "Sono ammessi solo totali pari. Un punteggio maggiore indica più limitazioni percepite.",
      "Descrivi quando compare la vertigine e quali attività limita.",
      (n4) => (n4 ? "Il totale quantifica l’impatto delle vertigini riferito dalla persona." : "Il modulo non riporta limitazioni percepite."),
      {
        step: 2,
        after: [choose("impact", "Aspetto più coinvolto", "Fisico|Emotivo|Attività quotidiane|Nessuno specifico", 2)],
        tags: "dizziness equilibrio orecchio",
      },
    );
    scale(
      "V11",
      "eye",
      "Occhio secco · DEQ-5",
      "DEQ-5",
      22,
      7,
      [
        ...labels("Fastidio · frequenza|Fastidio · intensità|Secchezza · frequenza|Secchezza · intensità|Lacrimazione · frequenza", 4, [2, 1, 2, 1, 1]).map(
          (f4, i4) => (i4 === 1 || i4 === 3 ? points(f4.key, f4.label, 5, 1) : f4),
        ),
      ],
      "Il riferimento TFOS DEWS II per approfondire i sintomi è 6 punti. La superficie dell’occhio va valutata separatamente.",
      "Parla con l’oculista della frequenza dei sintomi e delle attività che li accentuano.",
      (n4) =>
        flagRead(
          n4 >= 6,
          "La frequenza e l’intensità riferite meritano un controllo oculistico.",
          "Il risultato è sotto il riferimento. Riferisci i fastidi se persistono.",
        ),
    );
    scale(
      "M02",
      "met",
      "Prediabete · CDC e ADA",
      "CDC/ADA",
      10,
      4,
      [
        points("p1", "Età · punti", 3, 2),
        points("p2", "Sesso o diabete gestazionale", 1),
        ...labels("Familiarità|Pressione alta|Inattività", 1, [1, 0, 0]),
        points("p6", "Fascia di peso", 3, 1),
      ],
      "Nel modello statunitense da 5 punti si valuta un esame del sangue. Non è un valore di glicemia.",
      "Discuti con il medico se e quando misurare la glicemia.",
      (n4) => flagRead(n4 >= 5, "Il punteggio suggerisce di valutare la glicemia.", "Prosegui il confronto sui fattori di prevenzione."),
      {
        help: "Usa i punti del modulo CDC/ADA. Sesso maschile e storia di diabete gestazionale sono alternative da un solo punto. Per il peso consulta la tabella originale.",
      },
    );
    scale(
      "R01",
      "lungs",
      "Apnee del sonno · STOP-Bang",
      "STOP-Bang",
      8,
      3,
      opts(
        "Russamento|Stanchezza|Pause osservate|Pressione alta|IMC secondo il modulo|Età secondo il modulo|Collo secondo il modulo|Sesso secondo il modulo",
        [1, 1, 0, 0, 0, 1, 0, 0],
      ),
      "Da 0 a 2 il profilo è più basso. Da 5 a 8 è più alto. A 3–4 verifica le combinazioni previste dal modulo.",
      "Condividi pause osservate e sonnolenza con il medico per capire se studiare il sonno.",
      (n4) =>
        n4 >= 5
          ? "Profilo più alto secondo la scala."
          : n4 >= 3
            ? "Per la fascia contano anche le combinazioni delle risposte."
            : "Profilo più basso. Eventuali pause o sonnolenza meritano attenzione.",
      { help: "Riporta i Sì/No già assegnati sullo STOP-Bang originale. Per collo, età e indice di massa corporea segui i criteri del modulo selezionato." },
    );
    scale(
      "R02",
      "lungs",
      "Sonnolenza · Epworth",
      "ESS",
      24,
      8,
      labels("Lettura|Televisione|Luogo pubblico|Passeggero|Riposo|Conversazione|Dopo pranzo|Fermo nel traffico", 3, [1, 1, 1, 2, 2, 0, 1, 0]),
      "La scala considera otto situazioni. Oltre 10 punti è utile approfondire la sonnolenza.",
      "Riferisci al medico gli episodi di sonnolenza. Se ti senti assonnato evita di guidare.",
      (n4) =>
        flagRead(
          n4 > 10,
          "Il risultato suggerisce una valutazione della sonnolenza diurna.",
          "Punteggio entro la fascia di riferimento. Non valuta l’idoneità alla guida.",
        ),
    );
    scale(
      "R03",
      "lungs",
      "Insonnia · ISI",
      "ISI",
      28,
      9,
      labels("Inizio del sonno|Continuità|Risveglio|Soddisfazione|Impatto diurno|Visibilità del disturbo|Preoccupazione", 4, [1, 2, 1, 2, 1, 1, 1]),
      "Fasce descrittive del modulo per il disturbo del sonno nelle ultime due settimane. Non costituiscono una diagnosi.",
      "Annota per alcuni giorni gli orari del sonno e le ripercussioni diurne.",
      (n4) =>
        "Il punteggio si colloca nella fascia " +
        (n4 < 8
          ? "0–7, con impatto contenuto."
          : n4 < 15
            ? "8–14, con alcuni disturbi riferiti."
            : n4 < 22
              ? "15–21, con impatto moderato."
              : "22–28, con impatto marcato."),
    );
    scale(
      "R10",
      "lungs",
      "Controllo asma · ACT",
      "ACT",
      25,
      20,
      labels("Attività|Respiro|Risvegli|Uso del farmaco al bisogno|Controllo percepito", 5, [4, 4, 4, 4, 4], 1),
      "Nel modulo adulto, da 20 a 25 punti il controllo riferito è favorevole. Sotto 20 va rivisto con il medico.",
      "Rivedi con il medico il piano per l’asma. Evita modifiche autonome della terapia.",
      (n4) => flagRead(n4 < 20, "È opportuno rivedere il controllo dei sintomi.", "Controllo riferito favorevole nelle quattro settimane."),
      {
        lo: 5,
        period: "Forma per asma nota nelle ultime quattro settimane.",
        notice: "Per difficoltà respiratorie acute chiedi subito assistenza. La scala si usa per il controllo periodico.",
      },
    );
    scale(
      "N01",
      "brain",
      "Cambiamenti cognitivi · AD8",
      "AD8",
      8,
      1,
      [],
      "Da 2 cambiamenti riferiti è utile una valutazione cognitiva. Conta anche chi ha fornito le informazioni.",
      "Porta esempi concreti delle variazioni osservate nella vita quotidiana.",
      (n4) => flagRead(n4 >= 2, "Approfondisci i cambiamenti con il medico.", "Continua a osservare eventuali cambiamenti nel tempo."),
      { before: [choose("source", "Chi ha risposto?", "Familiare o informatore|Persona interessata")], tags: "memoria demenza" },
    );
    scale(
      "N02",
      "brain",
      "Memoria e disegno · Mini-Cog",
      "Mini-Cog",
      5,
      4,
      [points("words", "Richiamo di parole", 3, 2), points("clock", "Orologio · punti assegnati", 2, 2, 0, 2)],
      "Un risultato da 0 a 2 orienta ad approfondire. Un totale da 3 a 5 non esclude difficoltà cognitive.",
      "Mostra al medico anche il disegno valutato dal professionista.",
      (n4) => flagRead(n4 <= 2, "È utile una valutazione più completa della memoria.", "Il totale è nella fascia 3–5 del modulo."),
      {
        help: "Solo dopo somministrazione da parte di un operatore formato. Per il disegno inserisci i punti già assegnati. Il telefono non valuta il disegno.",
      },
    );
    scale(
      "N09",
      "brain",
      "Cefalea · ID Migraine",
      "ID Migraine",
      3,
      1,
      opts("Limitazione delle attività|Nausea riferita|Fastidio alla luce", [1, 0, 0]),
      "Da 2 risposte pertinenti il modulo suggerisce di valutare la possibile emicrania. Per persone che riferiscono cefalea.",
      "Tieni un diario degli episodi da condividere con il medico.",
      (n4) => flagRead(n4 >= 2, "Approfondisci le caratteristiche della cefalea.", "Descrivi al medico frequenza e durata degli episodi."),
      { notice: "Per una cefalea improvvisa e molto intensa richiedi assistenza immediata." },
    );
    scale(
      "N10",
      "general",
      "Dolore · painDETECT",
      "painDETECT",
      38,
      12,
      [],
      "Fino a 12 la componente neuropatica è meno probabile. Da 13 a 18 la lettura è incerta. Da 19 è opportuno approfondire.",
      "Descrivi al medico la sede, il tipo di sensazione e la sua irradiazione.",
      (n4) =>
        n4 <= 12
          ? "La componente neuropatica è meno probabile secondo il modulo."
          : n4 <= 18
            ? "L’esito va chiarito con una visita."
            : "È indicato approfondire la possibile componente neuropatica.",
      { lo: -1, after: [choose("site", "Sede prevalente", "Arti|Schiena|Testa|Altra sede")] },
    );
    scale(
      "G02",
      "walk",
      "Fragilità · FRAIL",
      "FRAIL",
      5,
      1,
      opts("Affaticamento|Resistenza|Cammino|Patologie secondo protocollo|Perdita di peso", [1, 0, 0, 0, 0]),
      "Nella scala FRAIL, 0 corrisponde a robustezza, 1–2 a possibile prefragilità e 3–5 a fragilità da verificare.",
      "Concorda con il medico come sostenere autonomia, mobilità e alimentazione.",
      (n4) =>
        n4 === 0
          ? "Il modulo indica un profilo di robustezza."
          : n4 <= 2
            ? "Alcuni aspetti dell’autonomia meritano attenzione."
            : "È indicata una valutazione complessiva della fragilità.",
      { minAge: 65 },
    );
    scale(
      "G03",
      "walk",
      "Forza muscolare · SARC-F",
      "SARC-F",
      10,
      3,
      labels("Forza|Cammino|Alzata|Scale|Cadute", 2, [1, 0, 1, 1, 0]),
      "Da 4 punti è utile approfondire la forza muscolare con misure dedicate.",
      "Confrontati con il medico su forza e facilità di movimento.",
      (n4) => flagRead(n4 >= 4, "È opportuno misurare la forza muscolare.", "Il risultato è sotto il riferimento del questionario."),
      { tags: "sarcopenia muscoli" },
    );
    scale(
      "G08",
      "general",
      "Nutrizione · MNA-SF",
      "MNA-SF",
      14,
      12,
      [
        points("one", "Assunzione di cibo", 2, 2),
        points("two", "Peso", 3, 2),
        points("three", "Mobilità", 2, 2),
        points("four", "Evento acuto", 2, 2, 0, 2),
        points("five", "Aspetti neuropsicologici", 2, 2),
        points("six", "IMC o circonferenza", 3, 2),
      ],
      "Nella scala per anziani 12–14 è la fascia favorevole, 8–11 segnala rischio nutrizionale, 0–7 richiede valutazione nutrizionale.",
      "Porta alla visita peso attuale e precedente, insieme alle variazioni dell’appetito.",
      (n4) =>
        n4 >= 12
          ? "Fascia nutrizionale favorevole sulla scala."
          : n4 >= 8
            ? "Può essere utile un approfondimento nutrizionale."
            : "Concorda una valutazione nutrizionale completa.",
      { minAge: 65 },
    );
    scale(
      "G09",
      "general",
      "Rischio nutrizionale · MUST",
      "MUST",
      6,
      1,
      [points("bmi", "Punti IMC", 2), points("loss", "Punti per calo di peso", 2, 1), points("acute", "Effetto di malattia acuta", 2, 0, 0, 2)],
      "Nel modulo per adulti 0 indica profilo basso, 1 medio e da 2 in su alto.",
      "Rivedi con il medico peso, apporto alimentare e condizioni recenti.",
      (n4) => "Il rischio nutrizionale stimato dal modulo è " + (!n4 ? "basso." : n4 === 1 ? "medio." : "alto, da approfondire."),
    );
    scale(
      "G12",
      "mouth",
      "Deglutizione · EAT-10",
      "EAT-10",
      40,
      2,
      Array.from({ length: 10 }, (_4, i4) => points("e" + i4, "Voce " + (i4 + 1), 4, i4 === 3 ? 2 : 0)),
      "Da 3 punti è indicato approfondire la difficoltà a deglutire. La scala riguarda i disturbi percepiti.",
      "Descrivi al medico gli episodi ai pasti. Evita prove autonome con acqua o alimenti.",
      (n4) => flagRead(n4 >= 3, "È utile verificare la deglutizione.", "Riferisci eventuali difficoltà anche con un punteggio basso."),
      { tags: "disfagia gola" },
    );
    scale(
      "T05",
      "mouth",
      "Rischio parodontale · PESS",
      "PESS",
      13,
      4,
      [],
      "Il riferimento di 5 punti proviene da uno studio di popolazione. La valutazione individuale richiede una visita.",
      "Valuta con il dentista lo stato delle gengive.",
      (n4) => (n4 >= 5 ? "Il risultato raggiunge il criterio dello studio di riferimento." : "Il risultato è sotto il riferimento dello studio."),
      { after: [yn2("gums", "Sanguinamento segnalato?")], tags: "gengive denti" },
    );
    scale(
      "A01",
      "bladder",
      "Sintomi urinari · IPSS",
      "IPSS",
      35,
      8,
      labels("Svuotamento|Frequenza|Intermittenza|Urgenza|Getto|Sforzo|Risvegli notturni", 5, [1, 1, 1, 1, 1, 1, 2]),
      "Sintomi da 0 assenti, da 1 a 7 lievi, da 8 a 19 moderati e da 20 a 35 intensi. La qualità di vita è separata.",
      "Commenta il risultato e i risvegli notturni con il medico.",
      (n4, d4) => "Sintomi " + (!n4 ? "assenti" : n4 <= 7 ? "lievi" : n4 <= 19 ? "moderati" : "intensi") + ". Qualità di vita riportata " + d4.qol + " su 6.",
      { sexOnly: "M", after: [points("qol", "Qualità della vita · separata", 6, 2)], tags: "uomini prostata" },
    );
    scale(
      "A02",
      "bladder",
      "Perdite urinarie · ICIQ-UI SF",
      "ICIQ-UI SF",
      21,
      7,
      [points("freq", "Frequenza", 5, 2), points("quantity", "Entità", 6, 2, 0, 2), points("effect", "Impatto", 10, 3)],
      "Più alto è il punteggio, maggiore è l’impatto riferito. La circostanza rimane separata.",
      "Annota gli episodi nel diario minzionale e mostrali al medico.",
      (n4) => (n4 ? "Il dato riassume frequenza, entità e conseguenze delle perdite." : "Il modulo non riporta un impatto delle perdite."),
      { after: [choose("occasion", "Circostanza prevalente", "Sforzo|Urgenza|Sonno|Altra|Nessuna")] },
    );
    safeguard =
      "Coinvolgi subito il professionista presente per la valutazione della sicurezza. Se c’è un pericolo immediato chiama il 112 e resta con la persona.";
    priority = { urgent: true, alert: safeguard, title: "Assistenza immediata", action: safeguard, short: "Valutazione immediata" };
    protectedStep = choose("care", "Contesto della simulazione", "Professionista presente e percorso di assistenza disponibile");
    impact = () => choose("impact", "Interferenza con le attività", "Assente|Lieve|Marcata|Molto marcata", 1);
    for (const mood of [true, false]) {
      const key = mood ? "P01" : "P02",
        label = mood ? "PHQ" : "GAD",
        len = mood ? 9 : 7;
      const prompts = (
        mood
          ? "Interesse|Umore|Sonno|Energia|Appetito|Percezione di sé|Concentrazione|Ritmo motorio|Sicurezza personale"
          : "Tensione|Controllo dei pensieri|Preoccupazioni|Rilassamento|Irrequietezza|Irritabilità|Paura"
      ).split("|");
      const fields = prompts.map((l4, i4) =>
        when(points("item" + i4, i4 + 1 + " · " + l4, 3, [1, 0, 1, 1, 0, 1, 0, 0, 0][i4]), (d4) => d4.mode === 0 && (i4 < 2 || d4.version === 1)),
      );
      add2(
        key,
        "mind",
        mood ? "Umore · PHQ-2 e PHQ-9" : "Ansia · GAD-2 e GAD-7",
        "Usa il modulo originale sulle ultime due settimane. Ogni voce vale da 0 a 3. La forma estesa contiene già le prime due voci.",
        [
          change(choose("version", "Versione compilata", label + "-2|" + label + "-" + len, 1)),
          ...(mood ? [when(protectedStep, (d4) => d4.version === 1)] : []),
          change(choose("mode", "Inserimento", "Punti per voce|Totale già calcolato")),
          ...fields,
          when(int("sum", "Totale del modulo", "pt", 0, 3 * len, 4), (d4) => d4.mode === 1),
          ...(mood ? [when(points("safety", "Punti voce 9 già inclusi", 3), (d4) => d4.version === 1 && d4.mode === 1)] : []),
          impact(),
        ],
        "Secondo versione",
        "Le risposte orientano un colloquio. La difficoltà nelle attività è riportata separatamente.",
        "Condividi con il professionista sia il punteggio sia l’impatto nella vita quotidiana.",
        {
          kind: "Questionario assistito",
          min: 3,
          notice: mood ? safeguard : safeNote,
          check: (d4) =>
            d4.mode === 1 && !d4.version && d4.sum > 6
              ? "Il modulo breve arriva a 6 punti."
              : mood && d4.version && d4.mode && (d4.safety > d4.sum || d4.sum - d4.safety > 24)
                ? "Controlla il totale e il contributo della voce 9."
                : "",
          read: (d4) => {
            const count = d4.version ? len : 2,
              limit = d4.version ? 10 : 3,
              n4 = d4.mode ? d4.sum : sum(Array.from({ length: count }, (_4, i4) => d4["item" + i4]));
            const urgent = mood && d4.version && (d4.mode ? d4.safety : d4.item8) > 0;
            return scoreResult(
              label + "-" + count,
              n4,
              0,
              3 * count,
              urgent
                ? "La voce 9 richiede attenzione indipendentemente dal totale."
                : n4 >= limit
                  ? "È opportuno un approfondimento con un professionista."
                  : "Il risultato è sotto il riferimento orientativo. Considera comunque le difficoltà riferite.",
              {
                note:
                  "Da " + limit + " punti è utile approfondire con un colloquio. La misura riguarda le ultime due settimane. L’impatto si considera a parte.",
                ...(urgent ? priority : {}),
              },
            );
          },
        },
      );
    }
    scale(
      "P03",
      "mind",
      "Benessere · WHO-5",
      "WHO-5",
      25,
      17,
      labels("Buon umore|Calma|Energia|Riposo|Interesse quotidiano", 5, [4, 3, 3, 3, 4]),
      "Il totale da 0 a 25 viene moltiplicato per 4. Un indice più alto corrisponde a maggior benessere percepito.",
      "Commenta i cambiamenti del benessere con il professionista.",
      (n4) => "L’indice di benessere è " + n4 * 4 + " su 100.",
      { period: "Il periodo considerato è di due settimane.", extra: (n4) => ({ rows: [["Indice percentuale", n4 * 4 + "%", "Totale per 4"]] }) },
    );
    scale(
      "P04",
      "women",
      "Benessere perinatale · EPDS",
      "EPDS",
      30,
      7,
      [],
      "Il totale riguarda gli ultimi sette giorni. La voce sulla sicurezza richiede attenzione indipendentemente dal punteggio.",
      "Condividi il risultato con il professionista che segue la gravidanza o il periodo dopo il parto.",
      (n4, d4) =>
        d4.safety
          ? "La voce 10 richiede una valutazione immediata."
          : n4 >= 13
            ? "Il manuale COPE suggerisce di approfondire il benessere emotivo."
            : "Considera il risultato insieme alla fase perinatale e ai bisogni riferiti.",
      {
        sexOnly: "F",
        notice: safeguard,
        before: [protectedStep, choose("time", "Periodo", "Gravidanza|Dopo il parto")],
        after: [points("safety", "Voce 10 già inclusa nel totale", 3)],
        validate: (n4, d4) => (n4 < d4.safety || n4 - d4.safety > 27 ? "Controlla il totale e la voce 10." : ""),
        extra: (n4, d4) => (d4.safety ? priority : {}),
      },
    );
    scale(
      "P05",
      "mind",
      "Stress dopo un trauma",
      "PC-PTSD-5",
      5,
      1,
      opts("Voce 1|Voce 2|Voce 3|Voce 4|Voce 5", [0, 0, 1, 0, 0]),
      "Conta le voci positive del mese dopo la verifica dell’esposizione. L’interpretazione cambia con il contesto.",
      "Parlane in un contesto riservato con il professionista che ti segue.",
      (n4) => "Sono riportate " + n4 + " risposte affermative su cinque.",
      {
        help: "Solo dopo il quesito preliminare di esposizione del PC-PTSD-5. Se l’esposizione è assente, registra 0 come totale. Evita dettagli identificativi.",
        tags: "post traumatico PTSD",
      },
    );
    scale(
      "P06",
      "mind",
      "Attenzione · ASRS v1.1",
      "ASRS v1.1",
      6,
      2,
      opts("Voce 1|Voce 2|Voce 3|Voce 4|Voce 5|Voce 6", [1, 0, 1, 0, 0, 0]),
      "Versione originale dicotomica. A partire da 4 caselle evidenziate è opportuno approfondire. Non usare il diverso totale 0–24.",
      "Discuti con il medico l’impatto sull’organizzazione della giornata.",
      (n4) => (n4 >= 4 ? "Il conteggio indica di approfondire con uno specialista." : "Il conteggio si colloca sotto il criterio della versione breve."),
      {
        help: "ASRS v1.1 di Kessler e coll. Usa il modulo ufficiale della parte A. Segna Sì solo per una risposta nella casella evidenziata dell’originale.",
        tags: "ADHD adulti",
      },
    );
    scale(
      "P07",
      "mind",
      "Alimentazione · SCOFF",
      "SCOFF",
      5,
      1,
      opts("Voce 1|Voce 2|Voce 3|Voce 4|Voce 5", [0, 1, 0, 0, 0]),
      "Da due risposte affermative può essere utile un colloquio dedicato. Una risposta omessa non equivale a No.",
      "Parla in modo riservato delle tue abitudini alimentari con un professionista.",
      (n4) =>
        n4 >= 2 ? "Le risposte suggeriscono un colloquio di approfondimento." : "Il conteggio è sotto il riferimento. Puoi comunque chiedere un confronto.",
      { help: "Usa il questionario originale in un contesto riservato. Se il modulo è incompleto puoi saltare questa prova." },
    );
    scale(
      "P08",
      "habits",
      "Consumo di alcol · AUDIT",
      "AUDIT",
      40,
      4,
      [
        ...Array.from({ length: 8 }, (_4, i4) => points("i" + i4, "Voce " + (i4 + 1), 4, [2, 1, 1][i4] || 0)),
        points("i8", "Voce 9", 4, 0, 0, 2),
        points("i9", "Voce 10", 4, 0, 0, 2),
      ],
      "Da 8 punti il manuale OMS suggerisce un approfondimento. Il riferimento può variare in base al contesto e all’età.",
      "Valuta insieme al medico come sostenere il tuo benessere.",
      (n4) => (n4 >= 8 ? "Il punteggio invita a parlare dei consumi." : "Il valore è sotto il riferimento generale dell’OMS."),
      { period: "Rispetta l’unità alcolica e i salti del modulo OMS." },
    );
    for (const assist of [true, false]) {
      const name = assist ? "ASSIST" : "TAPS",
        max = assist ? 39 : 4;
      add2(
        assist ? "P09" : "P10",
        "habits",
        name + (assist ? " · uso di sostanze" : " · farmaci e sostanze"),
        "Trascrivi il punteggio del modulo originale per ogni categoria valutata. Lascia vuote le categorie non esaminate. I valori sono separati.",
        [
          ...[
            "Tabacco",
            "Alcol",
            "Cannabis",
            "Cocaina",
            "Stimolanti",
            "Sedativi",
            "Oppioidi",
            ...(assist ? ["Inalanti", "Allucinogeni", "Altre sostanze"] : ["Altri farmaci"]),
          ].map((s3, i4) =>
            maybe(
              int("s" + i4, s3, "pt", 0, assist ? (i4 ? 39 : 31) : i4 === 1 ? 4 : 3, i4 === 0 ? 2 : i4 === 1 ? 1 : null, {
                ref: "0–" + (assist ? (i4 ? 39 : 31) : i4 === 1 ? 4 : 3) + " pt",
              }),
            ),
          ),
          ...(assist ? [choose("q8", "Voce 8 del modulo", "Verificata a parte|Da verificare")] : []),
        ],
        "Per singola categoria",
        assist
          ? "Il punteggio specifico segue i pesi delle voci 2–7. Per il tabacco è esclusa la voce 5. La voce 8 si valuta a parte."
          : "Usa il valore per sostanza della seconda fase. La prima fase e la seconda coprono periodi differenti.",
        "Rivedi in modo riservato ogni categoria con un professionista.",
        {
          kind: "Intervista assistita",
          check: (d4) =>
            needOne(
              d4,
              Array.from({ length: assist ? 10 : 8 }, (_4, i4) => "s" + i4),
            ),
          read: (d4) => {
            const list = Object.keys(d4)
                .filter((k3) => /^s\d$/.test(k3) && d4[k3] != null)
                .sort(),
              t4 = byCode[assist ? "P09" : "P10"];
            return {
              label: "Categorie documentate",
              value: String(list.length),
              unit: "",
              summary: "Sono documentate " + list.length + " categorie. Ogni punteggio è riportato separatamente nella tabella.",
              graph: list.slice(0, 4).map((k3) => {
                const f4 = t4.fields.find((f5) => f5.key === k3);
                return bar(f4.label, d4[k3], f4.max, "", d4[k3] + " / " + f4.max);
              }),
              caption: "Prime quattro categorie compilate, ognuna rispetto al proprio massimo. Vedi la tabella completa.",
            };
          },
        },
      );
    }
    scale(
      "P11",
      "habits",
      "Nicotina · Fagerström",
      "FTND",
      10,
      3,
      [
        points("first", "Prima sigaretta", 3, 1),
        points("ban", "Divieti", 1),
        points("priority", "Preferenza", 1),
        points("day", "Numero quotidiano", 3, 2),
        points("early", "Mattino", 1),
        points("sick", "Malattia", 1),
      ],
      "Valori maggiori indicano dipendenza dalla nicotina più marcata nel fumatore di sigarette.",
      "Confrontati con il medico o il centro antifumo su un sostegno personalizzato.",
      (n4) => (n4 ? "Il risultato aiuta a pianificare il supporto per smettere di fumare." : "Nessun punto attribuito nel modulo."),
      { period: "Solo per fumatori di sigarette.", tags: "fumo" },
    );
    add2(
      "P12",
      "mind",
      "Sicurezza personale · ASQ",
      "Solo per simulare la registrazione di un percorso sanitario già presidiato. Non è un test autonomo. Non registrare dettagli personali.",
      [
        protectedStep,
        choose("finding", "Esito del professionista", "Negativo|Positivo non acuto|Positivo acuto|Incompleto"),
        choose("plan", "Assistenza documentata", "Colloquio concluso|Valutazione in corso|Assistenza urgente"),
      ],
      "Esito del professionista",
      "Il protocollo ASQ segue passaggi clinici. Non prevede un totale né una percentuale di rischio.",
      "Segui il percorso concordato con il professionista presente.",
      {
        notice: safeguard,
        main: "finding",
        kind: "Solo professionista",
        read: (d4) => ({
          summary: "Registrazione dell’esito e della presa in carico. Il professionista valuta direttamente la sicurezza.",
          ...(d4.finding || d4.plan === 2 ? priority : {}),
        }),
        tags: "rischio suicidario",
      },
    );
    add2(
      "U03",
      "ear",
      "Consonanti nel rumore · SUN",
      "Dopo il test SUN originale con cuffie, riporta il numero di stimoli presentati e di riconoscimenti corretti per lato.",
      [
        side(false),
        int("n", "Stimoli presentati", "", 1, 500, 12),
        int("hits", "Stimoli corretti", "", 0, 500, 10),
        maybe(fnum("snr", "Rapporto segnale/rumore", "dB SNR", -100, 100, null)),
      ],
      "Riconoscimenti / prove",
      "Le soglie dipendono da lingua e configurazione del SUN. La percentuale non è perdita uditiva.",
      "Confronta l’ascolto nel rumore con le difficoltà nella vita quotidiana.",
      {
        manual: true,
        check: (d4) => (d4.hits > d4.n ? "I riconoscimenti non possono superare gli stimoli." : ""),
        read: (d4) => ({
          label: "Stimoli riconosciuti",
          value: it(round((100 * d4.hits) / d4.n, 1)),
          unit: "%",
          summary: "Riconosciuti " + d4.hits + " stimoli su " + d4.n + " nell’orecchio " + (d4.side ? "sinistro." : "destro."),
          graph: [bar("Corretti", d4.hits, d4.n), bar("Altri", d4.n - d4.hits, d4.n)],
          caption: "Ogni barra mostra una parte degli stimoli presentati dallo strumento.",
        }),
      },
    );
    add2(
      "V03",
      "eye",
      "Sensibilità al contrasto",
      "Riporta i dati dalla stessa prova su schermo calibrato specificando se si tratta di sensibilità logaritmica o soglia percentuale.",
      [
        change(choose("mode", "Scala dello strumento", "logCS|Contrasto %")),
        ...sidesData.map((k3, i4) =>
          maybe(fnum(k3, "Occhio " + namesSide[i4].toLowerCase(), "logCS", -10, 100, i4 ? 1.7 : 1.75, { units: (d4) => (d4.mode ? "%" : "logCS") })),
        ),
      ],
      "Scala dello strumento",
      "La soglia di contrasto e la sensibilità logaritmica si leggono in modo differente. Confronta solo risultati omogenei.",
      "Rivedi con l’oculista il metodo, la correzione e la distanza.",
      {
        manual: true,
        check: (d4) =>
          needOne(d4, sidesData) || (sidesData.some((k3) => (d4.mode ? d4[k3] < 0 : d4[k3] > 10)) ? "Controlla la scala di contrasto selezionata." : ""),
        read: (d4) => ({
          label: "Destro / sinistro",
          value: sidesData.map((k3) => (d4[k3] == null ? "–" : it(d4[k3]))).join(" / "),
          unit: d4.mode ? "%" : "logCS",
          graph: tags(sidesData.map((k3, i4) => [namesSide[i4], d4[k3] == null ? "–" : it(d4[k3])])),
          status: true,
          caption: "Valori nella scala del referto. Il trattino indica un dato assente.",
        }),
      },
    );
    add2(
      "V05",
      "eye",
      "Discriminazione dei colori",
      "Usa la prova originale con tavole e display previsti. Trascrivi i risultati considerando le sole tavole valutabili.",
      [
        int("total", "Tavole valutate", "", 1, 500, 14),
        int("errors", "Errori registrati", "", 0, 500, 1),
        choose("type", "Materiale utilizzato", "Tavole originali|Test digitale validato"),
      ],
      "Criteri della versione",
      "Il numero di errori va letto secondo le regole del test. Uno schermo non calibrato può cambiare i colori.",
      "Chiedi all’oculista di interpretare gli errori secondo la serie di tavole.",
      {
        manual: true,
        tags: "daltonismo Ishihara",
        check: (d4) => (d4.errors > d4.total ? "Verifica il numero di errori rispetto alle tavole." : ""),
        read: (d4) => ({
          label: "Tavole senza errore",
          value: String(d4.total - d4.errors),
          unit: "su " + d4.total,
          graph: [bar("Corrette", d4.total - d4.errors, d4.total), bar("Altre", d4.errors, d4.total)],
          caption: "Numero di tavole riconosciute e non riconosciute sul totale esaminato.",
        }),
      },
    );
    add2(
      "M06",
      "met",
      "Colesterolo familiare · DLCN",
      "Copia il punteggio accertato nel modulo Dutch Lipid Clinic Network. Il medico verifica anamnesi, LDL, segni clinici e genetica.",
      [
        int("score", "Totale assegnato", "pt", 0, 26, 4),
        maybe(fnum("ldl", "LDL prima della terapia", "mg/dL", 1, 1500, 195)),
        choose("complete", "Dati per il punteggio", "Documentati|Parziali"),
      ],
      "Fasce DLCN",
      "Sotto 3 punti la possibilità è minore, da 3 a 5 possibile, da 6 a 8 probabile. Oltre 8 occorre conferma clinica del quadro.",
      "Rivedi con il medico storia familiare ed esami originali.",
      {
        read: (d4) => ({
          summary: d4.complete
            ? "Dati parziali. Completa le informazioni con il medico prima di leggere la fascia."
            : "Il totale ricade nella fascia " +
              (d4.score < 3 ? "inferiore a 3" : d4.score < 6 ? "3–5" : d4.score <= 8 ? "6–8" : "oltre 8") +
              " del modulo DLCN.",
          graph: tags([
            ["DLCN", d4.score + " pt"],
            ["Documenti", d4.complete ? "Parziali" : "Presenti"],
          ]),
          status: true,
        }),
      },
    );
    add2(
      "M10",
      "met",
      "Fegato · indice FIB-4",
      "Usa valori dello stesso prelievo. Inserisci le piastrine in migliaia per microlitro, equivalenti a 10^9/L.",
      [age(), fnum("ast", "AST", "U/L", 0.01, 5e4, 25), fnum("alt", "ALT", "U/L", 0.01, 5e4, 28), fnum("plt", "Piastrine", "10^9/L", 0.1, 5e3, 254)],
      "Età e contesto clinico",
      "Età per AST, diviso per il prodotto tra piastrine e radice quadrata di ALT. Evitare interpretazioni isolate nelle malattie acute.",
      "Rivedi il dato nel percorso epatico concordato con il medico.",
      {
        read: (d4) => {
          const v4 = round((d4.age * d4.ast) / (d4.plt * Math.sqrt(d4.alt)), 2);
          return {
            label: "Indice FIB-4",
            unit: "",
            value: it(v4),
            title: "Indice calcolato",
            summary:
              "FIB-4 pari a " +
              it(v4) +
              ". " +
              (d4.age < 35
                ? "Sotto i 35 anni l’affidabilità è limitata."
                : d4.age > 65
                  ? "Oltre i 65 anni cambiano i riferimenti di lettura."
                  : "Il significato dipende dall’indicazione clinica e dal prelievo."),
            graph: numberChart(
              [
                ["AST", d4.ast],
                ["ALT", d4.alt],
              ],
              "U/L",
            ),
            caption: "Gli enzimi AST e ALT sono riportati sulla stessa scala. Età e piastrine completano il calcolo.",
          };
        },
      },
    );
    add2(
      "M05",
      "heart",
      "Rischio a 10 anni · SCORE2",
      "Trascrivi la stima del modello ESC applicabile per età, regione di rischio e profilo. Usa il calcolatore ufficiale per i soggetti eleggibili.",
      [age(40, 89), choose("zone", "Regione di rischio ESC", "Bassa|Moderata|Alta|Molto alta", 1), pct("risk", "Rischio di eventi a 10 anni", 8)],
      "Stima ESC a 10 anni",
      "SCORE2 è dedicato a 40–69 anni, SCORE2-OP agli anziani eleggibili da 70 anni. Le fasce di rischio dipendono dall’età.",
      "Rivedi insieme al medico la prevenzione cardiovascolare individuale.",
      {
        minAge: 40,
        maxAge: 89,
        main: "risk",
        read: (d4) => ({
          label: d4.age < 70 ? "SCORE2" : "SCORE2-OP",
          summary: "Stima trascritta del " + it(d4.risk) + "% in dieci anni dal modello " + (d4.age < 70 ? "SCORE2." : "SCORE2-OP."),
          graph: [bar("10 anni", d4.risk, 100, "%")],
          caption: "Stima del calcolatore europeo per il profilo inserito. Nessuna somma con il punteggio CUORE.",
        }),
      },
    );
    add2(
      "C02",
      "heart",
      "Polso ottico · PPG",
      "Copia la rilevazione ottica già eseguita su un dispositivo compatibile. Qui non viene attivata la fotocamera.",
      [
        choose("finding", "Ritmo segnalato", "Regolare|Irregolare|Inconcludente"),
        maybe(pulse()),
        maybe(int("dur", "Durata della lettura", "s", 1, 86400, 60)),
        validSignal(),
      ],
      "Conferma con ECG",
      "La fotopletismografia analizza il polso, non il tracciato elettrico del cuore. Movimento e qualità del segnale incidono sul risultato.",
      "Conserva i dati e segnala al medico eventuali palpitazioni.",
      {
        read: (d4) =>
          good(d4, {
            action: d4.finding ? "Concorda la verifica del ritmo con il medico mediante ECG se indicato." : "Segnala eventuali episodi al medico.",
            status: true,
            graph: tags([
              ["Frequenza", d4.bpm ? d4.bpm + " bpm" : "–"],
              ["Segnale", ["Adeguato", "Limitato", "Da verificare"][d4.qa]],
            ]),
          }),
      },
    );
    add2(
      "G05",
      "walk",
      "Mobilità · Timed Up and Go",
      "Usa il tempo registrato dall’operatore su un percorso di 3 metri. La prova richiede assistenza e un luogo sicuro.",
      [
        change(choose("state", "Completamento", "Completata|Interrotta")),
        when(fnum("seconds", "Tempo rilevato", "s", 0.01, 3e3, 11.3), (d4) => !d4.state),
        yn2("aid", "Ausilio utilizzato?"),
      ],
      "12 s · CDC STEADI",
      "Negli anziani da 12 secondi è indicato approfondire la mobilità. Una prova interrotta non vale zero secondi.",
      "Confronta la camminata e la sicurezza dei passaggi con il professionista.",
      {
        minAge: 65,
        manual: true,
        main: "seconds",
        tags: "TUG",
        read: (d4) =>
          d4.state
            ? { value: "Interrotta", label: "Esecuzione", summary: "Prova interrotta senza tempo conclusivo.", action: underReview }
            : {
                title: d4.seconds >= 12 ? "Mobilità da approfondire" : "Sotto il riferimento",
                summary:
                  "Il tempo di " +
                  it(d4.seconds) +
                  " secondi " +
                  (d4.seconds >= 12 ? "raggiunge il criterio di approfondimento." : "è sotto i 12 secondi. Considera anche la stabilità."),
                graph: numberChart(
                  [
                    ["Tempo", d4.seconds],
                    ["Riferimento", 12],
                  ],
                  "s",
                ),
                caption: "La durata della prova è confrontata con il riferimento di 12 secondi del CDC.",
              },
      },
    );
    add2(
      "G06",
      "walk",
      "Alzate in 30 secondi",
      "Usa le alzate valide contate dall’operatore. Se sono necessarie le braccia, il protocollo STEADI interrompe la prova e assegna zero.",
      [age(60, 110), sex(), choose("arms", "Uso necessario delle braccia", "No|Sì"), int("stands", "Alzate valide", "", 0, 100, 13)],
      "CDC per età e sesso",
      "Il CDC indica valori sotto la media per gruppi di età e sesso fra 60 e 94 anni. Il confronto non è una diagnosi.",
      "Rivedi con il professionista la forza delle gambe e la sicurezza nel movimento.",
      {
        manual: true,
        minAge: 60,
        main: "stands",
        check: (d4) => (d4.arms && d4.stands ? "Se sono state necessarie le braccia il protocollo attribuisce 0." : ""),
        read: (d4) => {
          const lim = [
            [14, 12],
            [12, 11],
            [12, 10],
            [11, 10],
            [10, 9],
            [8, 8],
            [7, 4],
          ][Math.floor((d4.age - 60) / 5)]?.[d4.sex === "F" ? 1 : 0];
          return {
            brief: lim ? "CDC · sotto " + lim + " alzate" : "Fuori fascia CDC",
            summary: d4.arms
              ? "È stato necessario usare le braccia. Lo zero segue il protocollo."
              : !lim
                ? "Il dato è riportato senza confronto per questa fascia di età."
                : d4.stands < lim
                  ? "Le alzate sono sotto il riferimento per il profilo."
                  : "Le alzate raggiungono il riferimento della fascia.",
            graph: numberChart([
              ["Alzate", d4.stands],
              ["Riferimento", lim],
            ]),
            caption: "Confronto fra le alzate completate e il valore per età e sesso, quando disponibile.",
          };
        },
      },
    );
    domains = ["Memoria", "Mobilità", "Nutrizione", "Vista", "Udito", "Benessere psicologico"];
    add2(
      "G01",
      "walk",
      "Autonomia e capacità · ICOPE",
      "Riporta gli esiti dei singoli domini della valutazione OMS assistita. Segna quelli non esaminati.",
      domains.map((x4, i4) => choose("i" + i4, x4, "Monitorare|Approfondire|Non valutato", i4 === 4 ? 1 : 0)),
      "Per singola capacità",
      "Ogni capacità ha un percorso dedicato. Il conteggio serve a organizzare la visita e non misura la gravità.",
      "Concorda le priorità della valutazione multidimensionale con il medico.",
      {
        minAge: 65,
        check: (d4) => (domains.every((_4, i4) => d4["i" + i4] === 2) ? "Indica almeno un dominio valutato." : ""),
        read: (d4) => {
          const names = domains.filter((_4, i4) => d4["i" + i4] === 1),
            missing = domains.filter((_4, i4) => d4["i" + i4] === 2).length;
          return {
            label: "Aree da approfondire",
            value: String(names.length),
            unit: "su " + (6 - missing),
            summary: names.length
              ? "Capacità da rivedere con il professionista · " + names.join(", ") + "."
              : "Prosegui il monitoraggio delle capacità esaminate.",
            graph: [bar("Monitorare", 6 - names.length - missing, 6), bar("Da rivedere", names.length, 6), bar("Non valutate", missing, 6)],
            caption: "Le sei capacità sono mostrate per tipo di indicazione del professionista.",
          };
        },
      },
    );
    add2(
      "G10",
      "bone",
      "Fratture · FRAX",
      "Riporta le due probabilità dal modello FRAX del Paese scelto. Indica se è stata usata la densità del collo femorale.",
      [
        age(40, 90),
        choose("country", "Modello del Paese", "Italia|Altro Paese"),
        yn2("density", "Densità femorale inserita?"),
        pct("major", "Frattura maggiore", 12),
        pct("hip", "Frattura dell’anca", 3.1),
      ],
      "Probabilità a 10 anni",
      "I due rischi fanno riferimento a eventi sovrapposti. La soglia di intervento dipende dal contesto individuale.",
      "Mostra al medico il risultato FRAX originale insieme agli esami disponibili.",
      {
        minAge: 40,
        maxAge: 90,
        main: "major",
        read: (d4) => ({
          summary: "A dieci anni il modello riporta " + it(d4.major) + "% per frattura maggiore e " + it(d4.hip) + "% per l’anca. Le stime non si sommano.",
          graph: [bar("Maggiore", d4.major, 100, "%"), bar("Anca", d4.hip, 100, "%")],
          caption: "Probabilità a dieci anni su una scala da 0 a 100 per i due tipi di evento.",
        }),
      },
    );
    for (const [code, a3, name, site2, guide2, prof] of [
      [
        "T01",
        "skin",
        "Teledermatologia",
        "Viso o testa|Tronco|Arti|Altra sede",
        "Allega una foto d’insieme e un dettaglio con scala. Registra la lettura del dermatologo.",
        "dermatologo",
      ],
      [
        "T03",
        "mouth",
        "Carie · fotografie dentali",
        "Arcata superiore|Arcata inferiore|Entrambe",
        "Allega le viste dentali disponibili. Indica se le superfici richieste sono visibili.",
        "dentista",
      ],
      [
        "T04",
        "mouth",
        "Mucosa orale · immagini",
        "Labbra|Guancia|Lingua|Palato|Gengiva|Altra sede",
        "Allega le immagini del cavo orale. Usa la nota per indicare da quanto tempo è presente il cambiamento.",
        "dentista",
      ],
    ]) {
      add2(
        code,
        a3,
        name,
        guide2,
        [
          choose("site", "Sede", site2),
          int("n", "Immagini esaminate", "", 0, 500, 3),
          choose("qa", "Visibilità", "Completa|Parziale|Insufficiente"),
          choose("report", "Indicazione specialistica", "In attesa|Controllo abituale|Visita|Ripetere immagini", 1),
          ...(code === "T01" ? [maybe(fnum("size", "Diametro riportato", "mm", 0, 500, 4))] : []),
        ],
        reportOnly,
        "La demo archivia la lettura riportata nella sessione. Le immagini non sono analizzate né inviate automaticamente.",
        "Mostra il materiale al " + prof + " e segui le indicazioni ricevute.",
        {
          main: "report",
          read: (d4) => ({
            label: "Indicazione del centro",
            summary:
              [
                "La lettura specialistica è in attesa.",
                "È riportato il controllo abituale.",
                "Il professionista indica una visita.",
                "Occorre completare le immagini.",
              ][d4.report] + (d4.qa ? " La visibilità è limitata." : ""),
            graph: tags([
              ["Immagini", String(d4.n)],
              ["Visibilità", ["Completa", "Parziale", "Insufficiente"][d4.qa]],
            ]),
            status: true,
          }),
        },
      );
    }
    add2(
      "A04",
      "women",
      "Ciclo mestruale · PBAC",
      "Riporta il punteggio del diario pittografico originale per lo stesso ciclo e per i prodotti previsti dalla versione in uso.",
      [
        int("days", "Giorni registrati", "giorni", 1, 366, 5),
        fnum("points", "Punteggio PBAC", "pt", 0, 1e5, 80),
        free("version", "Versione e prodotti", "Diario demo"),
        maybe(fnum("limit", "Riferimento del diario", "pt", 0, 1e5, null)),
      ],
      "Versione del diario",
      "I punteggi PBAC variano con i prodotti e i pittogrammi. Non si trasformano automaticamente in millilitri.",
      "Mostra il diario e l’andamento dei cicli al ginecologo.",
      {
        sexOnly: "F",
        main: "points",
        read: (d4) => ({
          graph: numberChart(
            [
              ["PBAC", d4.points],
              ["Riferimento", d4.limit],
            ],
            "pt",
          ),
          caption: "Il confronto è possibile solo con un riferimento dello stesso tipo di diario.",
        }),
      },
    );
    add2(
      "O01",
      "women",
      "Mammella · BCRAT",
      "Usa le stime del calcolatore NCI solo dopo verifica di eleggibilità. Trascrivi le probabilità per i due orizzonti temporali.",
      [age(35, 85), pct("risk", "Nei prossimi cinque anni", 1.8), pct("life", "Fino ai 90 anni", 9.4)],
      "5 anni e fino a 90 anni",
      "Il modello NCI è stato studiato su popolazioni statunitensi. L’applicabilità al singolo profilo va verificata.",
      "Discuti con il medico il percorso di prevenzione per la mammella.",
      {
        sexOnly: "F",
        minAge: 35,
        maxAge: 85,
        main: "risk",
        check: (d4) => (d4.life < d4.risk ? "Controlla i due orizzonti. La stima fino ai 90 anni è inferiore alla stima a 5 anni." : ""),
        read: (d4) => ({
          summary: "Il modello riporta " + it(d4.risk) + "% a cinque anni e " + it(d4.life) + "% fino ai 90 anni. Le due stime non vanno sommate.",
          graph: [bar("5 anni", d4.risk, 100, "%"), bar("Fino a 90", d4.life, 100, "%")],
          caption: "Stesso modello e due periodi diversi. Le barre rappresentano le probabilità riportate.",
        }),
      },
    );
    add2(
      "O02",
      "women",
      "Familiarità oncologica · BRCA",
      "Trascrivi il giudizio di uno strumento familiare riconosciuto. Evita nomi o dati identificativi dei familiari.",
      [
        choose("side", "Ramo familiare rilevante", "Materno|Paterno|Entrambi|Nessuno|Da chiarire"),
        choose("type", "Anamnesi riportata", "Mammella|Ovaio|Più sedi|Altra|Da completare"),
        choose("finding", "Indicazione del modulo", "Invio indicato|Invio non indicato|Da chiarire", 2),
        free("modelName", "Nome del modulo", "Modulo familiare"),
      ],
      "Indicazione del modulo",
      "Lo strumento orienta alla consulenza genetica. Non si tratta di un test delle varianti BRCA.",
      "Condividi l’anamnesi con il professionista per verificare l’opportunità della consulenza.",
      { main: "finding", sexOnly: "F" },
    );
    add2(
      "O03",
      "lungs",
      "Rischio polmonare · PLCOm2012",
      "Per persone con una storia di fumo eleggibili, registra il rischio del modello originale e il percorso indicato.",
      [
        pct("risk", "Rischio a sei anni", 1.3),
        choose("smoke", "Storia di fumo", "Attuale|Pregressa"),
        choose("program", "Indicazione del programma", "Da definire|Invio|Monitoraggio"),
      ],
      "Orizzonte di 6 anni",
      "Il modello stima il rischio di tumore polmonare. L’idoneità alla TC dipende dai criteri del programma locale.",
      "Confronta la stima con il medico prima di programmare gli esami.",
      { read: (d4) => ({ graph: [bar("6 anni", d4.risk, 100, "%")], caption: "Stima percentuale a sei anni ottenuta con il modello PLCOm2012." }) },
    );
    add2(
      "O04",
      "bladder",
      "Prostata · rischio con PSA",
      "Trascrivi il PSA e la stima del calcolatore indicato dall’urologo. Indica l’esito che il modello considera.",
      [
        fnum("psa", "PSA totale", "ng/mL", 0, 1e5, 3.8),
        choose("endpoint", "Evento considerato", "Qualsiasi tumore|Clinicamente rilevante"),
        pct("risk", "Stima del modello", 7.4),
        choose("modelType", "Modello utilizzato", "ERSPC|PCPT|PBCG|Altro"),
      ],
      "Modello urologico",
      "La stima cambia in base al modello, agli esami precedenti e al tipo di evento considerato. Il PSA da solo non dà una diagnosi.",
      "Discuti con l’urologo il modello e i controlli appropriati.",
      {
        sexOnly: "M",
        main: "risk",
        read: (d4) => ({
          graph: [bar("Stima", d4.risk, 100, "%")],
          caption: "Il PSA è una concentrazione. La percentuale proviene dal calcolatore scelto dallo specialista.",
        }),
      },
    );
  },
});
function rule(id2, d4) {
  if (id2 === "R07" && d4.report === 1 && d4.fev > d4.fvc)
    return "Il FEV1 supera la FVC. Verifica di avere usato la stessa fase del referto, valori in litri e non percentuali.";
  if (id2 === "C01") {
    for (const i4 of [1, 2]) if (d4["sys" + i4] <= d4["dia" + i4]) return "Lettura " + i4 + " da verificare. La massima deve essere maggiore della minima.";
  }
  return "";
}
function solve(id2, d4, fmt2) {
  const fields = moreForms[id2].flatMap(([, ...fs3]) => fs3);
  const answer = (k3) => fields.find((f4) => f4.key === k3).choices.find((a3) => a3[0] === d4[k3])[1];
  const rows = (labels2) => Object.entries(labels2).map(([k3, l4]) => [l4, answer(k3)]);
  const result = (label, value, unit, rows2, text, alert = "") => ({ label, value: String(value), unit, rows: rows2, text, alert });
  const list = (labels2, explanation, extra2 = [], alert = "") => {
    const vals = Object.keys(labels2).map((k3) => d4[k3]),
      count = vals.filter((x4) => x4 === 1).length,
      unknown = vals.filter((x4) => x4 === 2).length;
    return result(
      "Voci segnalate",
      count,
      "su " + vals.length,
      [...extra2, ...rows(labels2), ["Risposte “Non so”", String(unknown)]],
      "È il numero di risposte affermative. " + (unknown ? "Le risposte incerte restano da chiarire. " : "") + explanation,
      alert,
    );
  };
  switch (id2) {
    case "DER":
      return list(
        {
          a: "A · Asimmetria",
          b: "B · Bordi irregolari",
          c: "C · Colori diversi",
          d: "D · Oltre 6 mm",
          e: "E · Cambiamento",
          newer: "Nuova, diversa, prurito o sangue",
        },
        "La lista ABCDE, con una domanda aggiuntiva, aiuta a descrivere la lesione. Anche una sola modifica merita attenzione. Nessuna somma può escludere un melanoma.",
        [["Zona", answer("place")]],
        ["a", "b", "c", "d", "e", "newer"].some((k3) => d4[k3] === 1)
          ? "Per una lesione reale con questi segni, contatta un dermatologo senza attendere altre variazioni."
          : "",
      );
    case "R07": {
      const summary = rows({ breath: "Affanno nelle attività", cough: "Tosse, catarro o sibili", smoke: "Fumo attuale o passato" });
      const note = d4.breath === 1 || d4.cough === 1 ? "Se questi sintomi persistono, riferiscili al medico. " : "";
      if (!d4.report)
        return result(
          "Senza volumi misurati",
          "Solo sintomi",
          "",
          summary,
          note +
            "Nessuna spirometria eseguita. Il rapporto FEV1/FVC richiede i valori misurati con lo strumento. Puoi provare il calcolo con un referto di esempio.",
        );
      const lit = (v4) => fmt2(v4, 3) + " L";
      return result(
        "Rapporto FEV1 / FVC",
        fmt2((100 * d4.fev) / d4.fvc, 1),
        "%",
        [["FEV1 · VEMS", lit(d4.fev)], ["FVC · CVF", lit(d4.fvc)], ["Fase", answer("bronch")], ...summary],
        note +
          "Si divide il FEV1 per la FVC e si moltiplica per 100. Il rapporto da solo non identifica asma o BPCO. Il medico valuta qualità, riferimenti individuali e fase dell’esame.",
      );
    }
    case "DEN":
      return list(
        {
          bleed: "Sanguinamento",
          gum: "Gengive dolenti o gonfie",
          loose: "Dente mobile",
          tooth: "Dolore o gonfiore locale",
          sore: "Piaga da oltre 3 settimane",
          chew: "Masticazione o protesi",
        },
        "Riferisci al dentista i disturbi descritti. Una visita è necessaria per valutarne la causa anche se la scheda non evidenzia altri segni.",
        [],
        [
          d4.tooth === 1 || d4.loose === 1 ? "Chiedi rapidamente una visita odontoiatrica se hai gonfiore, dolore dentale o un dente mobile." : "",
          d4.sore === 1 ? "Fai controllare la lesione persistente da un medico o dentista." : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    case "C01": {
      const mean = (k3) => (d4[k3 + "1"] + d4[k3 + "2"]) / 2;
      return result(
        "Media delle due letture",
        fmt2(mean("sys"), 1) + " / " + fmt2(mean("dia"), 1),
        "mmHg",
        [
          ["Prima lettura", d4.sys1 + " / " + d4.dia1 + " mmHg"],
          ["Seconda lettura", d4.sys2 + " / " + d4.dia2 + " mmHg"],
          ["Massima media", fmt2(mean("sys"), 1) + " mmHg"],
          ["Minima media", fmt2(mean("dia"), 1) + " mmHg"],
        ],
        "Le due medie descrivono questa sessione. Non stabiliscono una diagnosi di ipertensione. Porta le misurazioni al medico e non cambiare terapie sulla base della media.",
        highBP(d4) ? bpAlert : "",
      );
    }
    case "MED":
      return result(
        "Medicinali abituali",
        d4.meds,
        d4.meds === 1 ? "prodotto" : "prodotti",
        rows({
          list: "Elenco da aggiornare",
          other: "Prodotti da banco o integratori",
          miss: "Difficoltà con orari o dosi",
          dizzy: "Capogiri o sonnolenza",
          changes: "Cambi recenti",
        }),
        (d4.meds >= 5
          ? "L’uso abituale di cinque o più medicinali viene spesso chiamato politerapia. Il numero non dice se una terapia sia appropriata. "
          : "") + "Prepara con il farmacista un elenco di prodotti, dosi e orari da rivedere con il medico. Non cambiare autonomamente i farmaci.",
        d4.dizzy === 1 ? "Riferisci prontamente i capogiri o la sonnolenza al medico o al farmacista." : "",
      );
    case "OST":
      return list(
        {
          fragile: "Frattura dopo piccolo trauma",
          hip: "Frattura d’anca di un genitore",
          steroids: "Cortisone orale prolungato",
          smoke: "Fumo",
          early: "Menopausa prima dei 45 anni",
        },
        "I fattori hanno pesi diversi. Età e storia clinica guidano il medico nella valutazione di una densitometria. Anche senza voci segnalate l’osteoporosi è possibile.",
        [["Età", d4.age + " anni"]],
        d4.fragile === 1 ? "Una precedente frattura da trauma lieve merita una valutazione medica della fragilità ossea." : "",
      );
    case "ART":
      return result(
        "Sede del disturbo",
        answer("where"),
        "",
        [["Età", d4.age + " anni"], ...rows({ use: "Dolore con l’attività", stiff: "Rigidità mattutina", impact: "Limite nei gesti quotidiani" })],
        "Il medico considera insieme età, dolore durante l’uso e durata della rigidità. Sintomi simili possono dipendere da cause diverse. Se persistono o limitano la giornata, richiedi una valutazione.",
        d4.stiff === 2 ? "Segnala al medico che la rigidità al mattino dura più di mezz’ora." : "",
      );
    case "DOL":
      return result(
        "Dolore medio · 7 giorni",
        d4.pain,
        "/ 10",
        rows({ where: "Zona", since: "Durata", impact: "Limite nelle attività", sleep: "Disturbo del sonno" }),
        "Zero indica assenza di dolore e 10 il peggior dolore immaginabile. Gli effetti sul sonno e sulle attività sono descrittivi. Se il dolore persiste o peggiora, parlane con il medico.",
      );
    case "URI":
      return result(
        "Risvegli per urinare",
        d4.night,
        "per notte",
        rows({ urge: "Urgenza", leak: "Perdite", empty: "Difficoltà nello svuotamento", burn: "Bruciore o sangue", impact: "Impatto sulla giornata" }),
        "Il numero descrive una notte tipica. Puoi tenere un diario degli orari e dei sintomi da mostrare al medico. Da solo non identifica un problema prostatico o un’infezione.",
        d4.burn === 1 ? "Per bruciore o sangue nelle urine contatta rapidamente il medico. Se non riesci a urinare, cerca assistenza immediata." : "",
      );
    case "NUT": {
      const loss = d4.prev - d4.now,
        pct2 = (loss / d4.prev) * 100;
      return result(
        loss === 0 ? "Peso invariato" : loss > 0 ? "Calo rispetto al peso iniziale" : "Aumento rispetto al peso iniziale",
        fmt2(Math.abs(pct2), 1),
        "%",
        [
          ["Peso di " + answer("months"), fmt2(d4.prev, 1) + " kg"],
          ["Peso attuale", fmt2(d4.now, 1) + " kg"],
          ["Differenza", fmt2(-loss, 1) + " kg"],
          ...rows({ aim: "Dimagrimento cercato", appetite: "Appetito ridotto", chew: "Difficoltà a mangiare" }),
        ],
        "La variazione è calcolata in rapporto al peso precedente. Un calo involontario o difficoltà a mangiare vanno riferiti al medico. Il peso da solo non esclude malnutrizione.",
        pct2 >= 5 && d4.aim === 0
          ? "Il calo involontario raggiunge almeno il 5% in 3–6 mesi. Per un dato reale, richiedi una valutazione medica."
          : d4.chew === 1
            ? "Riferisci le difficoltà di masticazione o deglutizione al medico."
            : "",
      );
    }
    default:
      throw Error("Scheda non riconosciuta");
  }
}
var moreAreas, nhs2, caution2, additions, choice2, yn3, numeric, withReport, pain, affected, pressure, site, moreForms, moreExamples, bpAlert, highBP;
var init_modules = __esm({
  "../../../sites/otofarma-screening/dist/modules.js"() {
    moreAreas = {
      skin: ["Pelle", "Dermatologia nei macchie cutanee neo melanoma"],
      lungs: ["Polmoni", "Pneumologia respiro BPCO asma spirometro bronchi"],
      mouth: ["Bocca e denti", "Odontoiatria dentista cavo orale denti gengive"],
      bone: ["Ossa e articolazioni", "Ortopedia reumatologia ossa osteoarticolare"],
      general: ["Medicina generale", "Medicina di base medico di famiglia anziani farmacia"],
      bladder: ["Vie urinarie", "Urologia vescica minzione pipì prostata nicturia incontinenza"],
    };
    nhs2 = "https://www.nhs.uk/";
    caution2 = "Se hai forte difficoltà a respirare o un improvviso dolore al petto, interrompi la prova e chiama il 112.";
    additions = {
      DER: {
        a: "skin",
        name: "Dermatologia · Nei e macchie",
        min: 2,
        kind: "Osservazione guidata",
        desc: "Scegli una sola macchia o un neo di esempio. Descrivi dove si trova e che aspetto ha seguendo le cinque voci ABCDE.",
        info: "Osserva in buona luce. Puoi scegliere “Non so” per i dettagli incerti. La prova non analizza fotografie e non esclude un tumore cutaneo.",
        note: "Una lesione nuova, diversa dalle altre, che cambia, prude o sanguina va fatta controllare dal dermatologo. Anche un neo piccolo può richiedere attenzione.",
        ref: ["AAD · Osservazione ABCDE", "https://www.aad.org/public/diseases/skin-cancer/abcdes-melanoma"],
      },
      R07: {
        a: "lungs",
        name: "Spirometria e respiro",
        min: 2,
        kind: "Sintomi e referto",
        desc: "Esplora i sintomi respiratori e, se hai un referto di esempio, calcola il rapporto tra il volume espirato nel primo secondo e la capacità vitale forzata.",
        info: "Per misurare i volumi serve uno spirometro. Il telefono non misura il soffio. Senza referto puoi provare solo la parte sui sintomi. Per simulare entrambi i passaggi carica i dati di esempio.",
        note: caution2,
        ref: ["NHS · Spirometria", nhs2 + "tests-and-treatments/spirometry/"],
        links: [
          ["NHS · BPCO", nhs2 + "conditions/chronic-obstructive-pulmonary-disease-copd/"],
          ["ERS/ATS · Lettura degli esami", "https://doi.org/10.1183/13993003.01499-2021"],
        ],
      },
      DEN: {
        a: "mouth",
        name: "Odontoiatria · Gengive e bocca",
        min: 2,
        kind: "Questionario",
        desc: "Raccogli in una scheda i disturbi di denti, gengive e mucosa della bocca da riferire al dentista.",
        info: "Bastano le risposte. Evita di premere, sondare o manipolare denti e gengive.",
        note: "Con gonfiore importante in bocca o difficoltà a deglutire, parlare o respirare, interrompi e richiedi assistenza di emergenza al 112.",
        ref: ["NHS · Salute delle gengive", nhs2 + "conditions/gum-disease/"],
        links: [
          ["Ulcere della bocca", nhs2 + "conditions/mouth-ulcers/"],
          ["Ascesso dentale", nhs2 + "conditions/dental-abscess/"],
        ],
      },
      C01: {
        a: "heart",
        name: "Pressione arteriosa",
        min: 2,
        kind: "Due misurazioni",
        tags: "medicina di base medicina generale ipertensione sanguigna braccio",
        desc: "Inserisci due coppie di valori di esempio, massima e minima. La scheda calcola separatamente le due medie.",
        info: "Per adulti fuori dalla gravidanza. Nella misurazione reale servono uno sfigmomanometro da braccio validato e un bracciale adatto. Da seduti, riposare 5 minuti, tenere il braccio all’altezza del cuore e attendere almeno 1 minuto tra le letture.",
        note: "Con dolore toracico, affanno intenso, perdita di forza o improvvise difficoltà a parlare o vedere, chiama subito il 112. Non attendere la seconda lettura.",
        ref: [
          "American Heart Association · Pressione a casa",
          "https://www.heart.org/en/health-topics/high-blood-pressure/understanding-blood-pressure-readings/monitoring-your-blood-pressure-at-home",
        ],
      },
      MED: {
        a: "general",
        name: "Medicinali e politerapia",
        min: 2,
        kind: "Medicina di base",
        tags: "medicine farmaci aderenza terapia polifarmacia",
        desc: "Prepara una lista di aspetti da discutere con il medico di base o il farmacista, soprattutto se assumi più medicinali ogni giorno.",
        info: "Conta i prodotti diversi, compresi quelli da banco usati abitualmente. Evita di inserire nomi o dati personali. Questa scheda non verifica interazioni farmacologiche.",
        note: "Non sospendere, cambiare o raddoppiare le dosi in base a questa prova. Se sospetti un errore di dose, chiedi subito assistenza sanitaria.",
        ref: ["NIA · Farmaci in età avanzata", "https://www.nia.nih.gov/health/publication/medicines"],
        links: [["OMS · Politerapia", "https://www.who.int/docs/default-source/patient-safety/who-uhc-sds-2019-11-eng.pdf"]],
      },
      OST: {
        a: "bone",
        name: "Osteoporosi e fragilità ossea",
        min: 2,
        kind: "Questionario",
        tags: "fratture rischio caduta MOC densitometria menopausa",
        desc: "Raccogli i fattori da discutere con il medico quando si valuta la fragilità delle ossa.",
        info: "La scheda raccoglie informazioni personali e familiari. Non misura la densità ossea e non calcola una probabilità di frattura o un punteggio FRAX.",
        note: "Se dopo una caduta hai dolore intenso all’anca o non riesci a sostenere il peso, non provare a camminare. Richiedi assistenza urgente.",
        ref: ["NHS · Osteoporosi", nhs2 + "conditions/osteoporosis/"],
        links: [["Frattura d’anca", nhs2 + "conditions/broken-hip/"]],
      },
      ART: {
        a: "bone",
        name: "Artrosi e rigidità articolare",
        min: 2,
        kind: "Questionario",
        tags: "articolazioni anca ginocchio dolore mani",
        desc: "Descrivi un’articolazione alla volta, indicando il dolore con l’attività, la rigidità al mattino e i limiti nei gesti quotidiani.",
        info: "Rispondi pensando alle attività abituali. Non forzare l’articolazione. La scheda aiuta a preparare il colloquio con il medico.",
        note: "Se l’articolazione diventa improvvisamente molto dolorosa, calda o gonfia, soprattutto con febbre, richiedi subito una valutazione medica.",
        ref: ["NICE · Artrosi", "https://www.nice.org.uk/guidance/ng226/chapter/Recommendations"],
        links: [["NHS · Dolore articolare", nhs2 + "symptoms/joint-pain/"]],
      },
      DOL: {
        a: "general",
        name: "Dolore e attività quotidiane",
        min: 1,
        kind: "Scala da 0 a 10",
        tags: "dolori dolore cronico mal di schiena cervicale lombalgia riposo sonno",
        desc: "Scegli la zona interessata e assegna un valore al dolore medio degli ultimi sette giorni. Indica come influisce sul movimento e sul sonno.",
        info: "Scegli 0 se non c’è dolore e 10 per il peggiore dolore immaginabile. Gli effetti sulle attività vengono riportati separatamente.",
        note: "Per un dolore improvviso e intenso cerca subito assistenza. In caso di dolore al petto o respiro molto difficoltoso, chiama il 112.",
        ref: ["VA · Scala numerica del dolore", "https://www.va.gov/painmanagement/docs/pain_numberic_rating_scale.pdf"],
      },
      URI: {
        a: "bladder",
        name: "Disturbi urinari e nicturia",
        min: 2,
        kind: "Questionario",
        desc: "Descrivi quante volte ti svegli per urinare, l’eventuale urgenza e le perdite involontarie. La scheda è per adulti di entrambi i sessi.",
        info: "Pensa alle ultime sette notti e alle tue abitudini diurne. Il riepilogo non identifica la causa dei disturbi.",
        note: "Se non riesci a urinare o hai forte dolore al basso ventre, richiedi assistenza immediata. Sangue nelle urine o dolore durante la minzione richiedono un rapido controllo medico.",
        ref: ["NIDDK · Disturbi della vescica", "https://www.niddk.nih.gov/health-information/urologic-diseases/bladder-control-problems/symptoms-causes"],
        links: [["Ritenzione urinaria", "https://www.niddk.nih.gov/health-information/urologic-diseases/urinary-retention/symptoms-causes"]],
      },
      NUT: {
        a: "general",
        name: "Perdita di peso e nutrizione",
        min: 1,
        kind: "Medicina di base",
        tags: "malnutrizione dimagrimento anziani inappetenza cibo calo ponderale",
        desc: "Confronta il peso di oggi con quello di tre o sei mesi fa e descrivi eventuali cambiamenti nell’appetito.",
        info: "Usa valori di esempio espressi in kg. La percentuale si riferisce al peso precedente. Un calo non intenzionale va discusso con il medico anche se il peso iniziale era elevato.",
        ref: ["NHS · Segni di malnutrizione", nhs2 + "conditions/malnutrition/symptoms/"],
      },
    };
    choice2 = (key, label, values, extras = {}) => ({ key, label, choices: values.map((v4, i4) => [i4, v4]), ...extras });
    yn3 = (key, label) => choice2(key, label, ["No", "Sì", "Non so"], { compact: true });
    numeric = (key, label, unit, min, max, ex, whole = false) => ({ key, label, unit, min, max, ex, whole });
    withReport = { when: (d4) => d4.report === 1 };
    pain = choice2(
      "pain",
      "Dolore medio negli ultimi 7 giorni",
      Array.from({ length: 11 }, (_4, n4) => String(n4)),
      { scale: true },
    );
    affected = (key, label) => choice2(key, label, ["Per nulla", "Un po’", "Molto", "Del tutto"], { compact: true });
    pressure = (i4, example) => [
      numeric("sys" + i4, "Massima · lettura " + i4, "mmHg", 30, 320, example, true),
      numeric("dia" + i4, "Minima · lettura " + i4, "mmHg", 10, 220, 80, true),
    ];
    site = (key, label, names) => choice2(key, label, names, { compact: true });
    moreForms = {
      DER: [
        [
          "Zona da osservare",
          site("place", "Dove si trova la macchia?", ["Testa o collo", "Torace", "Schiena", "Braccia o mani", "Gambe o piedi", "Altra zona"]),
        ],
        [
          "Forma e colore",
          yn3("a", "A · Le due metà sembrano diverse?"),
          yn3("b", "B · I bordi sono irregolari o poco definiti?"),
          yn3("c", "C · Vedi colori diversi nella stessa macchia?"),
        ],
        [
          "Dimensione e variazioni",
          yn3("d", "D · Il diametro supera circa 6 mm?"),
          yn3("e", "E · Sono cambiati forma, dimensione o colore?"),
          yn3("newer", "È nuova, prude, sanguina o è diversa dalle altre?"),
        ],
      ],
      R07: [
        [
          "Sintomi abituali",
          yn3("breath", "Avverti affanno nelle attività quotidiane?"),
          yn3("cough", "Hai spesso tosse, catarro o sibili?"),
          yn3("smoke", "Fumi o hai fumato in passato?"),
        ],
        [
          "Valori spirometrici",
          choice2("report", "Hai entrambi i volumi di un esame?", ["No, solo sintomi", "Sì, ho i valori"], { refresh: true }),
          { ...numeric("fev", "FEV1 o VEMS · Primo secondo", "litri", 0.05, 15, 2.4), ...withReport },
          { ...numeric("fvc", "FVC o CVF · Capacità vitale forzata", "litri", 0.05, 15, 3.2), ...withReport },
          choice2("bronch", "Quando sono stati misurati?", ["Prima del broncodilatatore", "Dopo il broncodilatatore", "Non indicato"], withReport),
        ],
      ],
      DEN: [
        [
          "Denti e gengive",
          yn3("bleed", "Le gengive sanguinano durante la pulizia?"),
          yn3("gum", "Sono arrossate, gonfie o dolenti?"),
          yn3("loose", "Noti la mobilità di un dente permanente?"),
        ],
        [
          "Altri disturbi",
          yn3("tooth", "Hai mal di denti o un gonfiore localizzato?"),
          yn3("sore", "Hai una piaga in bocca da oltre tre settimane?"),
          yn3("chew", "Hai difficoltà a masticare o fastidio con la protesi?"),
        ],
      ],
      C01: [["Valori a riposo", ...pressure(1, 134), ...pressure(2, 130)]],
      MED: [
        [
          "Terapia abituale",
          numeric("meds", "Quanti medicinali usi regolarmente?", "prodotti", 0, 60, 6, true),
          yn3("list", "Ti manca un elenco aggiornato con le dosi?"),
          yn3("other", "Usi anche prodotti senza ricetta o integratori?"),
        ],
        [
          "Gestione della terapia",
          yn3("miss", "Ti capita di dimenticare le dosi o confondere gli orari?"),
          yn3("dizzy", "Hai notato capogiri o sonnolenza dopo le assunzioni?"),
          yn3("changes", "Sono cambiate di recente le prescrizioni?"),
        ],
      ],
      OST: [
        [
          "Storia e familiarità",
          numeric("age", "Età", "anni", 18, 110, 72, true),
          yn3("fragile", "Hai avuto una frattura da adulto dopo un piccolo trauma?"),
          yn3("hip", "Un genitore si è fratturato l’anca?"),
        ],
        [
          "Fattori da segnalare",
          yn3("steroids", "Hai usato cortisone in compresse per più di tre mesi?"),
          yn3("smoke", "Fumi attualmente?"),
          yn3("early", "Se pertinente, hai avuto la menopausa prima di 45 anni? Se non applicabile, indica “No”."),
        ],
      ],
      ART: [
        [
          "Articolazione",
          site("where", "Dove avverti più fastidio?", ["Ginocchio", "Anca", "Mano", "Piede", "Spalla", "Altra sede"]),
          numeric("age", "Età", "anni", 18, 110, 67, true),
          yn3("use", "Il dolore compare o aumenta con l’uso?"),
        ],
        [
          "Rigidità e autonomia",
          choice2("stiff", "Quanto dura la rigidità al risveglio?", ["Assente", "Fino a 30 minuti", "Più di 30 minuti", "Non so"]),
          affected("impact", "Quanto limita i gesti quotidiani?"),
        ],
      ],
      DOL: [
        [
          "Localizzazione",
          site("where", "Dove senti il dolore principale?", ["Schiena", "Collo", "Testa", "Braccia", "Gambe", "Articolazioni", "Addome", "Altra sede"]),
          choice2("since", "Da quanto tempo?", ["Meno di 7 giorni", "Da 7 giorni a 3 mesi", "Più di 3 mesi"]),
        ],
        ["Intensità e impatto", pain, affected("impact", "Quanto ha limitato le attività?"), affected("sleep", "Quanto ha disturbato il sonno?")],
      ],
      URI: [
        [
          "Giorno e notte",
          numeric("night", "In una notte tipica, quante volte ti alzi per urinare?", "volte", 0, 30, 2, true),
          yn3("urge", "Ti capita di dover correre in bagno?"),
          yn3("leak", "Hai avuto perdite involontarie?"),
        ],
        [
          "Svuotamento",
          yn3("empty", "Hai difficoltà a iniziare o a svuotare la vescica?"),
          yn3("burn", "Hai notato bruciore o sangue nelle urine?"),
          affected("impact", "Quanto incidono i disturbi sulla tua giornata?"),
        ],
      ],
      NUT: [
        [
          "Peso nel tempo",
          choice2("months", "A quando risale il peso precedente?", ["3 mesi fa", "6 mesi fa"]),
          numeric("prev", "Peso precedente", "kg", 20, 400, 72),
          numeric("now", "Peso attuale", "kg", 20, 400, 67.5),
        ],
        [
          "Alimentazione",
          yn3("aim", "Hai cercato di perdere peso?"),
          yn3("appetite", "Mangi meno per mancanza di appetito?"),
          yn3("chew", "Fai fatica a masticare o deglutire?"),
        ],
      ],
    };
    moreExamples = {
      DER: { place: 2, a: 0, b: 1, c: 0, d: 2, e: 1, newer: 0 },
      R07: { breath: 1, cough: 0, smoke: 1, report: 1, fev: 2.4, fvc: 3.2, bronch: 0 },
      DEN: { bleed: 1, gum: 1, loose: 0, tooth: 0, sore: 0, chew: 0 },
      C01: { sys1: 134, dia1: 82, sys2: 130, dia2: 78 },
      MED: { meds: 6, list: 1, other: 1, miss: 1, dizzy: 0, changes: 0 },
      OST: { age: 72, fragile: 0, hip: 1, steroids: 0, smoke: 0, early: 0 },
      ART: { where: 0, age: 67, use: 1, stiff: 1, impact: 1 },
      DOL: { where: 0, since: 2, pain: 5, impact: 2, sleep: 1 },
      URI: { night: 2, urge: 1, leak: 0, empty: 0, burn: 0, impact: 1 },
      NUT: { months: 1, prev: 72, now: 67.5, aim: 0, appetite: 1, chew: 0 },
    };
    bpAlert =
      "Una lettura supera 180 di massima o 120 di minima. Se un dato reale rimane così alto dopo un minuto di riposo, contatta subito un medico. In presenza di dolore toracico, affanno, perdita di forza, difficoltà a parlare o disturbi visivi, chiama subito il 112 senza aspettare.";
    highBP = (d4) => [1, 2].some((i4) => Number(d4["sys" + i4]) > 180 || Number(d4["dia" + i4]) > 120);
  },
});
function normalize(f4, raw) {
  if (f4.free) {
    const s3 = String(raw ?? "")
      .trim()
      .normalize("NFC");
    if (f4.datetime) return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s3) && Number.isFinite(Date.parse(s3)) ? s3 : null;
    return s3 && s3.length <= f4.length && /^[\x20-\x7e\u00a0-\u00ff–—’“”€]+$/u.test(s3) ? s3 : null;
  }
  if (f4.choices) {
    const item = f4.choices.find((x4) => String(x4[0]) === String(raw));
    return item ? item[0] : null;
  }
  const str = String(raw ?? "")
    .trim()
    .replace(",", ".");
  if (!/^-?\d+(?:\.\d{1,5})?$/.test(str)) return null;
  const v4 = Number(str);
  return v4 >= f4.min && v4 <= f4.max && (!f4.whole || Number.isInteger(v4)) ? v4 : null;
}
function exclusion(id2, d4) {
  if (protocols[id2]) return protocolRule(id2, d4);
  if (extra[id2]) return extraRule(id2, d4);
  if (additions[id2]) return rule(id2, d4);
  if (id2 === "M01" && d4.known === 1)
    return "FINDRISC riguarda gli adulti senza diabete noto. Per provare il calcolo usa un profilo senza diagnosi di diabete.";
  if (id2 !== "M04") return "";
  if (d4.age !== void 0 && (d4.age < 35 || d4.age > 69)) return "Il calcolo CUORE riguarda soltanto la fascia di età 35–69 anni.";
  if (d4.events === 1) return "Il modello stima il primo evento e non è applicabile dopo un evento cardiovascolare.";
  if (d4.sex === "F" && d4.preg === 1) return "Il modello non è applicabile durante la gravidanza.";
  for (const [key, min, max, title] of [
    ["sbp", 90, 200, "pressione sistolica (mmHg)"],
    ["tc", 130, 320, "colesterolo totale (mg/dL)"],
    ["hdl", 20, 100, "colesterolo HDL (mg/dL)"],
  ]) {
    if (d4[key] < min || d4[key] > max) return "Per " + title + " il modello accetta solo valori da " + min + " a " + max + ".";
  }
  if (d4.tc <= d4.hdl) return "Il colesterolo totale deve superare il valore HDL. Controlla unità e valori.";
  return "";
}
function compute(id2, d4) {
  for (const [, ...fields] of forms[id2])
    for (const f5 of fields)
      if (
        (!f5.when || f5.when(d4)) &&
        !(f5.optional && (d4[f5.key] == null || d4[f5.key] === "")) &&
        (normalize(f5, d4[f5.key]) === null || normalize(f5, d4[f5.key]) !== d4[f5.key])
      )
        throw Error("Dato non valido per " + f5.key);
  if (exclusion(id2, d4)) throw Error("Profilo fuori campo");
  if (protocols[id2]) return protocolSolve(id2, d4);
  if (extra[id2]) return extraSolve(id2, d4, fmt);
  if (additions[id2]) return solve(id2, d4, fmt);
  const f4 = d4.sex === "F",
    bmi2 = d4.weight / (d4.height / 100) ** 2;
  if (id2 === "M03")
    return {
      value: fmt(bmi2, 1),
      unit: "kg/m²",
      label: "Indice di massa corporea",
      rows: [
        ["Rapporto vita / statura", fmt(d4.waist / d4.height, 2)],
        ["Girovita in rapporto all’altezza", fmt((100 * d4.waist) / d4.height, 1) + "%"],
        ["Calcolo IMC", fmt(d4.weight, 1) + " ÷ " + fmt(d4.height / 100, 2) + "²"],
      ],
      text: "L’IMC mette in relazione peso e altezza. Il secondo indice divide il girovita per la statura nella stessa unità. Da soli non descrivono la composizione corporea.",
    };
  if (id2 === "M07") {
    const x4 = d4.scr / (f4 ? 0.7 : 0.9);
    const g4 = 142 * Math.min(1, x4) ** (f4 ? -0.241 : -0.302) * Math.max(1, x4) ** -1.2 * 0.9938 ** d4.age * (f4 ? 1.012 : 1);
    return {
      value: fmt(g4, 1),
      unit: "mL/min/1,73 m²",
      label: "Filtrazione stimata · eGFR",
      rows: [
        ["Metodo", "CKD-EPI 2021"],
        ["Creatinina", fmt(d4.scr, 2) + " mg/dL"],
        ["Età del profilo", d4.age + " anni"],
      ],
      text: "Il valore è una stima basata sulla creatinina. Una misura isolata non stabilisce la presenza di una malattia renale cronica.",
    };
  }
  if (id2 === "M01") {
    const a3 = [
      d4.age < 45 ? 0 : d4.age < 55 ? 2 : d4.age < 65 ? 3 : 4,
      bmi2 < 25 ? 0 : bmi2 <= 30 ? 1 : 3,
      d4.waist < (f4 ? 80 : 94) ? 0 : d4.waist <= (f4 ? 88 : 102) ? 3 : 4,
      d4.sport ? 0 : 2,
      d4.fruit ? 0 : 1,
      d4.meds * 2,
      d4.high * 5,
      d4.family,
    ];
    const labels2 = [
      "Età",
      "IMC · " + fmt(bmi2, 1) + " kg/m²",
      "Girovita",
      "Attività fisica",
      "Frutta e verdura",
      "Farmaci per la pressione",
      "Glicemia elevata in passato",
      "Familiarità",
    ];
    return {
      value: String(a3.reduce((x4, y4) => x4 + y4)),
      unit: "/ 26",
      label: "Somma dei fattori FINDRISC",
      rows: a3.map((v4, i4) => [labels2[i4], v4 + " pt"]),
      text: "Il totale cresce con il peso dei fattori di rischio di diabete tipo 2. Non misura la glicemia e non permette una diagnosi. Puoi modificare una risposta per vederne il contributo.",
    };
  }
  if (id2 === "M04") {
    const [age3, p4, tc2, h3, sm, dm, tr3, mean, surv] = f4
      ? [0.079, 0.016, 0.003, -0.015, 0.773, 0.339, 0.59, 6.016, 0.989]
      : [0.076, 0.013, 0.006, -0.013, 0.508, 0.462, 0.49, 6.583, 0.953];
    const z4 = d4.age * age3 + d4.sbp * p4 + d4.tc * tc2 + d4.hdl * h3 + d4.smoker * sm + d4.dm * dm + d4.treat * tr3 - mean;
    const risk = 100 * (1 - Math.pow(surv, Math.exp(z4)));
    return {
      value: risk < 0.1 ? "< 0,1" : fmt(risk, 1),
      unit: "%",
      label: "Stima dimostrativa a 10 anni",
      rows: [
        ["Modello storico", "Progetto CUORE"],
        ["Età del profilo", d4.age + " anni"],
        ["Pressione sistolica", d4.sbp + " mmHg"],
        ["Colesterolo totale / HDL", d4.tc + " / " + d4.hdl + " mg/dL"],
      ],
      text: "Stima statistica di un primo infarto o ictus in profili analoghi. Il calcolo usa coefficienti pubblicati e arrotondati. Può differire dal calcolatore ufficiale ISS e non indirizza decisioni terapeutiche.",
    };
  }
}
function quiz(id2, a3) {
  const falls = id2 === "G04",
    opts2 = falls ? [0, 1] : [0, 2, 4];
  if (a3.length !== questions[id2].length || !Array.from(a3).every((x4) => opts2.includes(x4))) throw Error("Risposte incomplete");
  const sum3 = a3.reduce((n4, x4) => n4 + x4, 0);
  if (falls)
    return {
      value: String(sum3),
      unit: "/ 3",
      label: "Aspetti segnalati",
      rows: ["Caduta negli ultimi 12 mesi", "Instabilità", "Timore di cadere"].map((s3, i4) => [s3, a3[i4] ? "Sì" : "No"]),
      text: sum3
        ? "Nel percorso STEADI anche un solo sì porta ad approfondire la situazione con un professionista. Il numero di sì non è una probabilità di caduta."
        : "Nessuno dei tre aspetti è segnalato. Queste domande non escludono il rischio di cadere.",
    };
  const values = [0, 2, 4];
  return {
    value: String(sum3),
    unit: "/ " + a3.length * 4,
    label: "Punti dimostrativi",
    rows: values.map((v4, i4) => [["Mai", "A volte", "Spesso"][i4], a3.filter((x4) => x4 === v4).length + " × " + v4 + " pt"]),
    text:
      "Ogni risposta pesa 0, 2 o 4 punti. Il totale descrive le difficoltà riferite nelle situazioni di esempio. Non è un risultato della scala " +
      (id2 === "U01" ? "HHIE-S-It" : "THI") +
      " validata.",
  };
}
var areas, ref, earNote, eyeNote, tests, questions, sex2, num2, bool, age2, measures, forms, examples, fmt, glyph, nextLevel;
var init_methods = __esm({
  "../../../sites/otofarma-screening/dist/methods.js"() {
    init_protocols();
    init_extra();
    init_modules();
    areas = {
      ear: ["Orecchio", "Udito e acufeni"],
      eye: ["Occhio", "Vista"],
      met: ["Metabolismo", "Diabete e misure corporee"],
      heart: ["Cuore", "Rischio cardiovascolare"],
      kidney: ["Reni", "Funzione renale"],
      walk: ["Equilibrio e mobilità", "Prevenzione delle cadute"],
    };
    ref = {
      hhi: ["Validazione italiana HHIE-S-It", "https://pubmed.ncbi.nlm.nih.gov/37488990/"],
      din: ["Studio italiano sulle cifre nel rumore", "https://pubmed.ncbi.nlm.nih.gov/39763463/"],
      thi: ["Studio italiano sul THI", "https://pubmed.ncbi.nlm.nih.gov/18616083/"],
      who: ["OMS · WHOeyes", "https://www.who.int/teams/noncommunicable-diseases/sensory-functions-disability-and-rehabilitation/whoeyes"],
      find: ["Studio nelle farmacie italiane", "https://pubmed.ncbi.nlm.nih.gov/32187210/"],
      waist: ["NHS · Vita e altezza", "https://www.nhs.uk/health-assessment-tools/calculate-your-waist-to-height-ratio"],
      heart: ["ISS · Progetto CUORE", "https://www.cuore.iss.it/valutazione/calc-rischio"],
      kidney: [
        "NIDDK · Equazione per adulti",
        "https://www.niddk.nih.gov/research-fund/research-programs/kidney-clinical-research-epidemiology/laboratory/glomerular-filtration-rate-equations/adults",
      ],
      walk: ["CDC · STEADI", "https://www.cdc.gov/steadi/media/pdfs/steadi-algorithm-508.pdf"],
    };
    earNote = "Se l’udito è calato all’improvviso, interrompi la prova e chiedi subito una valutazione medica.";
    eyeNote = "Per un calo improvviso della vista, lampi o un’ombra nuova nel campo visivo, rivolgiti subito al pronto soccorso.";
    tests = {
      U01: {
        a: "ear",
        name: "Difficoltà uditive",
        min: 2,
        kind: "Questionario",
        ref: ref.hhi,
        desc: "Dieci situazioni quotidiane per esplorare le difficoltà di ascolto. Scegli quanto spesso si verifica ciascuna situazione.",
        info: "Esempio originale ispirato alla struttura HHIE-S-It. Le frasi non sono quelle della scala validata.",
        note: earNote,
      },
      U02: {
        a: "ear",
        name: "Cifre nel rumore",
        min: 2,
        kind: "Prova audio",
        ref: ref.din,
        desc: "Ascolta tre cifre in italiano e inseriscile nello stesso ordine. Il rumore cambia in base alle risposte.",
        info: "Cuffie consigliate. Parti a volume basso in un posto tranquillo. Mantieni il volume costante e interrompi se provi fastidio.",
        note: earNote,
      },
      U05: {
        a: "ear",
        name: "Impatto degli acufeni",
        min: 4,
        kind: "Questionario",
        ref: ref.thi,
        desc: "Esplora come un fischio o un ronzio potrebbe interferire con le attività quotidiane, la concentrazione e il riposo.",
        info: "25 domande dimostrative originali ispirate al THI. Il totale illustra il metodo e non equivale al punteggio clinico del THI.",
        note: "Se il ronzio segue un trauma alla testa o si accompagna a un calo improvviso dell’udito, debolezza del viso o vertigini, interrompi la prova e rivolgiti subito al pronto soccorso. Se pulsa al ritmo del cuore, chiedi una visita urgente.",
      },
      V01: {
        a: "eye",
        name: "Vista da lontano",
        min: 3,
        kind: "Prova visiva",
        ref: ref.who,
        desc: "Appoggia il telefono all’altezza degli occhi. Da 2 o 3 metri osserva tre E consecutive. Poi avvicinati e riproduci le posizioni.",
        info: "Servono un righello, un supporto stabile e spazio libero. Per la prova da soli puoi annotare le direzioni su carta. Puoi anche farti aiutare.",
        note: eyeNote,
      },
      V02: {
        a: "eye",
        name: "Vista da vicino",
        min: 2,
        kind: "Prova visiva",
        ref: ref.who,
        desc: "Tieni il telefono a 40 cm dagli occhi. A ogni passaggio seleziona il verso di apertura della E che vedi sullo schermo.",
        info: "Prepara un righello, una buona illuminazione e gli occhiali da lettura, se li usi. La dimensione delle lettere dipende dalla scala dello schermo.",
        note: eyeNote,
      },
      M01: {
        a: "met",
        name: "Rischio di diabete tipo 2",
        min: 2,
        kind: "Questionario",
        ref: ref.find,
        desc: "Prova gli otto fattori del modello FINDRISC e scopri come contribuiscono al punteggio. Il modello si rivolge ad adulti senza diabete noto.",
        info: "Servono età, statura, peso, girovita e alcune informazioni sulle abitudini. Usa il profilo di esempio per iniziare.",
      },
      M03: {
        a: "met",
        name: "Girovita e peso",
        min: 1,
        kind: "Calcolo",
        ref: ref.waist,
        desc: "Combina statura, peso e girovita per calcolare indice di massa corporea e rapporto tra vita e altezza.",
        info: "Inserisci misure di esempio di un adulto. Per il girovita usa la circonferenza tra le ultime costole e il bordo superiore del bacino.",
      },
      M04: {
        a: "heart",
        name: "Rischio cardiovascolare",
        min: 2,
        kind: "Calcolo",
        ref: ref.heart,
        desc: "Esplora la stima a 10 anni di un primo infarto o ictus, usando i coefficienti pubblicati del Progetto CUORE.",
        info: "Esempio per persone di 35–69 anni senza eventi cardiovascolari precedenti e fuori dalla gravidanza. Usa dati fittizi di pressione e colesterolo.",
      },
      M07: {
        a: "kidney",
        name: "Filtrazione renale",
        min: 1,
        kind: "Calcolo",
        ref: ref.kidney,
        desc: "Simula la stima della velocità di filtrazione glomerulare (eGFR) con età, sesso e creatinina nel sangue.",
        info: "Equazione CKD-EPI 2021 per adulti, con creatinina stabile in mg/dL. Il risultato dipende dalla precisione e dall’unità dell’esame.",
      },
      G04: {
        a: "walk",
        name: "Rischio di cadute",
        min: 1,
        kind: "Questionario",
        ref: ref.walk,
        desc: "Tre domande su cadute, instabilità e timore di cadere, per capire quali aspetti approfondire con un professionista.",
        info: "Esempio per persone dai 65 anni, basato sul percorso STEADI. Puoi restare seduto per tutta la prova.",
      },
    };
    questions = {
      U01: [
        "Quando più persone parlano a cena, fai fatica a seguire il discorso?",
        "Durante una telefonata chiedi di ripetere una frase?",
        "Ti capita di non sentire chi ti chiama da un’altra stanza?",
        "Alzi il volume del televisore più degli altri?",
        "In un negozio rumoroso perdi parte delle indicazioni che ricevi?",
        "Quando una persona ti parla di spalle, ti sfugge qualche parola?",
        "Ti stanchi nel seguire una conversazione lunga?",
        "Eviti alcune occasioni di incontro perché temi di non capire bene?",
        "Ti senti a disagio quando devi chiedere di parlare più chiaramente?",
        "Dopo un incontro in gruppo, hai la sensazione di aver perso informazioni?",
      ],
      U05: [
        "Il rumore che percepisci rende più difficile leggere con calma?",
        "Ti distrae mentre ascolti un’altra persona?",
        "Interrompi un’attività per prestare attenzione al suono?",
        "In un ambiente silenzioso fai più fatica a concentrarti?",
        "Ti capita di perdere il filo di ciò che stai facendo?",
        "Il rumore rende più lungo il momento in cui prendi sonno?",
        "Quando ti svegli di notte, il suono ti ostacola nel riaddormentarti?",
        "Al mattino il rumore influisce su come inizi la giornata?",
        "Ti riesce difficile riposare senza un suono di sottofondo?",
        "Il ronzio limita il piacere di una pausa tranquilla?",
        "Il rumore cambia il tuo umore mentre lavori?",
        "Se il suono si fa più evidente, ti senti in tensione?",
        "Il ronzio ti rende meno paziente nelle conversazioni?",
        "L’idea di percepire il suono in un posto quieto ti preoccupa?",
        "Ti scoraggi quando il rumore torna a occupare la tua attenzione?",
        "Hai cambiato qualche abitudine serale per il rumore?",
        "Il suono ti ha portato a ridurre il tempo dedicato a un passatempo?",
        "Ti capita di lasciare prima un incontro a causa del ronzio?",
        "Il suono influisce sulla scelta dei luoghi in cui stare?",
        "Ti è difficile goderti un film o un brano musicale per il ronzio?",
        "Il rumore ti porta a rimandare qualche impegno?",
        "Fai fatica a distogliere l’attenzione dal suono una volta che lo noti?",
        "Il ronzio rende più faticoso affrontare una giornata impegnativa?",
        "Ti riesce difficile spiegare agli altri quanto ti disturba il suono?",
        "Il rumore condiziona il modo in cui organizzi il tuo tempo libero?",
      ],
      G04: [
        "Nell’ultimo anno ti è capitato di cadere?",
        "Quando sei in piedi o cammini, ti capita di sentirti instabile?",
        "Ti preoccupa la possibilità di cadere?",
      ],
    };
    sex2 = {
      key: "sex",
      label: "Sesso per il calcolo",
      choices: [
        ["F", "Donna"],
        ["M", "Uomo"],
      ],
    };
    num2 = (key, label, unit, min, max, ex, whole = false) => ({ key, label, unit, min, max, ex, whole });
    bool = (key, label) => ({
      key,
      label,
      choices: [
        [0, "No"],
        [1, "Sì"],
      ],
    });
    age2 = num2("age", "Età", "anni", 18, 110, 56, true);
    measures = [num2("height", "Statura", "cm", 90, 250, 175), num2("weight", "Peso", "kg", 25, 350, 82), num2("waist", "Girovita", "cm", 40, 250, 94)];
    forms = {
      M03: [["Misure corporee", ...measures]],
      M01: [
        ["Profilo adulto", age2, sex2, bool("known", "Diabete già diagnosticato?")],
        ["Misure corporee", ...measures],
        ["Abitudini", bool("sport", "Almeno 30 minuti di attività fisica al giorno?"), bool("fruit", "Frutta o verdura ogni giorno?")],
        [
          "Storia personale",
          bool("meds", "Uso regolare, anche in passato, di farmaci per la pressione alta?"),
          bool("high", "Glicemia elevata riscontrata in passato?"),
        ],
        [
          "Familiarità",
          {
            key: "family",
            label: "Chi ha ricevuto una diagnosi di diabete in famiglia? Seleziona il legame più stretto.",
            choices: [
              [0, "Nessuno"],
              [3, "Nonni, zii o cugini"],
              [5, "Genitori, fratelli, sorelle o figli"],
            ],
          },
        ],
      ],
      M04: [
        [
          "Profilo",
          age2,
          sex2,
          bool("events", "Un infarto, un ictus o altri eventi cardiovascolari precedenti?"),
          { ...bool("preg", "Gravidanza in corso?"), when: (d4) => d4.sex === "F" },
        ],
        [
          "Pressione e colesterolo",
          num2("sbp", "Pressione sistolica (massima)", "mmHg", 50, 270, 130),
          num2("tc", "Colesterolo totale", "mg/dL", 50, 550, 205),
          num2("hdl", "Colesterolo HDL", "mg/dL", 5, 200, 54),
        ],
        [
          "Altri fattori",
          bool("smoker", "Fumo attuale di sigaretta?"),
          bool("dm", "Diabete diagnosticato?"),
          bool("treat", "Terapia per la pressione alta in corso?"),
        ],
      ],
      M07: [["Dati per il calcolo", age2, sex2, num2("scr", "Creatinina nel sangue", "mg/dL", 0.1, 30, 0.9)]],
    };
    examples = {
      M03: { height: 175, weight: 82, waist: 94 },
      M01: { sex: "F", age: 58, known: 0, height: 164, weight: 71, waist: 84, sport: 1, fruit: 1, meds: 1, high: 0, family: 3 },
      M04: { sex: "M", age: 54, events: 0, preg: 0, sbp: 132, tc: 202, hdl: 51, smoker: 0, dm: 0, treat: 0 },
      M07: { sex: "F", age: 56, scr: 0.9 },
    };
    Object.assign(areas, moreAreas);
    Object.assign(tests, additions);
    Object.assign(forms, moreForms);
    Object.assign(examples, moreExamples);
    Object.assign(tests, extra);
    Object.assign(forms, extraForms);
    Object.assign(examples, extraExamples);
    Object.assign(areas, newAreas);
    Object.assign(tests, protocols);
    Object.assign(forms, protocolForms);
    Object.assign(examples, protocolExamples);
    tests.GP2.a = "brain";
    fmt = (n4, d4 = 0) => n4.toLocaleString("it-IT", { minimumFractionDigits: d4, maximumFractionDigits: d4 });
    glyph = (px5, cm, logmar) => (2 * cm * 10 * Math.tan((5 * 10 ** logmar * Math.PI) / 21600) * px5) / 50;
    nextLevel = (snr, ok) => Math.max(-8, Math.min(12, snr + (ok ? -2 : 2)));
  },
});
function todayRome(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit", year: "numeric" })
      .formatToParts(date)
      .map((p4) => [p4.type, p4.value]),
  );
  return [parts.year, parts.month, parts.day].join("-");
}
function ageAt(birth, today = todayRome()) {
  const m4 = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(birth);
  if (!m4) return null;
  const [day, month, year] = m4.slice(1).map(Number);
  const dt4 = new Date(Date.UTC(year, month - 1, day));
  if (dt4.getUTCFullYear() !== year || month !== dt4.getUTCMonth() + 1 || day !== dt4.getUTCDate()) return null;
  const [y4, mo3, d4] = today.split("-").map(Number);
  const age3 = y4 - year - Number(mo3 < month || (mo3 === month && d4 < day));
  return age3 >= 0 ? age3 : null;
}
function identity(data, today = todayRome()) {
  const p4 = Object.fromEntries(["name", "surname", "birth", "sex", "city", "code"].map((k3) => [k3, clean(data[k3])]));
  const errors = {};
  for (const k3 of ["name", "surname"]) {
    if (!p4[k3] || p4[k3].length > 40 || !validName.test(p4[k3]))
      errors[k3] = "Inserisci " + (k3 === "name" ? "il nome" : "il cognome") + " usando lettere, spazi, punti, apostrofi o trattini.";
  }
  p4.age = ageAt(p4.birth, today);
  if (p4.age === null || p4.age > 125) errors.birth = "Controlla la data. Usa il formato gg/mm/aaaa.";
  if (p4.age !== null) {
    const [day, month, year] = p4.birth.split("/").map(Number),
      [y4, m4, d4] = today.split("-").map(Number);
    p4.monthsOld = (y4 - year) * 12 + m4 - month - Number(d4 < day);
    p4.daysOld = Math.floor((Date.UTC(y4, m4 - 1, d4) - Date.UTC(year, month - 1, day)) / 864e5);
  }
  if (!["F", "M", ""].includes(p4.sex)) errors.sex = "Verifica il sesso per i calcoli.";
  if (p4.city && (p4.city.length > 44 || !validCity.test(p4.city))) errors.city = "Controlla il luogo di nascita.";
  if (p4.code && !/^[a-zA-Z0-9._\- /]{1,20}$/.test(p4.code)) errors.code = "Usa un codice di massimo 20 caratteri con lettere o numeri.";
  return { errors, person: Object.keys(errors).length ? null : { ...p4, fullName: p4.name + " " + p4.surname } };
}
function restriction(k3, p4) {
  if (!Object.hasOwn(tests, k3)) return "Test non disponibile";
  const t4 = tests[k3];
  if (t4.child) {
    if (p4.age >= 18) return "Percorso pediatrico";
    if (t4.daysMax != null && p4.daysOld > t4.daysMax) return "Neonati entro " + t4.daysMax + " giorni";
    if (t4.monthsMin != null && (p4.monthsOld < t4.monthsMin || p4.monthsOld > t4.monthsMax)) return "Da " + t4.monthsMin + " a " + t4.monthsMax + " mesi";
  } else if (p4.age < 18) return "Percorso per adulti";
  if ((t4.minAge != null && p4.age < t4.minAge) || (t4.maxAge != null && p4.age > t4.maxAge))
    return "Da " + (t4.minAge || 18) + (t4.maxAge ? " a " + t4.maxAge : "") + " anni";
  if (t4.sexOnly && p4.sex !== t4.sexOnly) return t4.sexOnly === "F" ? "Profilo femminile richiesto" : "Profilo maschile richiesto";
  if (["R06", "XG06"].includes(k3) && !p4.sex) return "Indica il sesso in Anagrafica";
  if (k3 === "M04" && (p4.age < 35 || p4.age > 69)) return "Disponibile da 35 a 69 anni";
  if (k3 === "G04" && p4.age < 65) return "Disponibile dai 65 anni";
  if (hasField(k3, "age") && p4.age > 110) return "Disponibile fino a 110 anni";
  if (hasField(k3, "sex") && !p4.sex) return "Indica il sesso in Anagrafica";
  return "";
}
function profileInputs(id2, person, example = false, previous = null) {
  const out = previous ? { ...previous } : example ? { ...examples[id2] } : {};
  if (!person) return out;
  if (restriction(id2, person)) throw Error("Profilo non compatibile");
  for (const field of ["age", "sex", "monthsOld", "daysOld"]) if (hasField(id2, field)) out[field] = person[field];
  if (example && id2 === "N08") out.version = ageForms.reduce((a3, b4) => (Math.abs(a3 - person.monthsOld) < Math.abs(b4 - person.monthsOld) ? a3 : b4));
  if (id2 === "M04" && person.sex === "M") delete out.preg;
  return out;
}
function exampleProfile(key, day = todayRome()) {
  const [y4, m4, d4] = day.split("-").map(Number),
    delta = { newborn: 2, baby: 674, school: 3287, woman: 12418, man: 24500 }[key];
  if (!delta) return { ...samplePerson };
  const dt4 = new Date(Date.UTC(y4, m4 - 1, d4 - delta));
  return {
    ...samplePerson,
    name: key === "man" ? "Paolo" : key === "woman" ? "Rita" : "Andrea",
    sex: key === "woman" ? "F" : "M",
    code: "DEMO-" + key,
    birth: dt4.toISOString().slice(0, 10).split("-").reverse().join("/"),
  };
}
function newVisit() {
  return {
    files: [],
    session: Math.floor(1e7 + Math.random() * 9e7).toString(),
    draft: {},
    step: "identity",
    person: null,
    order: [],
    records: {},
    skipped: new Set(),
    search: "",
    started: false,
  };
}
function setIdentity(v4, person) {
  if (v4.started || !person) return false;
  v4.person = Object.freeze({ ...person });
  v4.order = v4.order.filter((k3) => !restriction(k3, person));
  v4.step = "pick";
  v4.search = "";
  return true;
}
function toggleTest(v4, k3) {
  if (v4.started || !v4.person || restriction(k3, v4.person)) return;
  if (v4.order.includes(k3)) v4.order = v4.order.filter((x4) => x4 !== k3);
  else v4.order.push(k3);
}
function beginVisit(v4) {
  if (!v4.person || !v4.order.length || v4.order.some((k3) => restriction(k3, v4.person))) return false;
  v4.started = true;
  v4.step = "plan";
  return true;
}
function reportContext(v4, final = false) {
  const ids = completed(v4);
  if (!ids.length || (final && !canPrint(v4))) throw Error("Percorso incompleto");
  return {
    person: v4.person,
    final,
    ids,
    files: v4.files,
    session: v4.session,
    skipped: final ? v4.order.filter((k3) => v4.skipped.has(k3) && !v4.records[k3]) : [],
  };
}
function formatBirth(s3) {
  const digits = String(s3).replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join("/");
}
var clean, validName, validCity, hasField, samplePerson, ageText, completed, pending, validTest, canPrint;
var init_visit = __esm({
  "../../../sites/otofarma-screening/dist/visit.js"() {
    init_protocols();
    init_methods();
    clean = (s3) =>
      String(s3 ?? "")
        .normalize("NFC")
        .trim()
        .replace(/\s+/gu, " ");
    validName = /^[\p{L}\p{M}][\p{L}\p{M} .’'\-‐‑]*$/u;
    validCity = /^[\p{L}\p{M}\d .’'\-‐‑(),/]+$/u;
    hasField = (k3, key) => !!forms[k3]?.some(([, ...fs3]) => fs3.some((f4) => f4.key === key));
    samplePerson = { name: "Giulia", surname: "Esempio", birth: "12/04/1959", sex: "F", city: "Napoli", code: "DEMO-01" };
    ageText = (p4) =>
      p4.age === 0 && p4.daysOld < 31
        ? p4.daysOld + (p4.daysOld === 1 ? " giorno" : " giorni")
        : p4.age < 2
          ? p4.monthsOld + (p4.monthsOld === 1 ? " mese" : " mesi")
          : p4.age + " anni";
    completed = (v4) => v4.order.filter((k3) => Object.hasOwn(v4.records, k3));
    pending = (v4) => v4.order.filter((k3) => !v4.skipped.has(k3) && !Object.hasOwn(v4.records, k3));
    validTest = (v4, k3) => Boolean(v4?.started && v4.order.includes(k3) && !restriction(k3, v4.person));
    canPrint = (v4) => v4.started && pending(v4).length === 0 && completed(v4).length > 0;
  },
});
function arrange(v4) {
  const groups = byArea(v4.order);
  v4.order = groups.flatMap(({ a: a3 }) => areaIds(a3).filter((k3) => v4.order.includes(k3)));
}
function moveArea(v4, a3, direction) {
  if (v4.started) return;
  const sections = byArea(v4.order),
    from = sections.findIndex((g4) => g4.a === a3),
    to3 = from + direction;
  if (from < 0 || to3 < 0 || to3 >= sections.length) return;
  sections.splice(to3, 0, sections.splice(from, 1)[0]);
  v4.order = sections.flatMap((g4) => g4.ids);
}
function fillShared(k3, person, records, example = false) {
  const values = profileInputs(k3, person, example),
    sources2 = new Set(),
    keys = [];
  let simulated = example;
  for (const f4 of forms[k3].flatMap(([, ...fs3]) => fs3)) {
    const set2 = shared.find((g4) => g4.includes(k3 + "." + f4.key));
    if (!set2) continue;
    for (const other of Object.keys(records).reverse()) {
      if (other === k3) continue;
      const ref3 = set2.find((x4) => x4.startsWith(other + "."));
      if (!ref3) continue;
      const value = records[other].values?.[ref3.split(".")[1]];
      if (value == null || normalize(f4, value) === null) continue;
      values[f4.key] = value;
      sources2.add(other);
      keys.push(f4.key);
      simulated ||= !!records[other].example;
      break;
    }
  }
  return { values, sources: [...sources2], keys, simulated };
}
function synthesis(a3, ids, results2) {
  const keys = inArea(ids, a3).filter((k3) => results2[k3]);
  if (keys.length < 2) return null;
  const labels2 = {
    U01: "Difficoltà di ascolto",
    U02: "Terne riconosciute",
    U05: "Impatto degli acufeni",
    U06: "Abitudini segnalate",
    V01: "Da lontano",
    V02: "Da vicino",
    V03: "Fastidi riferiti",
    V04: "Variazioni sulla griglia",
    M01: "Punti FINDRISC",
    M03: "Indice di massa corporea",
    M05: "Glicata",
    M06: "Movimento equivalente",
    M04: "Stima a 10 anni",
    C01: "Pressione media",
    C02: "Polso",
    C03: "Colesterolo non HDL",
    M07: "Filtrazione stimata",
    K02: "Albumina/creatinina nelle urine",
    G04: "Cadute e stabilità",
    G05: "Attività con aiuto",
    G06: "Segnali al passaggio in piedi",
    DER: "Cambiamenti cutanei",
    D02: "Prurito e secchezza",
    D03: "Segni ai piedi",
    R07: results2.R07?.values?.report === 1 ? "Rapporto FEV1/FVC" : "Respiro",
    R08: "Sonno",
    R09: "Sintomi bronchiali",
    DEN: "Denti e gengive",
    OD2: "Secchezza orale",
    OD3: "Difficoltà nella masticazione",
    OST: "Fattori di fragilità",
    ART: "Articolazione",
    B03: "Schiena",
    MED: "Terapia",
    DOL: "Dolore medio",
    NUT: results2.NUT?.label,
    GP1: "Evacuazioni in 7 giorni",
    GP2: "Memoria e organizzazione",
    URI: "Risvegli",
    UR2: results2.UR2?.values?.leak === 1 ? "Circostanze con perdite" : "Perdite riferite",
  };
  return {
    facts: keys.map((k3) => (labels2[k3] || tests[k3].name) + " " + [results2[k3].value, results2[k3].unit].filter(Boolean).join(" ")).join("  ·  "),
    question: questionsForDoctor[a3],
  };
}
var areaIds, byArea, eligible, inArea, minutes, shared, bundles, questionsForDoctor;
var init_sections = __esm({
  "../../../sites/otofarma-screening/dist/sections.js"() {
    init_methods();
    init_visit();
    areaIds = (a3) => Object.keys(tests).filter((k3) => tests[k3].a === a3);
    byArea = (ids) => [...new Set(ids.map((k3) => tests[k3].a))].map((a3) => ({ a: a3, ids: ids.filter((k3) => tests[k3].a === a3) }));
    eligible = (a3, p4) => areaIds(a3).filter((k3) => !restriction(k3, p4));
    inArea = (ids, a3) => ids.filter((k3) => tests[k3].a === a3);
    minutes = (ids) => ids.reduce((s3, k3) => s3 + tests[k3].min, 0);
    shared = [
      ["M01.height", "M03.height"],
      ["M01.waist", "M03.waist"],
      ["M01.weight", "M03.weight", "NUT.now"],
      ["M04.tc", "C03.tc"],
      ["M04.hdl", "C03.hdl"],
      ["M01.known", "M04.dm", "D03.dm"],
      ["URI.leak", "UR2.leak"],
    ];
    bundles = {
      brain: "Porta i moduli per memoria, cefalea o sviluppo e specifica chi ha eseguito la valutazione.",
      mind: "I questionari si compilano nel contesto previsto, con il supporto di un professionista. Usa esclusivamente profili inventati.",
      habits: "Registra separatamente i dati delle diverse abitudini. Usa i punteggi degli strumenti originali senza inserire dati personali.",
      women: "Scegli solo i moduli pertinenti alla fase della vita e al programma di prevenzione.",
      ear: "L’ascolto quotidiano, la comprensione nel rumore e i fastidi alle orecchie sono aspetti diversi dell’udito. Prepara le cuffie.",
      eye: "Confronta le difficoltà da lontano e da vicino con il comfort degli occhi e la visione centrale. Prepara un righello e gli occhiali abituali.",
      heart: "Pressione e battiti descrivono il momento della misura. Colesterolo e storia personale aiutano a inquadrare il rischio nel tempo.",
      met: "Leggi insieme le misure corporee, le abitudini di movimento e i dati di laboratorio. La glicata si trascrive da un esame.",
      kidney: "La filtrazione si stima con la creatinina nel sangue. Per il rapporto urinario servono albumina e creatinina dello stesso campione di urina.",
      walk: "Considera la sicurezza nei movimenti, l’autonomia quotidiana e gli eventuali capogiri. Per le prove di cammino e alzata riporta le misure già raccolte con un operatore.",
      skin: "Osserva i cambiamenti della pelle, il prurito e le condizioni dei piedi. Le immagini allegate non vengono analizzate automaticamente.",
      lungs: "Collega i sintomi diurni e notturni ai dati di una spirometria già eseguita, se disponibili. Il telefono non misura i volumi polmonari.",
      mouth: "Considera denti e gengive insieme alla salivazione e alla facilità nel masticare, anche con una protesi.",
      bone: "Considera la salute delle ossa separatamente dai disturbi delle articolazioni e della schiena. Puoi restare seduto.",
      general: "Riunisci i cambiamenti nella vita quotidiana con le informazioni su terapie, dolore, nutrizione e intestino.",
      bladder: "Osserva quando avverti lo stimolo e in quali circostanze compaiono le eventuali perdite.",
    };
    questionsForDoctor = {
      brain: "Quali cambiamenti nel tempo è utile annotare prima della prossima visita?",
      mind: "Come incidono i sintomi sul sonno, sulle relazioni e sulle attività di ogni giorno?",
      habits: "Quali obiettivi e quali sostegni sono più adatti al mio percorso?",
      women: "Quali controlli sono pertinenti alla mia storia e alla fase della vita?",
      ear: "In quali situazioni faccio più fatica a capire le parole, anche quando il volume è sufficiente?",
      eye: "Quali difficoltà noto leggendo da vicino e quali guardando lontano, con un occhio alla volta?",
      met: "Quali misure e quali abitudini è utile seguire nel tempo insieme agli esami del sangue?",
      heart: "Quali valori devo annotare a casa e quali dati del prelievo sono utili per il mio profilo?",
      kidney: "Come sono cambiati nel tempo i risultati del sangue e delle urine? Quando conviene ripeterli?",
      walk: "Per quali attività quotidiane mi serve un appoggio e in quali momenti sento instabilità?",
      skin: "Quali cambiamenti della pelle conviene documentare con una foto e la data della prima comparsa?",
      lungs: "Come cambia il respiro tra giorno e notte e durante quali attività avverto più fatica?",
      mouth: "Quali fastidi durante i pasti è utile descrivere al dentista insieme ai prodotti che utilizzo?",
      bone: "In quali movimenti avverto dolore e quali elementi della mia storia sono utili per valutare la salute delle ossa?",
      general: "Quali cambiamenti di abitudini, memoria o dolore è utile mettere in ordine di tempo insieme alle terapie?",
      bladder: "Come posso annotare orari, risvegli e circostanze dei disturbi in un unico diario?",
    };
  },
});
var navy, sea, teal, ice, plum, amber, outline, line, blob, circle, ear, eye, heart, diagrams, newSymbols, family, specific, drawing, iconPicture;
var init_illustrations = __esm({
  "../../../sites/otofarma-screening/dist/illustrations.js"() {
    init_protocols();
    navy = "#185271";
    sea = "#08795f";
    teal = "#ccefe6";
    ice = "#dcedf6";
    plum = "#775492";
    amber = "#96551c";
    outline = (path, fill = ice, stroke = navy, weight = 2.4) => ({ path, fill, stroke, weight });
    line = (path, stroke = navy, weight = 2.6) => outline(path, null, stroke, weight);
    blob = (path, fill = teal) => outline(path, fill, sea, 2.4);
    circle = (x4, y4, r4) => "M" + (x4 - r4) + " " + y4 + "a" + r4 + " " + r4 + " 0 1 0 " + 2 * r4 + " 0a" + r4 + " " + r4 + " 0 1 0 " + -2 * r4 + " 0Z";
    ear = [
      outline("M17 37C18 27 9 23 14 13C20 0 45 4 46 21C48 34 37 36 35 46C34 61 19 63 17 51C16 46 16 42 17 37Z"),
      line("M21 23C17 12 35 8 39 20C41 28 31 30 30 37M20 31C30 28 31 43 23 45"),
    ];
    eye = [
      outline("M3 28Q31-5 61 28Q32 61 3 28Z"),
      blob(circle(32, 28, 12)),
      outline(circle(32, 28, 5), navy),
      outline(circle(35, 25, 2), "#ffffff", "#ffffff", 0.5),
    ];
    heart = outline("M32 55C20 45 6 36 6 21C6 6 22 3 32 15C41 3 58 6 58 21C58 36 43 46 32 55Z");
    diagrams = {
      U01: [...ear, line("M8 16Q1 23 8 32M52 16Q59 23 52 32M56 11Q67 23 56 37", sea)],
      U02: [
        outline("M8 28Q6 4 32 4Q58 4 56 28L52 29Q51 11 32 11Q13 11 12 29Z"),
        blob("M7 25H16V49H9Q4 49 4 44V30Q4 25 7 25ZM57 25H48V49H55Q60 49 60 44V30Q60 25 57 25Z"),
        line("M21 35V41M26 30V46M32 23V52M38 31V45M43 35V41", navy, 3),
      ],
      U05: [...ear, line("M46 8L52 2M51 15L60 11M52 23H63M51 31L60 36M45 37L52 46", sea, 3)],
      V01: [...eye, line("M5 51V60M5 55H59M59 51V60M12 51L6 55L12 59M52 51L58 55L52 59", sea, 2)],
      V02: [...eye, blob("M32 49Q21 43 8 46V58Q22 55 32 61Q41 55 56 58V46Q42 43 32 49Z"), line("M32 49V61", sea)],
      M01: [
        outline("M26 5Q15 23 9 31C-1 48 13 59 26 59C41 59 52 45 43 30Q38 22 26 5Z"),
        line("M12 39Q11 49 22 52", "#ffffff", 4),
        blob(circle(47, 25, 13)),
        line("M40 25H54M47 18V32", sea, 3),
      ],
      M03: [
        outline("M15 5L18 17C22 30 10 34 11 58H53C54 34 42 30 46 17L49 5Z"),
        line("M32 22V25"),
        blob("M10 28Q32 35 54 28V39Q32 46 10 39Z"),
        line("M16 31V35M23 32V38M31 33V37M39 32V38M47 31V35", sea, 1.8),
      ],
      M04: [heart, blob(circle(45, 42, 15)), line("M45 31V42L53 47", sea, 3)],
      M07: [
        outline("M17 7C-2 12 2 43 13 45C23 47 29 38 22 31C16 25 30 23 27 15Q25 6 17 7ZM47 7C66 12 62 43 51 45C41 47 35 38 42 31C48 25 34 23 37 15Q39 6 47 7Z"),
        line("M22 28Q31 28 29 42L29 59M42 28Q33 28 35 42L35 59", sea, 2.7),
        line("M16 14Q8 19 11 33M48 14Q56 19 53 33", "#ffffff", 2.5),
      ],
      G04: [
        line("M3 59H22V52H41V45H61", sea, 3),
        outline(circle(29, 9, 5)),
        line("M27 19L22 33L33 38L34 50M22 33L16 43L7 48M13 28L19 18L27 19L35 26L45 22", navy, 4),
        line("M45 19H48Q51 19 51 22V42", sea, 2.6),
      ],
      DER: [
        outline(circle(26, 26, 21)),
        line("M40 41L58 59", navy, 8),
        outline("M17 29Q12 20 24 18Q38 13 37 27Q35 40 20 35Z", "#dcba99", "#8d5836", 2),
        line("M11 26H42M26 12V41", sea, 1.6),
      ],
      R07: [
        outline("M21 16Q9 20 5 41Q1 60 11 56L23 51Q29 49 28 40L27 22Q27 14 21 16ZM43 16Q55 20 59 41Q63 60 53 56L41 51Q35 49 36 40L37 22Q37 14 43 16Z"),
        line("M32 3V23M32 23L16 36M32 23L48 36M21 32L19 44M43 32L45 44", sea, 3),
      ],
      DEN: [
        outline("M32 10C17 2 5 9 9 25C13 37 11 59 21 58C27 58 25 37 32 37C39 37 37 58 43 58C53 59 51 37 55 25C59 9 47 2 32 10Z"),
        line("M26 8Q34 13 40 14M16 24Q14 15 21 14", navy, 2),
        blob("M3 28Q17 33 32 27Q47 33 61 28V36Q46 40 32 34Q18 40 3 36Z"),
      ],
      C01: [
        outline("M6 22Q6 17 11 17H31V48H11Q6 48 6 43Z"),
        line("M12 18V47M22 48Q24 61 42 57Q52 55 49 39", navy),
        blob(circle(44, 23, 15)),
        line("M35 21Q44 8 53 21M44 26L50 19", sea, 2.6),
        blob(circle(44, 26, 2)),
      ],
      MED: [
        outline("M11 27L30 8C40-2 55 13 45 23L26 42C16 52 1 37 11 27Z"),
        blob("M11 27L20 18L35 33L26 42C16 52 1 37 11 27Z"),
        outline(circle(46, 45, 13)),
        line("M37 54L55 36"),
      ],
      OST: [
        outline("M13 43C0 40 1 57 12 54C12 65 29 61 23 50L50 23C61 29 65 12 54 12C57 1 40 0 42 13Z"),
        blob(circle(44, 43, 14)),
        line("M34 38L42 42L47 33M42 42L38 53M42 42L53 49M49 46L55 39", sea, 2),
      ],
      ART: [
        outline("M26 4V20C11 24 16 36 24 33L32 30L40 33C48 36 53 24 38 20V4Z"),
        outline("M26 60V49C13 45 14 35 24 37Q32 40 40 37C50 35 51 45 38 49V60Z"),
        line("M13 30L5 27M12 36L3 37M14 42L8 47M51 30L59 27M52 36L61 37M50 42L56 47", sea, 2.8),
      ],
      DOL: [
        outline("M6 45C-1 1 65 1 58 45Z"),
        line("M12 35L17 36M19 23L22 27M32 18V24M45 23L42 27M52 35L47 36", navy, 2.4),
        line("M32 40V29", sea, 3),
        blob(circle(32, 40, 4)),
        line("M14 54H50", sea, 3),
      ],
      URI: [
        line("M12 3V12Q12 20 22 21M52 3V12Q52 20 42 21M32 44V60", navy, 4),
        outline("M10 30Q9 17 32 18Q55 17 54 30C55 43 45 49 32 49C19 49 9 43 10 30Z"),
        blob("M14 32Q24 28 32 32Q40 36 50 32Q48 45 32 45Q16 45 14 32Z"),
      ],
      NUT: [
        outline("M11 8H53Q59 8 59 15L55 52Q55 57 49 57H15Q9 57 9 52L5 15Q5 8 11 8Z"),
        blob("M16 19Q32 9 48 19L42 31Q32 24 22 31Z"),
        line("M32 27L36 18", sea, 2.4),
        line("M17 40H26M38 40H47M17 46H26M38 46H47", navy, 2.4),
      ],
    };
    Object.assign(diagrams, {
      U06: [...ear, line("M46 43H61M46 49H56M46 55H51", sea, 3)],
      V03: [...eye, blob("M50 38Q46 44 43 50A7 7 0 1 0 57 50Z")],
      V04: [outline("M6 6H58V58H6Z", "#ffffff"), line("M19 6V58M32 6V58M45 6V58M6 19H58M6 32H58M6 45H58", navy, 1.3), blob(circle(32, 32, 5))],
      M05: [...diagrams.M01.slice(0, 2), blob(circle(47, 32, 14)), line("M47 22V32L54 37", sea)],
      M06: diagrams.G04,
      C02: [heart, line("M3 31H18L23 22L30 41L37 16L42 31H61", sea, 3)],
      C03: [heart, blob(circle(40, 38, 12)), line("M40 26V38H52", sea)],
      K02: [...diagrams.M07, blob("M32 40L26 51A7 7 0 1 0 38 51Z")],
      G05: [outline("M5 31L32 6L59 31H53V56H11V31Z"), blob("M24 56V36H40V56Z"), line("M26 23H38M32 17V29", sea)],
      G06: [outline(circle(32, 34, 17)), line("M22 56Q32 47 42 56M11 18Q-1 6 32 6T53 18M6 19L13 19L14 12", sea)],
      D02: [outline("M5 25Q15 19 29 24T59 24V52H5Z"), line("M6 37Q16 31 30 36T59 36M18 5L13 15M33 8L28 18M48 5L43 15", sea)],
      D03: [
        outline("M20 19Q37 10 46 27C49 35 40 37 41 47C45 61 24 65 21 51C21 40 14 36 14 28Q14 21 20 19Z"),
        ...[
          [15, 11, 6],
          [27, 8, 4],
          [37, 10, 3.8],
          [45, 14, 3],
          [51, 19, 2.4],
        ].map((p4) => blob(circle(...p4))),
      ],
      R08: [...diagrams.R07, blob("M10 3A9 9 0 1 0 19 13Q7 15 10 3Z")],
      R09: diagrams.R07,
      OD2: [...diagrams.DEN, blob("M47 31L39 46A9 9 0 1 0 55 46Z")],
      OD3: [outline("M6 19C6 3 58 3 58 19V41Q32 57 6 41Z"), blob("M6 27Q32 36 58 27V42Q32 59 6 42Z"), line("M17 31V47M27 33V50M37 33V50M47 31V47", sea, 2)],
      B03: [
        line("M18 5Q37 20 28 35Q20 47 36 59", navy, 5),
        ...[
          [16, 8],
          [23, 18],
          [26, 28],
          [23, 38],
          [23, 48],
          [29, 57],
        ].map(([x4, y4]) => blob("M" + x4 + " " + (y4 - 3) + "h15v6h-15Z")),
        line("M48 22L55 18M48 30H58M48 38L55 42", navy, 2),
      ],
      GP1: [
        outline("M6 41V16Q6 6 16 6H48Q58 6 58 16V44Q58 55 45 55H36V61H26V51Q26 43 36 43H46V18H18V41Q12 50 6 41Z"),
        line("M26 40V26H39V35H33", sea, 4),
        line("M7 25H16M48 26H56M26 7V17M36 7V17M48 45L53 50", navy, 2),
      ],
      GP2: [
        outline("M32 10Q19 0 13 14Q2 18 7 30Q1 40 12 45Q14 61 32 54Q50 61 52 45Q63 40 57 30Q62 18 51 14Q45 0 32 10Z"),
        line("M32 10V54M13 14Q24 14 23 25M7 30Q18 26 19 36M12 45Q23 50 25 40M51 14Q40 14 41 25M57 30Q46 26 45 36M52 45Q41 50 39 40", sea, 2),
      ],
      UR2: diagrams.URI,
    });
    newSymbols = {
      women: [blob(circle(32, 22, 17)), line("M32 39V60M21 50H43"), line("M21 22L28 22L31 15L35 29L38 22H44")],
      habits: [outline("M9 10H55V56H9Z"), blob("M17 36H24V49H17ZM29 26H36V49H29ZM41 17H48V49H41Z")],
      mind: [outline("M16 59V46C-2 34 8 5 31 5Q53 5 53 28L60 39H52V47Q52 53 40 51V59Z"), blob("M30 38C4 22 22 10 30 22C38 10 56 22 30 38Z")],
    };
    family = {
      ear: "U01",
      eye: "V03",
      met: "M05",
      heart: "M04",
      kidney: "K02",
      walk: "G04",
      skin: "DER",
      lungs: "R07",
      mouth: "DEN",
      bone: "OST",
      general: "MED",
      bladder: "URI",
      brain: "GP2",
    };
    specific = {
      U03: "U02",
      U04: "U06",
      U06: "G06",
      V03: "V02",
      V05: "V01",
      V08: "V04",
      M12: "D03",
      N10: "DOL",
      G08: "NUT",
      G09: "NUT",
      C07: "R07",
      C05: "C01",
      R05: "R08",
      R01: "R08",
      R02: "R08",
      R03: "R08",
      G01: "G05",
      G03: "M06",
      G06: "G05",
      A02: "UR2",
      C02: "C03",
    };
    drawing = (id2) => {
      const t4 = protocols[id2];
      return diagrams[id2] || diagrams[specific[t4?.code]] || newSymbols[t4?.a] || diagrams[family[t4?.a]] || diagrams.MED;
    };
    iconPicture = (id2, title) =>
      '<svg viewBox="-2 -2 68 68" role="img" aria-label="' +
      title +
      '">' +
      drawing(id2)
        .map(
          (o4) =>
            '<path d="' +
            o4.path +
            '" fill="' +
            (o4.fill || "none") +
            '" stroke="' +
            o4.stroke +
            '" stroke-width="' +
            o4.weight +
            '" stroke-linecap="round" stroke-linejoin="round"/>',
        )
        .join("") +
      "</svg>";
  },
});
function answers(r4, labels2 = null) {
  const a3 = labels2 || r4.rows.map((x4) => x4[1]).filter((x4) => ["Sì", "No", "Non so"].includes(x4));
  return ["Sì", "No", "Non so"].map((l4) => base(l4, a3.filter((x4) => x4 === l4).length, a3.length)).filter((row, i4) => i4 !== 2 || row.value > 0);
}
function diagram(k3, r4) {
  if (r4.plot) return set(r4.plot.title, r4.plot.caption, r4.plot.rows, r4.plot.kind);
  const v4 = r4.values || {},
    x4 = num3(r4.value),
    score = Number(String(r4.unit).replace(/\D/g, "")),
    rv = (i4) => r4.rows[i4][1];
  switch (k3) {
    case "U01":
    case "U05": {
      const counts = r4.rows.slice(0, 3).map(([, val]) => parseInt(val));
      return set(
        k3 === "U01" ? "Quando fai fatica a sentire" : "Quando il suono ti disturba",
        "Ogni barra conta quante volte hai scelto quella risposta su " + sum2(counts) + " domande. I punti aumentano con la frequenza.",
        counts.map((n4, i4) => base(r4.rows[i4][0], n4, sum2(counts))),
      );
    }
    case "U02":
    case "V01":
    case "V02": {
      const seq = r4.rows.filter(([name]) => name.startsWith(k3 === "U02" ? "Terna " : "Simbolo ")).map(([, val]) => val.includes("✓"));
      const auditory = k3 === "U02";
      return {
        ...set(
          auditory ? "Cifre riconosciute" : "Simboli riconosciuti",
          auditory
            ? "Ogni casella rappresenta una terna ascoltata. Il rumore cambia tra le prove."
            : "Ogni casella rappresenta un simbolo. La misura riguarda solo questa prova sullo schermo.",
          [base("Corrette", x4, score), base("Altre", score - x4, score)],
          "series",
        ),
        seq,
      };
    }
    case "M01": {
      const pts = r4.rows.map(([, a3]) => parseInt(a3));
      return set(
        "Come si formano i punti",
        "Le barre sommano i punti per argomento. Una barra più lunga indica un contributo maggiore al punteggio.",
        [
          ["Età e famiglia", 0, 7],
          ["Misure fisiche", 1, 2],
          ["Abitudini", 3, 4],
          ["Storia clinica", 5, 6],
        ].map(([name, a3, b4]) => base(name, pts[a3] + pts[b4], 9, "pt")),
      );
    }
    case "M03":
      return set(
        "Vita e altezza a confronto",
        "Il girovita equivale al " + rv(1) + " della statura. Il peso di " + it2(v4.weight) + " kg entra nel calcolo dell’indice di massa corporea.",
        unitBars(
          [
            ["Statura", v4.height],
            ["Girovita", v4.waist],
          ],
          "cm",
        ),
      );
    case "M04":
      return set(
        "I valori del colesterolo",
        "L’HDL fa parte del colesterolo totale. La stima tiene conto anche della pressione massima di " + it2(v4.sbp) + " mmHg e della storia personale.",
        unitBars(
          [
            ["Totale", v4.tc],
            ["HDL", v4.hdl],
          ],
          "mg/dL",
        ),
      );
    case "M07": {
      const values = [["Creatinina", v4.scr]];
      if (v4.creaMin != null && v4.creaMax != null) values.push(["Limite basso", v4.creaMin], ["Limite alto", v4.creaMax]);
      return values.length > 1
        ? set(
            "La creatinina nel sangue",
            "La prima barra è la misura inserita. Le altre due sono i limiti trascritti dal tuo laboratorio.",
            unitBars(values, "mg/dL"),
          )
        : set(
            "Come lavorano i reni",
            "Con " +
              it2(v4.scr) +
              " mg/dL di creatinina e " +
              v4.age +
              " anni si stima quanto sangue i reni filtrano in un minuto. Il valore è corretto per la superficie corporea.",
            [base("Filtrazione", x4, Math.max(120, Math.ceil(x4 / 30) * 30), "", r4.value)],
            "ticks",
          );
    }
    case "G04":
      return set(
        "Stabilità e cammino",
        "Hai indicato " +
          x4 +
          (x4 === 1 ? " aspetto" : " aspetti") +
          " su 3. Anche un solo sì aiuta a scegliere cosa approfondire per camminare con sicurezza.",
        answers(r4),
      );
    case "DER":
      return set("Cosa hai notato sulla pelle", "Ogni sì è un particolare da mostrare al dermatologo. I dubbi sono indicati a parte.", answers(r4));
    case "DEN":
      return set("Denti e gengive", "Ogni sì corrisponde a un disturbo riferito. Il dentista può controllare direttamente le zone interessate.", answers(r4));
    case "OST":
      return set(
        "La storia delle ossa",
        "Le barre contano le risposte sui fattori di fragilità. La densità delle ossa si misura con un esame dedicato.",
        answers(r4),
      );
    case "R07":
      return r4.unit === "%"
        ? set(
            "L’aria che hai espirato",
            "Nel primo secondo è uscito il " + r4.value + "% di tutta l’aria espirata con forza durante la prova.",
            unitBars(
              [
                ["Primo secondo", num3(rv(0))],
                ["Totale", num3(rv(1))],
              ],
              "L",
            ),
          )
        : set(
            "Il respiro nella vita quotidiana",
            "Le barre riassumono tre domande su affanno, tosse e fumo. I volumi d’aria richiedono lo spirometro.",
            answers(r4),
          );
    case "C01":
      return set(
        "Le due letture della pressione",
        "La massima è la pressione durante il battito. La minima è quella tra due battiti. I colori abbinano i due tipi di misura.",
        unitBars(
          [
            ["Massima 1", v4.sys1],
            ["Massima 2", v4.sys2],
            ["Minima 1", v4.dia1],
            ["Minima 2", v4.dia2],
          ],
          "mmHg",
        ).map((r5, i4) => ({ ...r5, color: i4 < 2 ? navy : sea })),
      );
    case "MED":
      return set(
        "Come gestisci i medicinali",
        "Hai indicato " +
          x4 +
          (x4 === 1 ? " prodotto abituale." : " prodotti abituali.") +
          " Le barre contano le risposte alle cinque domande sulla gestione della terapia.",
        answers(r4),
      );
    case "ART":
      return set(
        "Movimento e attività",
        "La barra mostra quanto il disturbo limita i gesti quotidiani. " +
          [
            "Al risveglio hai indicato assenza di rigidità.",
            "La rigidità dura fino a mezz’ora.",
            "La rigidità dura oltre mezz’ora.",
            "La durata della rigidità è da chiarire.",
          ][v4.stiff],
        [base("Limite", v4.impact, 3, "", rv(3))],
        "impact",
      );
    case "DOL":
      return set(
        "Quanto incide il dolore",
        "Il dolore medio è " + x4 + " su 10. Le due barre mostrano quanto ha inciso sui gesti quotidiani e sul riposo.",
        [base("Attività", v4.impact, 3, "", rv(2)), base("Sonno", v4.sleep, 3, "", rv(3))],
        "impact",
      );
    case "URI":
      return set(
        "Sonno e minzione",
        "In una notte tipica hai indicato " + x4 + (x4 === 1 ? " risveglio" : " risvegli") + " per urinare. La barra mostra l’impatto sulla giornata.",
        [base("Impatto", v4.impact, 3, "", rv(4))],
        "impact",
      );
    case "NUT":
      return set(
        "Il peso nel tempo",
        "In " +
          (v4.months === 1 ? "6" : "3") +
          " mesi il peso " +
          (v4.prev === v4.now ? "è rimasto stabile." : (v4.prev > v4.now ? "è sceso di " : "è salito di ") + it2(Math.abs(v4.prev - v4.now)) + " kg.") +
          " Le barre partono da zero.",
        unitBars(
          [
            [v4.months === 1 ? "6 mesi fa" : "3 mesi fa", v4.prev],
            ["Oggi", v4.now],
          ],
          "kg",
        ),
      );
    default:
      throw Error("Grafico mancante");
  }
}
function webChart(k3, r4, esc2) {
  const d4 = diagram(k3, r4),
    axis = axes(d4);
  const rows =
    d4.kind === "tags"
      ? '<div class="iTags">' + d4.rows.map((row) => "<div><span>" + esc2(row.label) + "</span><b>" + esc2(row.pretty) + "</b></div>").join("") + "</div>"
      : d4.rows
          .map(
            (row) =>
              '<div class="iBar"><span>' +
              esc2(row.label) +
              "</span><strong>" +
              esc2(row.pretty) +
              '</strong><div><i style="width:' +
              100 * fraction(row) +
              "%;background:" +
              row.color +
              '"></i></div></div>',
          )
          .join("");
  const seq = d4.seq
    ? '<div class="iSeq">' +
      d4.seq
        .map(
          (ok, i4) =>
            '<span class="' +
            (ok ? "good" : "") +
            '" aria-label="Prova ' +
            (i4 + 1) +
            (ok ? " corretta" : " da rivedere") +
            '">' +
            (ok ? "✓" : "–") +
            "</span>",
        )
        .join("") +
      '</div><p class="iLegend">✓ Corretta &nbsp; · &nbsp; – Altra risposta</p>'
    : "";
  return (
    '<section class="infoGraph" aria-label="Grafico del risultato"><div class="iHeadline">' +
    iconPicture(k3, areas[tests[k3].a][0]) +
    "<h3>" +
    esc2(d4.title) +
    "</h3></div><p>" +
    esc2(d4.caption) +
    "</p>" +
    seq +
    rows +
    (axis ? '<div class="iAxis"><span>' + axis[0] + "</span><span>" + axis[1] + "</span></div>" : "") +
    "</section>"
  );
}
function paperChart(k3, r4, y4, h3, tools) {
  const { M: M5, D: D5, box, text, right, para, paths } = tools;
  const d4 = diagram(k3, r4),
    axis = axes(d4),
    dense = h3 < 84;
  const left = M5 + 63,
    start = M5 + 264,
    area = D5 - 272,
    end = M5 + D5 - 9;
  box(M5, y4, D5, h3, "#f1f8f6");
  box(M5, y4, 2, h3, sea);
  paths(drawing(k3), M5 + 8, y4 + (h3 - 44) / 2, 44 / 64);
  text(d4.title, left, y4 + (dense ? 14 : 21), dense ? 10.3 : 11.2, navy, true, 181);
  para(d4.caption, left, y4 + (dense ? 27 : 38), dense ? 8.8 : 10, 182, "#244653", dense ? 10.4 : 12.4);
  box(M5 + 253, y4 + 9, 0.7, h3 - 18, "#c7ddd9");
  if (d4.kind === "tags") {
    const gap = Math.min(21, (h3 - 12) / d4.rows.length);
    d4.rows.forEach((row, i4) => {
      const mid = y4 + (h3 - d4.rows.length * gap) / 2 + (i4 + 0.5) * gap;
      box(start, mid - 3, 5, 5, row.color);
      text(row.label, start + 10, mid + 3, 9.7, navy, true, 110);
      right(row.pretty, end, mid + 3, 9.6, navy, true, 116);
    });
  } else if (d4.seq) {
    const blocks = d4.seq.length,
      cell = Math.min(23, (area - 1) / blocks),
      by = y4 + (h3 - 18) / 2;
    text("Ordine delle risposte", start, by - 5, 9.5, navy, true);
    d4.seq.forEach((ok, i4) => {
      box(start + i4 * cell, by, cell - 1.6, 15, ok ? navy : "#cfdddf");
      text(ok ? "V" : "–", start + i4 * cell + (cell - 1.6) / 2 - 2.9, by + 10.5, 9.1, ok ? "#ffffff" : navy, "mono");
    });
    text("V  Corrette  " + d4.rows[0].value + "      –  Altre risposte  " + d4.rows[1].value, start, by + 29, 9.4, navy, true, area);
  } else {
    const count = d4.rows.length,
      gap = Math.min(22, (h3 - 15) / count);
    const by = y4 + (h3 - count * gap) / 2 + gap / 2 + (axis ? -5 : 0);
    const leftX = start + 72,
      bw = area - 142;
    d4.rows.forEach((row, i4) => {
      const mid = by + i4 * gap;
      text(row.label, start, mid + 3.4, 9.8, navy, true, 68);
      box(leftX, mid - 3.8, bw, 7.6, "#d7e5e6");
      if (row.value > 0) box(leftX, mid - 3.8, Math.max(0.45, bw * fraction(row)), 7.6, row.color);
      right(row.pretty, end, mid + 3.4, 9.7, navy, true, 66);
    });
    if (axis) {
      const bottom = by + (count - 1) * gap + 16;
      text(axis[0], leftX, bottom, 8.4, navy);
      right(axis[1], leftX + bw, bottom, 8.4, navy);
    }
  }
}
var colors, it2, num3, base, sum2, set, unitBars, fraction, axes;
var init_infographic = __esm({
  "../../../sites/otofarma-screening/dist/infographic.js"() {
    init_illustrations();
    init_methods();
    colors = [navy, sea, plum, amber];
    it2 = (n4) => Number(n4).toLocaleString("it-IT", { maximumFractionDigits: 3 });
    num3 = (x4) => parseFloat(String(x4).replace(",", "."));
    base = (label, value, total2, unit = "", pretty = null) => ({ label, value, total: total2, pretty: pretty ?? it2(value) + (unit ? " " + unit : "") });
    sum2 = (values) => values.reduce((a3, b4) => a3 + b4, 0);
    set = (title, caption, rows, kind = "bars") => ({ title, caption, kind, rows: rows.map((r4, i4) => ({ ...r4, color: r4.color || colors[i4 % 4] })) });
    unitBars = (rows, unit) => rows.map(([key, v4]) => base(key, v4, Math.max(...rows.map(([, x4]) => x4)), unit));
    fraction = (r4) => Math.min(1, Math.max(0, r4.value / r4.total));
    axes = (d4) => (d4.kind === "impact" ? ["Per nulla", "Del tutto"] : d4.kind === "ticks" ? ["0", String(d4.rows[0].total)] : null);
  },
});
function reading(id2, r4) {
  if (r4.interpretation) return r4.interpretation;
  const v4 = r4.values || {},
    num4 = parseFloat(String(r4.value).replace(",", "."));
  const out = (title, summary, action2, short) => ({ title, summary, action: action2, short });
  const doubt = Number(r4.rows.find((x4) => x4[0] === "Risposte “Non so”")?.[1]) || 0;
  const listed = r4.rows.filter(([, a3]) => a3 === "Sì").map(([key]) => key.replace(/^[ABCDE] · /, "").toLowerCase());
  const cues = listed.length ? "La scheda riporta " + listed.join(", ") + "." : "Le risposte disponibili non segnalano elementi specifici nella lista.";
  const findings = cues + (doubt ? " Alcune risposte restano da chiarire." : "");
  const display = num4 > 0 ? "Elementi da approfondire" : doubt ? "Dati da completare" : "Zero risposte positive";
  switch (id2) {
    case "M01": {
      const band = num4 < 7 ? "bassa" : num4 <= 11 ? "lievemente aumentata" : num4 <= 14 ? "moderata" : num4 <= 20 ? "alta" : "molto alta";
      return out(
        "Fascia " + band,
        "Il punteggio di " +
          r4.value +
          " punti rientra nella fascia " +
          band +
          " della scala FINDRISC a 10 anni. È una stima del rischio, distinta dalla glicemia.",
        num4 >= 12
          ? "Concorda con il medico se e quando controllare la glicemia e quali abitudini privilegiare."
          : "Condividi il risultato con il medico e concorda come proseguire la prevenzione.",
        num4 >= 12 ? "Concordare i controlli" : "Rivedere la prevenzione",
      );
    }
    case "M03": {
      const bmi2 = v4.weight && v4.height ? v4.weight / (v4.height / 100) ** 2 : num4;
      const cls = bmi2 < 18.5 ? "sotto" : bmi2 < 25 ? "entro" : "sopra";
      return out(
        "IMC " + cls + " la fascia adulta",
        "L’indice calcolato è " +
          cls +
          " la fascia convenzionale per adulti. " +
          (bmi2 < 35 && v4.height
            ? "Il girovita è " + (v4.waist / v4.height < 0.5 ? "inferiore alla metà" : "almeno la metà") + " della statura."
            : "Età e composizione corporea completano il quadro."),
        "Valuta con il medico le misure nel tempo, tenendo conto di età, massa muscolare e condizioni personali.",
        "Contestualizzare le misure",
      );
    }
    case "M04":
      return out(
        "Stima a dieci anni",
        "La probabilità stimata di un primo evento cardiovascolare maggiore in dieci anni per profili simili è " +
          r4.value +
          "%. Il modello dimostrativo usa coefficienti arrotondati.",
        "Verifica con il medico i dati di pressione, esami e terapie e rivedi la stima con lo strumento ufficiale ISS.",
        "Verificare con il medico",
      );
    case "M07": {
      const band = num4 >= 90 ? "G1" : num4 >= 60 ? "G2" : num4 >= 45 ? "G3a" : num4 >= 30 ? "G3b" : num4 >= 15 ? "G4" : "G5";
      return out(
        "eGFR nella fascia " + band,
        "La stima arrotondata rientra nella fascia " +
          band +
          " della filtrazione. Una misurazione va letta insieme all’andamento nel tempo e agli esami delle urine.",
        num4 < 30
          ? "Se il valore è reale, contatta tempestivamente il medico con il referto originale e i precedenti."
          : "Confronta con il medico i valori precedenti e valuta insieme il controllo dell’albuminuria.",
        num4 < 30 ? "Contattare il medico" : "Confrontare i precedenti",
      );
    }
    case "C01": {
      const sys = (v4.sys1 + v4.sys2) / 2,
        di3 = (v4.dia1 + v4.dia2) / 2;
      const office = sys >= 140 || di3 >= 90,
        home2 = sys >= 135 || di3 >= 85;
      const brief = r4.alert
        ? "Verifica prioritaria"
        : office
          ? "Da verificare in ambulatorio"
          : home2
            ? "Da verificare a domicilio"
            : "Sotto le soglie indicate";
      return out(
        brief,
        "La media delle due letture " +
          (office
            ? "raggiunge la soglia ambulatoriale per almeno un valore."
            : home2
              ? "raggiunge un riferimento domiciliare che richiede misure su più giorni."
              : "è inferiore alle soglie di ipertensione riportate. Il medico valuta anche eventuali valori bassi e sintomi."),
        r4.alert
          ? "Segui le indicazioni prioritarie riportate nella scheda e porta entrambe le letture al medico."
          : "Annota orari e luogo delle misure. Condividi il diario con il medico per una valutazione su più giorni.",
        "Mostrare il diario pressorio",
      );
    }
    case "R07": {
      const full = r4.unit === "%",
        sym = v4.breath === 1 || v4.cough === 1;
      const label = !full
        ? "Profilo dei sintomi"
        : v4.llratio != null
          ? (v4.fev / v4.fvc) * 100 < v4.llratio
            ? "Sotto il limite indicato"
            : "Pari o sopra il limite"
          : "Rapporto da contestualizzare";
      return out(
        label,
        (full
          ? "Il rapporto è " +
            r4.value +
            "%. " +
            (v4.llratio != null
              ? ((v4.fev / v4.fvc) * 100 < v4.llratio ? "È sotto" : "È pari o superiore a") +
                " " +
                String(v4.llratio).replace(".", ",") +
                "%, il limite inferiore trascritto. "
              : "Serve il confronto con i limiti personali. ")
          : "È disponibile la descrizione dei sintomi. ") + (sym ? "Sono riferiti sintomi respiratori." : ""),
        full
          ? "Porta al medico il tracciato originale per verificare la qualità della prova, la fase e i riferimenti individuali."
          : "Condividi i sintomi con il medico e concorda se eseguire una spirometria.",
        full ? "Verificare il tracciato" : "Discutere i sintomi",
      );
    }
    case "G04":
      return out(
        num4 ? "Approfondire l’equilibrio" : "Nessun sì nelle tre domande",
        findings,
        num4
          ? "Concorda con il medico un controllo di equilibrio, cammino e possibili fattori di caduta."
          : "Prosegui la prevenzione e riferisci al medico eventuali cambiamenti di stabilità.",
        num4 ? "Valutare il cammino" : "Seguire la stabilità",
      );
    case "DER":
      return out(
        display,
        findings,
        num4
          ? "Prenota un controllo dermatologico in tempi brevi e porta immagini datate della zona."
          : "Osserva la zona nel tempo e mostra al medico le variazioni o gli aspetti incerti.",
        num4 ? "Controllo dermatologico" : "Osservare le variazioni",
      );
    case "DEN":
      return out(
        display,
        findings,
        num4
          ? "Condividi con il dentista sede e durata dei disturbi per pianificare il controllo."
          : "Prosegui i controlli odontoiatrici periodici e riferisci al dentista eventuali dubbi.",
        "Controllo odontoiatrico",
      );
    case "OST":
      return out(
        display,
        findings,
        "Rivedi con il medico la storia delle fratture e valuta se è indicata una densitometria ossea.",
        "Valutare la salute ossea",
      );
    case "ART":
      return out(
        v4.stiff === 2 ? "Rigidità oltre 30 minuti" : "Profilo articolare",
        "La zona segnalata è " +
          r4.value.toLowerCase() +
          ". " +
          (v4.stiff === 3 ? "La durata della rigidità è da chiarire." : "La rigidità al risveglio aiuta a descrivere il disturbo."),
        "Annota durata della rigidità e attività limitate e condividile con il medico.",
        "Rivedere la mobilità",
      );
    case "DOL":
      return out(
        num4 ? "Dolore riferito" : "Dolore indicato pari a zero",
        "Il dolore medio riferito negli ultimi sette giorni è " +
          r4.value +
          " su 10." +
          (v4.impact >= 2 || v4.sleep >= 2 ? " L’impatto su attività o sonno merita attenzione." : ""),
        num4
          ? "Porta al medico un diario di intensità, durata, attività e sonno. Se il dolore è intenso o peggiora, contattalo tempestivamente."
          : "Conserva questo dato come riferimento e segnala al medico eventuali variazioni.",
        "Annotare le variazioni",
      );
    case "URI":
      return out(
        num4 ? "Risvegli notturni riferiti" : "Nessun risveglio riferito",
        "Il conteggio riguarda una notte tipica. Il diario aiuta a capire quante volte il sonno si interrompe.",
        "Annota orari e disturbi in un diario da mostrare al medico. Se sono presenti sintomi nuovi, riferiscili tempestivamente.",
        "Condividere il diario",
      );
    case "MED":
      return out(
        num4 >= 5 ? "Politerapia riferita" : "Terapia dichiarata",
        (num4 === 1 ? "È indicato un prodotto abituale" : "Sono indicati " + num4 + " prodotti abituali") +
          ". La valutazione considera insieme dosi, orari, indicazioni e possibili disturbi.",
        "Verifica l’elenco con il farmacista e concorda con il medico ogni modifica della terapia.",
        "Rivedere le terapie",
      );
    case "NUT": {
      const down = v4.prev > v4.now;
      return out(
        down ? (v4.aim === 0 ? "Calo involontario" : "Calo di peso riferito") : v4.prev === v4.now ? "Peso stabile" : "Aumento di peso",
        (v4.prev === v4.now ? "Il peso è rimasto stabile" : r4.label + " del " + r4.value + "%") +
          " nel periodo indicato. Appetito e facilità di alimentazione completano la valutazione.",
        down && v4.aim === 0
          ? "Condividi tempestivamente la variazione con il medico per valutare l’alimentazione e le possibili cause."
          : "Confronta l’andamento del peso con il medico e segnala le difficoltà nel mangiare.",
        "Valutare l’andamento",
      );
    }
    case "U01":
    case "U05": {
      const subject = id2 === "U01" ? "ascolto" : "acufene";
      return out(
        num4 ? "Impatto riferito" : "Nessuna difficoltà riferita",
        "Le tue risposte sull’" +
          subject +
          " totalizzano " +
          r4.value +
          " punti su " +
          String(r4.unit).replace("/ ", "") +
          ". La prova descrive l’esperienza personale.",
        num4
          ? "Annota in quali situazioni il disturbo pesa di più e parlane con il medico per valutare un controllo audiologico."
          : "Segui nel tempo eventuali cambiamenti e riferiscili al medico.",
        "Valutare l’ascolto",
      );
    }
    case "U02":
      return out(
        "Ascolto nel rumore",
        "Hai riconosciuto " + r4.value + " terne su " + String(r4.unit).replace("/ ", "") + ". Cuffie, volume e ambiente influenzano la prova.",
        "Riferisci al medico le eventuali difficoltà quotidiane per valutare un esame audiometrico.",
        "Confrontare con l’ascolto",
      );
    case "V01":
    case "V02":
      return out(
        "Riconoscimento " + (id2 === "V01" ? "da lontano" : "da vicino"),
        "Hai riconosciuto " +
          r4.value +
          " simboli su " +
          String(r4.unit).replace("/ ", "") +
          ". Schermo e distanza influenzano il risultato, espresso in risposte corrette.",
        "Confronta la prova nelle stesse condizioni per ciascun occhio e discuti le difficoltà visive con il medico.",
        "Valutare la vista",
      );
    default:
      return out("Dati da condividere", r4.text, "Sottoponi i risultati al medico.", "Confronto medico");
  }
}
var disclaimer;
var init_reading = __esm({
  "../../../sites/otofarma-screening/dist/reading.js"() {
    disclaimer = "Screening con finalità di prevenzione. Sottoporre questo documento al medico per la valutazione clinica.";
  },
});
function add3(k3, method, reading2, scope) {
  library[k3] = { method, reading: reading2, scope };
}
function sourcesHTML(k3, esc2) {
  return (
    '<div class="scienceCites">' +
    citations(k3)
      .map(([label, entry]) => "<b>" + label + '</b><a href="' + esc2(entry.url) + '" target="_blank" rel="noopener noreferrer">' + esc2(entry.title) + "</a>")
      .join("") +
    "<p><b>Nella demo</b> " +
    esc2(library[k3].scope) +
    "</p></div>"
  );
}
var pub, ref2, official, nice, library, vision, originalVision, kdigo, instruments, science, citations;
var init_literature = __esm({
  "../../../sites/otofarma-screening/dist/literature.js"() {
    init_atlas();
    init_protocols();
    init_methods();
    pub = (short, title, pmid) => ({ short, title: title + " · PMID " + pmid, url: "https://pubmed.ncbi.nlm.nih.gov/" + pmid + "/" });
    ref2 = (short, title, url) => ({ short, title, url });
    official = (k3, short, title, n4 = 0) => ref2(short, title, [tests[k3].ref, ...(tests[k3].links || [])][n4][1]);
    nice = (id2, title, section = "Recommendations") =>
      ref2("NICE " + id2, "NICE · " + id2 + " · " + title, "https://www.nice.org.uk/guidance/" + id2.toLowerCase() + "/chapter/" + section);
    library = {};
    vision = pub("Wu 2024", "Wu et al. · WHOeyes e calibrazione della distanza · Br J Ophthalmol 2024", 38514167);
    originalVision = official("V01", "OMS WHOeyes", "OMS · WHOeyes · Orientamento della E, da vicino e da lontano");
    add3(
      "U01",
      pub("Apa 2023", "Apa et al. · HHIE-S-It, validazione italiana · Acta Otorhinolaryngol Ital 2023", 37488990),
      pub("Lichtenstein 1988", "Lichtenstein et al. · HHIE-S, soglia e confronto con audiometria · Ear Hear 1988", 3169401),
      "Domande adattate. La soglia studiata per l’HHIE-S originale non si applica al totale della demo.",
    );
    add3(
      "U02",
      pub("Viola 2024", "Viola et al. · Cifre nel rumore in italiano · Acta Otorhinolaryngol Ital 2024", 39763463),
      ref2(
        "OMS hearWHO",
        "OMS · hearWHO · Cifre nel rumore e limiti del controllo digitale dell’udito",
        "https://www.who.int/news-room/questions-and-answers/item/deafness-and-hearing-loss-hearing-checks-and-the-hearwho-app",
      ),
      "Le terne corrette descrivono questa prova con voce sintetica. Nessuna soglia audiometrica o stima clinica in dB.",
    );
    add3(
      "U05",
      pub("Passi 2008", "Passi et al. · Tinnitus Handicap Inventory italiano · Int Tinnitus J 2008", 18616083),
      nice("NG155", "Tinnitus, valutazione dell’impatto e indicazioni per la presa in carico"),
      "Le domande sono adattate. I livelli di gravità del THI originale non si applicano al totale della demo.",
    );
    add3(
      "U06",
      ref2("OMS 2019", "OMS e ITU · Safe listening devices and systems · 2019 · ISBN 9789241515276", "https://www.who.int/publications/i/item/9789241515276"),
      official("U06", "OMS ascolto", "OMS · Deafness and hearing loss, safe listening · Volume, tempi e protezioni"),
      "Il 60% è un consiglio per l’ascolto. La posizione del cursore non misura i decibel né la dose di rumore.",
    );
    add3("V01", originalVision, vision, "Prova di orientamento da lontano. Lo studio riguarda WHOeyes. La demo non attribuisce decimi visivi.");
    add3("V02", originalVision, vision, "Prova di orientamento da vicino. La taratura manuale della demo è diversa da quella studiata in WHOeyes.");
    add3(
      "V03",
      pub("TFOS 2017", "Wolffsohn et al. · TFOS DEWS II, metodologia diagnostica · Ocul Surf 2017", 28736342),
      official("V03", "NHS occhi", "NHS · Dry eyes · Disturbi, misure di comfort e indicazioni per una visita"),
      "Le risposte descrivono fastidi oculari. Questa scheda non applica il questionario DEQ-5 né misura il film lacrimale.",
    );
    add3(
      "V04",
      official("V04", "NHS Amsler", "Worcestershire Acute Hospitals NHS Trust · AMD and Eye Injections · Uso della griglia di Amsler"),
      pub("Bjerager 2023", "Bjerager et al. · Accuratezza della griglia di Amsler · JAMA Ophthalmol 2023", 36795396),
      "Griglia su schermo non calibrato. Anche con linee regolari eventuali cambiamenti visivi meritano una visita.",
    );
    add3(
      "M01",
      pub("Gnavi 2020", "Gnavi et al. · FINDRISC nelle farmacie italiane · Screening opportunistico 2020", 32187210),
      ref2(
        "IMAGE p. 38",
        "Progetto europeo IMAGE · Toolkit di prevenzione del diabete · FINDRISC, p. 38 · Punti e fasce",
        "https://www.diabetesde.org/system/files/documents/fileadmin/users/Patientenseite/PDFs_und_TEXTE/Infomaterial/Toolkit-_perfect.pdf#page=38",
      ),
      "La fascia deriva dal punteggio. Il questionario adattato non conferma il diabete né sostituisce un esame del sangue.",
    );
    add3(
      "M03",
      pub("Ashwell 2012", "Ashwell et al. · Rapporto vita/statura, revisione e metanalisi · Obes Rev 2012", 22106927),
      nice(
        "NG246",
        "§ 1.9 · IMC e rapporto vita/statura negli adulti, popolazioni e limiti",
        "Identifying-and-assessing-overweight-obesity-and-central-adiposity",
      ),
      "I valori richiedono attenzione particolare dopo i 65 anni. L’IMC da solo non descrive massa muscolare e nutrizione.",
    );
    add3(
      "M04",
      ref2(
        "CUORE 2007",
        "Progetto CUORE · Coorti e coefficienti del rischio individuale · Ital J Public Health 2007, 4(2)",
        "https://riviste.unimi.it/index.php/ijphjournal/article/download/23215/20678#page=4",
      ),
      official("M04", "ISS CUORE", "ISS · Progetto CUORE · Punteggio individuale a 10 anni, popolazione e limiti di applicazione"),
      "Primo evento tra 35 e 69 anni. La demo usa coefficienti arrotondati. Per la valutazione fa fede lo strumento ISS.",
    );
    add3(
      "M05",
      official("M05", "NGSP / IFCC", "NGSP · IFCC Standardization Overview · Equazione di conversione tra mmol/mol e percentuale"),
      official("M05", "NIDDK A1c", "NIDDK · The A1C Test & Diabetes · Interpretazione, affidabilità e conferma del dato", 1),
      "Il confronto usa due prelievi nella stessa unità. Obiettivo individuale e significato clinico spettano al medico.",
    );
    add3(
      "M06",
      pub("Bull 2020", "Bull et al. · Linee guida OMS su attività fisica e sedentarietà · Br J Sports Med 2020", 33239350),
      official("M06", "CDC attività", "CDC · What Counts as Physical Activity for Adults · Minuti equivalenti e rinforzo muscolare", 1),
      "Le equivalenze si riferiscono alla settimana. Attività e obiettivi vanno adattati alla persona, alla mobilità e all’età.",
    );
    add3(
      "C01",
      official("C01", "AHA pressione", "American Heart Association · Home Blood Pressure Monitoring · Misure ripetute e assistenza"),
      pub("ESC 2024", "McEvoy et al. · ESC, soglie di pressione, tab. 5 · Eur Heart J 2024", 39210715),
      "Due letture descrivono la seduta. La soglia domiciliare richiede la media di più giorni e conferma clinica.",
    );
    add3(
      "C02",
      official("C02", "AHA polso", "American Heart Association · All About Heart Rate · Misura del polso e fascia abituale a riposo"),
      official("C02", "NHS ritmo", "NHS · Heart palpitations · Sintomi associati e indicazioni per la valutazione", 1),
      "Il polso è trascritto o contato. La regolarità riferita non identifica un’aritmia e non sostituisce un ECG.",
    );
    add3(
      "C03",
      official("C03", "UHNM non HDL", "University Hospitals of North Midlands NHS Trust · Non-HDL Cholesterol · Totale meno HDL"),
      pub("ESC/EAS 2019", "Mach et al. · ESC/EAS 2019, obiettivi lipidici secondo il rischio · Eur Heart J 2020", 31504418),
      "Il calcolo usa lo stesso prelievo. Gli obiettivi dipendono dal rischio individuale e dal percorso concordato.",
    );
    kdigo = ref2(
      "KDIGO 2024",
      "KDIGO · Linee guida sulla malattia renale cronica 2024 · Classi di filtrazione e albuminuria, p. 22",
      "https://kdigo.org/wp-content/uploads/2024/03/KDIGO-2024-CKD-Guideline.pdf#page=22",
    );
    add3(
      "M07",
      pub("Inker 2021", "Inker et al. · CKD-EPI 2021, stima da creatinina · N Engl J Med 2021", 34554658),
      kdigo,
      "L’eGFR è una stima per adulti. Una sola rilevazione non stabilisce la cronicità. Intervalli di laboratorio se trascritti.",
    );
    add3(
      "K02",
      official("K02", "NIDDK uACR", "NIDDK · Assess Urine Albumin · Rapporto albumina/creatinina sullo stesso campione urinario", 1),
      kdigo,
      "La classe riguarda il campione indicato. Un valore isolato va verificato con il medico e confrontato nel tempo.",
    );
    add3(
      "G04",
      official("G04", "CDC STEADI", "CDC · STEADI, algoritmo per persone di almeno 65 anni · Tre domande chiave, p. 2"),
      pub("Burns 2022", "Burns et al. · Confronto di strumenti per il rischio di caduta · Arch Gerontol Geriatr 2022", 35526339),
      "Un solo sì invita ad approfondire. Il numero di sì non è una probabilità di caduta o una scala di gravità.",
    );
    add3(
      "G05",
      pub("Katz 1963", "Katz et al. · Attività di base della vita quotidiana · JAMA 1963", 14044222),
      pub("Lawton 1969", "Lawton e Brody · Attività quotidiane strumentali · Gerontologist 1969", 5349366),
      "Le sei attività sono una selezione descrittiva. Il conteggio degli aiuti non è il punteggio originale ADL o IADL.",
    );
    add3(
      "G06",
      official("G06", "CDC postura", "CDC · STEADI, Postural Hypotension · Capogiri e sintomi durante i cambiamenti di posizione"),
      pub("Bárány Society", "Bárány Society · Criteri per le vertigini ortostatiche · J Vestib Res 2019", 30883381),
      "Si raccolgono gli episodi riferiti. Per valutare una variazione della pressione servono misure dedicate.",
    );
    add3(
      "DER",
      pub("Abbasi 2004", "Abbasi et al. · Criteri ABCDE per le lesioni pigmentate · JAMA 2004", 15585738),
      official("DER", "AAD ABCDE", "American Academy of Dermatology · ABCDEs of melanoma · Cambiamenti e valutazione specialistica"),
      "Ogni segno conta singolarmente. La somma non è un rischio percentuale. Le fotografie sono allegate senza analisi.",
    );
    add3(
      "D02",
      pub("EDF 2025", "Weisshaar et al. · Linea guida europea sul prurito cronico · Acta Derm Venereol 2025", 40843597),
      official("D02", "NHS prurito", "NHS · Itchy skin · Durata, diffusione e ripercussioni nella vita quotidiana"),
      "La scheda riguarda gli ultimi 7 giorni. La linea guida inquadra il sintomo e non convalida il conteggio della demo.",
    );
    add3(
      "D03",
      pub("IWGDF 2023", "Bus et al. · Prevenzione delle ulcere del piede nel diabete · IWGDF 2023, pubblicato 2024", 37302121),
      official("D03", "CDC piedi", "CDC · Your Feet and Diabetes · Osservazione dei piedi e segni da far valutare"),
      "Le risposte non misurano la sensibilità protettiva. Le raccomandazioni sul piede diabetico riguardano chi ha diabete.",
    );
    add3(
      "R07",
      pub("ATS 2019", "Graham et al. · Standardizzazione della spirometria ATS/ERS · 2019", 31613151),
      pub("ERS/ATS 2022", "Stanojevic et al. · ERS/ATS, lettura funzionale e limiti di normalità · Eur Respir J 2022", 34949706),
      "Confronto con il limite inferiore del referto, se trascritto. Senza volumi misurati la scheda riporta solo i sintomi.",
    );
    add3(
      "R08",
      official("R08", "NHS sonno", "NHS · Sleep apnoea · Russamento, pause osservate e sonnolenza"),
      pub("AASM 2017", "Kapur et al. · AASM, diagnosi delle apnee ostruttive nell’adulto · J Clin Sleep Med 2017", 28162150),
      "I sintomi orientano il colloquio. Per accertare le apnee servono valutazione clinica ed esame del sonno appropriato.",
    );
    add3(
      "R09",
      ref2(
        "GINA 2026",
        "GINA · Strategy Report 2026 · Box 2-2A, p. 41 · Controllo dei sintomi respiratori",
        "https://www.ginasthma.org/wp-content/uploads/2026/05/GINA-2026-Strategy-Report-WMS.pdf#page=41",
      ),
      official("R09", "NHS asma", "NHS · Asthma · Disturbi, peggioramento e assistenza"),
      "Diario di 7 giorni. La lettura descrive la settimana. ACT e criteri GINA si riferiscono a 4 settimane.",
    );
    add3(
      "DEN",
      pub("Chapple 2018", "Chapple et al. · Consenso internazionale sulla salute gengivale · J Periodontol 2018", 29926944),
      ref2(
        "EFP gengive",
        "European Federation of Periodontology · Check your symptoms · Segnali di malattia gengivale",
        "https://www.efp.org/for-patients/gum-diseases/check-your-symptoms/",
      ),
      "Le risposte descrivono i sintomi senza applicare il PESS. La diagnosi parodontale richiede un esame odontoiatrico.",
    );
    add3(
      "OD2",
      pub("Villa 2015", "Villa et al. · Xerostomia e ridotto flusso salivare · Ther Clin Risk Manag 2015", 25653532),
      official("OD2", "NIDCR saliva", "National Institute of Dental and Craniofacial Research · Dry Mouth · Sintomi e gestione"),
      "La secchezza percepita e la misura della saliva sono informazioni diverse. Il numero di sì è descrittivo.",
    );
    add3(
      "OD3",
      pub("Felton 2011", "Felton et al. · Cura e mantenimento delle protesi complete · J Prosthodont 2011", 21324026),
      official("OD3", "NHS protesi", "NHS · Dentures · Adattamento, dolore e controllo della protesi mobile"),
      "Le domande sulla protesi si applicano solo a chi la utilizza. Stabilità e adattamento si verificano con il dentista.",
    );
    add3(
      "OST",
      pub("LeBoff 2022", "LeBoff et al. · Prevenzione e trattamento dell’osteoporosi · Osteoporos Int 2022", 35478046),
      nice("CG146", "Osteoporosi · Valutazione dei fattori di rischio di frattura da fragilità"),
      "Il conteggio indica fattori riferiti. Non equivale a una densitometria né alla probabilità di frattura a 10 anni.",
    );
    add3(
      "ART",
      nice("NG226", "§ 1.1.1 · Artrosi, età, dolore durante le attività e durata della rigidità"),
      official("ART", "NHS dolori", "NHS · Joint pain · Impatto sul movimento e quando richiedere assistenza", 1),
      "I criteri NICE sono clinici e vanno interpretati insieme. La localizzazione del disturbo non determina una diagnosi.",
    );
    add3(
      "B03",
      pub("Hartvigsen 2018", "Hartvigsen et al. · Dolore lombare e limitazioni funzionali · Lancet 2018", 29573870),
      nice("NG59", "Dolore lombare e sciatalgia · Valutazione e gestione nelle persone sopra i 16 anni", "recommendations"),
      "Le fonti sulla lombalgia riguardano la parte bassa della schiena. La scheda più ampia descrive i sintomi riferiti.",
    );
    add3(
      "MED",
      ref2(
        "OMS 2019",
        "OMS · Medication Safety in Polypharmacy · Rapporto tecnico WHO/UHC/SDS/2019.11",
        "https://www.who.int/publications/i/item/WHO-UHC-SDS-2019.11",
      ),
      nice("NG56", "Multimorbilità · Carico terapeutico e revisione dei medicinali"),
      "Cinque farmaci è una definizione frequente di politerapia. Il numero non valuta le interazioni né l’appropriatezza.",
    );
    add3(
      "DOL",
      official("DOL", "NRS 0–10", "U.S. Department of Veterans Affairs · Numeric Pain Rating Scale · Scala numerica 0–10"),
      pub("Farrar 2001", "Farrar et al. · Variazioni del dolore cronico sulla scala a 11 punti · Pain 2001", 11690728),
      "L’intensità media è riferita dalla persona. Le domande su sonno e attività sono descrittive e restano separate.",
    );
    add3(
      "NUT",
      pub("GLIM 2019", "Cederholm et al. · Consenso GLIM sulla malnutrizione · Clin Nutr 2019", 30181091),
      nice("CG32", "§ 1.3.1 · Calo ponderale involontario, IMC e intervallo di osservazione"),
      "Il calo di peso è solo un elemento del quadro. Il punteggio MUST richiede anche IMC e valutazione della malattia acuta.",
    );
    add3(
      "GP1",
      pub("Roma IV 2016", "Mearin et al. · Bowel Disorders, criteri di Roma IV · Gastroenterology 2016", 27144627),
      official("GP1", "NIDDK alvo", "NIDDK · Symptoms & Causes of Constipation · Frequenza, consistenza e sforzo"),
      "Il diario copre 7 giorni. Frequenza e sintomi da soli non dimostrano una condizione cronica secondo Roma IV.",
    );
    add3(
      "GP2",
      pub("Atri 2025", "Atri et al. · DETeCD-ADRD, valutazione cognitiva nelle cure primarie · 2025", 39713942),
      nice("NG97", "§ 1.2 · Cambiamenti cognitivi, storia personale e informazioni da chi conosce la persona", "recommendations"),
      "Le difficoltà riferite orientano il colloquio. La scheda non calcola il punteggio AD8 né misura le prestazioni cognitive.",
    );
    add3(
      "URI",
      pub("ICS 2019", "Hashim et al. · ICS, terminologia della nicturia · Neurourol Urodyn 2019", 30644584),
      official("URI", "NIDDK vescica", "NIDDK · Bladder Control Problems · Sintomi associati e indicazioni per la visita"),
      "Il numero di risvegli va letto insieme al riposo, all’impatto e al diario minzionale. Nessuna valutazione prostatica.",
    );
    add3(
      "UR2",
      pub("ICS 2002", "Abrams et al. · ICS, terminologia dei disturbi delle basse vie urinarie · 2002", 12114899),
      official("UR2", "NIDDK perdite", "NIDDK · Bladder Control Problems · Perdite, circostanze e indicazioni per la visita"),
      "Le circostanze segnalate aiutano il colloquio. Il conteggio non esprime il punteggio ICIQ né la gravità delle perdite.",
    );
    instruments = {
      U01: ["HHIE-S-It · versione italiana per le difficoltà uditive", 0],
      U02: ["Italian Digit-in-Noise Test · materiale vocale validato e cuffie controllate", 0],
      U05: ["Tinnitus Handicap Inventory · THI, versione italiana", 0],
      U06: ["Dispositivo di ascolto con monitoraggio dell’esposizione secondo OMS e ITU", 0],
      V01: ["WHOeyes · funzione di acuità visiva a distanza", 0],
      V02: ["WHOeyes · funzione di acuità visiva da vicino", 0],
      V03: ["DEQ-5 · questionario per i sintomi dell’occhio secco · Chalmers et al. · PMID 20093066", 20093066],
      V04: ["Griglia di Amsler · istruzioni per la visione monoculare", 0],
      M01: ["FINDRISC · scheda di calcolo originale a otto fattori", 1],
      M03: ["Bilancia, statimetro e metro · protocollo antropometrico NICE", 1],
      M04: ["Calcolatore del punteggio individuale del Progetto CUORE · ISS", 1],
      M05: ["Dosaggio HbA1c di laboratorio con risultati standardizzati NGSP e IFCC", 0],
      M06: ["Diario di attività settimanale · equivalenze OMS e CDC", 1],
      C01: ["Misuratore automatico da braccio validato · serie di misure a riposo", 0],
      C02: ["Misura del polso a riposo · frequenza e regolarità riportate", 0],
      C03: ["Profilo lipidico di laboratorio · colesterolo totale e HDL dello stesso prelievo", 0],
      M07: ["CKD-EPI 2021 · creatinina sierica standardizzata e dati del profilo", 0],
      K02: ["uACR · albumina e creatinina urinarie da laboratorio", 0],
      G04: ["CDC STEADI · Three Key Questions", 0],
      G05: ["Attività quotidiane · riferimenti ADL di Katz e IADL di Lawton e Brody", 0],
      G06: ["Misura clinica della pressione al cambio di posizione · CDC STEADI", 0],
      DER: ["Osservazione ABCDE · successivo esame dermatologico se indicato", 1],
      D02: ["Diario di prurito e secchezza · osservazione dei sintomi", 1],
      D03: [
        "Esame del piede nel diabete · monofilamento da 10 g e altre verifiche · ADA 2026",
        "https://diabetesjournals.org/care/article-lookup/doi/10.2337/dc26-S012",
      ],
      R07: ["Spirometro · registrazione FEV1, FVC e confronto con i limiti del referto", 0],
      R08: ["STOP-Bang · questionario originale per il rischio di apnee ostruttive", "https://www.stopbang.ca/osa/screening.html"],
      R09: [
        "Asthma Control Test (ACT) · valutazione del controllo nelle ultime 4 settimane",
        "https://www.thoracic.org/members/assemblies/assemblies/srn/questionaires/act.php",
      ],
      DEN: ["PESS · questionario originale sul rischio parodontale · PMID 29611224", 29611224],
      OD2: ["Anamnesi della secchezza orale · eventuale misurazione clinica del flusso salivare", 0],
      OD3: ["Esame odontoiatrico della protesi mobile e della funzione masticatoria", 1],
      OST: ["FRAX · strumento di stima del rischio di frattura a 10 anni", "https://fraxplus.org/en/calculation-tool"],
      ART: ["Anamnesi ed esame articolare · criteri clinici NICE", 0],
      B03: ["Anamnesi ed esame clinico della schiena · riferimento NICE per la sede lombare", 1],
      MED: ["Elenco completo dei medicinali e revisione della terapia · OMS", 0],
      DOL: ["Numerical Rating Scale · NRS a 11 livelli, da 0 a 10", 0],
      NUT: ["MUST per adulti · strumento BAPEN di valutazione del rischio nutrizionale", "https://www.bapen.org.uk/pdfs/must/must_full.pdf"],
      GP1: ["Diario intestinale · frequenza, consistenza e sforzo riferiti", 1],
      GP2: ["AD8 · questionario compilato da chi conosce la persona · revisione Cochrane · PMID 30828783", 30828783],
      URI: [
        "IPSS · modulo originale per sintomi urinari negli uomini · EAU",
        "https://uroweb.org/guidelines/management-of-non-neurogenic-male-luts/chapter/diagnostic-evaluation",
      ],
      UR2: ["ICIQ-UI Short Form · frequenza, entità e impatto delle perdite", "https://iciq.net/iciq-ui-sf"],
    };
    for (const [k3, [title, source2]] of Object.entries(instruments)) {
      const item = library[k3];
      const url =
        source2 === 0
          ? item.method.url
          : source2 === 1
            ? item.reading.url
            : typeof source2 === "number"
              ? "https://pubmed.ncbi.nlm.nih.gov/" + source2 + "/"
              : source2;
      item.instrument = { title, url };
    }
    for (const [code, info3] of Object.entries(atlas)) library[atlasId(code)] = info3;
    science = (k3) => library[k3];
    citations = (k3) => {
      const item = library[k3];
      return [
        ["Strumento di riferimento", item.instrument],
        ["Metodo", item.method],
        ["Valutazione", item.reading],
      ];
    };
  },
});
function reference(id2, r4) {
  if (r4.basis) return r4.basis;
  const v4 = r4.values || {},
    num4 = parseFloat(String(r4.value).replace(",", "."));
  const data = (brief, note, ticks = null, readout = num4) => ({ brief, note, ticks, value: readout });
  switch (id2) {
    case "M01":
      return data(
        "0–26 pt · FINDRISC",
        "Fasce FINDRISC a 10 anni, in punti. Meno di 7 basso, 7–11 lievemente aumentato, 12–14 moderato, 15–20 alto, oltre 20 molto alto. Versione dimostrativa.",
        [0, 7, 12, 15, 21, 26],
      );
    case "M03":
      return data(
        "Adulti · 18,5–24,9 kg/m²",
        "Intervallo IMC convenzionale per adulti. Cautela dai 65 anni, in persone molto muscolose e per gruppi con soglie diverse. Il rapporto vita/statura si usa con IMC sotto 35.",
        [0, 10, 18.5, 25, 30, 35, Math.max(45, Math.ceil(num4 / 10) * 10)],
      );
    case "M04":
      return data(
        "ISS · 35–69 anni",
        "Stima percentuale a 10 anni per adulti di 35–69 anni senza eventi precedenti. I limiti dei dati ammessi dal modello non sono valori normali né obiettivi di cura.",
        [0, 20, 40, 60, 80, 100],
        String(r4.value).startsWith("<") ? null : num4,
      );
    case "M07":
      return data(
        "G1 da 90 · G2 60–89",
        "Fasce eGFR in mL/min/1,73 m². G1 da 90, G2 da 60 a meno di 90, G3a da 45 a meno di 60, G3b da 30 a meno di 45, G4 da 15 a meno di 30, G5 sotto 15. Servono contesto, albuminuria e persistenza per almeno 3 mesi. G1 e G2 da soli non indicano malattia.",
        [0, 15, 30, 45, 60, 90, Math.max(120, Math.ceil(num4 / 30) * 30)],
      );
    case "C01":
      return data(
        "Amb. 140 / 90 · casa 135 / 85",
        "Soglie ESC in mmHg, da confermare. In ambulatorio massima da 140 o minima da 90. A casa, media di più giorni da 135 o 85. Due letture isolate non bastano. Non sono obiettivi terapeutici.",
      );
    case "R07":
      return r4.unit === "%"
        ? data(
            v4.llratio ? "Limite inferiore " + it5(v4.llratio) + "%" : "Limite individuale (LLN)",
            "Confrontare con il limite inferiore di normalità (LLN, 5° percentile) del referto per sesso, età e statura, nella stessa fase. Non si applica un taglio fisso. I valori sono trascritti, senza acquisizione dallo spirometro.",
            [0, 20, 40, 60, 80, 100],
          )
        : data("Volumi non disponibili", "Senza volumi strumentali non si applicano confronti spirometrici.");
    case "G04":
      return data(
        "Da 1 sì · approfondire",
        "Domande STEADI dai 65 anni. Almeno una risposta positiva invita ad approfondire con un professionista.",
        [0, 1, 2, 3],
      );
    case "DOL":
      return data(
        "0 assente · 10 massimo",
        "Scala numerica riferita dalla persona. Zero indica nessun dolore, dieci il peggior dolore immaginabile. Conta anche l’effetto sulle attività.",
        [0, 2, 4, 6, 8, 10],
      );
    case "MED":
      return data(
        "Da 5 farmaci abituali",
        "Si parla spesso di politerapia quando si assumono abitualmente cinque o più farmaci. Il numero da solo non indica inappropriatezza.",
      );
    case "NUT":
      return data(
        v4.aim === 0 && v4.prev > v4.now ? "Calo involontario 5–10%" : "Confronto col peso iniziale",
        "Un calo involontario del 5–10% o più in 3–6 mesi è un segnale da approfondire. Il confronto non si applica ad aumenti o cali intenzionali.",
      );
    case "ART":
      return data(
        "Criteri clinici combinati",
        "NICE considera insieme età da 45 anni, dolore con l’attività e rigidità al mattino assente o fino a 30 minuti. Questi criteri richiedono valutazione clinica.",
      );
    case "DER":
      return data(
        "ABCDE · senza punteggio",
        "Oltre 6 mm è un indizio descrittivo. Anche lesioni più piccole possono essere rilevanti. Nessuna soglia sul conteggio.",
      );
    case "DEN":
      return data("Sintomi riferiti", "Si descrivono i singoli sintomi. Il conteggio non ha un intervallo clinico validato.");
    case "OST":
      return data("Fattori riferiti", "Nessuna soglia sul conteggio. Non si misura la densità ossea e non si calcola un rischio di frattura.");
    case "URI":
      return data("0 = nessun risveglio", "Si contano i risvegli per urinare dopo aver preso sonno. Frequenza e impatto vanno valutati insieme.");
    case "U01":
    case "U05": {
      const max = id2 === "U01" ? 40 : 100;
      return data("0–" + max + " pt · demo", "Scala dimostrativa. Le fasce dei questionari clinici originali non si applicano a queste domande.", [
        0,
        max / 4,
        max / 2,
        max * 0.75,
        max,
      ]);
    }
    case "U02":
    case "V01":
    case "V02": {
      const max = parseInt(String(r4.unit).replace(/\D/g, "")) || 6;
      return data("0–" + max + " corrette · demo", "Numero di risposte corrette sul totale proposto. Nessun limite clinico per questa configurazione.", [
        0,
        max / 3,
        (2 * max) / 3,
        max,
      ]);
    }
    default:
      return data("Dato descrittivo", "Non si applica una soglia numerica.");
  }
}
function rowReference(id2, label, r4, i4) {
  if (r4.refs) return r4.refs[i4] || "";
  const d4 = r4.values || {};
  if (id2 === "M01") return ["0–4 pt", "0–3 pt", "0–4 pt", "0 o 2 pt", "0 o 1 pt", "0 o 2 pt", "0 o 5 pt", "0 / 3 / 5 pt"][i4] || "";
  if (id2 === "M03") {
    const ok = d4.height ? d4.weight / (d4.height / 100) ** 2 < 35 : parseFloat(String(r4.value).replace(",", ".")) < 35;
    if (i4 < 2) return ok ? (i4 === 0 ? "0,40–0,49 · adulti" : "40–49% · adulti") : "IMC da 35 · non applicato";
    return i4 === 2 ? "kg diviso m²" : "Misure individuali";
  }
  if (id2 === "M07" && label === "Creatinina")
    return d4.creaMin != null && d4.creaMax != null ? it5(d4.creaMin) + "–" + it5(d4.creaMax) + " mg/dL · lab." : "Intervallo del laboratorio";
  if (id2 === "M04") {
    if (label === "Età del profilo") return "35–69 anni · modello";
    if (label === "Pressione sistolica") return "Ambulatorio da 140 mmHg";
    if (label.startsWith("Colesterolo")) return "Laboratorio e rischio individuale";
  }
  if (id2 === "C01") return ["Lettura singola", "Lettura singola", "Amb. da 140 · casa da 135", "Amb. da 90 · casa da 85"][i4] || "";
  if (id2 === "R07" && label.startsWith("FEV1")) return d4.llfev ? "LLN " + it5(d4.llfev) + " L · referto" : "LLN individuale in litri";
  if (id2 === "R07" && label.startsWith("FVC")) return d4.llfvc ? "LLN " + it5(d4.llfvc) + " L · referto" : "LLN individuale in litri";
  if (id2 === "DER" && label.startsWith("D ·")) return "Anche sotto 6 mm";
  if (id2 === "DEN" && label.startsWith("Piaga")) return "Oltre 3 settimane";
  if (id2 === "ART") return ["Da 45 anni · criterio", "Dolore con l’uso", "Assente o fino a 30 min", "Impatto riferito"][i4] || "";
  if (id2 === "NUT" && i4 < 3) return ["Valore iniziale", "Confronto col peso iniziale", "Attuale meno iniziale"][i4];
  if (id2 === "U01" || id2 === "U05")
    return i4 <= 2 ? ["0 pt per risposta", "2 pt per risposta", "4 pt per risposta"][i4] : label.startsWith("Prova ") ? "0–100 pt · demo" : "";
  if (id2 === "U02") return label.startsWith("Terna") ? "Proposta / risposta" : label.includes("Rapporto") ? "Segnale / rumore digitale" : "";
  if (id2 === "V01" || id2 === "V02") return label.startsWith("Simbolo") ? "Mostrato / risposta" : label.includes("ultima prova") ? "0–6 corrette" : "";
  if (id2 === "G04" && i4 < 3) return "Sì · da approfondire";
  if (label === "Età" || label === "Età del profilo") return "Dato anagrafico";
  if (label.startsWith("Risposte")) return "Dati incerti";
  return "";
}
var esc24, bmi, sources, refsFor, it5;
var init_references = __esm({
  "../../../sites/otofarma-screening/dist/references.js"() {
    init_methods();
    esc24 = ["ESC 2024 · tab. 5", "https://academic.oup.com/eurheartj/article/45/38/3912/7741010"];
    bmi = ["NICE NG246 · 1.9", "https://www.nice.org.uk/guidance/ng246/chapter/Identifying-and-assessing-overweight-obesity-and-central-adiposity"];
    sources = {
      M01: [
        [
          "FINDRISC · IMAGE, p. 38",
          "https://www.diabetesde.org/system/files/documents/fileadmin/users/Patientenseite/PDFs_und_TEXTE/Infomaterial/Toolkit-_perfect.pdf#page=38",
        ],
      ],
      M03: [bmi],
      M04: [esc24],
      M07: [
        ["KDIGO 2024 · tab. 2", "https://kdigo.org/wp-content/uploads/2024/03/KDIGO-2024-CKD-Guideline.pdf#page=22"],
        ["MedlinePlus · Creatinina", "https://medlineplus.gov/ency/article/003475.htm"],
      ],
      R07: [["ERS/ATS · 2022", "https://doi.org/10.1183/13993003.01499-2021"]],
      C01: [esc24],
      MED: [["OMS · Medication Safety in Polypharmacy", "https://www.who.int/publications/i/item/WHO-UHC-SDS-2019.11"]],
      DOL: [["NCI · Scala 0–10", "https://www.cancer.gov/about-cancer/treatment/side-effects/pain/pain-hp-pdq"]],
      URI: [["ICS · Nocturia", "https://www.ics.org/committees/standardisation/terminologydiscussions/nocturia"]],
      NUT: [["NICE CG32 · 1.3", "https://www.nice.org.uk/guidance/cg32/chapter/Recommendations"]],
    };
    refsFor = (id2) => [...new Map([...(sources[id2] || []), tests[id2].ref, ...(tests[id2].links || [])].map((item) => [item[1], item])).values()];
    it5 = (n4) => String(n4).replace(".", ",");
  },
});
init_extra();
init_atlas();
init_protocols();
init_modules();
init_methods();
init_visit();
init_sections();
init_illustrations();
init_infographic();
init_reading();
init_literature();
init_references();

export { tests, forms, examples, questions, quiz, compute, normalize, exclusion, restriction, profileInputs, fillShared, shared, hasField, areas, bundles, areaIds, reading, reference, diagram, axes, fraction, refsFor, synthesis, questionsForDoctor, highBP, bpAlert, glyph, nextLevel, ageAt, fmt };
