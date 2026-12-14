"use client";

import {
  collection,
  doc,
  serverTimestamp,
  type Transaction,
} from "firebase/firestore";

import { COLLECTIONS } from "@/lib/constants";
import { auth, db } from "@/lib/firebase/client";
import type { VersionOrigin } from "@/types/versions";

import { contentDiff, type ContentDiff, type VersionedType } from "./content";

/** Chi sta scrivendo; il nome utente è la parte locale dell'email interna. */
export function currentActor(): { byId: string; byName: string } {
  const user = auth.currentUser;
  return { byId: user?.uid ?? "", byName: user?.email?.split("@")[0] ?? "" };
}

/**
 * Registra la modifica nella stessa transazione che la scrive: un testo non
 * può sparire senza che il precedente sia conservato.
 */
export function recordVersion(
  tx: Transaction,
  target: { id: string; type: VersionedType; ownerId: string },
  before: object,
  after: object,
  origin: VersionOrigin
): ContentDiff | null {
  const diff = contentDiff(target.type, before, after);
  if (!diff) return null;
  tx.set(doc(collection(db, COLLECTIONS.versions)), {
    targetId: target.id,
    type: target.type,
    ...diff,
    origin,
    ownerId: target.ownerId,
    ...currentActor(),
    createdAt: serverTimestamp(),
  });
  return diff;
}
