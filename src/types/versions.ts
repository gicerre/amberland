import type { Timestamp } from "firebase/firestore";

import type { EntityType } from "./entities";

/** Da dove è partita la modifica. */
export const VERSION_ORIGINS = ["book", "sheet", "restore"] as const;
export type VersionOrigin = (typeof VERSION_ORIGINS)[number];

/**
 * Documento `versions/{id}` — una modifica al contenuto di una voce, di una
 * pagina o di una nota. Si aggiunge soltanto: nessuno può cambiarla.
 */
export interface Version {
  id: string;
  targetId: string;
  type: EntityType | "note";
  /** Percorso del campo → valore; null = il campo non c'era. */
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  origin: VersionOrigin;
  /** Chi, oltre al Master, può leggerla: il proprietario del contenuto. */
  ownerId: string;
  byId: string;
  byName: string;
  createdAt: Timestamp | null;
}

/** Documento `trash/{id}` — l'id è quello della voce o della nota eliminata. */
export interface TrashEntry {
  id: string;
  kind: "entity" | "note";
  type: EntityType | "note";
  name: string;
  /** Il documento com'era. */
  data: Record<string, unknown>;
  /** Documenti al seguito: percorso completo → dati. */
  attached: Record<string, Record<string, unknown>>;
  ownerId: string;
  byId: string;
  byName: string;
  deletedAt: Timestamp | null;
}
