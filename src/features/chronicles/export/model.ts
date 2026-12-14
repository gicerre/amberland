import type { RichTextValue } from "@/components/shared/rich-text-utils";
import type { TomeChapter } from "@/types/chronicles";
import { PLAYER_VISIBLE } from "@/types/entities";

import {
  chapterRubric,
  itemCategory,
  itemName,
  milestoneSentence,
  recordSourceId,
  type BookCategory,
  type BookRecord,
  type PageItem,
  type RecordLink,
} from "../book";
import { outcomeOf, passageLines, readFacts, type Fact, type LongFact } from "../facts";
import { layBook } from "../sheets";
import { fold, toBlocks, type Block, type Run } from "../text";

/* ============================================================
 * Il libro come documento — funzioni PURE. Un solo modello per PDF, Word,
 * EPUB e stampa: ciò che cambia è solo come lo si disegna.
 * ============================================================ */

export const BOOK_TITLE = "Cronache di Amberland";

/** Il foglio di titolo di un capitolo o di una sezione. */
export interface Opening {
  kind: "opening";
  key: string;
  level: 1 | 2;
  title: string;
  subtitle: string;
}

export interface Article {
  kind: "article";
  key: string;
  manual: boolean;
  category: BookCategory;
  /** La voce del mondo di cui parla, se ne ha una. */
  entityId: string | null;
  /** È la pagina che la presenta: qui portano i legami e l'indice. */
  presents: boolean;
  party: boolean;
  /** Entra nell'indice dei nomi: non è il seguito di un'altra voce. */
  standalone: boolean;
  /** Comincia un foglio nuovo, invece di seguire la registrazione prima. */
  newPage: boolean;
  /** Capitolo e sezioni che la contengono: 0, 1 o 2. */
  depth: number;
  rubric: string;
  title: string;
  subtitle: string;
  image: string;
  facts: Fact[];
  blocks: Block[];
  passages: { label: string; blocks: Block[] }[];
  gallery: string[];
  links: Run[];
  tags: string;
  signature: string;
}

export type Part = Opening | Article;

const paragraph = (text: string): Block => ({
  kind: "paragraph",
  runs: [{ text }],
});

const passage = ({ label, value }: LongFact) => {
  if (typeof value !== "string") return { label, blocks: toBlocks(value) };
  const lines = passageLines(value);
  return {
    label,
    blocks: lines.map(
      (text): Block => ({
        kind: lines.length > 1 ? "bullet" : "paragraph",
        runs: [{ text }],
      })
    ),
  };
};

const linkLine = (links: RecordLink[]): Run[] =>
  links.flatMap(({ id, name, label }, index) => [
    ...(index > 0 ? [{ text: " · " }] : []),
    { text: name, entity: id },
    ...(label ? [{ text: ` (${label.toLowerCase()})` }] : []),
  ]);

type Content = Partial<Omit<Article, "kind" | "key">>;

function contentOf(item: PageItem | BookRecord): Content {
  switch (item.kind) {
    case "page":
      return {
        subtitle: item.page.chronicle?.subtitle ?? "",
        image: item.page.imageUrl,
        blocks: toBlocks(item.page.description as RichTextValue),
        links: linkLine(item.links),
        signature: item.page.chronicle?.authorInWorld ?? "",
      };
    case "declaration": {
      const { short, long } = readFacts(item.source, item.initialStatus);
      if (item.found) {
        short.push({ label: "Custodia", value: item.found.place });
        if (item.found.quantity > 1) {
          short.push({ label: "Quantità", value: String(item.found.quantity) });
        }
      }
      return {
        image: item.source.imageUrl,
        facts: short,
        blocks: toBlocks(item.source.description as RichTextValue),
        passages: long.map(passage),
        gallery: item.source.gallery,
        links: linkLine(item.links),
        tags: item.source.tags.join(" · "),
      };
    }
    case "milestone":
      return {
        blocks: [paragraph(milestoneSentence(item.source.type, item.milestone))],
        passages: outcomeOf(item).map(passage),
      };
    case "history":
      return { blocks: [item.title, item.detail].filter(Boolean).map(paragraph) };
    case "acquisition":
      return {
        image: item.imageUrl,
        facts: [
          { label: "Custodia", value: item.place },
          { label: "Quantità", value: item.quantity > 1 ? String(item.quantity) : "" },
        ].filter((fact) => fact.value),
        blocks: toBlocks(item.description),
      };
    case "note":
      return {
        blocks: toBlocks(item.note.content as RichTextValue),
        links: linkLine(item.links),
        signature: item.signature,
      };
  }
}

const isHidden = (item: PageItem | BookRecord) =>
  item.kind === "page"
    ? !PLAYER_VISIBLE.includes(item.page.visibility)
    : item.hidden;

/**
 * Il libro come lo vedono i giocatori: niente voci nascoste, e nemmeno il
 * loro nome fra i legami o il loro testo fra i ritrovamenti.
 */
export function asPlayersSee(
  items: (PageItem | BookRecord)[]
): (PageItem | BookRecord)[] {
  const visible = items.filter((item) => !isHidden(item));
  const known = new Set(
    visible.flatMap((item) =>
      item.kind === "declaration"
        ? [item.source.id]
        : item.kind === "page"
          ? [item.page.id]
          : []
    )
  );
  return visible.map((item) => {
    if ("links" in item) {
      return { ...item, links: item.links.filter((link) => known.has(link.id)) };
    }
    if (item.kind === "acquisition" && item.sourceId && !known.has(item.sourceId)) {
      return { ...item, description: "", imageUrl: "", sourceId: null };
    }
    return item;
  });
}

export interface Selection {
  items: (PageItem | BookRecord)[];
  chapters: TomeChapter[];
  /** Chiavi scelte; null = tutto il libro. */
  keys: Set<string> | null;
  includeHidden: boolean;
}

/** Ciò che finirà nel documento, in ordine di lettura. */
export function composeBook({
  items,
  chapters,
  keys,
  includeHidden,
}: Selection): Part[] {
  const readable = includeHidden ? items : asPlayersSee(items);
  const chosen = keys ? readable.filter((item) => keys.has(item.key)) : readable;
  const announced = includeHidden
    ? chapters
    : chapters.filter((chapter) => PLAYER_VISIBLE.includes(chapter.visibility));

  return layBook(chosen, announced, { keepEmpty: false }).flatMap((sheet): Part[] => {
    if (sheet.kind === "draft") return [];
    const inSection = sheet.chapterId !== sheet.rootId;
    if (sheet.kind === "opening") {
      return [
        {
          kind: "opening",
          key: sheet.key,
          level: inSection ? 2 : 1,
          title: sheet.chapter.title,
          subtitle: sheet.chapter.subtitle,
        },
      ];
    }
    const contents: (PageItem | BookRecord)[] =
      sheet.kind === "page" ? [sheet.item] : sheet.records;
    return contents.map((item, index) => ({
      kind: "article",
      key: item.key,
      manual: item.kind === "page",
      category: itemCategory(item),
      entityId: item.kind === "page" ? item.page.id : recordSourceId(item),
      presents: item.kind === "page" || item.kind === "declaration",
      party:
        item.kind !== "page" &&
        "source" in item &&
        (item.source.fields.kind === "PC" || item.source.fields.partyMember === true),
      standalone: !["milestone", "history"].includes(item.kind),
      newPage: index === 0,
      depth: sheet.chapterId === null ? 0 : inSection ? 2 : 1,
      rubric: item.kind === "page" ? "" : chapterRubric(item),
      title: itemName(item),
      subtitle: "",
      image: "",
      facts: [],
      blocks: [],
      passages: [],
      gallery: [],
      links: [],
      tags: "",
      signature: "",
      ...contentOf(item),
    }));
  });
}

/** Nell'indice ogni voce compare una volta: i suoi seguiti le stanno accanto. */
export const inContents = (part: Part) =>
  part.kind === "opening" || part.manual || part.standalone;

/**
 * Dove portano i legami e le citazioni: la pagina che presenta la voce o, se
 * non è nel documento, la prima che ne parla.
 */
export function targetsOf(parts: Part[]): Map<string, Article> {
  const targets = new Map<string, Article>();
  for (const part of parts) {
    if (part.kind === "opening" || !part.entityId) continue;
    const known = targets.get(part.entityId);
    if (!known || (part.presents && !known.presents)) {
      targets.set(part.entityId, part);
    }
  }
  return targets;
}

export const NAMES_TITLE = "Indice dei nomi";

const NAME_GROUPS: { label: string; holds: (part: Article) => boolean }[] = [
  { label: "Il Party", holds: ({ party }) => party },
  ...(
    [
      ["Personaggi", ["character"]],
      ["Bestiario", ["creature"]],
      ["Luoghi", ["world", "region", "city", "location"]],
      ["Eventi", ["event"]],
      ["Missioni", ["quest"]],
      ["Oggetti", ["item"]],
      ["Fazioni", ["faction"]],
      ["Sessioni", ["session"]],
      ["Note del Diario", ["note"]],
    ] as [string, BookCategory[]][]
  ).map(([label, categories]) => ({
    label,
    holds: ({ category }: Article) => categories.includes(category),
  })),
];

/** L'indice in fondo al libro: ogni voce una volta sola, in ordine alfabetico. */
export function namesOf(parts: Part[]): { label: string; entries: Article[] }[] {
  const targets = targetsOf(parts);
  const groups = NAME_GROUPS.map(({ label }) => ({ label, entries: [] as Article[] }));
  const groupOf = (part: Article) =>
    groups[NAME_GROUPS.findIndex(({ holds }) => holds(part))]?.entries;

  for (const part of targets.values()) {
    if (!part.manual) groupOf(part)?.push(part);
  }
  // Senza una scheda l'unico segno di riconoscimento è il nome. Due note
  // con lo stesso titolo restano invece due note.
  for (const part of parts) {
    if (part.kind === "opening" || part.entityId) continue;
    const entries = groupOf(part);
    const listed =
      part.category !== "note" &&
      entries?.some((other) => fold(other.title) === fold(part.title));
    if (!listed) entries?.push(part);
  }
  for (const { entries } of groups) {
    entries.sort((a, b) => a.title.localeCompare(b.title, "it"));
  }
  return groups.filter(({ entries }) => entries.length > 0);
}

/** Riscrive ogni testo del documento. */
export function mapText(parts: Part[], write: (text: string) => string): Part[] {
  const runs = (list: Run[]) =>
    list.map((run) => ({ ...run, text: write(run.text) }));
  const blocks = (list: Block[]) =>
    list.map((block) => ({ ...block, runs: runs(block.runs) }));
  return parts.map((part) =>
    part.kind === "opening"
      ? { ...part, title: write(part.title), subtitle: write(part.subtitle) }
      : {
          ...part,
          rubric: write(part.rubric),
          title: write(part.title).trim(),
          subtitle: write(part.subtitle),
          facts: part.facts.map(({ label, value }) => ({ label, value: write(value) })),
          blocks: blocks(part.blocks),
          passages: part.passages.map((passage) => ({
            ...passage,
            blocks: blocks(passage.blocks),
          })),
          links: runs(part.links),
          tags: write(part.tags),
          signature: write(part.signature),
        }
  );
}

/** Tutte le immagini del documento, una volta sola. */
export function imagesOf(parts: Part[]): string[] {
  const urls = parts.flatMap((part) =>
    part.kind === "opening"
      ? []
      : [
          part.image,
          ...part.gallery,
          ...[...part.blocks, ...part.passages.flatMap(({ blocks }) => blocks)].map(
            (block) => block.src ?? ""
          ),
        ]
  );
  return [...new Set(urls.filter(Boolean))];
}
