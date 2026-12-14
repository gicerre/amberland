"use client";

import {
  ArrowUp,
  ArrowUpDown,
  BookMarked,
  BookOpen,
  Download,
  Feather,
  List,
  Loader2,
  Plus,
  Search,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/features/auth/auth-provider";
import { useMyCharacters } from "@/features/characters/data";
import { HistoryDialog } from "@/features/versions/history-dialog";
import type { TomeChapter } from "@/types/chronicles";

import {
  followersOf,
  itemName,
  sortItems,
  type BookItem,
  type BookRecord,
  type PageItem,
} from "../book";
import { useChapterMutations, useChapters } from "../chapters-data";
import { useBook, usePageMutations } from "../data";
import { clearHighlight, findOnSheet } from "../locate";
import { positionIn } from "../order";
import { useReader, useRememberPage } from "../reader";
import { buildSearchIndex, NO_FILTERS, type Hit } from "../search";
import {
  chapterByKey,
  layBook,
  openingKey,
  pointsOf,
  sheetHas,
  sheetKeys,
  slotBetween,
  type BookSlot,
  type Point,
  type Sheet,
} from "../sheets";
import "../tome.css";
import { ChapterSheet, registerName } from "./chapter-sheet";
import { Companion, type CompanionTab, type SearchState } from "./companion";
import { ItemPickerDialog } from "./item-picker";
import { ChapterForm, OpeningPage, type ContentsLine } from "./opening-page";
import { OrderPanel, type OrderLine } from "./order-panel";
import { PageForm } from "./page-form";
import { ReadingMode } from "./reading-mode";
import { TomeProvider, type TomeTools } from "./tome-context";
import { TomePage } from "./tome-page";

const ExportDialog = dynamic(
  () => import("./export-dialog").then((module) => module.ExportDialog),
  { ssr: false }
);

/** Fogli aggiunti alla vista ogni volta che ci si avvicina al fondo. */
const BATCH = 3;
/** Quanto aspettare che il testo del foglio sia a schermo, per trovarvi un punto. */
const REVEAL_TRIES = 50;
const REVEAL_EVERY_MS = 100;

type Moving =
  | {
      kind: "item";
      item: PageItem | BookRecord;
      /** Gli avvenimenti successivi della stessa voce, e se vengono con lei. */
      followers: BookRecord[];
      together: boolean;
    }
  | { kind: "chapter"; chapter: TomeChapter };

type Activity =
  | { kind: "edit"; item: PageItem | BookRecord }
  | { kind: "new-page" | "new-chapter"; slot: BookSlot }
  | { kind: "move"; target: Moving };

const movingKey = (moving: Moving) =>
  moving.kind === "item" ? moving.item.key : openingKey(moving.chapter.id);

const movingKeys = (moving: Moving) =>
  moving.kind === "item" && moving.together
    ? [moving.item, ...moving.followers].map(({ key }) => key)
    : [movingKey(moving)];

function sheetName(sheet: Sheet): string {
  if (sheet.kind === "page") return sheet.item.page.name;
  if (sheet.kind === "opening") return sheet.chapter.title;
  return sheet.kind === "register" ? registerName(sheet) : "";
}

const isItem = (item: BookItem): item is PageItem | BookRecord =>
  item.kind !== "draft";

/**
 * Il Libro delle Cronache: pagine scritte a mano e registrazioni nate dal
 * mondo, in un'unica sequenza che si può raccogliere in capitoli. Si apre
 * sull'ultimo foglio e scorrendo si torna indietro. `?pagina=<chiave>` lo
 * apre a una pagina o a una voce; `?lettura=1` lo apre da sfogliare.
 */
export function ChronicleBook() {
  const { isMaster, canContribute, user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const requested = params.get("pagina");
  const reading = params.get("lettura") === "1";

  const { data: items, isError, refetch } = useBook();
  const { data: chapterData, isError: chaptersFailed } = useChapters();
  // Senza capitoli il libro si legge lo stesso, nella sua sequenza.
  const chapters = useMemo(() => chapterData ?? [], [chapterData]);
  const loaded = items !== undefined && (chapterData !== undefined || chaptersFailed);
  const { data: myCharacters } = useMyCharacters();
  const { move } = usePageMutations();
  const { create: createChapter, edit: editChapter, collect } = useChapterMutations();
  const reader = useReader();

  const [activity, setActivity] = useState<Activity | null>(null);
  const [shown, setShown] = useState(BATCH);
  const [tab, setTab] = useState<CompanionTab | null>(null);
  const [search, setSearch] = useState<SearchState>({
    query: "",
    filters: NO_FILTERS,
  });
  const [history, setHistory] = useState<
    Parameters<TomeTools["openHistory"]>[0] | null
  >(null);
  const [collecting, setCollecting] = useState<TomeChapter | null>(null);
  const [exporting, setExporting] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const close = () => setActivity(null);

  /* ── I fogli ── */

  const draftSlot =
    activity?.kind === "new-page" || activity?.kind === "new-chapter"
      ? activity.slot
      : null;
  const edited = activity?.kind === "edit" ? activity.item : null;

  // Il foglio in scrittura fa parte della sequenza, così resta al suo posto
  // (e montato) anche se nel frattempo il mondo cambia.
  const sheets = useMemo<Sheet[]>(() => {
    if (!items || !loaded) return [];
    const all: BookItem[] = [...items];
    if (edited && !all.some((item) => item.key === edited.key)) all.push(edited);
    if (draftSlot) {
      all.push({
        kind: "draft",
        key: "draft",
        position: draftSlot.newer === null ? Infinity : positionIn(draftSlot, 0),
        chapterId: draftSlot.chapterId,
      });
    }
    return layBook(all, chapters, { keepEmpty: isMaster, alone: edited?.key });
  }, [items, loaded, chapters, draftSlot, edited, isMaster]);

  // Il foglio in scrittura non ha ancora un numero.
  const numbered = useMemo(
    () => sheets.filter((sheet) => sheet.kind !== "draft"),
    [sheets]
  );
  const total = numbered.length;
  const numbers = useMemo(() => {
    const found = new Map<string, number>();
    numbered.forEach((sheet, index) =>
      sheetKeys(sheet).forEach((key) => found.set(key, index + 1))
    );
    return found;
  }, [numbered]);

  const searchIndex = useMemo(
    () => buildSearchIndex((items ?? []).filter(isItem)),
    [items]
  );
  const names = useMemo(
    () => new Map(searchIndex.map((entry) => [entry.key, entry.name])),
    [searchIndex]
  );
  const homes = useMemo(() => chapterByKey(chapters), [chapters]);

  /* ── In scorrimento: dall'ultimo foglio al primo ── */

  const backwards = useMemo(() => [...sheets].reverse(), [sheets]);
  const start = Math.max(
    0,
    requested ? backwards.findIndex((sheet) => sheetHas(sheet, requested)) : 0
  );
  // Il foglio su cui si sta scrivendo non esce mai dalla vista.
  const busyIndex = backwards.findIndex(
    (sheet) =>
      sheet.kind === "draft" || (edited !== null && sheetHas(sheet, edited.key))
  );
  const end = Math.max(start + shown, busyIndex + 1);
  const visible = backwards.slice(start, end);
  const hasMore = end < backwards.length;
  const nextSheet = start > 0 ? backwards[start - 1] : null;

  useEffect(() => setShown(BATCH), [requested]);

  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore || reading) return;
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
  }, [hasMore, shown, reading]);

  /* ── Da sfogliare ── */

  const last = reader.reader.last;
  const indexOf = (key: string | null) =>
    key ? numbered.findIndex((sheet) => sheetHas(sheet, key)) : -1;
  // Senza una pagina richiesta si riprende da dove si era rimasti: il segno
  // si legge all'apertura, poi comanda l'indirizzo.
  const [resumeAt, setResumeAt] = useState<string | null>(null);
  const readerReady = reader.ready;
  useEffect(() => {
    if (!reading) setResumeAt(null);
    else if (readerReady) setResumeAt((current) => current ?? last);
  }, [reading, readerReady, last]);
  const leafIndex = Math.max(0, indexOf(requested ?? resumeAt));
  const leaf = reading && (requested || readerReady) ? numbered[leafIndex] : undefined;

  const hrefOf = useCallback(
    (key: string) =>
      `/cronache?${reading ? "lettura=1&" : ""}pagina=${encodeURIComponent(key)}`,
    [reading]
  );
  const turnTo = (sheet: Sheet | undefined) =>
    sheet && (() => router.replace(hrefOf(sheet.key), { scroll: false }));

  /* ── Dove si sta leggendo ── */

  const [inView, setInView] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const ready = total > 0;
  useEffect(() => {
    if (reading || !ready) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      setScrolled(window.scrollY > 500);
      const middle = window.innerHeight / 2;
      for (const element of document.querySelectorAll<HTMLElement>("[data-sheet]")) {
        const { top, bottom } = element.getBoundingClientRect();
        if (top <= middle && bottom >= middle) {
          setInView(element.dataset.sheet ?? null);
          return;
        }
      }
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(measure);
    };
    // Solo quando si scorre: aprire il libro non sposta il segno.
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [reading, ready]);
  useRememberPage(reading ? (leaf?.key ?? null) : inView, last, reader.setLast);

  /* ── Aprire nel punto esatto ── */

  const [target, setTarget] = useState<{ key: string; hit?: Hit } | null>(null);
  useEffect(() => {
    setTarget((current) => {
      if (!requested) return null;
      return current?.key === requested ? current : { key: requested };
    });
  }, [requested]);

  useEffect(() => {
    clearHighlight();
    // Finché l'indirizzo non è cambiato i fogli sono ancora quelli di prima.
    if (!target || !ready || target.key !== requested) return;
    let tries = 0;
    const find = () => {
      const scope = document.querySelector(reading ? ".tome-reader" : ".tome-book");
      const root = scope?.querySelector<HTMLElement>(
        `[data-item="${CSS.escape(target.key)}"]`
      );
      if (!root) return false;
      const range = target.hit ? findOnSheet(root, target.hit) : null;
      if (range) {
        range.startContainer.parentElement?.scrollIntoView({ block: "center" });
        return true;
      }
      if (target.hit && tries < REVEAL_TRIES) return false;
      root.scrollIntoView({ block: "start" });
      return true;
    };
    // Il testo dei fogli arriva un attimo dopo: si riprova finché c'è.
    const timer = setInterval(() => {
      tries++;
      if (find() || tries >= REVEAL_TRIES) clearInterval(timer);
    }, REVEAL_EVERY_MS);
    // Chi comincia a scorrere da sé non va riportato indietro.
    const stop = () => clearInterval(timer);
    window.addEventListener("wheel", stop, { passive: true, once: true });
    window.addEventListener("touchmove", stop, { passive: true, once: true });
    return () => {
      stop();
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
    };
  }, [target, requested, ready, reading]);
  useEffect(() => clearHighlight, []);

  const openAt = (key: string, hit?: Hit) => {
    setTab(null);
    setTarget({ key, hit });
    router.push(hrefOf(key), { scroll: false });
  };

  /* ── Scrivere ── */

  const busy = activity !== null;
  const canStart = isMaster && !busy;
  const newest = sheets.at(-1);
  const afterAll = slotBetween(newest && pointsOf(newest).at(-1), undefined);
  const moving = activity?.kind === "move" ? activity.target : null;

  const writeNext = () => {
    if (requested) router.replace("/cronache");
    setActivity({ kind: "new-page", slot: afterAll });
  };

  const canEdit = (item: PageItem | BookRecord): boolean => {
    if (isMaster) {
      // Un oggetto senza scheda e non più posseduto esiste solo nel registro.
      return item.kind !== "acquisition" || Boolean(item.sourceId ?? item.itemId);
    }
    if (!canContribute) return false;
    switch (item.kind) {
      case "note":
        return item.note.authorId === user?.uid;
      case "acquisition":
        return !item.sourceId && Boolean(item.itemId);
      case "declaration":
      case "milestone":
        return (
          item.source.type === "quest" ||
          (myCharacters ?? []).some(({ id }) => id === item.source.id)
        );
      default:
        return false;
    }
  };

  /* ── Riordinare ── */

  const points = useMemo(() => numbered.flatMap(pointsOf), [numbered]);
  const pointByKey = useMemo(
    () => new Map(points.map((point) => [point.key, point])),
    [points]
  );

  const orderLines = useMemo<OrderLine[]>(() => {
    if (!ordering) return [];
    const entries = new Map(searchIndex.map((entry) => [entry.key, entry]));
    const byKey = new Map(chapters.map((item) => [openingKey(item.id), item]));
    return points
      .map((point) => {
        const chapter = byKey.get(point.key);
        const entry = entries.get(point.key);
        const nested = point.chapterId !== point.rootId;
        return {
          point,
          name: chapter?.title ?? entry?.name ?? "",
          rubric: chapter
            ? nested
              ? "Sezione"
              : "Capitolo"
            : entry?.manual
              ? "Pagina scritta a mano"
              : (entry?.rubric ?? ""),
          number: numbers.get(point.key) ?? 0,
          depth: (nested ? 1 : 0) + (point.chapterId && !chapter ? 1 : 0),
        };
      })
      .reverse();
  }, [ordering, points, searchIndex, chapters, numbers]);

  // Si parte dall'elenco: il posto giusto è spesso a molte pagine da qui.
  const startMoving = (target: Moving) => {
    setActivity({ kind: "move", target });
    setOrdering(true);
  };

  const moveItem = (item: PageItem | BookRecord) => {
    const followers = followersOf(items ?? [], item);
    // Insieme solo se stanno già di seguito: un seguito sparso per il libro
    // racconta momenti diversi, e lì deve restare se non si chiede altro.
    const places = [item, ...followers].map(({ key }) =>
      points.findIndex((point) => point.key === key)
    );
    const together =
      followers.length > 0 &&
      Math.max(...places) - Math.min(...places) === followers.length;
    startMoving({ kind: "item", item, followers, together });
  };

  const pick = (key: string) => {
    const chapter = chapters.find(({ id }) => openingKey(id) === key);
    const item = items?.filter(isItem).find((candidate) => candidate.key === key);
    if (chapter) startMoving({ kind: "chapter", chapter });
    else if (item) moveItem(item);
  };

  /** Se ciò che si sposta può stare qui; accanto a sé non andrebbe altrove. */
  const canDrop = (older: Point | undefined, newer: Point | undefined) => {
    if (!moving) return false;
    const slot = slotBetween(older, newer);
    if (moving.kind === "chapter") {
      const { id } = moving.chapter;
      return slot.chapterId === null && newer?.rootId !== id && older?.rootId !== id;
    }
    const keys = movingKeys(moving);
    const own = (point: Point | undefined) => !!point && keys.includes(point.key);
    if (own(older) && own(newer)) return false;
    return (
      (!own(older) && !own(newer)) ||
      slot.chapterId !== (homes.get(movingKey(moving)) ?? null)
    );
  };

  const homeOf = (key: string) => homes.get(key) ?? null;

  const drop = (slot: BookSlot) => {
    if (!moving) return;
    const done = {
      onSuccess: () => {
        close();
        openAt(movingKey(moving));
      },
    };
    if (moving.kind === "item") {
      const { item, followers, together } = moving;
      const group = sortItems([item, ...(together ? followers : [])]).filter(isItem);
      move.mutate({ items: group, slot, homeOf }, done);
    } else {
      editChapter.mutate(
        {
          id: moving.chapter.id,
          changes: { position: positionIn(slot, Date.now()) },
        },
        done
      );
    }
  };
  const dropping = move.isPending || editChapter.isPending;

  const tools: TomeTools = {
    reading,
    isMaster,
    busy,
    editing: edited?.key ?? null,
    canEdit,
    edit: (item) => setActivity({ kind: "edit", item }),
    stopEditing: close,
    move: moveItem,
    putBack: (item) =>
      move.mutate(
        {
          items: [
            item,
            ...followersOf(items ?? [], item).filter(({ placed }) => placed),
          ],
          slot: null,
          homeOf,
        },
        { onSuccess: () => openAt(item.key) }
      ),
    dropBetween: (olderKey, newerKey) => {
      const older = pointByKey.get(olderKey);
      const newer = pointByKey.get(newerKey);
      return (
        canDrop(older, newer) && (
          <div className="tome-seam">{moveHere(slotBetween(older, newer))}</div>
        )
      );
    },
    openHistory: setHistory,
    hrefOf,
    chapters,
    chapterOf: homeOf,
    reader,
  };

  const moveHere = (slot: BookSlot) => (
    <Button
      variant="outline"
      className="min-h-11"
      disabled={dropping}
      onClick={() => drop(slot)}
    >
      {moving?.kind === "chapter" ? "Metti qui il capitolo" : "Metti qui"}
    </Button>
  );

  /** Lo spazio fra due fogli (o prima del primo). */
  const seam = (newer: Sheet | undefined, older: Sheet | undefined) => {
    const newerPoint = newer && pointsOf(newer)[0];
    const olderPoint = older && pointsOf(older).at(-1);
    const slot = slotBetween(olderPoint, newerPoint);
    return (
      <div className="tome-seam">
        {canStart && (
          <>
            <Button
              variant="ghost"
              className="min-h-11 text-muted-foreground"
              onClick={() => setActivity({ kind: "new-page", slot })}
            >
              <Plus className="size-4" />
              Inserisci una pagina qui
            </Button>
            {slot.chapterId === null && (
              <Button
                variant="ghost"
                className="min-h-11 text-muted-foreground"
                onClick={() => setActivity({ kind: "new-chapter", slot })}
              >
                <BookMarked className="size-4" />
                Apri un capitolo qui
              </Button>
            )}
          </>
        )}
        {canDrop(olderPoint, newerPoint) && moveHere(slot)}
      </div>
    );
  };

  const contentsOf = (sheet: Sheet): ContentsLine[] => {
    if (sheet.kind !== "opening") return [];
    const isRoot = sheet.chapterId === sheet.rootId;
    return numbered.flatMap((other) => {
      if (other === sheet || other.rootId !== sheet.rootId) return [];
      if (other.kind === "opening") {
        return isRoot
          ? [
              {
                key: other.key,
                name: other.chapter.title,
                number: numbers.get(other.key) ?? 0,
              },
            ]
          : [];
      }
      if (other.chapterId !== sheet.chapterId) return [];
      return sheetKeys(other).map((key) => ({
        key,
        name: names.get(key) ?? "",
        number: numbers.get(key) ?? 0,
      }));
    });
  };

  const renderSheet = (sheet: Sheet) => {
    if (sheet.kind === "draft") {
      if (activity?.kind === "new-chapter") {
        return (
          <ChapterForm
            initial={{ title: "", subtitle: "" }}
            kind="capitolo"
            saving={createChapter.isPending}
            onSave={(draft) =>
              createChapter.mutate(
                {
                  draft,
                  position: positionIn(activity.slot, Date.now()),
                  parentId: null,
                },
                { onSuccess: close }
              )
            }
            onClose={close}
          />
        );
      }
      return <PageForm page={null} slot={draftSlot ?? afterAll} onClose={close} />;
    }
    const number = numbers.get(sheet.key) ?? 0;
    if (sheet.kind === "register") {
      return <ChapterSheet sheet={sheet} number={number} total={total} />;
    }
    if (sheet.kind === "opening") {
      return (
        <OpeningPage
          sheet={sheet}
          number={number}
          total={total}
          contents={contentsOf(sheet)}
          onMove={(chapter) =>
            startMoving({ kind: "chapter", chapter })
          }
          onCollect={setCollecting}
        />
      );
    }
    if (edited?.key === sheet.key) {
      return <PageForm page={sheet.item.page} slot={afterAll} onClose={close} />;
    }
    return <TomePage item={sheet.item} number={number} total={total} />;
  };

  const resume =
    !requested && last && backwards[0] && !sheetHas(backwards[0], last)
      ? numbered[indexOf(last)]
      : undefined;
  const companionButtons = (
    <>
      <Button variant="ghost" className="min-h-11 max-sm:px-2" onClick={() => setTab("index")}>
        <List className="size-4" />
        Indice
      </Button>
      <Button variant="ghost" className="min-h-11 max-sm:px-2" onClick={() => setTab("search")}>
        <Search className="size-4" />
        Cerca
      </Button>
    </>
  );

  return (
    <TomeProvider value={tools}>
      <div className="tome tome-book mx-auto max-w-5xl">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <h1 className="font-heading text-2xl font-semibold tracking-wide sm:text-3xl">
            Cronache
          </h1>
          {total > 0 && (
            <div className="flex flex-wrap items-center gap-y-2 max-sm:-mx-2 sm:gap-x-2">
              {companionButtons}
              {!busy && (
                <>
                  <Button asChild variant="ghost" className="min-h-11 max-sm:px-2">
                    <Link
                      href={`/cronache?lettura=1${
                        requested ? `&pagina=${encodeURIComponent(requested)}` : ""
                      }`}
                      scroll={false}
                    >
                      <BookOpen className="size-4" />
                      Leggi
                    </Link>
                  </Button>
                  <Button
                    variant="ghost"
                    className="min-h-11 max-sm:px-2"
                    onClick={() => setExporting(true)}
                  >
                    <Download className="size-4" />
                    Esporta
                  </Button>
                </>
              )}
              {canStart && (
                <>
                  <Button
                    variant="ghost"
                    className="min-h-11 max-sm:px-2"
                    onClick={() => setOrdering(true)}
                  >
                    <ArrowUpDown className="size-4" />
                    Riordina
                  </Button>
                  <Button className="min-h-11" onClick={writeNext}>
                    <Feather className="size-4" />
                    Nuova pagina
                  </Button>
                </>
              )}
            </div>
          )}
        </header>

        {moving && (
          <div role="status" className="tome-moving">
            <p className="min-w-0 flex-1">
              Scegli il nuovo posto di «
              {moving.kind === "item" ? itemName(moving.item) : moving.chapter.title}».
            </p>
            {dropping && <Loader2 className="size-4 animate-spin" />}
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => setOrdering(true)}
            >
              <List className="size-4" />
              Dall&rsquo;elenco
            </Button>
            <Button variant="ghost" className="min-h-11" onClick={close}>
              Annulla
            </Button>
          </div>
        )}

        {!loaded ? (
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
          // Mentre si sfoglia, la vista a scorrimento non serve.
          !reading && (
            <>
              {(nextSheet || resume) && (
                <nav
                  aria-label="Altre pagine"
                  className="mb-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-sm"
                >
                  {nextSheet && (
                    <Link
                      href={hrefOf(nextSheet.key)}
                      className="flex min-h-11 items-center gap-2 text-foreground underline-offset-4 hover:underline"
                    >
                      <ArrowUp className="size-4" />
                      Pagina successiva
                      {nextSheet.kind !== "draft" && `: ${sheetName(nextSheet)}`}
                    </Link>
                  )}
                  {start > 1 && (
                    <Link
                      href="/cronache"
                      className="flex min-h-11 items-center text-muted-foreground underline-offset-4 hover:underline"
                    >
                      Vai all&rsquo;ultima pagina
                    </Link>
                  )}
                  {resume && (
                    <Link
                      href={hrefOf(resume.key)}
                      className="flex min-h-11 items-center text-muted-foreground underline-offset-4 hover:underline"
                    >
                      Riprendi da «{sheetName(resume)}»
                    </Link>
                  )}
                </nav>
              )}

              {moving && start === 0 && seam(undefined, backwards[0])}

              {visible.map((sheet, index) => {
                const older = backwards[start + index + 1];
                return (
                  <div key={sheet.key} data-sheet={sheet.key}>
                    {renderSheet(sheet)}
                    {(older || isMaster) && seam(sheet, older)}
                  </div>
                );
              })}

              <div ref={sentinelRef} aria-hidden />
              {scrolled && !busy && (
                <div className="tome-float">{companionButtons}</div>
              )}
            </>
          )
        )}
      </div>

      {leaf && (
        <ReadingMode
          sheetKey={leaf.key}
          onPrevious={turnTo(numbered[leafIndex - 1])}
          onNext={turnTo(numbered[leafIndex + 1])}
          onIndex={() => setTab("index")}
          onSearch={() => setTab("search")}
          onClose={() =>
            router.push(`/cronache?pagina=${encodeURIComponent(leaf.key)}`, {
              scroll: false,
            })
          }
        >
          {renderSheet(leaf)}
        </ReadingMode>
      )}

      <Companion
        tab={tab}
        onTab={setTab}
        entries={searchIndex}
        numbers={numbers}
        search={search}
        onSearch={setSearch}
        onOpen={openAt}
      />

      {ordering && (
        <OrderPanel
          lines={orderLines}
          moving={moving && movingKeys(moving)}
          followers={
            moving?.kind === "item" && moving.followers.length > 0
              ? { count: moving.followers.length, together: moving.together }
              : null
          }
          onTogether={(together) => {
            if (moving?.kind === "item") {
              setActivity({ kind: "move", target: { ...moving, together } });
            }
          }}
          pending={dropping}
          canDrop={canDrop}
          onPick={pick}
          onDrop={drop}
          onCancel={close}
          onClose={() => setOrdering(false)}
        />
      )}
      {history && <HistoryDialog target={history} onClose={() => setHistory(null)} />}
      {exporting && items && (
        <ExportDialog
          items={items.filter(isItem)}
          chapters={chapters}
          entries={searchIndex}
          isMaster={isMaster}
          onClose={() => setExporting(false)}
        />
      )}
      {collecting && (
        <ItemPickerDialog
          title={`Pagine di «${collecting.title}»`}
          entries={[...searchIndex].reverse()}
          initial={collecting.members.filter((key) => names.has(key))}
          saving={collect.isPending}
          noteOf={(entry) => {
            const home = homes.get(entry.key);
            const chapter = chapters.find(({ id }) => id === home);
            return chapter && home !== collecting.id ? `ora in «${chapter.title}»` : "";
          }}
          onSave={(keys) =>
            collect.mutate(
              {
                chapter: collecting,
                chapters,
                // Ciò che è nel cestino resta assegnato: recuperato, torna qui.
                members: [
                  ...keys,
                  ...collecting.members.filter((key) => !names.has(key)),
                ],
              },
              {
                onSuccess: () => {
                  setCollecting(null);
                  // Le pagine raccolte allontanano il titolo: lo si ritrova.
                  openAt(openingKey(collecting.id));
                },
              }
            )
          }
          onClose={() => setCollecting(null)}
        />
      )}
    </TomeProvider>
  );
}
