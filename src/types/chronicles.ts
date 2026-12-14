/* ============================================================
 * Libro delle Cronache — una pagina è un'entità `type: "chronicle"`:
 * titolo = name, testo = description, illustrazione = imageUrl,
 * posizione nel libro = pageOrder. Vedi docs/CRONACHE.md.
 * ============================================================ */

/** Dati della pagina sul documento entità (campo `chronicle`). */
export interface ChronicleData {
  subtitle: string;
  /** Chi firma la pagina nel mondo di gioco (testo libero). */
  authorInWorld: string;
  /** Testo semplice denormalizzato per la ricerca. */
  contentText: string;
  /**
   * Ordine delle versioni precedenti del Libro: letto solo finché le
   * pagine non hanno una `pageOrder`, mai più scritto.
   */
  sortKey?: number;
  sequence?: number;
}

/**
 * Documento `settings/tome` — il posto che il Master ha dato alle
 * registrazioni, per chiave. Chi non c'è sta dove è accaduto. Le pagine
 * scritte a mano hanno invece la loro `pageOrder`.
 */
export interface TomePlaces {
  positions: Record<string, number>;
}

/**
 * Documento `tome_chapters/{id}` — un capitolo del libro, o una sua sezione
 * (`parentId`). Non contiene testi: elenca ciò che raccoglie, per chiave.
 * Vedi docs/CRONACHE.md.
 */
export interface TomeChapter {
  id: string;
  title: string;
  subtitle: string;
  /** Posto nel libro, o fra le sezioni: stesso asse di `pageOrder`. */
  position: number;
  parentId: string | null;
  /** Pagine e registrazioni raccolte; l'ordine è quello naturale del libro. */
  members: string[];
  visibility: "PUBLIC" | "MASTER_ONLY";
}
