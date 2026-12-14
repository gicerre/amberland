import type { Entity } from "@/types/entities";

/* ============================================================
 * Posizioni nel Libro — funzioni PURE.
 *
 * Pagine scritte a mano e registrazioni automatiche stanno su un solo
 * asse: un numero, in millisecondi. Una registrazione sta dove è accaduta;
 * una pagina sta nella sua `pageOrder`, che nasce da "adesso" o dal punto
 * a metà fra i due vicini. Nessun'altra pagina viene toccata.
 * ============================================================ */

const HOUR = 3_600_000;

export function hasOrder(page: Entity): page is Entity & { pageOrder: number } {
  return typeof page.pageOrder === "number" && Number.isFinite(page.pageOrder);
}

const createdAt = (page: Entity) => page.createdAt?.toMillis?.() ?? 0;

/** Ordine ereditato dalle versioni senza `pageOrder`. */
function compareInherited(a: Entity, b: Entity): number {
  const key = (page: Entity) =>
    page.chronicle?.sortKey ?? Number.MAX_SAFE_INTEGER;
  return (
    key(a) - key(b) ||
    (a.chronicle?.sequence ?? 0) - (b.chronicle?.sequence ?? 0) ||
    createdAt(a) - createdAt(b) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * La posizione di ogni pagina. Quelle di versioni precedenti tengono il loro
 * ordine e si spartiscono, in quell'ordine, le proprie date di scrittura.
 */
export function pagePositions(pages: Entity[]): Map<string, number> {
  const positions = new Map<string, number>();
  for (const page of pages) {
    if (hasOrder(page)) positions.set(page.id, page.pageOrder);
  }
  const inherited = pages.filter((page) => !hasOrder(page)).sort(compareInherited);
  const dates = inherited.map(createdAt).sort((a, b) => a - b);
  inherited.forEach((page, index) => positions.set(page.id, dates[index]));
  return positions;
}

/** Lo spazio fra due punti del libro; null = prima o dopo tutto. */
export interface Slot {
  older: number | null;
  newer: number | null;
}

/** La posizione di una pagina messa in quello spazio. */
export function positionIn({ older, newer }: Slot, now: number): number {
  if (newer === null) return Math.max(now, (older ?? 0) + 1);
  if (older === null) return newer - HOUR;
  const middle = older + (newer - older) / 2;
  if (older !== newer && (middle <= older || middle >= newer)) {
    throw new Error("Fra queste due pagine non c'è più spazio: scegli un punto vicino.");
  }
  return middle;
}

/** Le posizioni di più elementi messi insieme in quello spazio, in ordine. */
export function positionsIn(slot: Slot, now: number, count: number): number[] {
  const first = positionIn(slot, now);
  const { older, newer } = slot;
  // Dopo l'ultima pagina c'è tutto lo spazio che serve; altrove si divide.
  if (newer === null) return Array.from({ length: count }, (_, index) => first + index);
  const from = older ?? first - HOUR;
  const step = (newer - from) / (count + 1);
  const positions = Array.from(
    { length: count },
    (_, index) => from + step * (index + 1)
  );
  if (new Set([from, ...positions, newer]).size < count + 2 && from !== newer) {
    throw new Error("Fra queste due pagine non c'è più spazio: scegli un punto vicino.");
  }
  return positions;
}
