import type { EdgeFamily } from "./types";

/* ============================================================
 * Famiglie di relazione — dedotte dall'etichetta libera.
 *
 * Le relazioni del portale hanno un'etichetta scritta a mano («Vive a»,
 * «Capo Mano Arancione», «ex amanti e amici»…) e metà non ne ha. Qui la
 * si riconduce a una famiglia solo per colore, filtri e modalità: è una
 * lettura, non un dato. L'etichetta originale resta sempre visibile e
 * ciò che non si riconosce resta «generico», senza forzature.
 * ============================================================ */

/** Ordine di verifica: dal più specifico al più generico. */
const RULES: { family: EdgeFamily; stems: string[] }[] = [
  {
    family: "conflict",
    stems: [
      "nemic", "ostil", "rival", "rapit", "ricatt", "manipol", "ruba",
      "tradi", "contro", "guerra", "uccis", "assassin", "minacc",
      "cattiva reputazione", "sfrutt", "sorvegliar", "sospett", "caccia",
      "persegu", "odio", "vendett",
    ],
  },
  {
    family: "personal",
    stems: [
      "amant", "sentimental", "compagn", "rapporto", "relazione", "famiglia",
      "padre", "madre", "figli", "fratell", "sorell", "spos", "marito",
      "moglie", "parent", "conoscenz", "mentore", "allievo",
    ],
  },
  {
    family: "alliance",
    stems: [
      "allea", "amic", "aiut", "collabor", "soci", "informat", "protegg",
      "sostien", "patto", "fedel", "supporto",
    ],
  },
  {
    family: "membership",
    stems: [
      "membro", "capo", "vice", "leader", "fondat", "comandant", "capitan",
      "govern", "amministr", "gestor", "gestion", "al servizio", "seguac",
      "sostitut", "rimpiazz", "decadut", "adept", "sacerdot", "chiesa",
      "ordine", "agente", "dipendent", "recluta", "lavoro", "mercenari",
      "inviato", "comanda", "guida", "regina",
    ],
  },
  {
    family: "possession",
    stems: [
      "possied", "custod", "crea", "artefic", "depositar", "riceve",
      "consegn", "sorgente", "forgi", "eredit", "utilizz", "porta con",
      "detien", "rubato",
    ],
  },
  {
    family: "place",
    stems: [
      "vive", "si trova", "abita", "base", "stabilit", "trovat", "passato da",
      "andato", "destinazione", "perlustr", "sulla via", "esplorar",
      "visitar", "residen", "nato a", "originari", "situat", "fogne",
      "porto", "infestat",
    ],
  },
  {
    family: "involvement",
    stems: [
      "partecip", "ingaggi", "coinvolt", "obiettivo", "appars", "torneo",
      "organizzat", "responsabil", "festeggiament", "marcia", "rituale",
      "funzione", "incaric", "missione", "testimon", "present",
    ],
  },
];

/** Etichette che dichiarano solo un legame, senza dire quale. */
const GENERIC = ["collegato a", "legato a", "connesso a", "collegamento"];

const PAST = /(^|\s)(ex|decadut[oa])(\s|$)/;

export function normalizeLabel(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface LabelReading {
  family: EdgeFamily;
  past: boolean;
}

export function readLabel(label: string): LabelReading {
  const text = normalizeLabel(label);
  const past = PAST.test(text);
  if (!text || GENERIC.includes(text)) return { family: "generic", past };
  for (const rule of RULES) {
    if (rule.stems.some((stem) => text.includes(stem))) {
      return { family: rule.family, past };
    }
  }
  return { family: "generic", past };
}
