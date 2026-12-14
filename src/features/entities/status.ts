import type { Entity } from "@/types/entities";

/** I campi di una missione dopo un cambio di stato, con le sue date. */
export function questStatusFields(
  fields: Entity["fields"],
  status: string
): Entity["fields"] {
  const now = new Date().toISOString();
  const next: Entity["fields"] = { ...fields, status };
  // Presa in carico: alla prima attivazione.
  if (status === "ACTIVE" && !fields.startedAt) next.startedAt = now;
  if (status === "COMPLETED" || status === "FAILED") next.completedAt = now;
  // Riapertura: la data di fine non vale più.
  if (status === "AVAILABLE" || status === "ACTIVE") next.completedAt = "";
  return next;
}
