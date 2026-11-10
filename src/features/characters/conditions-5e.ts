/* ============================================================
 * Condizioni standard di D&D 5e (D-15).
 *
 * Riassunti brevi, da consultare al tavolo con un tocco. Le
 * condizioni personalizzate (benedizioni, veleni particolari…)
 * restano testo libero: si riconoscono le standard dal nome.
 * ============================================================ */

export interface StandardCondition {
  name: string;
  effects: string[];
}

export const STANDARD_CONDITIONS: StandardCondition[] = [
  {
    name: "Accecato",
    effects: [
      "Non vedi: fallisci le prove che richiedono la vista.",
      "I tuoi attacchi hanno svantaggio; quelli contro di te hanno vantaggio.",
    ],
  },
  {
    name: "Affascinato",
    effects: [
      "Non puoi attaccare chi ti ha affascinato né bersagliarlo con effetti dannosi.",
      "Chi ti ha affascinato ha vantaggio alle prove sociali contro di te.",
    ],
  },
  {
    name: "Afferrato",
    effects: [
      "La tua velocità è 0 e non ricevi bonus alla velocità.",
      "Finisce se chi ti afferra è incapacitato o se vieni allontanato dalla sua portata.",
    ],
  },
  {
    name: "Assordato",
    effects: ["Non senti: fallisci le prove che richiedono l'udito."],
  },
  {
    name: "Avvelenato",
    effects: ["Svantaggio ai tiri per colpire e alle prove di caratteristica."],
  },
  {
    name: "Incapacitato",
    effects: ["Non puoi compiere azioni né reazioni."],
  },
  {
    name: "Invisibile",
    effects: [
      "Non puoi essere visto senza magia o sensi speciali; sei pesantemente oscurato.",
      "I tuoi attacchi hanno vantaggio; quelli contro di te hanno svantaggio.",
    ],
  },
  {
    name: "Paralizzato",
    effects: [
      "Sei incapacitato: non puoi muoverti né parlare.",
      "Fallisci i TS di Forza e Destrezza; gli attacchi contro di te hanno vantaggio.",
      "Ogni colpo a 1,5 m da te è un critico.",
    ],
  },
  {
    name: "Pietrificato",
    effects: [
      "Sei trasformato in sostanza inanimata e incapacitato; non ti muovi né parli.",
      "Fallisci i TS di Forza e Destrezza; gli attacchi contro di te hanno vantaggio.",
      "Resistenza a tutti i danni; immune a veleno e malattie.",
    ],
  },
  {
    name: "Privo di sensi",
    effects: [
      "Sei incapacitato, lasci cadere ciò che tieni e cadi prono.",
      "Fallisci i TS di Forza e Destrezza; gli attacchi contro di te hanno vantaggio.",
      "Ogni colpo a 1,5 m da te è un critico.",
    ],
  },
  {
    name: "Prono",
    effects: [
      "Puoi solo strisciare, finché non ti rialzi (metà movimento).",
      "I tuoi attacchi hanno svantaggio.",
      "Gli attacchi contro di te hanno vantaggio entro 1,5 m, svantaggio oltre.",
    ],
  },
  {
    name: "Spaventato",
    effects: [
      "Svantaggio a prove e tiri per colpire finché vedi la fonte della paura.",
      "Non puoi avvicinarti volontariamente alla fonte della paura.",
    ],
  },
  {
    name: "Stordito",
    effects: [
      "Sei incapacitato, non ti muovi e parli a fatica.",
      "Fallisci i TS di Forza e Destrezza; gli attacchi contro di te hanno vantaggio.",
    ],
  },
  {
    name: "Trattenuto",
    effects: [
      "La tua velocità è 0.",
      "I tuoi attacchi hanno svantaggio; quelli contro di te hanno vantaggio.",
      "Svantaggio ai TS di Destrezza.",
    ],
  },
];

/** Effetti cumulativi dell'indebolimento, per livello (1–6). */
export const EXHAUSTION_EFFECTS: string[] = [
  "Svantaggio alle prove di caratteristica.",
  "Velocità dimezzata.",
  "Svantaggio a tiri per colpire e tiri salvezza.",
  "PF massimi dimezzati.",
  "Velocità ridotta a 0.",
  "Morte.",
];

const BY_NAME = new Map(
  STANDARD_CONDITIONS.map((condition) => [condition.name.toLowerCase(), condition])
);

/** La condizione standard con quel nome (senza badare a maiuscole), se esiste. */
export function findStandardCondition(name: string): StandardCondition | undefined {
  return BY_NAME.get(name.trim().toLowerCase());
}
