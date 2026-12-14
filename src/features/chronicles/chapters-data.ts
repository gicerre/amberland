"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDocs,
  query,
  where,
  writeBatch,
  type WriteBatch,
} from "firebase/firestore";
import { toast } from "sonner";

import { useAuth } from "@/features/auth/auth-provider";
import { COLLECTIONS } from "@/lib/constants";
import { db } from "@/lib/firebase/client";
import type { TomeChapter } from "@/types/chronicles";
import { PLAYER_VISIBLE } from "@/types/entities";

import { sectionsOf } from "./sheets";

/* ============================================================
 * Capitoli del libro. Un capitolo elenca ciò che raccoglie: spostare una
 * pagina o una registrazione non tocca né lei né la scheda da cui nasce.
 * ============================================================ */

export const CHAPTERS_KEY = "tome-chapters";

const chaptersRef = () => collection(db, COLLECTIONS.tomeChapters);
const chapterRef = (id: string) => doc(db, COLLECTIONS.tomeChapters, id);

export function useChapters() {
  const { isMaster, role } = useAuth();
  return useQuery({
    queryKey: [CHAPTERS_KEY, isMaster],
    enabled: role !== null,
    queryFn: async (): Promise<TomeChapter[]> =>
      (
        await getDocs(
          isMaster
            ? chaptersRef()
            : query(chaptersRef(), where("visibility", "in", PLAYER_VISIBLE))
        )
      ).docs.map((item) => ({ ...item.data(), id: item.id }) as TomeChapter),
  });
}

/** Mette una pagina in un capitolo (null = in nessuno), togliendola dagli altri. */
export async function placeInChapter(
  batch: WriteBatch,
  key: string,
  chapterId: string | null
) {
  const found = await getDocs(
    query(chaptersRef(), where("members", "array-contains", key))
  );
  for (const item of found.docs) {
    if (item.id !== chapterId) batch.update(item.ref, { members: arrayRemove(key) });
  }
  if (chapterId && !found.docs.some((item) => item.id === chapterId)) {
    batch.update(chapterRef(chapterId), { members: arrayUnion(key) });
  }
}

export type ChapterDraft = Pick<TomeChapter, "title" | "subtitle">;

export function useChapterMutations() {
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: [CHAPTERS_KEY] });
  const failed = (title: string) => (error: Error) =>
    void toast.error(title, { description: error.message });

  const create = useMutation({
    mutationFn: async ({
      draft,
      position,
      parentId,
    }: {
      draft: ChapterDraft;
      position: number;
      parentId: string | null;
    }) => {
      const reference = doc(chaptersRef());
      const batch = writeBatch(db);
      batch.set(reference, {
        ...draft,
        position,
        parentId,
        members: [],
        visibility: "PUBLIC",
      });
      await batch.commit();
      return reference.id;
    },
    onSuccess: async (_id, { parentId }) => {
      await refresh();
      toast.success(parentId ? "Sezione aggiunta" : "Capitolo aggiunto");
    },
    onError: failed("Capitolo non salvato"),
  });

  const edit = useMutation({
    mutationFn: async ({
      id,
      changes,
    }: {
      id: string;
      changes: Partial<Omit<TomeChapter, "id" | "members">>;
    }) => {
      const batch = writeBatch(db);
      batch.update(chapterRef(id), changes);
      await batch.commit();
    },
    onSuccess: refresh,
    onError: failed("Capitolo non salvato"),
  });

  /** Scambia il posto con il capitolo (o la sezione) accanto. */
  const shift = useMutation({
    mutationFn: async ({
      chapter,
      chapters,
      direction,
    }: {
      chapter: TomeChapter;
      chapters: TomeChapter[];
      direction: -1 | 1;
    }) => {
      const siblings = sectionsOf(
        chapters,
        chapters.some(({ id }) => id === chapter.parentId) ? chapter.parentId : null
      );
      const index = siblings.findIndex(({ id }) => id === chapter.id);
      const other = siblings[index + direction];
      if (!other) return;
      const batch = writeBatch(db);
      // A parità di posto lo scambio non sposterebbe nulla.
      const apart = other.position === chapter.position ? direction : 0;
      batch.update(chapterRef(chapter.id), { position: other.position + apart });
      batch.update(chapterRef(other.id), { position: chapter.position });
      await batch.commit();
    },
    onSuccess: refresh,
    onError: failed("Capitolo non spostato"),
  });

  /** Sceglie tutto ciò che il capitolo raccoglie. */
  const collect = useMutation({
    mutationFn: async ({
      chapter,
      chapters,
      members,
    }: {
      chapter: TomeChapter;
      chapters: TomeChapter[];
      members: string[];
    }) => {
      const chosen = new Set(members);
      const before = new Set(chapter.members);
      const added = members.filter((key) => !before.has(key));
      const removed = chapter.members.filter((key) => !chosen.has(key));
      const batch = writeBatch(db);
      // Aggiunte e tolte, non l'elenco intero: se un'altra persona sta
      // lavorando allo stesso capitolo, il suo lavoro resta.
      if (removed.length > 0) {
        batch.update(chapterRef(chapter.id), { members: arrayRemove(...removed) });
      }
      if (added.length > 0) {
        batch.update(chapterRef(chapter.id), { members: arrayUnion(...added) });
        for (const other of chapters) {
          if (other.id === chapter.id) continue;
          const taken = other.members.filter((key) => added.includes(key));
          if (taken.length > 0) {
            batch.update(chapterRef(other.id), { members: arrayRemove(...taken) });
          }
        }
      }
      await batch.commit();
    },
    onSuccess: async () => {
      await refresh();
      toast.success("Capitolo aggiornato");
    },
    onError: failed("Capitolo non aggiornato"),
  });

  const assign = useMutation({
    mutationFn: async ({
      key,
      chapterId,
    }: {
      key: string;
      chapterId: string | null;
    }) => {
      const batch = writeBatch(db);
      await placeInChapter(batch, key, chapterId);
      await batch.commit();
    },
    onSuccess: async (_data, { chapterId }) => {
      await refresh();
      toast.success(chapterId ? "Messa nel capitolo" : "Tolta dal capitolo");
    },
    onError: failed("Non spostata"),
  });

  /** Toglie capitolo e sezioni; ciò che contengono resta nel libro. */
  const remove = useMutation({
    mutationFn: async ({
      chapter,
      chapters,
    }: {
      chapter: TomeChapter;
      chapters: TomeChapter[];
    }) => {
      const gone = [
        chapter,
        ...chapters.filter((other) => other.parentId === chapter.id),
      ];
      const batch = writeBatch(db);
      gone.forEach(({ id }) => batch.delete(chapterRef(id)));
      await batch.commit();
      return gone;
    },
    onSuccess: async (gone) => {
      await refresh();
      toast.success("Capitolo sciolto", {
        description: "Le sue pagine sono tornate nella sequenza del libro.",
        duration: 10_000,
        action: { label: "Annulla", onClick: () => revive.mutate(gone) },
      });
    },
    onError: failed("Capitolo non eliminato"),
  });

  const revive = useMutation({
    mutationFn: async (chapters: TomeChapter[]) => {
      const batch = writeBatch(db);
      for (const { id, ...data } of chapters) batch.set(chapterRef(id), data);
      await batch.commit();
    },
    onSuccess: refresh,
    onError: failed("Capitolo non recuperato"),
  });

  return { create, edit, shift, collect, assign, remove };
}
