"use client";

import { createContext, useContext, type ReactNode } from "react";

import type { VersionedType } from "@/features/versions/content";
import type { TomeChapter } from "@/types/chronicles";

import type { BookRecord, PageItem } from "../book";
import type { useReader } from "../reader";

/** Ciò che ogni foglio può chiedere al libro che lo contiene. */
export interface TomeTools {
  /** In lettura i comandi di modifica non ci sono. */
  reading: boolean;
  isMaster: boolean;
  /** Si sta già scrivendo altrove: una modifica alla volta. */
  busy: boolean;
  /** Chiave di ciò che si sta modificando. */
  editing: string | null;
  canEdit: (item: PageItem | BookRecord) => boolean;
  edit: (item: PageItem | BookRecord) => void;
  stopEditing: () => void;
  /** Comincia a spostare: il nuovo posto si sceglie dall'elenco o sul libro. */
  move: (item: PageItem | BookRecord) => void;
  /** Riporta una registrazione nel punto in cui è accaduta. */
  putBack: (item: BookRecord) => void;
  /** Mentre si sposta qualcosa: il posto fra due voci dello stesso foglio. */
  dropBetween: (olderKey: string, newerKey: string) => ReactNode;
  openHistory: (target: { id: string; type: VersionedType; name: string }) => void;
  /** Indirizzo di una pagina, restando nella modalità in cui si è. */
  hrefOf: (key: string) => string;
  chapters: TomeChapter[];
  chapterOf: (key: string) => string | null;
  reader: ReturnType<typeof useReader>;
}

const TomeContext = createContext<TomeTools | null>(null);

export const TomeProvider = TomeContext.Provider;

export function useTome(): TomeTools {
  const tools = useContext(TomeContext);
  if (!tools) throw new Error("useTome va usato dentro il libro");
  return tools;
}
