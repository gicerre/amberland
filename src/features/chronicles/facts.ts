import {
  isEmptyRichText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import { ENTITY_REGISTRY } from "@/features/entities/registry";

import type { MilestoneRecord, RecordSource } from "./book";

/* ============================================================
 * I tratti di una voce del mondo, come li mostra il libro — funzioni PURE,
 * comuni al foglio e all'esportazione.
 * ============================================================ */

/** Campi che il libro racconta altrove, o che servono solo all'app. */
const SKIPPED_FIELDS = new Set(["status", "partyMember", "conservabile"]);
/** Stati di partenza ovvi: non aggiungono nulla alla dichiarazione. */
const PLAIN_STATUSES = new Set(["", "ALIVE", "AVAILABLE"]);

export interface Fact {
  label: string;
  value: string;
}
/** Un campo disteso: testo semplice, o formattato se salvato dalla scheda. */
export interface LongFact {
  label: string;
  value: RichTextValue;
}

/** I campi della scheda: brevi (tratti) e distesi (paragrafi). */
export function readFacts(source: RecordSource, initialStatus?: string) {
  const { fields } = ENTITY_REGISTRY[source.type];
  const short: Fact[] = [];
  const long: LongFact[] = [];
  for (const field of fields) {
    const raw = source.fields[field.key];
    if (SKIPPED_FIELDS.has(field.key) || !raw) continue;
    if (field.kind === "textarea") {
      const value = raw as RichTextValue;
      if (!isEmptyRichText(value)) long.push({ label: field.label, value });
      continue;
    }
    if (typeof raw === "object") continue;
    const value =
      field.kind === "switch"
        ? "Sì"
        : (field.options?.find((option) => option.value === raw)?.label ??
          String(raw));
    short.push({ label: field.label, value });
  }
  const status = fields
    .find((field) => field.key === "status")
    ?.options?.find((option) => option.value === initialStatus);
  if (initialStatus && status && !PLAIN_STATUSES.has(initialStatus)) {
    short.push({ label: "Stato", value: status.label });
  }
  return { short: [...short, ...source.facts], long };
}

/** Di una missione si ricorda cosa chiedeva, o cosa ha lasciato. */
export function outcomeOf({ source, milestone }: MilestoneRecord): LongFact[] {
  if (source.type !== "quest") return [];
  const wanted =
    milestone.to === "COMPLETED"
      ? "rewards"
      : milestone.to === "ACTIVE" || milestone.to === "NEXT"
        ? "objectives"
        : null;
  const field = ENTITY_REGISTRY.quest.fields.find(({ key }) => key === wanted);
  const value = field && (source.fields[field.key] as RichTextValue);
  return field && !isEmptyRichText(value) ? [{ label: field.label, value }] : [];
}

/** Le righe di un campo semplice, senza il trattino con cui sono scritte. */
export function passageLines(value: string): string[] {
  return value
    .split("\n")
    .map((line) => line.replace(/^\s*[•\-*–]\s*/, "").trim())
    .filter(Boolean);
}
