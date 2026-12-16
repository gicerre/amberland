"use client";

import { Suspense } from "react";

import { RelationshipMap } from "@/features/graph/components/relationship-map";

/**
 * Mappa delle Relazioni: area di lavoro a tutto schermo dentro la cornice
 * dell'app. Parametri facoltativi: ?focus=<id entità>&mode=<modalità>.
 */
export default function GraphPage() {
  return (
    <Suspense fallback={null}>
      <RelationshipMap />
    </Suspense>
  );
}
