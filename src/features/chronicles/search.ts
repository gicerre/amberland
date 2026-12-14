import type { RichTextValue } from "@/components/shared/rich-text-utils";
import { ENTITY_REGISTRY } from "@/features/entities/registry";

import {
  chapterRubric,
  itemCategory,
  itemName,
  milestoneSentence,
  type BookCategory,
  type BookRecord,
  type PageItem,
  type RecordSource,
} from "./book";
import { fold, toText } from "./text";

/* ============================================================
 * Ricerca nel libro — funzioni PURE.
 *
 * Il libro è già in memoria: si prepara una volta il testo di ogni pagina e
 * registrazione (minuscolo, senza accenti) e ogni ricerca lo scorre intero.
 * ============================================================ */

export interface Passage {
  /** Che cosa è: "Testo", "Obiettivi", "Legami"… */
  label: string;
  text: string;
  folded: string;
}

export interface SearchEntry {
  key: string;
  name: string;
  foldedName: string;
  /** Titoletto: "Personaggio incontrato", "Pagina". */
  rubric: string;
  category: BookCategory;
  manual: boolean;
  /** Non è il seguito di un'altra registrazione: entra nell'indice. */
  standalone: boolean;
  hidden: boolean;
  /** Ultima modifica dopo la nascita, in millisecondi; 0 = mai. */
  changedAt: number;
  passages: Passage[];
}

export interface SearchFilters {
  origin: "all" | "manual" | "automatic";
  categories: BookCategory[];
  /** Modificati negli ultimi giorni; 0 = sempre. */
  days: number;
  /** Cerca anche nelle note personali a margine. */
  personal: boolean;
}

export const NO_FILTERS: SearchFilters = {
  origin: "all",
  categories: [],
  days: 0,
  personal: false,
};

/** Da [inizio, fine) sul testo del brano. */
export type Range = [number, number];

export interface Hit {
  label: string;
  /** L'estratto, e i termini da evidenziare al suo interno. */
  text: string;
  ranges: Range[];
  /** Il brano intorno al termine: serve a ritrovarlo sul foglio. */
  context: string;
  /** Dove comincia il termine nel contesto, e quanto è lungo. */
  contextRange: Range;
}

export interface SearchResult {
  entry: SearchEntry;
  nameRanges: Range[];
  hits: Hit[];
  score: number;
}

/** Sotto il minuto è ancora la stesura della voce. */
const changed = (createdAt: number, updatedAt: number) =>
  updatedAt - createdAt > 60_000 ? updatedAt : 0;

const millis = (value: { toMillis?: () => number } | null | undefined) =>
  value?.toMillis?.() ?? 0;

function sourcePassages(source: RecordSource): [string, string][] {
  const passages: [string, string][] = [
    ["Testo", toText(source.description as RichTextValue)],
  ];
  for (const field of ENTITY_REGISTRY[source.type].fields) {
    const raw = source.fields[field.key];
    if (!raw || field.kind === "switch") continue;
    const label = field.options?.find((option) => option.value === raw)?.label;
    passages.push([field.label, label ?? toText(raw as RichTextValue)]);
  }
  for (const fact of source.facts) passages.push([fact.label, fact.value]);
  passages.push(["Segni", source.tags.join(", ")]);
  return passages;
}

function passagesOf(item: PageItem | BookRecord): [string, string][] {
  const links = (list: { name: string; label: string }[]): [string, string] => [
    "Legami",
    list.map((link) => [link.name, link.label].filter(Boolean).join(" ")).join(", "),
  ];
  switch (item.kind) {
    case "page":
      return [
        ["Sottotitolo", item.page.chronicle?.subtitle ?? ""],
        ["Testo", toText(item.page.description as RichTextValue)],
        ["Firma", item.page.chronicle?.authorInWorld ?? ""],
        links(item.links),
      ];
    case "declaration":
      return [...sourcePassages(item.source), links(item.links)];
    case "milestone":
      return [["Testo", milestoneSentence(item.source.type, item.milestone)]];
    case "history":
      return [["Testo", [item.title, item.detail].filter(Boolean).join("\n")]];
    case "acquisition":
      return [
        ["Testo", item.description],
        ["Custodia", item.place],
      ];
    case "note":
      return [
        ["Testo", toText(item.note.content as RichTextValue)],
        ["Firma", item.note.authorName],
        links(item.links),
      ];
  }
}

function changedAtOf(item: PageItem | BookRecord): number {
  switch (item.kind) {
    case "page":
      return changed(millis(item.page.createdAt), millis(item.page.updatedAt));
    case "note":
      return changed(millis(item.note.createdAt), millis(item.note.updatedAt));
    case "declaration":
      return changed(item.source.createdAt, item.source.updatedAt);
    default:
      // Un avvenimento è esso stesso un aggiornamento.
      return item.position;
  }
}

export function buildSearchIndex(
  items: (PageItem | BookRecord)[]
): SearchEntry[] {
  return items.map((item) => {
    const name = itemName(item);
    return {
      key: item.key,
      name,
      foldedName: fold(name),
      rubric: item.kind === "page" ? "Pagina" : chapterRubric(item),
      category: itemCategory(item),
      manual: item.kind === "page",
      standalone:
        item.kind === "declaration" ||
        item.kind === "note" ||
        (item.kind === "acquisition" && !item.sourceId),
      hidden:
        item.kind === "page"
          ? !["PUBLIC", "PARTY_ONLY"].includes(item.page.visibility)
          : item.hidden,
      changedAt: changedAtOf(item),
      passages: passagesOf(item)
        .filter(([, text]) => text.trim())
        .map(([label, text]) => ({ label, text, folded: fold(text) })),
    };
  });
}

/** Le parole cercate; fra virgolette si cerca la frase esatta. */
export function parseTerms(query: string): string[] {
  const terms = [...query.matchAll(/["“”«»]([^"“”«»]+)["“”«»]|(\S+)/g)].map(
    (match) => fold(match[1] ?? match[2]).replace(/["“”«»]/g, "").trim()
  );
  return [...new Set(terms.filter(Boolean))];
}

function findAll(folded: string, terms: string[]): Range[] {
  const ranges: Range[] = [];
  for (const term of terms) {
    let at = folded.indexOf(term);
    while (at !== -1 && ranges.length < 500) {
      ranges.push([at, at + term.length]);
      at = folded.indexOf(term, at + term.length);
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  // Termini che si sovrappongono diventano un'unica evidenziazione.
  const merged: Range[] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([...range]);
  }
  return merged;
}

const EXCERPT_BEFORE = 60;
const EXCERPT_LENGTH = 190;

function toHit(passage: Passage, ranges: Range[], first: Range): Hit {
  const { text } = passage;
  // Solo il paragrafo che contiene il termine.
  const lineStart = text.lastIndexOf("\n", first[0] - 1) + 1;
  const lineEnd = text.indexOf("\n", first[1]);
  const line: Range = [lineStart, lineEnd === -1 ? text.length : lineEnd];

  let from = Math.max(line[0], first[0] - EXCERPT_BEFORE);
  if (from > line[0]) from = text.indexOf(" ", from) + 1 || from;
  if (from > first[0]) from = first[0];
  const to = Math.min(line[1], Math.max(from + EXCERPT_LENGTH, first[1]));
  const lead = from > line[0] ? "…" : "";
  const shift = lead.length - from;

  const contextFrom = Math.max(line[0], first[0] - 40);
  const contextTo = Math.min(line[1], first[1] + 40);
  return {
    label: passage.label,
    text: lead + text.slice(from, to) + (to < line[1] ? "…" : ""),
    ranges: ranges
      .filter(([start, end]) => start >= from && end <= to)
      .map(([start, end]) => [start + shift, end + shift]),
    context: text.slice(contextFrom, contextTo),
    contextRange: [first[0] - contextFrom, first[1] - contextFrom],
  };
}

/** Quanti brani mostrare per ogni risultato. */
const HITS_PER_ENTRY = 3;

export function searchBook(
  index: SearchEntry[],
  query: string,
  filters: SearchFilters,
  now: number,
  /** Note personali, per chiave; si cercano solo se richiesto. */
  personal: Map<string, string[]> = new Map()
): SearchResult[] {
  const terms = parseTerms(query);
  const since = filters.days > 0 ? now - filters.days * 86_400_000 : 0;
  const results: SearchResult[] = [];

  for (const entry of index) {
    if (filters.origin !== "all" && entry.manual !== (filters.origin === "manual")) {
      continue;
    }
    if (filters.categories.length > 0 && !filters.categories.includes(entry.category)) {
      continue;
    }
    if (since && entry.changedAt < since) continue;

    const own = filters.personal ? (personal.get(entry.key) ?? []) : [];
    const passages = [
      ...entry.passages,
      ...own.map((text) => ({ label: "La tua nota", text, folded: fold(text) })),
    ];
    if (terms.length === 0) {
      results.push({ entry, nameRanges: [], hits: [], score: entry.changedAt });
      continue;
    }
    // Ogni parola deve comparire da qualche parte nella voce.
    const rubric = fold(entry.rubric);
    const everywhere = terms.every(
      (term) =>
        entry.foldedName.includes(term) ||
        rubric.includes(term) ||
        passages.some((passage) => passage.folded.includes(term))
    );
    if (!everywhere) continue;

    const nameRanges = findAll(entry.foldedName, terms);
    const hits: Hit[] = [];
    let found = 0;
    for (const passage of passages) {
      const ranges = findAll(passage.folded, terms);
      found += ranges.length;
      let shownUntil = -1;
      for (const range of ranges) {
        if (hits.length >= HITS_PER_ENTRY) break;
        if (range[0] < shownUntil) continue;
        const hit = toHit(passage, ranges, range);
        hits.push(hit);
        shownUntil = range[0] + EXCERPT_LENGTH;
      }
    }
    const whole = terms.join(" ");
    const score =
      (entry.foldedName === whole ? 1000 : 0) +
      (entry.foldedName.startsWith(whole) ? 300 : 0) +
      (terms.every((term) => entry.foldedName.includes(term)) ? 200 : 0) +
      nameRanges.length * 20 +
      Math.min(found, 30);
    results.push({ entry, nameRanges, hits, score });
  }
  return results.sort(
    (a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name, "it")
  );
}
