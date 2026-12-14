"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Transaction,
  type UpdateData,
} from "firebase/firestore";
import { toast } from "sonner";

import {
  richTextToPlainText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import { useAuth } from "@/features/auth/auth-provider";
import { COLLECTIONS } from "@/lib/constants";
import { db } from "@/lib/firebase/client";
import { createCrudService, sortByName } from "@/lib/firebase/firestore";
import {
  PLAYER_VISIBLE,
  type Entity,
  type EntityPrivate,
  type EntityType,
  type Relation,
} from "@/types/entities";

import { moveEntityToTrash, TRASH_KEY } from "@/features/trash/data";
import { restoredValue, type ContentDiff } from "@/features/versions/content";
import {
  applyChanges,
  changesFrom,
  ConflictError,
  findConflicts,
  type Changes,
} from "@/features/versions/merge";
import { saveAskingOnConflict } from "@/features/versions/conflict";
import { recordVersion } from "@/features/versions/record";
import type { VersionOrigin } from "@/types/versions";

import { nextMilestones, readMilestones, type Milestone } from "./milestones";
import { ENTITY_REGISTRY } from "./registry";

export type EntityInput = Omit<Entity, "id" | "createdAt" | "updatedAt">;
export type RelationInput = Omit<Relation, "id" | "createdAt" | "updatedAt">;

const entityCrud = createCrudService<Entity, EntityInput>(COLLECTIONS.entities);

/** Proiezione pubblica di un PC, scritta dal suo stesso salvataggio. */
const publicCardOf = (entityId: string) =>
  doc(db, COLLECTIONS.entities, entityId, "public", "card");

/**
 * Accesso alle voci del mondo. È il punto unico da cui passa ogni modifica:
 * qui gli avvenimenti (stato, rivelazione, party, livello) vengono registrati
 * per le Cronache nella stessa scrittura che li produce.
 */
export const entityService = {
  ...entityCrud,

  async create(data: EntityInput): Promise<string> {
    const id = await entityCrud.create(data);
    if (data.fields.kind === "PC") {
      // La scheda è privata: gli altri datano il PG dalla card pubblica.
      await setDoc(
        publicCardOf(id),
        { createdAt: serverTimestamp() },
        { merge: true }
      );
    }
    return id;
  },

  /**
   * Scrive solo ciò che è cambiato rispetto a `base`, la copia da cui è
   * partito chi salva: le modifiche fatte nel frattempo da altri restano.
   * Con `ask`, se il campo è lo stesso, lancia `ConflictError`; altrimenti
   * vale l'ultimo gesto. Ritorna la modifica al contenuto, per annullarla.
   */
  async update(
    id: string,
    data: Partial<EntityInput>,
    { base, ask = false, origin = "sheet", also }: SaveOptions = {}
  ): Promise<ContentDiff | null> {
    return writeEntity(
      id,
      (current) => {
        const changes = changesFrom(base ?? current, data);
        if (ask && base) {
          const conflicts = findConflicts(current, base, changes);
          if (conflicts.length > 0) throw new ConflictError(conflicts, changes);
        }
        return changes;
      },
      origin,
      also
    );
  },

  /** Toglie un avvenimento registrato, o lo rimette (annulla). */
  async setMilestone(
    id: string,
    milestoneId: string,
    milestone: Milestone | null
  ): Promise<void> {
    const reference = doc(db, COLLECTIONS.entities, id);
    await runTransaction(db, async (tx) => {
      const snapshot = await tx.get(reference);
      if (!snapshot.exists()) throw new Error("Questa voce non esiste più.");
      const current = snapshot.data() as Entity;
      const milestones = { ...readMilestones(current) };
      if (milestone) milestones[milestoneId] = milestone;
      else delete milestones[milestoneId];
      tx.update(reference, { fields: { ...current.fields, milestones } });
      if (current.fields.kind === "PC") {
        tx.set(
          publicCardOf(id),
          { createdAt: current.createdAt, milestones },
          { mergeFields: ["createdAt", "milestones"] }
        );
      }
    });
  },

  /** Riscrive i campi indicati (annulla, ripristino di una versione). */
  async restore(
    id: string,
    values: Record<string, unknown>
  ): Promise<ContentDiff | null> {
    return writeEntity(
      id,
      () =>
        new Map(
          Object.entries(values).map(([path, value]) => [
            path,
            restoredValue(path, value),
          ])
        ),
      "restore"
    );
  },
};

export interface SaveOptions {
  base?: Entity;
  ask?: boolean;
  origin?: VersionOrigin;
  /** Altre scritture da fare insieme, o per niente. */
  also?: (tx: Transaction) => void;
}

async function writeEntity(
  id: string,
  decide: (current: Entity) => Changes,
  origin: VersionOrigin,
  also?: (tx: Transaction) => void
): Promise<ContentDiff | null> {
  const reference = doc(db, COLLECTIONS.entities, id);
  return runTransaction(db, async (tx) => {
    const snapshot = await tx.get(reference);
    if (!snapshot.exists()) throw new Error("Questa voce non esiste più.");
    // Si confronta con il documento vero, non con la copia a schermo.
    const current = { ...snapshot.data(), id } as Entity;
    const changes = decide(current);
    also?.(tx);
    if (changes.size === 0) return null;

    const next = applyChanges(current, changes);
    const happened = nextMilestones(current, next, Date.now());
    // Gli avvenimenti non li scrive mai chi salva: valgono quelli registrati.
    const milestones =
      happened ?? (current.fields.milestones ? readMilestones(current) : null);
    const fields = { ...next.fields };
    delete fields.milestones;
    if (milestones) fields.milestones = milestones as unknown as Entity["fields"][string];

    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    for (const path of changes.keys()) {
      const key = path.split(".")[0] as keyof Entity;
      if (key !== "fields") patch[key] = next[key];
    }
    if (current.type === "chronicle" && changes.has("description")) {
      patch.chronicle = {
        ...next.chronicle,
        contentText: richTextToPlainText(next.description as RichTextValue),
      };
    }
    const touchesFields = [...changes.keys()].some((path) => path.startsWith("fields."));
    if (touchesFields || happened) patch.fields = fields;
    tx.update(reference, patch as UpdateData<Entity>);

    if (current.fields.kind === "PC") {
      // Ciò che della scheda è pubblico; classi ed equipaggiamento li
      // aggiorna chi modifica la scheda di gioco (`writePublicCard`).
      const card = {
        name: next.name,
        imageUrl: next.imageUrl,
        race: String(next.fields.race ?? ""),
        status: String(next.fields.status ?? "ALIVE"),
        isDead: next.fields.isDead === true,
        partyMember: next.fields.partyMember === true,
        ...(happened
          ? { createdAt: current.createdAt, milestones: happened }
          : {}),
      };
      // Ogni campo si sostituisce per intero: unendo le mappe, un avvenimento
      // annullato resterebbe sulla card.
      tx.set(publicCardOf(id), card, { mergeFields: Object.keys(card) });
    }
    return recordVersion(
      tx,
      { id, type: current.type, ownerId: current.ownerId ?? "" },
      current,
      next,
      origin
    );
  });
}

const relationService = createCrudService<Relation, RelationInput>(
  COLLECTIONS.relations
);

export const ENTITIES_KEY = "entities";
export const RELATIONS_KEY = "relations";

/* ------------------------------------------------------------------ */
/* Lettura — tutte le query sono consapevoli della visibilità:         */
/* i giocatori interrogano SOLO documenti con visibility == PLAYERS    */
/* (richiesto anche dalle Security Rules).                             */
/* ------------------------------------------------------------------ */

/** Scarta entità con un `type` assente dal registro (dati legacy/corrotti). */
function isKnownEntity(entity: Entity | null | undefined): entity is Entity {
  return Boolean(entity) && entity!.type in ENTITY_REGISTRY;
}

function useVisibility() {
  const { isMaster, role } = useAuth();
  return { isMaster, ready: role !== null };
}

/** Tutte le entità leggibili (ordinate per nome). Base di ricerca e grafo. */
export function useAllEntities() {
  const { isMaster, ready } = useVisibility();
  return useQuery({
    queryKey: [ENTITIES_KEY, "all", isMaster],
    enabled: ready,
    queryFn: async () =>
      sortByName(
        (
          await entityService.list(
            ...(isMaster ? [] : [where("visibility", "in", PLAYER_VISIBLE)])
          )
        ).filter(isKnownEntity)
      ),
  });
}

/** Entità di un tipo, ordinate per nome. */
export function useEntitiesByType(type: EntityType, enabled = true) {
  const { isMaster, ready } = useVisibility();
  return useQuery({
    queryKey: [ENTITIES_KEY, "type", type, isMaster],
    enabled: ready && enabled,
    queryFn: async () =>
      sortByName(
        await entityService.list(
          where("type", "==", type),
          ...(isMaster ? [] : [where("visibility", "in", PLAYER_VISIBLE)])
        )
      ),
  });
}

/** Figlie dirette di un'entità geografica. */
export function useChildren(parentId: string | undefined) {
  const { isMaster, ready } = useVisibility();
  return useQuery({
    queryKey: [ENTITIES_KEY, "children", parentId ?? "", isMaster],
    enabled: ready && Boolean(parentId),
    queryFn: async () =>
      sortByName(
        (
          await entityService.list(
            where("parentId", "==", parentId),
            ...(isMaster ? [] : [where("visibility", "in", PLAYER_VISIBLE)])
          )
        ).filter(isKnownEntity)
      ),
  });
}

/** Singola entità; null se inesistente o non leggibile (permessi). */
export function useEntity(id: string | undefined) {
  const { ready, isMaster } = useVisibility();
  return useQuery({
    queryKey: [ENTITIES_KEY, "one", id ?? "", isMaster],
    enabled: ready && Boolean(id),
    queryFn: async () => {
      try {
        const found = await entityService.get(id!);
        return isKnownEntity(found) ? found : null;
      } catch {
        return null;
      }
    },
  });
}

/** Catena degli antenati geografici (Mondo → … → genitore) per breadcrumb. */
export function useGeoChain(entity: Entity | null | undefined) {
  return useQuery({
    queryKey: [ENTITIES_KEY, "chain", entity?.id ?? "", entity?.parentId ?? ""],
    enabled: Boolean(entity?.parentId),
    queryFn: async () => {
      const chain: Entity[] = [];
      let currentId: string | null = entity!.parentId;
      for (let depth = 0; depth < 5 && currentId; depth++) {
        try {
          const parent = await entityService.get(currentId);
          if (!parent) break;
          chain.unshift(parent);
          currentId = parent.parentId;
        } catch {
          break; // antenato non leggibile: la catena si interrompe
        }
      }
      return chain;
    },
  });
}

/** Carica più entità per id, scartando quelle non leggibili. */
export async function fetchEntitiesByIds(ids: string[]): Promise<Entity[]> {
  const results = await Promise.all(
    ids.map(async (id) => {
      try {
        return await entityService.get(id);
      } catch {
        return null;
      }
    })
  );
  return results.filter(isKnownEntity);
}

/* ------------------------------------------------------------------ */
/* Contenuti privati del Master (subcollection `private/master`)       */
/* ------------------------------------------------------------------ */

const EMPTY_PRIVATE: EntityPrivate = { masterNotes: "", secrets: "" };

function privateDocRef(entityId: string) {
  return doc(db, COLLECTIONS.entities, entityId, "private", "master");
}

export function useEntityPrivate(entityId: string | undefined) {
  const { isMaster } = useAuth();
  return useQuery({
    queryKey: [ENTITIES_KEY, "private", entityId ?? ""],
    enabled: isMaster && Boolean(entityId),
    queryFn: async (): Promise<EntityPrivate> => {
      const snapshot = await getDoc(privateDocRef(entityId!));
      if (!snapshot.exists()) return EMPTY_PRIVATE;
      const data = snapshot.data();
      return {
        masterNotes: (data.masterNotes as EntityPrivate["masterNotes"]) ?? "",
        secrets: (data.secrets as EntityPrivate["secrets"]) ?? "",
        reservedSheet: data.reservedSheet as EntityPrivate["reservedSheet"],
        reservedRace: (data.reservedRace as string) ?? "",
        reservedClass: (data.reservedClass as string) ?? "",
      };
    },
  });
}

async function savePrivate(entityId: string, data: EntityPrivate) {
  await setDoc(privateDocRef(entityId), data, { merge: true });
}

/* ------------------------------------------------------------------ */
/* Mutazioni entità                                                    */
/* ------------------------------------------------------------------ */

export async function syncRelationNames(entityId: string, newName: string) {
  const relationsRef = collection(db, COLLECTIONS.relations);
  const [asA, asB] = await Promise.all([
    getDocs(query(relationsRef, where("aId", "==", entityId))),
    getDocs(query(relationsRef, where("bId", "==", entityId))),
  ]);
  if (asA.empty && asB.empty) return;
  const batch = writeBatch(db);
  asA.docs.forEach((document) => batch.update(document.ref, { aName: newName }));
  asB.docs.forEach((document) => batch.update(document.ref, { bName: newName }));
  await batch.commit();
}

/** Aggiorna il nome denormalizzato dell'entità in tutti i collegamenti nota. */
export async function syncNoteLinkNames(entityId: string, newName: string) {
  const linksRef = collection(db, COLLECTIONS.noteLinks);
  const snapshot = await getDocs(
    query(linksRef, where("entityId", "==", entityId))
  );
  if (snapshot.empty) return;
  const batch = writeBatch(db);
  snapshot.docs.forEach((document) =>
    batch.update(document.ref, { entityName: newName })
  );
  await batch.commit();
}

/**
 * I collegamenti sono per id, quindi non si perdono: qui si allinea il nome
 * che relazioni e note portano con sé.
 */
export async function syncNames(entityId: string, name: string) {
  await Promise.all([
    // Un giocatore non può scrivere le relazioni: quel nome è solo una copia,
    // e non deve far sembrare fallito un salvataggio riuscito.
    syncRelationNames(entityId, name).catch(() => undefined),
    syncNoteLinkNames(entityId, name),
  ]);
}

async function deleteEntityCascade(entity: Entity) {
  // Blocca l'eliminazione se esistono figli geografici
  const children = await getDocs(
    query(
      collection(db, COLLECTIONS.entities),
      where("parentId", "==", entity.id),
      limit(1)
    )
  );
  if (!children.empty) {
    throw new Error(
      "Questa voce contiene altre voci dell'atlante: elimina o sposta prima i contenuti."
    );
  }

  await moveEntityToTrash(entity.id);
}

export function useEntityMutations() {
  const queryClient = useQueryClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: [ENTITIES_KEY] });
    void queryClient.invalidateQueries({ queryKey: [RELATIONS_KEY] });
    // Le note collegate denormalizzano il nome dell'entità: rinfrescale.
    void queryClient.invalidateQueries({ queryKey: ["notes"] });
    void queryClient.invalidateQueries({ queryKey: ["note_links"] });
  };

  const create = useMutation({
    mutationFn: async ({
      data,
      privateData,
    }: {
      data: EntityInput;
      privateData?: EntityPrivate;
    }) => {
      const id = await entityService.create(data);
      if (privateData) await savePrivate(id, privateData);
      return id;
    },
    onSuccess: (_id, variables) => {
      invalidate();
      toast.success("Scritto nelle cronache", {
        description: `${ENTITY_REGISTRY[variables.data.type].label}: ${variables.data.name}`,
      });
    },
    onError: (error: Error) =>
      toast.error("Creazione non riuscita", { description: error.message }),
  });

  const update = useMutation({
    mutationFn: async ({
      entity,
      data,
      privateData,
      ask = false,
      origin,
      also,
    }: {
      /** La copia da cui è partito chi salva. */
      entity: Entity;
      data: Partial<EntityInput>;
      privateData?: EntityPrivate;
      /** Moduli: chiede come risolvere un conflitto. */
      ask?: boolean;
      origin?: VersionOrigin;
      also?: (tx: Transaction) => void;
    }) => {
      const diff = await saveAskingOnConflict(entity.type, data, entity, (data, base) =>
        entityService.update(entity.id, data, { base, ask, origin, also })
      );
      if (privateData) await savePrivate(entity.id, privateData);
      if (diff?.after.name) await syncNames(entity.id, String(diff.after.name));
      return diff;
    },
    onSuccess: (diff, { entity }) => {
      invalidate();
      toast.success("Modifiche salvate", undoAction(entity.id, diff));
    },
    onError: (error: Error) =>
      toast.error("Salvataggio non riuscito", { description: error.message }),
  });

  /** Riporta i campi indicati ai valori di prima. */
  const restore = useMutation({
    mutationFn: async ({
      id,
      values,
    }: {
      id: string;
      values: Record<string, unknown>;
    }) => {
      const diff = await entityService.restore(id, values);
      if (diff?.after.name) await syncNames(id, String(diff.after.name));
      return diff;
    },
    onSuccess: () => {
      invalidate();
      toast.success("Versione precedente ripristinata");
    },
    onError: (error: Error) =>
      toast.error("Ripristino non riuscito", { description: error.message }),
  });

  /** L'azione «Annulla» accanto alla conferma di salvataggio. */
  const undoAction = (id: string, diff: ContentDiff | null) =>
    diff
      ? {
          action: {
            label: "Annulla",
            onClick: () => restore.mutate({ id, values: diff.before }),
          },
          duration: 10_000,
        }
      : undefined;

  const remove = useMutation({
    mutationFn: (entity: Entity) => deleteEntityCascade(entity),
    onSuccess: (_data, entity) => {
      invalidate();
      void queryClient.invalidateQueries({ queryKey: [TRASH_KEY] });
      toast.success("Spostato nel cestino", {
        description: `«${entity.name}» si può recuperare dal Libro delle Cronache.`,
      });
    },
    onError: (error: Error) =>
      toast.error("Eliminazione non riuscita", { description: error.message }),
  });

  /** Cambio rapido di visibilità (rivela/nascondi). */
  const setVisibility = useMutation({
    mutationFn: ({
      entity,
      visibility,
    }: {
      entity: Entity;
      visibility: Entity["visibility"];
    }) => entityService.update(entity.id, { visibility }),
    onSuccess: (_data, { visibility }) => {
      invalidate();
      toast.success(
        visibility === "PUBLIC"
          ? "Rivelato ai giocatori"
          : "Nascosto ai giocatori"
      );
    },
    onError: (error: Error) =>
      toast.error("Operazione non riuscita", { description: error.message }),
  });

  return { create, update, restore, remove, setVisibility };
}

/* ------------------------------------------------------------------ */
/* Relazioni                                                           */
/* ------------------------------------------------------------------ */

/** Tutte le relazioni che toccano un'entità (entrambe le direzioni). */
export function useRelations(entityId: string | undefined) {
  return useQuery({
    queryKey: [RELATIONS_KEY, entityId ?? ""],
    enabled: Boolean(entityId),
    queryFn: async () => {
      const [asA, asB] = await Promise.all([
        relationService.list(where("aId", "==", entityId)),
        relationService.list(where("bId", "==", entityId)),
      ]);
      return [...asA, ...asB];
    },
  });
}

/** Tutte le relazioni (vista grafo). */
export function useAllRelations() {
  return useQuery({
    queryKey: [RELATIONS_KEY, "all"],
    queryFn: () => relationService.list(),
  });
}

export function useRelationMutations() {
  const queryClient = useQueryClient();
  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: [RELATIONS_KEY] });

  const add = useMutation({
    mutationFn: async ({
      from,
      to,
      label,
    }: {
      from: Entity;
      to: Entity;
      label: string;
    }) => {
      await relationService.create({
        aId: from.id,
        aType: from.type,
        aName: from.name,
        bId: to.id,
        bType: to.type,
        bName: to.name,
        label: label.trim(),
      });
    },
    onSuccess: () => {
      invalidate();
      toast.success("Collegamento creato");
    },
    onError: (error: Error) =>
      toast.error("Collegamento non riuscito", { description: error.message }),
  });

  const remove = useMutation({
    mutationFn: (relationId: string) =>
      deleteDoc(doc(db, COLLECTIONS.relations, relationId)),
    onSuccess: () => {
      invalidate();
      toast.success("Collegamento rimosso");
    },
    onError: (error: Error) =>
      toast.error("Rimozione non riuscita", { description: error.message }),
  });

  return { add, remove };
}

/** Crea un'entità con i default del registro (creazione rapida). */
export function buildEntityInput(
  type: EntityType,
  name: string,
  parentId: string | null = null,
  visibility?: Entity["visibility"]
): EntityInput {
  return {
    type,
    name: name.trim(),
    description: "",
    imageUrl: "",
    gallery: [],
    tags: [],
    visibility: visibility ?? ENTITY_REGISTRY[type].defaultVisibility,
    unlockAfterId: null,
    parentId,
    fields: {},
  };
}
