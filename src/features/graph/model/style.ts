import type { EntityType } from "@/types/entities";

import type { EdgeFamily, EdgeSource } from "./types";

/* ============================================================
 * Identità visiva della mappa — categorie e famiglie di legame.
 *
 * Il colore non è mai l'unico segnale (WCAG 1.4.1): ogni categoria ha
 * anche una FORMA e un'ICONA, ogni famiglia un TRATTO (pieno, tratteggio,
 * puntinato). Tinte moderne e desaturate, tutte ≥ 4.5:1 sul fondo
 * #060709; le coppie vicine di tinta differiscono per luminosità e forma.
 * Il canvas non legge var(--token): qui vivono valori letterali, unico
 * punto di verità della mappa (Constitution v2: colore = segnale).
 * ============================================================ */

export type NodeShape =
  | "orbit"
  | "hexagon"
  | "square"
  | "diamond"
  | "circle"
  | "shield"
  | "triangle"
  | "octagon"
  | "spike"
  | "triangleDown"
  | "book"
  | "capsule";

export interface CategoryStyle {
  color: string;
  shape: NodeShape;
  /** Icona del portale (PNG in /public/icons). */
  icon: string;
  /** Raggio base (px a zoom 1). */
  radius: number;
}

export const CATEGORY_STYLE: Record<EntityType, CategoryStyle> = {
  world: { color: "#9D8CF2", shape: "orbit", icon: "/icons/world.png", radius: 20 },
  region: { color: "#3DC48F", shape: "hexagon", icon: "/icons/region.png", radius: 16 },
  city: { color: "#5B9BF5", shape: "square", icon: "/icons/city.png", radius: 13 },
  location: { color: "#3CC7C4", shape: "diamond", icon: "/icons/location.png", radius: 10 },
  character: { color: "#E8C76E", shape: "circle", icon: "/icons/characters.png", radius: 11 },
  faction: { color: "#E5636A", shape: "shield", icon: "/icons/faction.png", radius: 14 },
  quest: { color: "#F28C4B", shape: "triangle", icon: "/icons/quest.png", radius: 11 },
  item: { color: "#B9C3D0", shape: "octagon", icon: "/icons/objects.png", radius: 9 },
  creature: { color: "#A6D15B", shape: "spike", icon: "/icons/beasts.png", radius: 11 },
  event: { color: "#E487C2", shape: "triangleDown", icon: "/icons/events.png", radius: 11 },
  chronicle: { color: "#D39A57", shape: "book", icon: "/icons/events.png", radius: 11 },
  session: { color: "#A3A9D6", shape: "capsule", icon: "/icons/session.png", radius: 10 },
};

/** Descrizione testuale della forma, per legenda e lettori di schermo. */
export const SHAPE_LABEL: Record<NodeShape, string> = {
  orbit: "cerchio con orbita",
  hexagon: "esagono",
  square: "quadrato",
  diamond: "rombo",
  circle: "cerchio",
  shield: "scudo",
  triangle: "triangolo",
  octagon: "ottagono",
  spike: "stella",
  triangleDown: "triangolo rovesciato",
  book: "libro",
  capsule: "capsula",
};

export type Stroke = "solid" | "dash" | "longDash" | "dot" | "dashDot";

export interface FamilyStyle {
  label: string;
  color: string;
  stroke: Stroke;
  /** Spiegazione per la legenda. */
  hint: string;
}

export const FAMILY_STYLE: Record<EdgeFamily, FamilyStyle> = {
  hierarchy: {
    label: "Geografia",
    color: "#7E8796",
    stroke: "dot",
    hint: "Contenimento: Mondo → Regione → Città → Luogo",
  },
  membership: {
    label: "Appartenenza",
    color: "#D6B25E",
    stroke: "solid",
    hint: "Membro, capo, vice, al servizio di…",
  },
  place: {
    label: "Luogo",
    color: "#4FC1D6",
    stroke: "longDash",
    hint: "Vive a, si trova a, base operativa…",
  },
  alliance: {
    label: "Alleanza",
    color: "#5FCB98",
    stroke: "solid",
    hint: "Alleati, amici, collaborazioni…",
  },
  conflict: {
    label: "Conflitto",
    color: "#EF6B60",
    stroke: "dashDot",
    hint: "Nemici, ostilità, ricatti, rapimenti…",
  },
  possession: {
    label: "Possesso",
    color: "#C3CBD8",
    stroke: "dash",
    hint: "Possiede, custodisce, ha creato; oggetti negli zaini dei PG",
  },
  involvement: {
    label: "Coinvolgimento",
    color: "#F0A45A",
    stroke: "dash",
    hint: "Partecipa, ingaggio, organizza, obiettivo…",
  },
  personal: {
    label: "Personale",
    color: "#E487C2",
    stroke: "solid",
    hint: "Famiglia, amanti, compagni di viaggio…",
  },
  mention: {
    label: "Citazione",
    color: "#A79AE6",
    stroke: "dot",
    hint: "Voce citata con @ nel testo di un'altra",
  },
  unlock: {
    label: "Sblocco",
    color: "#A79AE6",
    stroke: "dash",
    hint: "Segreto da rivelare dopo una quest o sessione",
  },
  generic: {
    label: "Legame",
    color: "#8B93A1",
    stroke: "solid",
    hint: "Collegamento senza etichetta o non classificabile",
  },
};

export const FAMILY_ORDER: EdgeFamily[] = [
  "membership",
  "alliance",
  "conflict",
  "personal",
  "place",
  "involvement",
  "possession",
  "hierarchy",
  "mention",
  "unlock",
  "generic",
];

export const SOURCE_LABEL: Record<EdgeSource, string> = {
  relation: "Relazione registrata",
  hierarchy: "Gerarchia geografica",
  mention: "Citazione nel testo",
  possession: "Inventario del party",
  unlock: "Rivelazione programmata",
};

export function strokeDash(stroke: Stroke, width: number): number[] {
  const w = Math.max(width, 1);
  switch (stroke) {
    case "dash":
      return [5 * w, 4 * w];
    case "longDash":
      return [10 * w, 5 * w];
    case "dot":
      return [1.2 * w, 3.5 * w];
    case "dashDot":
      return [7 * w, 3 * w, 1.2 * w, 3 * w];
    default:
      return [];
  }
}

/** Palette per le comunità (modalità analitica): 12 tinte distinte. */
export const COMMUNITY_COLORS = [
  "#7AA2F7", "#E0AF68", "#9ECE6A", "#F7768E", "#BB9AF7", "#2AC3DE",
  "#FF9E64", "#73DACA", "#C0CAF5", "#DB4B4B", "#B4F9F8", "#CFC9C2",
];

export function communityColor(community: number): string {
  if (community < 0) return "#5A6170";
  return COMMUNITY_COLORS[community % COMMUNITY_COLORS.length];
}

/** Hex → rgba, per trasparenze sul canvas. */
export function rgba(hex: string, alpha: number): string {
  const value = hex.replace("#", "");
  const full =
    value.length === 3
      ? value.split("").map((char) => char + char).join("")
      : value;
  const number = parseInt(full, 16);
  return `rgba(${(number >> 16) & 255},${(number >> 8) & 255},${number & 255},${alpha})`;
}
