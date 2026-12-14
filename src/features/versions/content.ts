import { ENTITY_REGISTRY } from "@/features/entities/registry";
import type { EntityType } from "@/types/entities";

import { readPath, sameValue } from "./merge";

/* ============================================================
 * Che cosa entra nella cronologia delle modifiche — funzioni PURE.
 * Solo il contenuto: gli stati, i livelli e il party hanno già la loro
 * storia (entities/milestones), i valori di gioco cambiano di continuo.
 * ============================================================ */

/** Tipo del contenuto versionato: una voce del mondo o una nota. */
export type VersionedType = EntityType | "note";

const ENTITY_PATHS = [
  "name",
  "description",
  "imageUrl",
  "gallery",
  "tags",
  "parentId",
  "chronicle.subtitle",
  "chronicle.authorInWorld",
  "sheet.personalityTraits",
  "sheet.ideals",
  "sheet.bonds",
  "sheet.flaws",
  "sheet.backstory",
];
const NOTE_PATHS = ["title", "content"];

/** Campi che non sono testo della scheda, o che hanno già la loro storia. */
const NOT_CONTENT = new Set([
  "milestones",
  "status",
  "startedAt",
  "completedAt",
  "isDead",
  "partyMember",
  "kind",
  "npcComplete",
  "level",
  "ownerName",
  "approvalStatus",
]);

const LABELS: Record<string, string> = {
  name: "Nome",
  title: "Titolo",
  description: "Testo",
  content: "Testo",
  imageUrl: "Immagine",
  gallery: "Galleria",
  tags: "Segni",
  parentId: "Appartenenza",
  "chronicle.subtitle": "Sottotitolo",
  "chronicle.authorInWorld": "Firma",
  "sheet.personalityTraits": "Tratti",
  "sheet.ideals": "Ideali",
  "sheet.bonds": "Legami del personaggio",
  "sheet.flaws": "Difetti",
  "sheet.backstory": "Antefatto",
  "fields.status": "Stato",
  "fields.partyMember": "Membro del party",
  visibility: "Visibilità",
  history: "Storico",
  sheet: "Scheda di gioco",
};

export function pathLabel(path: string, type: VersionedType): string {
  if (LABELS[path]) return LABELS[path];
  const key = path.replace(/^fields\./, "");
  const field =
    type === "note"
      ? undefined
      : ENTITY_REGISTRY[type]?.fields.find((candidate) => candidate.key === key);
  return field?.label ?? "Altro dettaglio";
}

export interface ContentDiff {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/** Le parti di contenuto diverse fra due stati, o null se nessuna. */
export function contentDiff(
  type: VersionedType,
  before: object,
  after: object
): ContentDiff | null {
  const fieldPaths = [before, after].flatMap((source) =>
    Object.keys((source as { fields?: object }).fields ?? {})
      .filter((key) => !NOT_CONTENT.has(key))
      .map((key) => `fields.${key}`)
  );
  const paths =
    type === "note" ? NOTE_PATHS : new Set([...ENTITY_PATHS, ...fieldPaths]);
  const diff: ContentDiff = { before: {}, after: {} };
  for (const path of paths) {
    const was = readPath(before, path) ?? null;
    const is = readPath(after, path) ?? null;
    // Campo mai scritto e campo vuoto sono la stessa cosa.
    if (sameValue(was, is) || (isBlank(was) && isBlank(is))) continue;
    diff.before[path] = was;
    diff.after[path] = is;
  }
  return Object.keys(diff.before).length > 0 ? diff : null;
}

function isBlank(value: unknown): boolean {
  return (
    value === null || value === "" || (Array.isArray(value) && value.length === 0)
  );
}

/** Il valore da riscrivere quando prima il campo non esisteva. */
export function restoredValue(path: string, value: unknown): unknown {
  if (value !== null) return value;
  if (path === "gallery" || path === "tags") return [];
  return path === "parentId" || path.includes(".") ? null : "";
}
