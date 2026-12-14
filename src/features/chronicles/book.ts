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
  /** Nascita e ultima modifica della voce, in millisecondi; 0 = ignota. */
  createdAt: number;
  updatedAt: number;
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
  /** Il Master l'ha messa qui: non sta più dove è accaduta. */
  placed: boolean;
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
  milestoneId: string;
  milestone: Milestone;
}

/** Voce dello storico di un personaggio, con le parole di chi l'ha scritta. */
export interface HistoryRecord extends RecordBase {
  kind: "history";
  source: RecordSource;
  entryId: string;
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
  /** L'oggetto posseduto, se c'è ancora: è la fonte di nome e note. */
  itemId: string | null;
  /** Testo completo, o l'inizio se il resto è già nel capitolo dell'oggetto. */
  description: string;
}

/** Una nota del Diario di Campagna, per intero. */
export interface NoteRecord extends RecordBase {
  kind: "note";
  note: Note;
  /** Chi la racconta nel mondo; vuota se non è un suo abitante. */
  signature: string;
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
  links: RecordLink[];
}

/** Il foglio in scrittura, nel punto in cui nascerà la pagina. */
export interface DraftItem {
  kind: "draft";
  key: "draft";
  position: number;
  /** Il capitolo in cui si sta scrivendo. */
  chapterId: string | null;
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
  /** Posti scelti a mano per le registrazioni, per chiave. */
  places: Record<string, number>;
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
    createdAt: millis(entity.createdAt),
    updatedAt: millis(entity.updatedAt),
  };
}

function fromCard(
  id: string,
  card: EntityPublicCard,
  entity?: Entity
): RecordSource {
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
      partyMember: card.partyMember,
    },
    gallery: card.companion?.imageUrl ? [card.companion.imageUrl] : [],
    tags: [],
    facts: [
      { label: "Livello", value: card.level ? String(card.level) : "" },
      { label: "Sottoclasse", value: card.subclasses },
      { label: "Porta con sé", value: (card.publicEquipment ?? []).join(", ") },
      { label: "Compagno", value: card.companion?.name ?? "" },
    ].filter((fact) => fact.value),
    hidden: false,
    createdAt: millis(card.createdAt) || millis(entity?.createdAt),
    updatedAt: millis(entity?.updatedAt),
  };
}

/** «Nota di Symlick: …», «Nota diario Symlick: …», «Lettere di Gaspar: …». */
const TOLD_BY =
  /^(?:not[ae]|diario|letter[ae])(?:\s+diario)?(?:\s+(?:di|del|della|dello|da))?\s+([^:]+):/i;

const plainName = (name: string) => name.split(",")[0].trim();
const sameWords = (text: string) => text.trim().toLocaleLowerCase("it");

/**
 * Chi firma una nota. Il libro appartiene al mondo: il nome di un account non
 * vi compare mai, solo quello di un personaggio o di una creatura.
 */
function noteSigner({ entities, cards }: BookSources): (note: Note) => string {
  const speakers = [
    ...cards.map(({ card }) => card.name),
    ...entities
      .filter(
        ({ type, visibility }) =>
          (type === "character" || type === "creature") &&
          ["PUBLIC", "PARTY_ONLY"].includes(visibility)
      )
      .map(({ name }) => name),
  ].map(plainName);
  const ownerById = new Map(entities.map(({ id, ownerId }) => [id, ownerId]));

  return (note) => {
    const told = TOLD_BY.exec(note.title)?.[1];
    if (told) {
      const name = sameWords(told);
      const speaker =
        speakers.find((candidate) => sameWords(candidate) === name) ??
        speakers.find((candidate) => sameWords(candidate).startsWith(`${name} `));
      if (speaker) return speaker;
    }
    // La scheda di un PG è privata: chi non la legge lo riconosce dalla card.
    const account = sameWords(note.authorName ?? "");
    const own =
      cards.find(({ id }) => note.authorId && ownerById.get(id) === note.authorId) ??
      cards.find(({ card }) => account && sameWords(card.ownerName ?? "") === account) ??
      cards.find(({ card }) => account && sameWords(card.name) === account);
    return own ? plainName(own.card.name) : "";
  };
}

/** Tutto ciò che il libro contiene, dal più antico al più recente. */
export function buildBook(sources: BookSources): BookItem[] {
  const { entities, cards, relations, acquisitions, partyItems, notes, noteLinks } =
    sources;
  const { places } = sources;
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

  const place = (key: string, natural: number) => ({
    key,
    position: places[key] ?? natural,
    placed: key in places,
  });

  const declared = new Map<string, DeclarationRecord>();
  /** Quando ogni voce è entrata nel mondo, ovunque stia nel libro. */
  const bornAt = new Map<string, number>();
  // Il seguito di una voce non la precede: se la voce è stata portata più
  // avanti la segue, nell'ordine, a un millesimo di secondo di distanza.
  const latest = new Map<string, number>();
  const following = (sourceId: string, at: number) => {
    const declaration = declared.get(sourceId);
    if (!declaration || at > declaration.position) return at;
    const next = (latest.get(sourceId) ?? declaration.position) + 1;
    latest.set(sourceId, next);
    return next;
  };

  const addSource = (
    source: RecordSource,
    createdAt: number,
    milestones: Milestones
  ) => {
    const events = listMilestones(milestones);
    // Una voce nata nascosta entra nella storia quando viene scoperta.
    const reveal = events.find((event) => event.kind === "reveal");
    const born = reveal?.at ?? createdAt;
    bornAt.set(source.id, born);
    const firstStatus = events.find((event) => event.kind === "status");
    const declaration: DeclarationRecord = {
      kind: "declaration",
      ...place(source.id, born),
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
        ...place(`${source.id}:${id}`, following(source.id, milestone.at)),
        hidden: source.hidden,
        source,
        milestoneId: id,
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
      links: linksOf.get(page.id) ?? [],
    });
  }

  for (const { id, card } of cards) {
    addSource(
      fromCard(id, card, entityById.get(id)),
      millis(card.createdAt) || millis(entityById.get(id)?.createdAt),
      (card.milestones ?? {}) as Milestones
    );
  }

  for (const entity of entities) {
    if (entity.type === "chronicle") continue;
    const card = cardById.get(entity.id);
    // Di un PG lo storico è privato: nel libro lo vede solo il Master.
    const source = card
      ? { ...fromCard(entity.id, card, entity), hidden: true }
      : fromEntity(entity);
    if (!card) addSource(source, millis(entity.createdAt), readMilestones(entity));
    for (const entry of entity.history ?? []) {
      const at = Date.parse(entry.date);
      if (!at || isAutomaticHistory(entry)) continue;
      items.push({
        kind: "history",
        ...place(`${entity.id}:${entry.id}`, following(entity.id, at)),
        hidden: source.hidden,
        source,
        entryId: entry.id,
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
      Math.abs(entry.at - bornAt.get(chapter.source.id)!) < SAME_FIND_MS
    ) {
      chapter.found = { place: entry.place, quantity: entry.quantity };
      continue;
    }
    const owned = entry.itemId ? partyItemById.get(entry.itemId) : undefined;
    items.push({
      kind: "acquisition",
      ...place(
        `ritrovamento:${entry.id}`,
        chapter ? following(chapter.source.id, entry.at) : entry.at
      ),
      hidden: false,
      name: chapter?.source.name ?? owned?.name ?? entry.itemName,
      imageUrl: chapter?.source.imageUrl || owned?.imageUrl || "",
      quantity: entry.quantity,
      place: entry.place,
      sourceId: chapter?.source.id ?? null,
      itemId: owned?.id ?? null,
      description: chapter
        ? excerpt(
            richTextToPlainText(chapter.source.description as RichTextValue)
          )
        : (owned?.notes ?? ""),
    });
  }

  const signerOf = noteSigner(sources);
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
      ...place(`nota:${note.id}`, millis(note.createdAt)),
      hidden: !["PUBLIC", "PARTY_ONLY"].includes(note.visibility),
      note,
      signature: signerOf(note),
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

/** Il nome proprio di una registrazione. */
export function recordName(record: BookRecord): string {
  switch (record.kind) {
    case "note":
      return record.note.title || "Senza titolo";
    case "acquisition":
      return record.name;
    default:
      return record.source.name;
  }
}

/** La scheda da cui nasce una registrazione, se ne ha una. */
export function recordSourceId(record: BookRecord): string | null {
  if (record.kind === "note") return null;
  return record.kind === "acquisition" ? record.sourceId : record.source.id;
}

/** Categoria di un elemento del libro, per indice e filtri. */
export type BookCategory = EntityType | "note";

export function itemCategory(item: PageItem | BookRecord): BookCategory {
  if (item.kind === "page") return "chronicle";
  if (item.kind === "note") return "note";
  return item.kind === "acquisition" ? "item" : item.source.type;
}

/** Ciò che il libro racconta di una voce dopo averla presentata. */
export function followersOf(
  items: BookItem[],
  item: PageItem | BookRecord
): BookRecord[] {
  if (item.kind !== "declaration") return [];
  return items.filter(
    (other): other is BookRecord =>
      other.kind !== "page" &&
      other.kind !== "draft" &&
      other.kind !== "declaration" &&
      recordSourceId(other) === item.source.id
  );
}

export function itemName(item: PageItem | BookRecord): string {
  return item.kind === "page" ? item.page.name : recordName(item);
}
