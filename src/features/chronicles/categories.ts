import { ENTITY_REGISTRY } from "@/features/entities/registry";

import type { BookCategory } from "./book";

/** Come l'indice raggruppa le registrazioni, nell'ordine in cui le elenca. */
export const CATEGORY_ORDER: BookCategory[] = [
  "character",
  "event",
  "quest",
  "city",
  "location",
  "region",
  "world",
  "item",
  "creature",
  "faction",
  "session",
  "note",
];

export const CATEGORY_LABELS = {
  ...Object.fromEntries(
    Object.values(ENTITY_REGISTRY).map(({ type, plural }) => [type, plural])
  ),
  // Nel libro non si leggono i nomi delle sezioni dell'app.
  chronicle: "Pagine",
  creature: "Creature",
  quest: "Missioni",
  note: "Note del Diario",
} as Record<BookCategory, string>;
