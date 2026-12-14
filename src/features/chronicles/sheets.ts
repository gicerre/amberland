import {
  richTextToPlainText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import type { TomeChapter } from "@/types/chronicles";

import {
  sortItems,
  type BookItem,
  type BookRecord,
  type DraftItem,
  type PageItem,
} from "./book";
import type { Slot } from "./order";

/* ============================================================
 * I fogli del libro — funzioni PURE.
 *
 * La sequenza naturale (pagine e registrazioni per posizione) si può
 * raccogliere in capitoli. Un capitolo è un blocco unico, aperto dal suo
 * foglio di titolo: prima ciò che contiene, poi le sue sezioni. Ciò che
 * non sta in nessun capitolo resta nella sequenza.
 * ============================================================ */

interface InChapter {
  /** Capitolo o sezione che contiene il foglio. */
  chapterId: string | null;
  /** Posizione del capitolo intero nella sequenza del libro. */
  blockPosition: number | null;
  rootId: string | null;
}

export interface PageSheet extends InChapter {
  kind: "page";
  key: string;
  item: PageItem;
}
export interface DraftSheet extends InChapter {
  kind: "draft";
  key: string;
  item: DraftItem;
}
export interface RegisterSheet extends InChapter {
  kind: "register";
  key: string;
  records: BookRecord[];
}
/** Il foglio di titolo di un capitolo o di una sezione. */
export interface OpeningSheet extends InChapter {
  kind: "opening";
  key: string;
  chapter: TomeChapter;
}
export type Sheet = PageSheet | DraftSheet | RegisterSheet | OpeningSheet;

export const openingKey = (chapterId: string) => `capitolo:${chapterId}`;

/** Quanto testo sta su un foglio, in caratteri circa. */
const SHEET_CAPACITY = 1500;

/** Lo spazio che una registrazione occupa, titolo e figure compresi. */
function weight(record: BookRecord): number {
  const length = (text: unknown) =>
    richTextToPlainText(text as RichTextValue).length;
  switch (record.kind) {
    case "declaration":
      return (
        500 + length(record.source.description) + (record.source.imageUrl ? 500 : 0)
      );
    case "note":
      return 400 + length(record.note.content);
    case "acquisition":
      return 350 + record.description.length;
    default:
      return 350;
  }
}

/**
 * Raccoglie le registrazioni brevi sullo stesso foglio: quelle lunghe ne
 * hanno uno proprio, come ogni pagina scritta a mano. `alone` sta sempre da
 * sola: è quella in modifica, e il foglio non deve cambiarle sotto le mani.
 */
function paginate(items: BookItem[], place: InChapter, alone?: string): Sheet[] {
  const sheets: Sheet[] = [];
  let open: RegisterSheet | null = null;
  let used = 0;
  for (const item of items) {
    if (item.kind === "page") {
      sheets.push({ kind: "page", key: item.key, item, ...place });
      open = null;
      continue;
    }
    if (item.kind === "draft") {
      sheets.push({ kind: "draft", key: item.key, item, ...place });
      open = null;
      continue;
    }
    const size = weight(item);
    if (!open || used + size > SHEET_CAPACITY || item.key === alone) {
      open = { kind: "register", key: item.key, records: [], ...place };
      used = 0;
      sheets.push(open);
    }
    open.records.push(item);
    used += item.key === alone ? Infinity : size;
  }
  return sheets;
}

/** Sezioni di un capitolo, in ordine. */
export function sectionsOf(chapters: TomeChapter[], parentId: string | null) {
  const ids = new Set(chapters.map((chapter) => chapter.id));
  return chapters
    .filter((chapter) =>
      parentId === null
        ? // Una sezione rimasta senza capitolo vale come capitolo.
          !chapter.parentId || !ids.has(chapter.parentId)
        : chapter.parentId === parentId
    )
    .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

/** A quale capitolo appartiene ogni elemento. */
export function chapterByKey(chapters: TomeChapter[]): Map<string, string> {
  const found = new Map<string, string>();
  for (const chapter of chapters) {
    for (const key of chapter.members) {
      if (!found.has(key)) found.set(key, chapter.id);
    }
  }
  return found;
}

/** Il libro impaginato, dal primo foglio all'ultimo. */
export function layBook(
  items: BookItem[],
  chapters: TomeChapter[],
  { keepEmpty, alone }: { keepEmpty: boolean; alone?: string }
): Sheet[] {
  const homes = chapterByKey(chapters);
  const inside = new Map<string, BookItem[]>();
  const loose: BookItem[] = [];
  const known = new Set(chapters.map((chapter) => chapter.id));
  for (const item of sortItems(items)) {
    const home =
      item.kind === "draft" ? item.chapterId : (homes.get(item.key) ?? null);
    if (!home || !known.has(home)) {
      loose.push(item);
      continue;
    }
    const list = inside.get(home) ?? [];
    list.push(item);
    inside.set(home, list);
  }

  const layChapter = (chapter: TomeChapter, root: TomeChapter): Sheet[] => {
    const place: InChapter = {
      chapterId: chapter.id,
      blockPosition: root.position,
      rootId: root.id,
    };
    const contents = [
      ...paginate(inside.get(chapter.id) ?? [], place, alone),
      ...(chapter === root
        ? sectionsOf(chapters, chapter.id).flatMap((section) =>
            layChapter(section, root)
          )
        : []),
    ];
    // A chi legge non si annuncia un capitolo di cui non può vedere nulla.
    if (contents.length === 0 && !keepEmpty) return [];
    return [
      { kind: "opening", key: openingKey(chapter.id), chapter, ...place },
      ...contents,
    ];
  };

  const outside: InChapter = { chapterId: null, blockPosition: null, rootId: null };
  const roots = sectionsOf(chapters, null);
  const sheets: Sheet[] = [];
  let run: BookItem[] = [];
  let next = 0;
  const flush = () => {
    sheets.push(...paginate(run, outside, alone));
    run = [];
  };
  for (const item of loose) {
    while (next < roots.length && roots[next].position < item.position) {
      flush();
      sheets.push(...layChapter(roots[next], roots[next]));
      next++;
    }
    run.push(item);
  }
  flush();
  for (; next < roots.length; next++) {
    sheets.push(...layChapter(roots[next], roots[next]));
  }
  return sheets;
}

/** Le chiavi di ciò che sta su un foglio. */
export function sheetKeys(sheet: Sheet): string[] {
  return sheet.kind === "register"
    ? sheet.records.map((record) => record.key)
    : [sheet.key];
}

export const sheetHas = (sheet: Sheet, key: string) =>
  sheetKeys(sheet).includes(key);

/* ------------------- Spazi fra due elementi ----------------------- */

/** Un punto in cui mettere qualcosa, e il capitolo a cui appartiene. */
export interface BookSlot extends Slot {
  chapterId: string | null;
}

/** Una pagina, una registrazione o il titolo di un capitolo, in sequenza. */
export interface Point extends InChapter {
  key: string;
  /** null = titolo di un capitolo: sta prima di ciò che contiene. */
  position: number | null;
}

/** Ciò che sta su un foglio, dal più antico al più recente. */
export function pointsOf(sheet: Sheet): Point[] {
  const { chapterId, blockPosition, rootId } = sheet;
  const place: InChapter = { chapterId, blockPosition, rootId };
  if (sheet.kind === "opening") return [{ key: sheet.key, position: null, ...place }];
  const items = sheet.kind === "register" ? sheet.records : [sheet.item];
  return items.map(({ key, position }) => ({ key, position, ...place }));
}

/**
 * Lo spazio fra due elementi vicini. Dentro un capitolo si resta nel
 * capitolo; fra un capitolo e ciò che lo circonda si sta fuori.
 */
export function slotBetween(
  older: Point | undefined,
  newer: Point | undefined
): BookSlot {
  if (older?.rootId && older.rootId === newer?.rootId) {
    return {
      chapterId: older.chapterId,
      older: older.position,
      newer: older.chapterId === newer.chapterId ? newer.position : null,
    };
  }
  return {
    chapterId: null,
    older: older ? (older.blockPosition ?? older.position) : null,
    newer: newer ? (newer.blockPosition ?? newer.position) : null,
  };
}
