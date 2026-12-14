import {
  richTextToPlainText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import {
  isAutomaticHistory,
  listMilestones,
  readMilestones,
  type Milestone,
  type Milestones,
} from "@/features/entities/milestones";
import type {
  Entity,
  EntityPublicCard,
  EntityType,
  Relation,
  RichText,
} from "@/types/entities";
import type { Note, NoteLink } from "@/types/notes";

import { pagePositions } from "./order";

/* ============================================================
 * Composizione del Libro — funzioni PURE.
 *
 * Il libro è una VISTA: le pagine scritte a mano sono documenti, tutto il
 * resto è letto al momento dalla sua fonte. Non esiste una copia da tenere
 * allineata: cambiata la voce, cambia il testo nel punto in cui è scritto.
 * Vedi docs/CRONACHE.md.
 * ============================================================ */

/** La voce del mondo da cui nasce una registrazione. */
export interface RecordSource {
  id: string;
  type: EntityType;
  name: string;
  imageUrl: string;
  description: RichText;
  fields: Entity["fields"];
  gallery: string[];
  tags: string[];
  /** Ciò che la card pubblica di un PG aggiunge ai campi del suo tipo. */
  facts: { label: string; value: string }[];
  /** Non leggibile dai giocatori (solo il Master può vederla qui). */
  hidden: boolean;
}

export interface RecordLink {
  id: string;
  name: string;
  label: string;
}

interface RecordBase {
  /** Stabile: la dichiarazione usa l'id della voce. */
  key: string;
  position: number;
  hidden: boolean;
}

/** La voce entra nel mondo: testo completo, sempre quello attuale. */
export interface DeclarationRecord extends RecordBase {
  kind: "declaration";
  source: RecordSource;
  links: RecordLink[];
  /** Stato con cui la voce è nata, se conosciuto. */
  initialStatus: string;
  /** Oggetto trovato nel momento in cui è stato dichiarato. */
  found: { place: string; quantity: number } | null;
}

/** Qualcosa è accaduto a una voce già dichiarata. */
export interface MilestoneRecord extends RecordBase {
  kind: "milestone";
  source: RecordSource;
  milestone: Milestone;
}

/** Voce dello storico di un personaggio, con le parole di chi l'ha scritta. */
export interface HistoryRecord extends RecordBase {
  kind: "history";
  source: RecordSource;
  title: string;
  detail: string;
}

/** Un oggetto è entrato in possesso del party. */
export interface AcquisitionRecord extends RecordBase {
  kind: "acquisition";
  name: string;
  quantity: number;
  place: string;
  imageUrl: string;
  /** La scheda nel catalogo, se esiste ed è leggibile. */
  sourceId: string | null;
  /** Testo completo, o l'inizio se il resto è già nel capitolo dell'oggetto. */
  description: string;
}

/** Una nota del Diario di Campagna, per intero. */
export interface NoteRecord extends RecordBase {
  kind: "note";
  note: Note;
  links: RecordLink[];
}

export type BookRecord =
  | DeclarationRecord
  | MilestoneRecord
  | HistoryRecord
  | AcquisitionRecord
  | NoteRecord;

export interface PageItem {
  kind: "page";
  key: string;
  position: number;
  page: Entity;
}

/** Il foglio in scrittura, nel punto in cui nascerà la pagina. */
export interface DraftItem {
  kind: "draft";
  key: "draft";
  position: number;
}

export type BookItem = PageItem | DraftItem | BookRecord;

/** Ritrovamento, da `item_log` o dal vecchio registro della Borsa. */
export interface Acquisition {
  id: string;
  at: number;
  itemName: string;
  quantity: number;
  place: string;
  itemId: string | null;
  catalogId: string | null;
}

export interface BookSources {
  /** Le entità che il lettore può leggere. */
  entities: Entity[];
  /** I PG si leggono dalla card pubblica: la scheda è privata. */
  cards: { id: string; card: EntityPublicCard }[];
  relations: Relation[];
  acquisitions: Acquisition[];
  /** Oggetti posseduti: nome e note attuali degli oggetti liberi. */
  partyItems: { id: string; name: string; notes: string; imageUrl: string }[];
  /** Le note che il lettore vede nel Diario, con i loro collegamenti. */
  notes: Note[];
  noteLinks: NoteLink[];
}

/** Trovare un oggetto poco dopo averlo dichiarato è lo stesso avvenimento. */
const SAME_FIND_MS = 24 * 3_600_000;

const millis = (value: { toMillis?: () => number } | null | undefined) =>
  value?.toMillis?.() ?? 0;

const RANK: Record<BookItem["kind"], number> = {
  declaration: 0,
  milestone: 1,
  history: 1,
  acquisition: 2,
  note: 2,
  page: 3,
  draft: 4,
};

/** Le prime parole di un testo, senza spezzarne una. */
export function excerpt(text: string, max = 240): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.lastIndexOf(" ", max);
  return `${clean.slice(0, cut > 0 ? cut : max).replace(/[,;:.]$/, "")}…`;
}

function fromEntity(entity: Entity): RecordSource {
  return {
    id: entity.id,
    type: entity.type,
    name: entity.name,
    imageUrl: entity.imageUrl,
    description: entity.description,
    fields: entity.fields,
    gallery: entity.gallery ?? [],
    tags: entity.tags ?? [],
    facts: [],
    hidden: !["PUBLIC", "PARTY_ONLY"].includes(entity.visibility),
  };
}

function fromCard(id: string, card: EntityPublicCard): RecordSource {
  return {
    id,
    type: "character",
    name: card.name,
    imageUrl: card.imageUrl,
    description: "",
    fields: {
      kind: "PC",
      race: card.race,
      class: card.classesSummary,
      status: card.status,
    },
    gallery: card.companion?.imageUrl ? [card.companion.imageUrl] : [],
    tags: [],
    facts: [
      { label: "Livello", value: card.level ? String(card.level) : "" },
      { label: "Sottoclasse", value: card.subclasses },
      { label: "Porta con sé", value: (card.publicEquipment ?? []).join(", ") },
      { label: "Compagno", value: card.companion?.name ?? "" },
      { label: "Interpretato da", value: card.ownerName },
    ].filter((fact) => fact.value),
    hidden: false,
  };
}

/** Tutto ciò che il libro contiene, dal più antico al più recente. */
export function buildBook(sources: BookSources): BookItem[] {
  const { entities, cards, relations, acquisitions, partyItems, notes, noteLinks } =
    sources;
  const items: BookItem[] = [];
  const cardById = new Map(cards.map((entry) => [entry.id, entry.card]));
  const entityById = new Map(entities.map((entity) => [entity.id, entity]));

  // Solo nomi che il lettore può conoscere: le relazioni ne citano anche altri.
  const nameOf = (id: string) => entityById.get(id)?.name ?? cardById.get(id)?.name;
  const linksOf = new Map<string, RecordLink[]>();
  const addLink = (from: string, to: string, label: string) => {
    const name = nameOf(to);
    if (!name) return;
    const list = linksOf.get(from) ?? [];
    if (!list.some((link) => link.id === to)) list.push({ id: to, name, label });
    linksOf.set(from, list);
  };
  for (const entity of entities) {
    if (entity.parentId) addLink(entity.id, entity.parentId, "");
  }
  for (const relation of relations) {
    addLink(relation.aId, relation.bId, relation.label);
    addLink(relation.bId, relation.aId, relation.label);
  }

  const declared = new Map<string, DeclarationRecord>();

  const addSource = (
    source: RecordSource,
    createdAt: number,
    milestones: Milestones
  ) => {
    const events = listMilestones(milestones);
    // Una voce nata nascosta entra nella storia quando viene scoperta.
    const reveal = events.find((event) => event.kind === "reveal");
    const position = reveal?.at ?? createdAt;
    const firstStatus = events.find((event) => event.kind === "status");
    const declaration: DeclarationRecord = {
      kind: "declaration",
      key: source.id,
      position,
      hidden: source.hidden,
      source,
      links: linksOf.get(source.id) ?? [],
      initialStatus: firstStatus
        ? (firstStatus.from ?? "")
        : String(source.fields.status ?? ""),
      found: null,
    };
    declared.set(source.id, declaration);
    items.push(declaration);
    for (const { id, ...milestone } of events) {
      if (milestone.kind === "reveal") continue;
      items.push({
        kind: "milestone",
        key: `${source.id}:${id}`,
        position: Math.max(milestone.at, position),
        hidden: source.hidden,
        source,
        milestone,
      });
    }
  };

  const pages = entities.filter((entity) => entity.type === "chronicle");
  const positions = pagePositions(pages);
  for (const page of pages) {
    items.push({
      kind: "page",
      key: page.id,
      position: positions.get(page.id)!,
      page,
    });
  }

  for (const { id, card } of cards) {
    addSource(
      fromCard(id, card),
      millis(card.createdAt) || millis(entityById.get(id)?.createdAt),
      (card.milestones ?? {}) as Milestones
    );
  }

  for (const entity of entities) {
    if (entity.type === "chronicle") continue;
    const card = cardById.get(entity.id);
    // Di un PG lo storico è privato: nel libro lo vede solo il Master.
    const source = card
      ? { ...fromCard(entity.id, card), hidden: true }
      : fromEntity(entity);
    if (!card) addSource(source, millis(entity.createdAt), readMilestones(entity));
    for (const entry of entity.history ?? []) {
      const at = Date.parse(entry.date);
      if (!at || isAutomaticHistory(entry)) continue;
      items.push({
        kind: "history",
        key: `${entity.id}:${entry.id}`,
        position: Math.max(at, declared.get(entity.id)?.position ?? 0),
        hidden: source.hidden,
        source,
        title: entry.title,
        detail: entry.detail,
      });
    }
  }

  const partyItemById = new Map(partyItems.map((item) => [item.id, item]));
  for (const entry of [...acquisitions].sort((a, b) => a.at - b.at)) {
    const chapter = entry.catalogId ? declared.get(entry.catalogId) : undefined;
    if (
      chapter &&
      !chapter.found &&
      Math.abs(entry.at - chapter.position) < SAME_FIND_MS
    ) {
      chapter.found = { place: entry.place, quantity: entry.quantity };
      continue;
    }
    const owned = entry.itemId ? partyItemById.get(entry.itemId) : undefined;
    items.push({
      kind: "acquisition",
      key: `ritrovamento:${entry.id}`,
      position: Math.max(entry.at, chapter?.position ?? 0),
      hidden: false,
      name: chapter?.source.name ?? owned?.name ?? entry.itemName,
      imageUrl: chapter?.source.imageUrl || owned?.imageUrl || "",
      quantity: entry.quantity,
      place: entry.place,
      sourceId: chapter?.source.id ?? null,
      description: chapter
        ? excerpt(
            richTextToPlainText(chapter.source.description as RichTextValue)
          )
        : (owned?.notes ?? ""),
    });
  }

  for (const note of notes) {
    // Le note automatiche di una missione ripetono ciò che il libro sa già.
    if (note.questStatus) continue;
    const links: RecordLink[] = [];
    for (const link of noteLinks) {
      const name = link.noteId === note.id ? nameOf(link.entityId) : undefined;
      if (name) links.push({ id: link.entityId, name, label: "" });
    }
    items.push({
      kind: "note",
      key: `nota:${note.id}`,
      position: millis(note.createdAt),
      hidden: !["PUBLIC", "PARTY_ONLY"].includes(note.visibility),
      note,
      links,
    });
  }

  return sortItems(items);
}

export function sortItems(items: BookItem[]): BookItem[] {
  return [...items].sort(
    (a, b) =>
      (a.position === b.position ? 0 : a.position - b.position) ||
      RANK[a.kind] - RANK[b.kind] ||
      a.key.localeCompare(b.key)
  );
}

/* ------------------------------ Fogli ------------------------------ */

export interface RegisterSheet {
  kind: "register";
  key: string;
  records: BookRecord[];
}
export type Sheet = PageItem | DraftItem | RegisterSheet;

/** Quanto testo sta su un foglio, in caratteri circa. */
const SHEET_CAPACITY = 1500;

/** Lo spazio che un capitolo occupa, titolo e figure compresi. */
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
 * Raccoglie i capitoli brevi sullo stesso foglio: quelli lunghi ne hanno uno
 * proprio. Una pagina scritta a mano ha il suo foglio.
 */
export function paginate(items: BookItem[]): Sheet[] {
  const sheets: Sheet[] = [];
  let open: RegisterSheet | null = null;
  let used = 0;
  for (const item of items) {
    if (item.kind === "page" || item.kind === "draft") {
      sheets.push(item);
      open = null;
      continue;
    }
    const size = weight(item);
    if (!open || used + size > SHEET_CAPACITY) {
      open = { kind: "register", key: item.key, records: [] };
      used = 0;
      sheets.push(open);
    }
    open.records.push(item);
    used += size;
  }
  return sheets;
}

export function sheetBounds(sheet: Sheet): { first: number; last: number } {
  return sheet.kind === "register"
    ? { first: sheet.records[0].position, last: sheet.records.at(-1)!.position }
    : { first: sheet.position, last: sheet.position };
}

/** Il foglio contiene la pagina, la voce o la registrazione cercata. */
export function sheetHas(sheet: Sheet, key: string): boolean {
  return sheet.kind === "register"
    ? sheet.records.some((record) => record.key === key)
    : sheet.key === key;
}

/* ------------------------------ Parole ----------------------------- */

const STATUS_SENTENCES: Partial<Record<EntityType, Record<string, string>>> = {
  quest: {
    AVAILABLE: "La missione torna disponibile.",
    NEXT: "La missione è stata accettata e attende di cominciare.",
    COMPLETED: "La missione è stata portata a termine.",
    FAILED: "La missione è fallita.",
    SECRET: "Sulla missione cala il segreto.",
  },
  creature: {
    UNKNOWN: "Di questa creatura si perde ogni certezza.",
    SIGHTED: "La creatura è stata avvistata.",
    ALIVE: "La creatura è viva.",
    DEAD: "La creatura è stata sconfitta.",
  },
  event: {
    ANNOUNCED: "L'evento è stato annunciato.",
    ONGOING: "L'evento ha inizio.",
    CONCLUDED: "L'evento si è concluso.",
  },
  character: {
    DEAD: "Trova la morte.",
    MISSING: "Se ne perdono le tracce.",
    UNKNOWN: "La sua sorte è ignota.",
    RETIRED: "Si ritira dalle avventure.",
  },
};

/** La frase che racconta un avvenimento. */
export function milestoneSentence(type: EntityType, milestone: Milestone): string {
  const { kind, from, to = "" } = milestone;
  if (kind === "party") {
    return to === "IN" ? "Si unisce al party." : "Lascia il party.";
  }
  if (kind === "level") return `Raggiunge il livello ${to}.`;
  if (type === "character" && to === "ALIVE") {
    if (from === "DEAD") return "Torna in vita.";
    return from === "MISSING" ? "Ricompare, in vita." : "È in vita.";
  }
  if (type === "quest" && to === "ACTIVE") {
    if (from === "NEXT") return "La missione ha inizio.";
    if (from === "COMPLETED" || from === "FAILED") return "La missione si riapre.";
    return "La missione è stata accettata e ha inizio.";
  }
  return STATUS_SENTENCES[type]?.[to] ?? "Il suo stato è cambiato.";
}

/** Il titoletto sopra il nome: che cosa racconta il capitolo. */
export function chapterRubric(record: BookRecord): string {
  switch (record.kind) {
    case "note":
      return "Dal diario di campagna";
    case "acquisition":
      return "Oggetto trovato";
    case "history":
      return "Dalla storia di un personaggio";
    case "declaration":
      if (record.source.fields.kind === "PC") return "Protagonista";
      if (record.found) return "Oggetto trovato";
      return DECLARATION_RUBRICS[record.source.type];
    case "milestone":
      return milestoneRubric(record.source.type, record.milestone);
  }
}

const DECLARATION_RUBRICS: Record<EntityType, string> = {
  world: "Il mondo",
  region: "Regione scoperta",
  city: "Città scoperta",
  location: "Luogo scoperto",
  character: "Personaggio incontrato",
  faction: "Fazione incontrata",
  quest: "Missione ricevuta",
  item: "Oggetto conosciuto",
  creature: "Creatura incontrata",
  event: "Evento del mondo",
  session: "Sessione di gioco",
  chronicle: "Cronaca",
};

const MILESTONE_RUBRICS: Partial<Record<EntityType, Record<string, string>>> = {
  quest: {
    AVAILABLE: "Missione disponibile",
    NEXT: "Missione accettata",
    ACTIVE: "Missione iniziata",
    COMPLETED: "Missione compiuta",
    FAILED: "Missione fallita",
    SECRET: "Missione segreta",
  },
  creature: {
    UNKNOWN: "Creatura sconosciuta",
    SIGHTED: "Creatura avvistata",
    ALIVE: "Creatura viva",
    DEAD: "Creatura sconfitta",
  },
  event: {
    ANNOUNCED: "Evento annunciato",
    ONGOING: "Evento in corso",
    CONCLUDED: "Evento concluso",
  },
  character: {
    ALIVE: "Personaggio in vita",
    DEAD: "Personaggio caduto",
    MISSING: "Personaggio scomparso",
    UNKNOWN: "Sorte ignota",
    RETIRED: "Personaggio ritirato",
  },
};

function milestoneRubric(type: EntityType, { kind, to = "" }: Milestone): string {
  if (kind === "party") return to === "IN" ? "Nuovo compagno" : "Un addio";
  if (kind === "level") return "Nuovo livello";
  return MILESTONE_RUBRICS[type]?.[to] ?? "Cambiamento";
}
