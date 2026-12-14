"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type WriteBatch,
} from "firebase/firestore";
import { useMemo } from "react";
import { toast } from "sonner";

import {
  richTextToPlainText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import { useAuth } from "@/features/auth/auth-provider";
import { usePublicCards } from "@/features/characters/data";
import {
  ENTITIES_KEY,
  RELATIONS_KEY,
  buildEntityInput,
  entityService,
  fetchEntitiesByIds,
  syncNoteLinkNames,
  syncRelationNames,
  useAllEntities,
  useAllRelations,
  useRelations,
} from "@/features/entities/data";
import { ITEM_LOG_KEY, usePartyItems } from "@/features/items/data";
import { useAllNoteLinks, useNotes } from "@/features/party/diary/data";
import { COLLECTIONS } from "@/lib/constants";
import { db } from "@/lib/firebase/client";
import type { Entity, RichText } from "@/types/entities";

import { buildBook, type Acquisition } from "./book";
import type { PageLink } from "./components/page-links";
import { hasOrder, pagePositions, positionIn, type Slot } from "./order";

/* ============================================================
 * Libro delle Cronache — lettura del mondo, scrittura delle pagine.
 * Le registrazioni automatiche si leggono dalle loro fonti e da qui non si
 * modificano mai. Si scrivono solo le pagine, una alla volta, in un batch.
 * ============================================================ */

/** I ritrovamenti: quelli di oggi e quelli del vecchio registro della Borsa. */
function useAcquisitions() {
  const { role } = useAuth();
  return useQuery({
    queryKey: [ITEM_LOG_KEY, "acquired"],
    enabled: role !== null,
    queryFn: async (): Promise<Acquisition[]> => {
      const read = async (name: string, action: string) =>
        (
          await getDocs(
            query(collection(db, name), where("action", "==", action))
          )
        ).docs.map((entry) => {
          const data = entry.data();
          return {
            data,
            common: {
              id: entry.id,
              at: data.createdAt?.toMillis?.() ?? 0,
              itemName: String(data.itemName ?? ""),
              quantity: Number(data.quantity ?? 1),
            },
          };
        });
      const [current, legacy] = await Promise.all([
        read(COLLECTIONS.itemLog, "ACQUIRE"),
        read(COLLECTIONS.bagLog, "ADD"),
      ]);
      return [
        ...current.map(({ data, common }) => ({
          ...common,
          place: String(data.toLabel ?? ""),
          itemId: data.itemId ?? null,
          catalogId: data.catalogId ?? null,
        })),
        // Nel vecchio registro `itemId` era la scheda del catalogo.
        ...legacy.map(({ data, common }) => ({
          ...common,
          place: "Borsa Conservante",
          itemId: null,
          catalogId: data.itemId ?? null,
        })),
      ];
    },
  });
}

/** Il libro intero, dal più antico al più recente. */
export function useBook() {
  const entities = useAllEntities();
  const cards = usePublicCards();
  const relations = useAllRelations();
  const acquisitions = useAcquisitions();
  const partyItems = usePartyItems();
  const notes = useNotes();
  const noteLinks = useAllNoteLinks();
  const queries = [
    entities,
    cards,
    relations,
    acquisitions,
    partyItems,
    notes,
    noteLinks,
  ];

  const data = useMemo(
    () =>
      entities.data &&
      cards.data &&
      relations.data &&
      acquisitions.data &&
      partyItems.data &&
      notes.data &&
      noteLinks.data
        ? buildBook({
            entities: entities.data,
            cards: cards.data,
            relations: relations.data,
            acquisitions: acquisitions.data,
            partyItems: partyItems.data,
            notes: notes.data,
            noteLinks: noteLinks.data,
          })
        : undefined,
    [
      entities.data,
      cards.data,
      relations.data,
      acquisitions.data,
      partyItems.data,
      notes.data,
      noteLinks.data,
    ]
  );

  return {
    data,
    // Meglio dirlo che mostrare un libro a cui mancano dei pezzi.
    isError: !data && queries.some((result) => result.isError),
    refetch: () => Promise.all(queries.map((result) => result.refetch())),
  };
}

/**
 * Le voci del mondo collegate alla pagina. Quelle che l'utente non può
 * leggere vengono scartate (Security Rules).
 */
export function usePageLinks(pageId: string | undefined) {
  const { data: relations } = useRelations(pageId);
  return useQuery({
    queryKey: [
      RELATIONS_KEY,
      "page-links",
      pageId ?? "",
      (relations ?? []).map((relation) => relation.id).join(),
    ],
    enabled: relations !== undefined,
    // Aggiungendo un collegamento il margine non deve svuotarsi un istante.
    placeholderData: (previous) => previous,
    queryFn: async (): Promise<PageLink[]> => {
      const others = (relations ?? []).map((relation) => ({
        relation,
        id: relation.aId === pageId ? relation.bId : relation.aId,
      }));
      const entities = await fetchEntitiesByIds([
        ...new Set(others.map((other) => other.id)),
      ]);
      const byId = new Map(entities.map((entity) => [entity.id, entity]));
      return others.flatMap(({ relation, id }) => {
        const entity = byId.get(id);
        return entity
          ? [{ relationId: relation.id, entity, label: relation.label }]
          : [];
      });
    },
  });
}

export interface PageDraft {
  name: string;
  subtitle: string;
  authorInWorld: string;
  imageUrl: string;
  description: RichText;
}

const entityRef = (id: string) => doc(db, COLLECTIONS.entities, id);

/**
 * Fissa la posizione delle pagine scritte prima di `pageOrder`, così com'è a
 * schermo. Serve una volta sola e non tocca il loro contenuto.
 */
async function settleInherited(batch: WriteBatch, exceptId?: string) {
  const pages = await entityService.list(where("type", "==", "chronicle"));
  const positions = pagePositions(pages);
  for (const page of pages) {
    if (hasOrder(page) || page.id === exceptId) continue;
    batch.update(entityRef(page.id), { pageOrder: positions.get(page.id)! });
  }
}

function addRelations(
  batch: WriteBatch,
  page: Pick<Entity, "id" | "type" | "name">,
  links: PageLink[]
) {
  for (const { entity, label } of links) {
    batch.set(doc(collection(db, COLLECTIONS.relations)), {
      aId: page.id,
      aType: page.type,
      aName: page.name,
      bId: entity.id,
      bType: entity.type,
      bName: entity.name,
      label,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

const plainText = (text: RichText) =>
  richTextToPlainText(text as RichTextValue);

export function usePageMutations() {
  const queryClient = useQueryClient();

  // Attesa dai chiamanti: il foglio in scrittura si chiude quando il libro
  // aggiornato è già a schermo.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: [ENTITIES_KEY] }),
      queryClient.invalidateQueries({ queryKey: [RELATIONS_KEY] }),
    ]);

  /** Aggiunge una pagina nuova, senza toccare il contenuto delle altre. */
  const write = useMutation({
    mutationFn: async ({
      draft,
      slot,
      links,
    }: {
      draft: PageDraft;
      slot: Slot;
      links: PageLink[];
    }) => {
      const reference = doc(collection(db, COLLECTIONS.entities));
      const input = buildEntityInput("chronicle", draft.name);
      const batch = writeBatch(db);
      batch.set(reference, {
        ...input,
        description: draft.description,
        imageUrl: draft.imageUrl,
        pageOrder: positionIn(slot, Date.now()),
        chronicle: {
          subtitle: draft.subtitle.trim(),
          authorInWorld: draft.authorInWorld.trim(),
          contentText: plainText(draft.description),
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await settleInherited(batch);
      addRelations(batch, { id: reference.id, type: "chronicle", name: input.name }, links);
      await batch.commit();
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Pagina aggiunta al libro", {
        description: "È nascosta ai giocatori finché non la mostri.",
      });
    },
    onError: (error: Error) =>
      toast.error("Pagina non salvata", { description: error.message }),
  });

  /** Riscrive una pagina: la posizione e i campi ereditati restano. */
  const rewrite = useMutation({
    mutationFn: async ({
      page,
      draft,
      added,
      removed,
    }: {
      page: Entity;
      draft: PageDraft;
      added: PageLink[];
      /** Id delle relazioni da togliere. */
      removed: string[];
    }) => {
      const name = draft.name.trim();
      const batch = writeBatch(db);
      batch.update(entityRef(page.id), {
        name,
        description: draft.description,
        imageUrl: draft.imageUrl,
        "chronicle.subtitle": draft.subtitle.trim(),
        "chronicle.authorInWorld": draft.authorInWorld.trim(),
        "chronicle.contentText": plainText(draft.description),
        updatedAt: serverTimestamp(),
      });
      for (const id of removed) {
        batch.delete(doc(db, COLLECTIONS.relations, id));
      }
      addRelations(batch, { id: page.id, type: page.type, name }, added);
      await batch.commit();

      if (name !== page.name) {
        await Promise.all([
          syncRelationNames(page.id, name),
          syncNoteLinkNames(page.id, name),
        ]);
      }
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Pagina salvata");
    },
    onError: (error: Error) =>
      toast.error("Pagina non salvata", { description: error.message }),
  });

  /** Porta la pagina in un altro punto del libro. */
  const move = useMutation({
    mutationFn: async ({ page, slot }: { page: Entity; slot: Slot }) => {
      const batch = writeBatch(db);
      batch.update(entityRef(page.id), { pageOrder: positionIn(slot, Date.now()) });
      await settleInherited(batch, page.id);
      await batch.commit();
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Pagina spostata");
    },
    onError: (error: Error) =>
      toast.error("Pagina non spostata", { description: error.message }),
  });

  return { write, rewrite, move };
}
