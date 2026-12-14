"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { toast } from "sonner";

import { useAuth } from "@/features/auth/auth-provider";
import { currentActor } from "@/features/versions/record";
import { COLLECTIONS } from "@/lib/constants";
import { db } from "@/lib/firebase/client";
import type { TrashEntry } from "@/types/versions";

/* ============================================================
 * Cestino. Eliminare sposta qui il documento con tutto ciò che gli stava
 * attaccato (relazioni, collegamenti delle note, dati riservati), in una
 * sola scrittura: nel mondo non resta nessun riferimento a vuoto, e il
 * recupero rimette ogni cosa con gli stessi id.
 * ============================================================ */

export const TRASH_KEY = "trash";

type Attached = TrashEntry["attached"];

async function attachedWhere(
  name: string,
  field: string,
  id: string
): Promise<Attached> {
  const found = await getDocs(query(collection(db, name), where(field, "==", id)));
  return Object.fromEntries(found.docs.map((item) => [item.ref.path, item.data()]));
}

async function commitToTrash(
  entry: Omit<TrashEntry, "id" | "byId" | "byName" | "deletedAt">,
  path: string,
  id: string
) {
  const batch = writeBatch(db);
  batch.set(doc(db, COLLECTIONS.trash, id), {
    ...entry,
    ...currentActor(),
    deletedAt: serverTimestamp(),
  });
  for (const attached of Object.keys(entry.attached)) batch.delete(doc(db, attached));
  batch.delete(doc(db, path));
  await batch.commit();
}

/** Voce del mondo o pagina del libro (solo Master). */
export async function moveEntityToTrash(id: string) {
  const path = `${COLLECTIONS.entities}/${id}`;
  const [snapshot, reserved, card, asA, asB, notes] = await Promise.all([
    getDoc(doc(db, path)),
    getDoc(doc(db, path, "private", "master")),
    getDoc(doc(db, path, "public", "card")),
    attachedWhere(COLLECTIONS.relations, "aId", id),
    attachedWhere(COLLECTIONS.relations, "bId", id),
    attachedWhere(COLLECTIONS.noteLinks, "entityId", id),
  ]);
  if (!snapshot.exists()) return;
  const data = snapshot.data();
  const attached: Attached = { ...asA, ...asB, ...notes };
  for (const extra of [reserved, card]) {
    if (extra.exists()) attached[extra.ref.path] = extra.data();
  }
  await commitToTrash(
    {
      kind: "entity",
      type: data.type,
      name: data.name,
      data,
      attached,
      ownerId: data.ownerId ?? "",
    },
    path,
    id
  );
}

/** Nota del Diario (Master o autore). */
export async function moveNoteToTrash(id: string) {
  const path = `${COLLECTIONS.notes}/${id}`;
  const [snapshot, attached] = await Promise.all([
    getDoc(doc(db, path)),
    attachedWhere(COLLECTIONS.noteLinks, "noteId", id),
  ]);
  if (!snapshot.exists()) return;
  const data = snapshot.data();
  await commitToTrash(
    {
      kind: "note",
      type: "note",
      name: data.title,
      data,
      attached,
      ownerId: data.authorId ?? "",
    },
    path,
    id
  );
}

/** `ifDenied`: cosa supporre quando chi recupera non può leggere il documento. */
const exists = async (path: string, ifDenied = false) => {
  try {
    return (await getDoc(doc(db, path))).exists();
  } catch {
    return ifDenied;
  }
};

/** L'altro capo di una relazione o di un collegamento. */
function otherEnd(path: string, data: Record<string, unknown>, id: string) {
  if (path.startsWith(`${COLLECTIONS.relations}/`)) {
    const other = String(data.aId === id ? data.bId : data.aId);
    return { id: other, path: `${COLLECTIONS.entities}/${other}` };
  }
  if (path.startsWith(`${COLLECTIONS.noteLinks}/`)) {
    return data.noteId === id
      ? {
          id: String(data.entityId),
          path: `${COLLECTIONS.entities}/${data.entityId}`,
        }
      : { id: String(data.noteId), path: `${COLLECTIONS.notes}/${data.noteId}` };
  }
  return null;
}

async function restoreEntry(entry: TrashEntry) {
  const home = entry.kind === "note" ? COLLECTIONS.notes : COLLECTIONS.entities;
  const path = `${home}/${entry.id}`;
  if (await exists(path)) throw new Error("Questa voce esiste già.");

  const batch = writeBatch(db);
  let data = entry.data;
  const parentId = data.parentId as string | null | undefined;
  if (parentId && !(await exists(`${COLLECTIONS.entities}/${parentId}`))) {
    data = { ...data, parentId: null };
  }
  batch.set(doc(db, path), data);

  for (const [attachedPath, attached] of Object.entries(entry.attached)) {
    const other = otherEnd(attachedPath, attached, entry.id);
    if (!other || (await exists(other.path, true))) {
      batch.set(doc(db, attachedPath), attached);
      continue;
    }
    // Anche l'altro capo è nel cestino: il legame lo porterà con sé.
    const waiting = doc(db, COLLECTIONS.trash, other.id);
    if (await exists(waiting.path)) {
      batch.set(
        waiting,
        { attached: { [attachedPath]: attached } },
        { merge: true }
      );
    }
  }
  batch.delete(doc(db, COLLECTIONS.trash, entry.id));
  await batch.commit();
}

/** Ciò che si può recuperare: il Master tutto, gli altri le proprie note. */
export function useTrash(enabled = true) {
  const { isMaster, user, role } = useAuth();
  const uid = user?.uid ?? "";
  return useQuery({
    queryKey: [TRASH_KEY, isMaster, uid],
    enabled: enabled && role !== null,
    queryFn: async (): Promise<TrashEntry[]> => {
      const all = collection(db, COLLECTIONS.trash);
      const found = await getDocs(
        isMaster ? all : query(all, where("ownerId", "==", uid))
      );
      return found.docs
        .map((item) => ({ ...item.data(), id: item.id }) as TrashEntry)
        .sort(
          (a, b) => (b.deletedAt?.toMillis() ?? 0) - (a.deletedAt?.toMillis() ?? 0)
        );
    },
  });
}

export function useTrashMutations() {
  const queryClient = useQueryClient();

  const restore = useMutation({
    mutationFn: restoreEntry,
    onSuccess: async (_data, entry) => {
      // Torna visibile ovunque: voci, relazioni, note, libro.
      await queryClient.invalidateQueries();
      toast.success("Recuperato dal cestino", { description: entry.name });
    },
    onError: (error: Error) =>
      toast.error("Recupero non riuscito", { description: error.message }),
  });

  const purge = useMutation({
    mutationFn: (entry: TrashEntry) =>
      deleteDoc(doc(db, COLLECTIONS.trash, entry.id)),
    onSuccess: (_data, entry) => {
      void queryClient.invalidateQueries({ queryKey: [TRASH_KEY] });
      toast.success("Eliminato per sempre", { description: entry.name });
    },
    onError: (error: Error) =>
      toast.error("Eliminazione non riuscita", { description: error.message }),
  });

  return { restore, purge };
}
