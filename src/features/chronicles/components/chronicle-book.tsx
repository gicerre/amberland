"use client";

import { ArrowUp, Feather, Loader2, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/features/auth/auth-provider";
import type { Entity } from "@/types/entities";

import { paginate, sheetBounds, sheetHas, sortItems, type Sheet } from "../book";
import { useBook, usePageMutations } from "../data";
import { positionIn, type Slot } from "../order";
import "../tome.css";
import { ChapterSheet, sheetName } from "./chapter-sheet";
import { PageForm } from "./page-form";
import { TomePage } from "./tome-page";

/** Fogli aggiunti alla vista ogni volta che ci si avvicina al fondo. */
const BATCH = 3;

type Activity =
  | { kind: "edit"; pageId: string }
  | { kind: "new"; slot: Slot }
  | { kind: "move"; page: Entity };

/**
 * Il Libro delle Cronache: pagine scritte a mano e capitoli nati dal
 * mondo, in un'unica sequenza. Si apre sull'ultimo foglio e scorrendo in
 * basso si torna indietro. `?pagina=<id>` lo apre alla pagina o alla voce.
 */
export function ChronicleBook() {
  const { isMaster } = useAuth();
  const router = useRouter();
  const requested = useSearchParams().get("pagina");
  const { data: items, isError, refetch } = useBook();
  const { move } = usePageMutations();
  const [activity, setActivity] = useState<Activity | null>(null);
  const [shown, setShown] = useState(BATCH);
  const afterAll: Slot = { older: items?.at(-1)?.position ?? null, newer: null };

  const draftSlot = activity?.kind === "new" ? activity.slot : null;

  // Dall'ultimo al primo: è l'ordine in cui il libro si scorre. Il foglio in
  // scrittura fa parte della sequenza, così resta al suo posto (e montato)
  // anche se nel frattempo il mondo cambia.
  const backwards = useMemo<Sheet[]>(() => {
    if (!items) return [];
    if (!draftSlot) return paginate(items).reverse();
    const position = draftSlot.newer === null ? Infinity : positionIn(draftSlot, 0);
    return paginate(
      sortItems([...items, { kind: "draft", key: "draft", position }])
    ).reverse();
  }, [items, draftSlot]);

  // Il foglio in scrittura non ha ancora un numero.
  const numbered = backwards.filter((sheet) => sheet.kind !== "draft");
  const total = numbered.length;
  const start = Math.max(
    0,
    requested ? backwards.findIndex((sheet) => sheetHas(sheet, requested)) : 0
  );
  // Il foglio su cui si sta scrivendo non esce mai dalla vista.
  const busyIndex = backwards.findIndex(
    (sheet) =>
      sheet.kind === "draft" ||
      (activity?.kind === "edit" && sheet.key === activity.pageId)
  );
  const end = Math.max(start + shown, busyIndex + 1);
  const visible = backwards.slice(start, end);
  const hasMore = end < backwards.length;
  const nextSheet = start > 0 ? backwards[start - 1] : null;

  useEffect(() => setShown(BATCH), [requested]);

  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // Scorrendo in fretta gli avvisi arrivano a gruppi: conta l'ultimo.
        if (entries.at(-1)?.isIntersecting) setShown((count) => count + BATCH);
      },
      { rootMargin: "900px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
    // `shown` fa ripartire l'osservatore: se il fondo è ancora vicino dopo
    // un'aggiunta, l'evento deve scattare di nuovo.
  }, [hasMore, shown]);

  const canStart = isMaster && activity === null;
  const close = () => setActivity(null);

  const writeNext = () => {
    if (requested) router.replace("/cronache");
    setActivity({ kind: "new", slot: afterAll });
  };

  const moving = activity?.kind === "move" ? activity.page : null;
  const moveHere = (slot: Slot) => (
    <Button
      variant="outline"
      className="min-h-11"
      disabled={move.isPending}
      onClick={() =>
        moving && move.mutate({ page: moving, slot }, { onSuccess: close })
      }
    >
      Metti qui la pagina
    </Button>
  );

  /** Lo spazio fra due fogli (o prima del primo). */
  const seam = (newer: Sheet, older: Sheet | undefined) => {
    const slot: Slot = {
      older: older ? sheetBounds(older).last : null,
      newer: sheetBounds(newer).first,
    };
    const besideItself =
      moving !== null && (newer.key === moving.id || older?.key === moving.id);
    return (
      <div className="tome-seam">
        {canStart && (
          <Button
            variant="ghost"
            className="min-h-11 text-muted-foreground"
            onClick={() => setActivity({ kind: "new", slot })}
          >
            <Plus className="size-4" />
            Inserisci una pagina qui
          </Button>
        )}
        {moving && !besideItself && moveHere(slot)}
      </div>
    );
  };

  const renderSheet = (sheet: Sheet) => {
    if (sheet.kind === "draft") {
      return <PageForm page={null} slot={draftSlot ?? afterAll} onClose={close} />;
    }
    if (activity?.kind === "edit" && sheet.kind === "page" && activity.pageId === sheet.key) {
      return <PageForm page={sheet.page} slot={afterAll} onClose={close} />;
    }
    const number = total - numbered.indexOf(sheet);
    if (sheet.kind === "register") {
      return <ChapterSheet sheet={sheet} number={number} total={total} />;
    }
    return (
      <TomePage
        page={sheet.page}
        number={number}
        total={total}
        canWrite={isMaster}
        onEdit={
          canStart
            ? () => setActivity({ kind: "edit", pageId: sheet.key })
            : undefined
        }
        onMove={
          canStart
            ? () => setActivity({ kind: "move", page: sheet.page })
            : undefined
        }
      />
    );
  };

  return (
    <div className="tome mx-auto max-w-5xl">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-heading text-2xl font-semibold tracking-wide sm:text-3xl">
          Cronache
        </h1>
        {canStart && total > 0 && (
          <Button onClick={writeNext}>
            <Feather className="size-4" />
            Nuova pagina
          </Button>
        )}
      </header>

      {moving && (
        <div role="status" className="tome-moving">
          <p className="min-w-0 flex-1">
            Scorri e scegli il nuovo posto di «{moving.name}».
          </p>
          {move.isPending && <Loader2 className="size-4 animate-spin" />}
          <Button variant="ghost" className="min-h-11" onClick={close}>
            Annulla
          </Button>
        </div>
      )}

      {!items ? (
        isError ? (
          <div className="py-16 text-center">
            <p className="text-muted-foreground">
              Non riesco ad aprire il libro. Controlla la connessione.
            </p>
            <Button variant="outline" className="mt-4" onClick={() => void refetch()}>
              Riprova
            </Button>
          </div>
        ) : (
          <Skeleton className="h-[70svh] w-full rounded-sm bg-muted/60" />
        )
      ) : backwards.length === 0 ? (
        <div className="tome-sheet flex min-h-[50svh] flex-col items-center justify-center gap-5 text-center">
          <p className="tome-subtitle">
            Il libro è ancora bianco. La storia comincerà qui.
          </p>
          {isMaster && (
            <button
              type="button"
              className="tome-action tome-action-primary"
              onClick={writeNext}
            >
              <Feather className="size-4" />
              Scrivi la prima pagina
            </button>
          )}
        </div>
      ) : (
        <>
          {nextSheet && (
            <nav
              aria-label="Pagine successive"
              className="mb-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-sm"
            >
              <Link
                href={`/cronache?pagina=${encodeURIComponent(nextSheet.key)}`}
                className="flex min-h-11 items-center gap-2 text-foreground underline-offset-4 hover:underline"
              >
                <ArrowUp className="size-4" />
                Pagina successiva
                {nextSheet.kind === "page" && `: ${nextSheet.page.name}`}
                {nextSheet.kind === "register" && `: ${sheetName(nextSheet)}`}
              </Link>
              {start > 1 && (
                <Link
                  href="/cronache"
                  className="flex min-h-11 items-center text-muted-foreground underline-offset-4 hover:underline"
                >
                  Vai all&rsquo;ultima pagina
                </Link>
              )}
            </nav>
          )}

          {moving && start === 0 && backwards[0].key !== moving.id && (
            <div className="tome-seam">{moveHere(afterAll)}</div>
          )}

          {visible.map((sheet, index) => {
            const older = backwards[start + index + 1];
            return (
              <div key={sheet.key}>
                {renderSheet(sheet)}
                {(older || isMaster) && seam(sheet, older)}
              </div>
            );
          })}

          <div ref={sentinelRef} aria-hidden />
        </>
      )}
    </div>
  );
}
