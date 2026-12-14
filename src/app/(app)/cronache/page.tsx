"use client";

import { Suspense } from "react";

import { LoadingScreen } from "@/components/shared/loading-screen";
import { ChronicleBook } from "@/features/chronicles/components/chronicle-book";

/** Cronache: il libro della storia del mondo (docs/CRONACHE.md). */
export default function ChroniclesPage() {
  // La pagina aperta sta nell'URL (useSearchParams → Suspense).
  return (
    <Suspense fallback={<LoadingScreen className="min-h-[60svh]" />}>
      <ChronicleBook />
    </Suspense>
  );
}
