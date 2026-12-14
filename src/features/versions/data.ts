"use client";

import { useQuery } from "@tanstack/react-query";
import { collection, getDocs, query, where } from "firebase/firestore";

import { useAuth } from "@/features/auth/auth-provider";
import { COLLECTIONS } from "@/lib/constants";
import { db } from "@/lib/firebase/client";
import type { Version } from "@/types/versions";

export const VERSIONS_KEY = "versions";

/** Le modifiche a un contenuto, dalla più recente. */
export function useVersions(targetId: string) {
  const { isMaster, user, role } = useAuth();
  const uid = user?.uid ?? "";
  return useQuery({
    queryKey: [VERSIONS_KEY, targetId, isMaster, uid],
    enabled: role !== null,
    staleTime: 0,
    queryFn: async (): Promise<Version[]> => {
      const found = await getDocs(
        query(
          collection(db, COLLECTIONS.versions),
          where("targetId", "==", targetId),
          ...(isMaster ? [] : [where("ownerId", "==", uid)])
        )
      );
      return found.docs
        .map((item) => ({ ...item.data(), id: item.id }) as Version)
        .sort(
          (a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)
        );
    },
  });
}

/**
 * Il contenuto com'era prima della modifica `index`: di ogni campo toccato
 * da allora in poi, il valore più antico.
 */
export function stateBefore(
  versions: Version[],
  index: number
): Record<string, unknown> {
  return Object.assign(
    {},
    ...versions.slice(0, index + 1).map((version) => version.before)
  );
}

/** Come sono oggi gli stessi campi. */
export function stateNow(
  versions: Version[],
  index: number
): Record<string, unknown> {
  return Object.assign(
    {},
    ...versions
      .slice(0, index + 1)
      .reverse()
      .map((version) => version.after)
  );
}
