"use client";

import {
  Loader2,
  MessageSquareText,
  RotateCcw,
  Search,
  SquareArrowOutUpRight,
  Star,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
  Sheet as Drawer,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { ENTITY_REGISTRY } from "@/features/entities/registry";
import { useAuth } from "@/features/auth/auth-provider";
import { useTrash, useTrashMutations } from "@/features/trash/data";
import type { TrashEntry } from "@/types/versions";

import type { BookCategory } from "../book";
import { CATEGORY_LABELS, CATEGORY_ORDER } from "../categories";
import {
  NO_FILTERS,
  searchBook,
  type Hit,
  type Range,
  type SearchEntry,
  type SearchFilters,
} from "../search";
import { openingKey, sectionsOf } from "../sheets";
import { useTome } from "./tome-context";

export type CompanionTab = "index" | "search" | "marks" | "trash";

export interface SearchState {
  query: string;
  filters: SearchFilters;
}

interface CompanionProps {
  tab: CompanionTab | null;
  onTab: (tab: CompanionTab | null) => void;
  entries: SearchEntry[];
  /** Numero di pagina di ogni pagina, registrazione e capitolo. */
  numbers: Map<string, number>;
  search: SearchState;
  onSearch: (search: SearchState) => void;
  onOpen: (key: string, hit?: Hit) => void;
}

/**
 * Il fascicolo che accompagna il libro: indice, ricerca, segni e cestino.
 * Si apre sopra la pagina, che resta dov'era.
 */
export function Companion(props: CompanionProps) {
  const { tab, onTab } = props;
  const { reading, isMaster } = useTome();
  const { canContribute } = useAuth();
  const tabs: [CompanionTab, string][] = [
    ["index", "Indice"],
    ["search", "Cerca"],
    ["marks", "Segni"],
    ...(reading || !canContribute
      ? []
      : [["trash", "Cestino"] as [CompanionTab, string]]),
  ];
  return (
    <Drawer open={tab !== null} onOpenChange={(open) => !open && onTab(null)}>
      <SheetContent
        showCloseButton={false}
        className="tome tome-companion !w-full !gap-0 sm:!max-w-lg"
      >
        <SheetTitle className="sr-only">Indice e ricerca del libro</SheetTitle>
        <SheetDescription className="sr-only">
          Trova una pagina senza perdere il segno.
        </SheetDescription>
        <div className="flex items-center border-b border-[color:var(--tome-rule)] px-2">
          <div role="tablist" aria-label="Indice e ricerca" className="flex flex-1">
            {tabs.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                id={`tome-tab-${value}`}
                aria-selected={tab === value}
                aria-controls="tome-panel"
                className="tome-tab"
                onClick={() => onTab(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="tome-action"
            aria-label="Chiudi"
            onClick={() => onTab(null)}
          >
            <X className="size-5" />
          </button>
        </div>
        <div
          id="tome-panel"
          role="tabpanel"
          aria-labelledby={`tome-tab-${tab}`}
          className="flex min-h-0 flex-1 flex-col"
        >
          {tab === "index" && <IndexPanel {...props} />}
          {tab === "search" && <SearchPanel {...props} />}
          {tab === "marks" && <MarksPanel {...props} />}
          {tab === "trash" && <TrashPanel isMaster={isMaster} />}
        </div>
      </SheetContent>
    </Drawer>
  );
}

/* ------------------------------ Indice ----------------------------- */

function IndexLine({
  itemKey,
  name,
  number,
  href,
  onOpen,
}: {
  itemKey: string;
  name: string;
  number: number | undefined;
  href?: string;
  onOpen: (key: string) => void;
}) {
  return (
    <li className="tome-lazy-row flex items-center">
      <button
        type="button"
        className="tome-index-line"
        onClick={() => onOpen(itemKey)}
      >
        <span>{name}</span>
        <span aria-hidden className="tome-leader" />
        <span>
          <span className="sr-only">pagina </span>
          {number}
        </span>
      </button>
      {href && (
        <Link
          href={href}
          className="tome-action"
          aria-label={`Apri la scheda di ${name}`}
          title="Apri la scheda"
        >
          <SquareArrowOutUpRight className="size-4" />
        </Link>
      )}
    </li>
  );
}

function IndexPanel({ entries, numbers, onOpen }: CompanionProps) {
  const { chapters } = useTome();
  const byKey = useMemo(
    () => new Map(entries.map((entry) => [entry.key, entry])),
    [entries]
  );
  const byNumber = (a: SearchEntry, b: SearchEntry) =>
    (numbers.get(a.key) ?? 0) - (numbers.get(b.key) ?? 0);

  const groups = useMemo(() => {
    const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name, "it"));
    return CATEGORY_ORDER.map((category) => ({
      category,
      // Una voce per cosa: i suoi avvenimenti si leggono dalla sua pagina.
      lines: sorted.filter(
        (entry) => entry.category === category && entry.standalone
      ),
    })).filter((group) => group.lines.length > 0);
  }, [entries]);
  const pages = entries.filter((entry) => entry.manual).sort(byNumber);
  const membersOf = (members: string[]) =>
    members.flatMap((key) => byKey.get(key) ?? []).sort(byNumber);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      {sectionsOf(chapters, null).filter(({ id }) => numbers.has(openingKey(id)))
        .length > 0 && (
        <details open className="tome-index-group">
          <summary>Capitoli</summary>
          {sectionsOf(chapters, null)
            .filter(({ id }) => numbers.has(openingKey(id)))
            .map((chapter) => (
              <ul key={chapter.id} className="mb-3">
                <IndexLine
                  itemKey={openingKey(chapter.id)}
                  name={chapter.title}
                  number={numbers.get(openingKey(chapter.id))}
                  onOpen={onOpen}
                />
                {membersOf(chapter.members).map((entry) => (
                  <ul key={entry.key} className="pl-5">
                    <IndexLine
                      itemKey={entry.key}
                      name={entry.name}
                      number={numbers.get(entry.key)}
                      onOpen={onOpen}
                    />
                  </ul>
                ))}
                {sectionsOf(chapters, chapter.id)
                  .filter(({ id }) => numbers.has(openingKey(id)))
                  .map((section) => (
                    <ul key={section.id} className="pl-5">
                      <IndexLine
                        itemKey={openingKey(section.id)}
                        name={section.title}
                        number={numbers.get(openingKey(section.id))}
                        onOpen={onOpen}
                      />
                      {membersOf(section.members).map((entry) => (
                        <ul key={entry.key} className="pl-5">
                          <IndexLine
                            itemKey={entry.key}
                            name={entry.name}
                            number={numbers.get(entry.key)}
                            onOpen={onOpen}
                          />
                        </ul>
                      ))}
                    </ul>
                  ))}
              </ul>
            ))}
        </details>
      )}
      {pages.length > 0 && (
        <details open className="tome-index-group">
          <summary>
            Pagine <span>{pages.length}</span>
          </summary>
          <ul>
            {pages.map((entry) => (
              <IndexLine
                key={entry.key}
                itemKey={entry.key}
                name={entry.name}
                number={numbers.get(entry.key)}
                onOpen={onOpen}
              />
            ))}
          </ul>
        </details>
      )}
      {groups.map(({ category, lines }) => (
        <details key={category} className="tome-index-group">
          <summary>
            {CATEGORY_LABELS[category]} <span>{lines.length}</span>
          </summary>
          <ul>
            {lines.map((entry) => (
              <IndexLine
                key={entry.key}
                itemKey={entry.key}
                name={entry.name}
                number={numbers.get(entry.key)}
                href={
                  entry.key.includes(":") ? undefined : `/entita/${entry.key}`
                }
                onOpen={onOpen}
              />
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

/* ------------------------------ Ricerca ---------------------------- */

const PERIODS: [number, string][] = [
  [0, "Modificate quando vuoi"],
  [7, "Modificate negli ultimi 7 giorni"],
  [30, "Modificate negli ultimi 30 giorni"],
  [90, "Modificate negli ultimi 3 mesi"],
];
const RESULTS_STEP = 40;

function Marked({ text, ranges }: { text: string; ranges: Range[] }) {
  const parts = [];
  let at = 0;
  for (const [start, end] of ranges) {
    parts.push(text.slice(at, start));
    parts.push(<mark key={start}>{text.slice(start, end)}</mark>);
    at = end;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

function SearchPanel({
  entries,
  numbers,
  search,
  onSearch,
  onOpen,
}: CompanionProps) {
  const { reader } = useTome();
  const { query, filters } = search;
  const [limit, setLimit] = useState(RESULTS_STEP);
  const deferred = useDeferredValue(query);

  const personal = useMemo(() => {
    const notes = new Map<string, string[]>();
    for (const note of Object.values(reader.reader.notes)) {
      notes.set(note.key, [...(notes.get(note.key) ?? []), note.text]);
    }
    return notes;
  }, [reader.reader.notes]);

  const present = useMemo(() => {
    const found = new Set(entries.map((entry) => entry.category));
    return CATEGORY_ORDER.filter((category) => found.has(category));
  }, [entries]);

  const asking =
    deferred.trim() !== "" ||
    filters.origin !== "all" ||
    filters.categories.length > 0 ||
    filters.days > 0;
  const results = useMemo(
    () =>
      asking ? searchBook(entries, deferred, filters, Date.now(), personal) : [],
    [asking, entries, deferred, filters, personal]
  );

  const set = (patch: Partial<SearchFilters>) => {
    setLimit(RESULTS_STEP);
    onSearch({ query, filters: { ...filters, ...patch } });
  };
  const toggleCategory = (category: BookCategory) =>
    set({
      categories: filters.categories.includes(category)
        ? filters.categories.filter((other) => other !== category)
        : [...filters.categories, category],
    });
  const filtered =
    filters.origin !== "all" || filters.categories.length > 0 || filters.days > 0;

  return (
    <>
      <div className="border-b border-[color:var(--tome-rule)] px-4 pt-3 pb-4">
        <div className="relative">
          <Search
            aria-hidden
            className="absolute top-1/2 left-0 size-5 -translate-y-1/2 text-[color:var(--tome-ink-soft)]"
          />
          <input
            autoFocus
            type="search"
            className="tome-field min-h-12 !pl-8 text-lg"
            aria-label="Cerca nel libro"
            placeholder="Un nome, una parola, «una frase»"
            value={query}
            onChange={(event) => {
              setLimit(RESULTS_STEP);
              onSearch({ query: event.target.value, filters });
            }}
          />
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <select
            className="tome-field min-h-11"
            aria-label="Origine"
            value={filters.origin}
            onChange={(event) =>
              set({ origin: event.target.value as SearchFilters["origin"] })
            }
          >
            <option value="all">Tutto il libro</option>
            <option value="manual">Solo pagine scritte a mano</option>
            <option value="automatic">Solo registrazioni dal mondo</option>
          </select>
          <select
            className="tome-field min-h-11"
            aria-label="Periodo di modifica"
            value={filters.days}
            onChange={(event) => set({ days: Number(event.target.value) })}
          >
            {PERIODS.map(([days, label]) => (
              <option key={days} value={days}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Tipo">
          {present.map((category) => (
            <button
              key={category}
              type="button"
              className="tome-chip"
              aria-pressed={filters.categories.includes(category)}
              onClick={() => toggleCategory(category)}
            >
              {CATEGORY_LABELS[category]}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4">
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-[color:var(--tome-rubric)]"
              checked={filters.personal}
              onChange={(event) => set({ personal: event.target.checked })}
            />
            Cerca anche nelle mie note a margine
          </label>
          {filtered && (
            <button
              type="button"
              className="tome-action -mr-2.5"
              onClick={() =>
                set({ ...NO_FILTERS, personal: filters.personal })
              }
            >
              Togli i filtri
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <p role="status" className="tome-row-note mb-2">
          {asking
            ? results.length === 0
              ? "Nessuna pagina corrisponde. Prova con meno parole o togli un filtro."
              : results.length === 1
                ? "1 risultato"
                : `${results.length} risultati`
            : "Cerca fra titoli, testi, descrizioni, legami e dettagli di ogni scheda."}
        </p>
        <ol>
          {results.slice(0, limit).map(({ entry, nameRanges, hits }) => (
            <li key={entry.key} className="tome-result">
              <button
                type="button"
                className="tome-index-line"
                onClick={() => onOpen(entry.key, hits[0])}
              >
                <span className="font-bold">
                  <Marked text={entry.name} ranges={nameRanges} />
                </span>
                <span aria-hidden className="tome-leader" />
                <span>
                  <span className="sr-only">pagina </span>
                  {numbers.get(entry.key)}
                </span>
              </button>
              <p className="tome-row-note">{entry.rubric}</p>
              {hits.map((hit, index) => (
                <button
                  key={index}
                  type="button"
                  className="tome-excerpt"
                  onClick={() => onOpen(entry.key, hit)}
                >
                  {hit.label !== "Testo" && <em>{hit.label}: </em>}
                  <Marked text={hit.text} ranges={hit.ranges} />
                </button>
              ))}
            </li>
          ))}
        </ol>
        {results.length > limit && (
          <button
            type="button"
            className="tome-action"
            onClick={() => setLimit(limit + RESULTS_STEP)}
          >
            Mostra altri risultati
          </button>
        )}
      </div>
    </>
  );
}

/* ------------------------------- Segni ----------------------------- */

function MarksPanel({ entries, numbers, onOpen }: CompanionProps) {
  const { reader } = useTome();
  const { bookmarks, notes } = reader.reader;
  const byKey = new Map(entries.map((entry) => [entry.key, entry]));
  const marks = Object.entries(bookmarks).sort(([, a], [, b]) => b.at - a.at);
  const favorites = marks.filter(([, mark]) => mark.favorite);
  const plain = marks.filter(([, mark]) => !mark.favorite);
  const written = Object.entries(notes).sort(([, a], [, b]) => b.at - a.at);
  // Ciò che è stato eliminato o nascosto non si può più aprire.
  const nameOf = (key: string) => byKey.get(key)?.name ?? "Pagina non più nel libro";

  if (marks.length === 0 && written.length === 0) {
    return (
      <p className="px-4 py-6">
        Qui trovi i segnalibri, i preferiti e le tue note a margine. Si aggiungono dai
        comandi in cima a ogni pagina, e li vedi solo tu.
      </p>
    );
  }

  const list = (title: string, items: typeof marks, star = false) =>
    items.length > 0 && (
      <details open className="tome-index-group">
        <summary>{title}</summary>
        <ul>
          {items.map(([key]) => (
            <li key={key} className="flex items-center">
              <button
                type="button"
                className="tome-index-line"
                disabled={!byKey.has(key)}
                onClick={() => onOpen(key)}
              >
                <span>{nameOf(key)}</span>
                <span aria-hidden className="tome-leader" />
                <span>{numbers.get(key)}</span>
              </button>
              <button
                type="button"
                className="tome-action"
                aria-label={`Togli il segno da ${nameOf(key)}`}
                onClick={() =>
                  star ? reader.toggleFavorite(key) : reader.toggleBookmark(key)
                }
              >
                {star ? (
                  <Star className="size-4" fill="currentColor" />
                ) : (
                  <X className="size-4" />
                )}
              </button>
            </li>
          ))}
        </ul>
      </details>
    );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      {list("Preferiti", favorites, true)}
      {list("Segnalibri", plain)}
      {written.length > 0 && (
        <details open className="tome-index-group">
          <summary>Note a margine</summary>
          <ul>
            {written.map(([id, note]) => (
              <li key={id} className="tome-result flex items-start">
                <button
                  type="button"
                  className="tome-excerpt flex-1"
                  disabled={!byKey.has(note.key)}
                  onClick={() => onOpen(note.key)}
                >
                  <span className="flex items-start gap-2">
                    <MessageSquareText className="mt-1 size-4 shrink-0" />
                    <span className="whitespace-pre-line">{note.text}</span>
                  </span>
                  <span className="tome-row-note">{nameOf(note.key)}</span>
                </button>
                <button
                  type="button"
                  className="tome-action"
                  aria-label="Togli la nota"
                  onClick={() => reader.removeNote(id)}
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/* ------------------------------ Cestino ---------------------------- */

function TrashPanel({ isMaster }: { isMaster: boolean }) {
  const { data, isError } = useTrash();
  const { restore, purge } = useTrashMutations();
  const [doomed, setDoomed] = useState<TrashEntry | null>(null);

  if (!data) {
    return (
      <p className="px-4 py-6">
        {isError
          ? "Non riesco ad aprire il cestino. Controlla la connessione."
          : "Apro il cestino…"}
      </p>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      <p className="tome-row-note mb-3">
        {data.length === 0
          ? "Il cestino è vuoto. Ciò che elimini finisce qui, con i suoi legami."
          : isMaster
            ? "Schede, pagine e note eliminate. Recuperandole tornano al loro posto, con i legami."
            : "Le tue note eliminate. Recuperandole tornano nel Diario, con i collegamenti."}
      </p>
      <ul>
        {data.map((entry) => (
          <li key={entry.id} className="tome-result flex items-center gap-1">
            <div className="min-w-0 flex-1 py-2">
              {entry.name || "Senza titolo"}
              <span className="tome-row-note">
                {entry.type === "note" ? "Nota" : ENTITY_REGISTRY[entry.type]?.label}
                {entry.byName && `, da ${entry.byName}`}
                {entry.deletedAt &&
                  `, ${entry.deletedAt.toDate().toLocaleDateString("it-IT")}`}
              </span>
            </div>
            <button
              type="button"
              className="tome-action"
              disabled={restore.isPending}
              onClick={() => restore.mutate(entry)}
            >
              {restore.isPending && restore.variables?.id === entry.id ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <RotateCcw className="size-4" />
              )}
              Recupera
            </button>
            <button
              type="button"
              className="tome-action"
              aria-label={`Elimina per sempre ${entry.name}`}
              onClick={() => setDoomed(entry)}
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={doomed !== null}
        onOpenChange={(open) => !open && setDoomed(null)}
        title={`Eliminare per sempre «${doomed?.name ?? ""}»?`}
        description="Non si potrà più recuperare, né lei né i suoi legami."
        confirmLabel="Elimina per sempre"
        loading={purge.isPending}
        onConfirm={() =>
          doomed && purge.mutate(doomed, { onSuccess: () => setDoomed(null) })
        }
      />
    </div>
  );
}
