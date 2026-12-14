"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { doc, runTransaction, serverTimestamp, where } from "firebase/firestore";
import { toast } from "sonner";

import {
  richTextToPlainText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import { useAuth } from "@/features/auth/auth-provider";
import { moveNoteToTrash, TRASH_KEY } from "@/features/trash/data";
import { saveAskingOnConflict } from "@/features/versions/conflict";
import type { ContentDiff } from "@/features/versions/content";
import {
  applyChanges,
  changesFrom,
  ConflictError,
  findConflicts,
  type Changes,
} from "@/features/versions/merge";
import { recordVersion } from "@/features/versions/record";
import { COLLECTIONS } from "@/lib/constants";
import { db } from "@/lib/firebase/client";
import { createCrudService } from "@/lib/firebase/firestore";
import { PLAYER_VISIBLE, type Entity, type Visibility } from "@/types/entities";
import type {
  Note,
  NoteContent,
  NoteLink,
  NoteLogAction,
  NoteLogEntry,
} from "@/types/notes";
import type { VersionOrigin } from "@/types/versions";

type NoteInput = Omit<Note, "id" | "createdAt" | "updatedAt">;
type NoteLinkInput = Omit<NoteLink, "id" | "createdAt" | "updatedAt">;
type NoteLogInput = Omit<NoteLogEntry, "id" | "createdAt" | "updatedAt">;

const noteService = createCrudService<Note, NoteInput>(COLLECTIONS.notes);
const noteLinkService = createCrudService<NoteLink, NoteLinkInput>(
  COLLECTIONS.noteLinks
);
const noteLogService = createCrudService<NoteLogEntry, NoteLogInput>(
  COLLECTIONS.noteLog
);

export const NOTES_KEY = "notes";
export const NOTE_LINKS_KEY = "note_links";

function byCreatedDesc<T extends { createdAt: { toMillis?: () => number } | null }>(
  items: T[]
): T[] {
  return [...items].sort(
    (a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0)
  );
}

/* ----------------------------- Lettura ----------------------------- */

/** Tutte le note leggibili (Master: tutte; Player: pubbliche/party + proprie). */
export function useNotes() {
  const { isMaster, user, role } = useAuth();
  const uid = user?.uid;
  return useQuery({
    queryKey: [NOTES_KEY, "all", isMaster, uid ?? ""],
    enabled: role !== null,
    queryFn: async (): Promise<Note[]> => {
      // Master/Admin: tutte le note. Giocatori: pubbliche/party + le proprie.
      if (isMaster) return byCreatedDesc(await noteService.list());
      const [shared, mine] = await Promise.all([
        noteService.list(where("visibility", "in", PLAYER_VISIBLE)),
        uid ? noteService.list(where("authorId", "==", uid)) : Promise.resolve([]),
      ]);
      const map = new Map<string, Note>();
      [...shared, ...mine].forEach((note) => map.set(note.id, note));
      return byCreatedDesc([...map.values()]);
    },
  });
}

async function fetchNotesByIds(ids: string[]): Promise<Note[]> {
  const results = await Promise.all(
    ids.map(async (id) => {
      try {
        return await noteService.get(id);
      } catch {
        return null;
      }
    })
  );
  return results.filter((note): note is Note => note !== null);
}

/** Note collegate a un'entità (sezione «Note Collegate»). */
export function useEntityNotes(entityId: string | undefined) {
  const { role } = useAuth();
  return useQuery({
    queryKey: [NOTES_KEY, "forEntity", entityId ?? ""],
    enabled: role !== null && Boolean(entityId),
    queryFn: async (): Promise<{ notes: Note[]; links: NoteLink[] }> => {
      const links = await noteLinkService.list(
        where("entityId", "==", entityId)
      );
      const notes = await fetchNotesByIds(links.map((link) => link.noteId));
      return { notes: byCreatedDesc(notes), links };
    },
  });
}

/** Collegamenti di una nota (entità a cui è agganciata). */
export function useNoteLinks(noteId: string | undefined) {
  return useQuery({
    queryKey: [NOTE_LINKS_KEY, noteId ?? ""],
    enabled: Boolean(noteId),
    queryFn: () => noteLinkService.list(where("noteId", "==", noteId)),
  });
}

/** Tutti i collegamenti fra note e voci del mondo. */
export function useAllNoteLinks() {
  const { role } = useAuth();
  return useQuery({
    queryKey: [NOTE_LINKS_KEY, "all"],
    enabled: role !== null,
    queryFn: () => noteLinkService.list(),
  });
}

/** Cronologia di una nota. */
export function useNoteLog(noteId: string | undefined) {
  return useQuery({
    queryKey: [NOTES_KEY, "log", noteId ?? ""],
    enabled: Boolean(noteId),
    queryFn: async () =>
      byCreatedDesc(await noteLogService.list(where("noteId", "==", noteId))),
  });
}

/* --------------------------- Mutazioni ----------------------------- */

/** Scrive i soli campi cambiati e conserva il testo di prima. */
async function writeNote(
  id: string,
  decide: (current: Note) => Changes,
  origin: VersionOrigin,
  me: { id: string; name: string }
): Promise<ContentDiff | null> {
  const reference = doc(db, COLLECTIONS.notes, id);
  return runTransaction(db, async (tx) => {
    const snapshot = await tx.get(reference);
    if (!snapshot.exists()) throw new Error("Questa nota non esiste più.");
    const current = { ...snapshot.data(), id } as Note;
    const changes = decide(current);
    if (changes.size === 0) return null;
    const next = applyChanges(current, changes);
    tx.update(reference, {
      ...Object.fromEntries(changes),
      contentText: richTextToPlainText(next.content as RichTextValue),
      lastEditedBy: me.id,
      lastEditedByName: me.name,
      updatedAt: serverTimestamp(),
    });
    return recordVersion(
      tx,
      { id, type: "note", ownerId: current.authorId },
      current,
      next,
      origin
    );
  });
}

export function useNoteMutations() {
  const queryClient = useQueryClient();
  const { user, profile } = useAuth();
  const me = { id: user?.uid ?? "", name: profile?.username ?? "" };

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: [NOTES_KEY] });
    void queryClient.invalidateQueries({ queryKey: [NOTE_LINKS_KEY] });
  };

  // Best-effort: la cronologia non deve mai far fallire l'operazione.
  const log = async (noteId: string, action: NoteLogAction, detail = "") => {
    try {
      await noteLogService.create({
        noteId,
        action,
        detail,
        byId: me.id,
        byName: me.name,
      });
    } catch {
      /* cronologia non critica */
    }
  };

  const create = useMutation({
    mutationFn: async ({
      title,
      content,
      visibility,
      links,
      questStatus,
    }: {
      title: string;
      content: NoteContent;
      visibility: Visibility;
      /** Entità a cui collegare la nota appena creata (una o più). */
      links?: Entity[];
      /** Marca la nota come evento di una quest (stato della missione). */
      questStatus?: string;
    }) => {
      const noteId = await noteService.create({
        title: title.trim(),
        content,
        contentText: richTextToPlainText(content as RichTextValue),
        visibility,
        authorId: me.id,
        authorName: me.name,
        lastEditedBy: me.id,
        lastEditedByName: me.name,
        ...(questStatus ? { questStatus } : {}),
      });
      await log(noteId, "CREATE");
      for (const entity of links ?? []) {
        await noteLinkService.create({
          noteId,
          entityType: entity.type,
          entityId: entity.id,
          entityName: entity.name,
        });
        await log(noteId, "LINK", entity.name);
      }
      return noteId;
    },
    onSuccess: () => {
      invalidate();
      toast.success("Nota salvata");
    },
    onError: (error: Error) =>
      toast.error("Salvataggio non riuscito", { description: error.message }),
  });

  const update = useMutation({
    mutationFn: async ({
      note,
      title,
      content,
      visibility,
      origin = "sheet",
    }: {
      /** La copia da cui è partito chi salva. */
      note: Note;
      title: string;
      content: NoteContent;
      visibility: Visibility;
      origin?: VersionOrigin;
    }) => {
      const diff = await saveAskingOnConflict(
        "note",
        { title: title.trim(), content, visibility },
        note,
        (data, base) =>
          writeNote(
            note.id,
            (current) => {
              const changes = changesFrom(base, data);
              const conflicts = findConflicts(current, base, changes);
              if (conflicts.length > 0) {
                throw new ConflictError(conflicts, changes);
              }
              return changes;
            },
            origin,
            me
          )
      );
      await log(note.id, "EDIT");
      if (note.visibility !== visibility) {
        await log(note.id, "VISIBILITY", visibility);
      }
      return diff;
    },
    onSuccess: (diff, { note }) => {
      invalidate();
      toast.success(
        "Nota aggiornata",
        diff
          ? {
              action: {
                label: "Annulla",
                onClick: () =>
                  restore.mutate({ id: note.id, values: diff.before }),
              },
              duration: 10_000,
            }
          : undefined
      );
    },
    onError: (error: Error) =>
      toast.error("Aggiornamento non riuscito", { description: error.message }),
  });

  /** Riporta i campi indicati ai valori di prima. */
  const restore = useMutation({
    mutationFn: ({
      id,
      values,
    }: {
      id: string;
      values: Record<string, unknown>;
    }) =>
      writeNote(
        id,
        () =>
          new Map(
            Object.entries(values).map(([path, value]) => [path, value ?? ""])
          ),
        "restore",
        me
      ),
    onSuccess: () => {
      invalidate();
      toast.success("Versione precedente ripristinata");
    },
    onError: (error: Error) =>
      toast.error("Ripristino non riuscito", { description: error.message }),
  });

  const remove = useMutation({
    mutationFn: (note: Note) => moveNoteToTrash(note.id),
    onSuccess: () => {
      invalidate();
      void queryClient.invalidateQueries({ queryKey: [TRASH_KEY] });
      toast.success("Nota spostata nel cestino", {
        description: "Si può recuperare dal Libro delle Cronache.",
      });
    },
    onError: (error: Error) =>
      toast.error("Eliminazione non riuscita", { description: error.message }),
  });

  const link = useMutation({
    mutationFn: async ({ note, entity }: { note: Note; entity: Entity }) => {
      const existing = await noteLinkService.list(
        where("noteId", "==", note.id),
        where("entityId", "==", entity.id)
      );
      if (existing.length > 0) return;
      await noteLinkService.create({
        noteId: note.id,
        entityType: entity.type,
        entityId: entity.id,
        entityName: entity.name,
      });
      await log(note.id, "LINK", entity.name);
    },
    onSuccess: () => {
      invalidate();
      toast.success("Nota collegata");
    },
    onError: (error: Error) =>
      toast.error("Collegamento non riuscito", { description: error.message }),
  });

  const unlink = useMutation({
    mutationFn: (link: NoteLink) => noteLinkService.remove(link.id),
    onSuccess: (_data, link) => {
      invalidate();
      void log(link.noteId, "UNLINK", link.entityName);
      toast.success("Collegamento rimosso");
    },
    onError: (error: Error) =>
      toast.error("Rimozione non riuscita", { description: error.message }),
  });

  /**
   * Sincronizza l'evento-quest nel Diario: tiene UNA sola nota-evento per
   * quest (lo stato corrente). Rimuove l'eventuale evento precedente —
   * lasciando intatte le note "vere" collegate alla missione — e ne crea uno
   * nuovo solo se lo stato lo prevede (ACTIVE/COMPLETED/FAILED). Tornando a
   * "Disponibile" l'evento sparisce e basta (niente duplicati).
   */
  const syncQuestEvent = useMutation({
    mutationFn: async ({
      entity,
      status,
    }: {
      entity: Entity;
      status: string;
    }) => {
      // 1. Rimuovi gli eventi-quest già presenti per questa missione.
      const links = await noteLinkService.list(
        where("entityId", "==", entity.id)
      );
      for (const link of links) {
        const note = await noteService.get(link.noteId).catch(() => null);
        if (!note?.questStatus) continue; // solo le note-evento, non quelle scritte
        const noteLinks = await noteLinkService.list(
          where("noteId", "==", note.id)
        );
        await Promise.all(noteLinks.map((l) => noteLinkService.remove(l.id)));
        await noteService.remove(note.id);
      }

      // 2. Crea il nuovo evento se lo stato lo richiede.
      const messages: Record<string, string> = {
        ACTIVE: `La missione «${entity.name}» è iniziata.`,
        COMPLETED: `La missione «${entity.name}» è stata completata.`,
        FAILED: `La missione «${entity.name}» è fallita.`,
      };
      const message = messages[status];
      if (!message) return;
      const noteId = await noteService.create({
        title: message,
        content: message,
        contentText: message,
        visibility: entity.visibility,
        authorId: me.id,
        authorName: me.name,
        lastEditedBy: me.id,
        lastEditedByName: me.name,
        questStatus: status,
      });
      await noteLinkService.create({
        noteId,
        entityType: entity.type,
        entityId: entity.id,
        entityName: entity.name,
      });
      await log(noteId, "CREATE");
    },
    onSuccess: () => invalidate(),
    // Best-effort: non bloccare il cambio di stato della quest.
    onError: () => undefined,
  });

  return { create, update, restore, remove, link, unlink, syncQuestEvent };
}
