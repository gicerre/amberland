import type { EntityType } from "@/types/entities";

/* ============================================================
 * Modello del grafo della Mappa delle Relazioni.
 *
 * È una PROIEZIONE in sola lettura dei dati del portale: nessuna copia
 * persistita. Ogni arco dichiara da dove viene (`source`), così la mappa
 * distingue sempre ciò che è registrato da ciò che è dedotto o suggerito.
 * Vedi docs/MAPPA_RELAZIONI.md.
 * ============================================================ */

/**
 * Origine di un arco — tutte REGISTRATE nei dati, mai inventate:
 *  - relation:   documento `relations` creato dal Master (etichetta libera)
 *  - hierarchy:  `parentId` geografico (Mondo → Regione → Città → Luogo)
 *  - mention:    citazione @ inserita nel testo di una voce
 *  - possession: oggetto del catalogo nello zaino di un PG (`party_items`)
 *  - unlock:     voce bloccata da rivelare dopo una quest/sessione
 */
export type EdgeSource =
  | "relation"
  | "hierarchy"
  | "mention"
  | "possession"
  | "unlock";

/**
 * Famiglia semantica di un arco. Per le relazioni è DEDOTTA dall'etichetta
 * libera (vedi families.ts) e serve solo a colori, filtri e modalità: la
 * mappa mostra sempre l'etichetta originale.
 */
export type EdgeFamily =
  | "hierarchy"
  | "membership"
  | "place"
  | "alliance"
  | "conflict"
  | "possession"
  | "involvement"
  | "personal"
  | "mention"
  | "unlock"
  | "generic";

export interface GraphNode {
  id: string;
  type: EntityType;
  name: string;
  subtitle?: string;
  /** Stato leggibile (quest, creatura, personaggio, evento), se previsto. */
  status?: { value: string; label: string };
  imageUrl: string;
  /** Voce nascosta ai giocatori (il Master vede anche le segrete). */
  hidden: boolean;
  parentId: string | null;
  /** Testo semplice della descrizione (ricerca, suggerimenti). */
  text: string;
  tags: string[];
  /** ms epoch di registrazione nel portale (modalità cronologica). */
  createdAt: number | null;
  /** Ordine nel mondo di gioco, quando previsto (eventi, pagine, sessioni). */
  inWorldOrder: number | null;
  /** Personaggio: PG o PNG. */
  kind?: "PC" | "NPC";
  partyMember?: boolean;
}

export interface GraphEdge {
  id: string;
  source: EdgeSource;
  family: EdgeFamily;
  /** Origine del verso: l'etichetta si legge «from [label] to». */
  from: string;
  to: string;
  label: string;
  /** Un verso ha senso solo con un'etichetta (o per gerarchia/possesso). */
  directed: boolean;
  /** Etichetta al passato («ex membro», «decaduto»): legame storico. */
  past: boolean;
  /** Id del documento relazione, quando `source === "relation"`. */
  relationId?: string;
  createdAt: number | null;
}

export interface GraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
  nodeById: Map<string, GraphNode>;
  /** Id → indice, per gli algoritmi (array compatti). */
  index: Map<string, number>;
  /** Vicini (indici) per nodo, non orientati e senza duplicati. */
  neighbors: number[][];
  /** Archi incidenti per nodo (indici in `edges`). */
  incident: number[][];
  /** Riferimenti a voci assenti (solo il Master li vede tutti). */
  diagnostics: GraphDiagnostics;
}

export interface GraphDiagnostics {
  /** Voci il cui `parentId` punta a una voce che non c'è. */
  danglingParents: string[];
  /** Relazioni con un estremo assente. */
  danglingRelations: string[];
}
