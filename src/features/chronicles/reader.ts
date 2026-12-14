"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { deleteField, doc, getDoc, setDoc } from "firebase/firestore";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";

import { useAuth } from "@/features/auth/auth-provider";
import { COLLECTIONS } from "@/lib/constants";
import { db } from "@/lib/firebase/client";

/* ============================================================
 * Ciò che ogni lettore aggiunge al proprio libro: segnalibri, preferiti,
 * note a margine, ultima pagina letta. Sta nell'area personale
 * (`personal_areas/{uid}.tome`), che le Rules aprono solo al proprietario:
 * non tocca né il libro né le schede. I Visitatori non scrivono in
 * archivio: per loro vale il solo browser.
 * ============================================================ */

export interface MarginNote {
  /** Pagina o registrazione a cui è associata. */
  key: string;
  text: string;
  at: number;
}

export interface Reader {
  last: string | null;
  bookmarks: Record<string, { at: number; favorite?: boolean }>;
  notes: Record<string, MarginNote>;
}

const EMPTY: Reader = { last: null, bookmarks: {}, notes: {} };
const READER_KEY = "tome-reader";
const storageKey = (uid: string) => `amberland:tome:${uid}`;

/** Non `crypto.randomUUID`: manca fuori da https, per esempio in rete locale. */
const newId = () =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

type Patch = Record<string, unknown>;

function readLocal(uid: string): Reader {
  try {
    return {
      ...EMPTY,
      ...(JSON.parse(localStorage.getItem(storageKey(uid)) ?? "{}") as Reader),
    };
  } catch {
    return EMPTY;
  }
}

/** Applica una modifica parziale; `null` toglie la voce. */
function merged(reader: Reader, patch: Patch): Reader {
  const next = { ...reader } as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || typeof value !== "object") {
      next[key] = value;
      continue;
    }
    const map = { ...(next[key] as Record<string, unknown>) };
    for (const [id, item] of Object.entries(value)) {
      if (item === null) delete map[id];
      else map[id] = item;
    }
    next[key] = map;
  }
  return next as unknown as Reader;
}

function forFirestore(patch: Patch): Patch {
  return Object.fromEntries(
    Object.entries(patch).map(([key, value]) => [
      key,
      value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value).map(([id, item]) => [id, item ?? deleteField()])
          )
        : value,
    ])
  );
}

export function useReader() {
  const { user, role, canContribute } = useAuth();
  const queryClient = useQueryClient();
  const uid = user?.uid ?? "";
  const queryKey = useMemo(() => [READER_KEY, uid], [uid]);

  const { data } = useQuery({
    queryKey,
    enabled: role !== null && uid !== "",
    queryFn: async (): Promise<Reader> => {
      if (!canContribute) return readLocal(uid);
      const saved = await getDoc(doc(db, COLLECTIONS.personalAreas, uid));
      return { ...EMPTY, ...(saved.data()?.tome as Partial<Reader> | undefined) };
    },
  });

  const { mutate } = useMutation({
    mutationFn: async (patch: Patch) => {
      if (!canContribute) {
        localStorage.setItem(
          storageKey(uid),
          JSON.stringify(merged(readLocal(uid), patch))
        );
        return;
      }
      await setDoc(
        doc(db, COLLECTIONS.personalAreas, uid),
        { userId: uid, tome: forFirestore(patch) },
        { merge: true }
      );
    },
    // Il segno compare subito; se non si salva, torna com'era.
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey });
      const before = queryClient.getQueryData<Reader>(queryKey);
      queryClient.setQueryData<Reader>(queryKey, merged(before ?? EMPTY, patch));
      return { before };
    },
    onError: (error: Error, _patch, context) => {
      queryClient.setQueryData(queryKey, context?.before);
      toast.error("Non salvato", { description: error.message });
    },
  });

  const reader = data ?? EMPTY;

  return {
    ready: data !== undefined,
    reader,
    toggleBookmark: (key: string) =>
      mutate({
        bookmarks: { [key]: reader.bookmarks[key] ? null : { at: Date.now() } },
      }),
    toggleFavorite: (key: string) =>
      mutate({
        bookmarks: {
          [key]: {
            at: reader.bookmarks[key]?.at ?? Date.now(),
            favorite: !reader.bookmarks[key]?.favorite,
          },
        },
      }),
    saveNote: (id: string | null, key: string, text: string) =>
      mutate({
        notes: {
          [id ?? newId()]: { key, text: text.trim(), at: Date.now() },
        },
      }),
    removeNote: (id: string) => {
      const note = reader.notes[id];
      mutate({ notes: { [id]: null } });
      toast.success("Nota tolta", {
        action: {
          label: "Annulla",
          onClick: () => mutate({ notes: { [id]: note } }),
        },
      });
    },
    setLast: useCallback((key: string) => mutate({ last: key }), [mutate]),
  };
}

/** Attesa prima di ricordare la pagina: sfogliando in fretta non si scrive. */
const SETTLE_MS = 3_000;

/** Ricorda il foglio su cui ci si è fermati. */
export function useRememberPage(
  key: string | null,
  current: string | null,
  remember: (key: string) => void
) {
  const saved = useRef(current);
  saved.current = current;
  useEffect(() => {
    if (!key || key === saved.current) return;
    const timer = setTimeout(() => remember(key), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [key, remember]);
}
