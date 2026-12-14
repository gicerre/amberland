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
