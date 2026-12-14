"use client";

import { ArrowUpDown, CornerDownLeft, X } from "lucide-react";
import {
  Fragment,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Sheet as Drawer,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import { slotBetween, type BookSlot, type Point } from "../sheets";
import { fold } from "../text";

/** Una riga dell'elenco: una pagina, una registrazione o un capitolo. */
export interface OrderLine {
  point: Point;
  name: string;
  rubric: string;
  number: number;
  /** Rientro: 1 dentro un capitolo, 2 dentro una sezione. */
  depth: number;
}

interface OrderPanelProps {
  /** Dalla più recente alla più antica, come si scorre il libro. */
  lines: OrderLine[];
  /** Chiavi di ciò che si sta spostando: prima la voce, poi il suo seguito. */
  moving: string[] | null;
  /** Gli avvenimenti successivi della voce, e se si spostano con lei. */
  followers: { count: number; together: boolean } | null;
  onTogether: (together: boolean) => void;
  pending: boolean;
  canDrop: (older: Point | undefined, newer: Point | undefined) => boolean;
  onPick: (key: string) => void;
  onDrop: (slot: BookSlot) => void;
  onCancel: () => void;
  onClose: () => void;
}

/**
 * Il libro intero in un elenco, per riordinarlo senza sfogliarlo: si prende
 * una riga, poi si sceglie fra quali altre due metterla.
 */
export function OrderPanel({
  lines,
  moving,
  followers,
  onTogether,
  pending,
  canDrop,
  onPick,
  onDrop,
  onCancel,
  onClose,
}: OrderPanelProps) {
  const [filter, setFilter] = useState("");
  const term = fold(useDeferredValue(filter).trim());
  // Chi ha appena cambiato posto resta segnato: lo si ritrova a colpo d'occhio.
  const [last, setLast] = useState(moving ?? []);
  const picked = moving ?? last;
  const main = picked[0];

  const shown = useMemo(
    () =>
      new Set(
        lines.flatMap(({ name, rubric }, index) =>
          !term || fold(name).includes(term) || fold(rubric).includes(term)
            ? [index]
            : []
        )
      ),
    [lines, term]
  );
  const movingLine = lines.find(({ point }) => point.key === moving?.[0]);

  // La riga presa, o appena posata, torna al centro dell'elenco.
  const listRef = useRef<HTMLOListElement>(null);
  const place = lines.findIndex(({ point }) => point.key === main);
  useEffect(() => {
    listRef.current
      ?.querySelector('[data-picked="true"]')
      ?.scrollIntoView({ block: "center" });
  }, [place, main]);

  /** Il posto fra la riga `index - 1` (più recente) e la riga `index`. */
  const gap = (index: number) => {
    const newer = lines[index - 1]?.point;
    const older = lines[index]?.point;
    if (!moving || !canDrop(older, newer)) return null;
    return (
      <li>
        <button
          type="button"
          className="tome-gap"
          disabled={pending}
          aria-label={
            lines[index]
              ? `Metti qui, subito dopo ${lines[index].name}`
              : "Metti qui, all'inizio del libro"
          }
          onClick={() => {
            setFilter("");
            setLast(moving);
            onDrop(slotBetween(older, newer));
          }}
        >
          <CornerDownLeft className="size-4" />
          Metti qui
        </button>
      </li>
    );
  };

  return (
    <Drawer open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        showCloseButton={false}
        className="tome tome-companion !w-full !gap-0 sm:!max-w-lg"
      >
        <div className="border-b border-[color:var(--tome-rule)] px-4 pt-3 pb-3">
          <div className="flex items-center justify-between gap-3">
            <SheetTitle className="tome-title !text-left !text-xl">
              Ordine del libro
            </SheetTitle>
            <button
              type="button"
              className="tome-action"
              aria-label="Chiudi"
              onClick={onClose}
            >
              <X className="size-5" />
            </button>
          </div>
          <SheetDescription className="text-[color:var(--tome-ink-soft)]">
            In cima l&rsquo;ultima pagina, in fondo la prima. Le schede originali
            non cambiano.
          </SheetDescription>
          <input
            type="search"
            className="tome-field mt-2 min-h-11"
            aria-label="Filtra per nome o tipo"
            placeholder="Nome, oppure «città», «missione», «pagina»…"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {movingLine && (
            <div role="status" className="mt-2 flex items-center justify-between gap-3">
              <p className="min-w-0">Dove metto «{movingLine.name}»?</p>
              <button type="button" className="tome-action" onClick={onCancel}>
                Annulla
              </button>
            </div>
          )}
          {followers && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                className="size-4 shrink-0 accent-[color:var(--tome-rubric)]"
                checked={followers.together}
                onChange={(event) => onTogether(event.target.checked)}
              />
              {followers.count === 1
                ? "Sposta anche il suo seguito (1 avvenimento)"
                : `Sposta anche il suo seguito (${followers.count} avvenimenti)`}
            </label>
          )}
        </div>
        <ol ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {lines.map(({ point, name, rubric, number, depth }, index) => {
            if (!shown.has(index)) return null;
            const isOpening = point.position === null;
            return (
              <Fragment key={point.key}>
                {gap(index)}
                <li
                  data-picked={point.key === main}
                  aria-current={picked.includes(point.key) ? "true" : undefined}
                  className={cn(
                    "tome-row !flex items-center gap-3",
                    depth === 1 && "!pl-6",
                    depth === 2 && "!pl-10"
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className={isOpening ? "font-bold" : undefined}>{name}</span>
                    <span className="tome-row-note">
                      {rubric}, pagina {number}
                    </span>
                  </span>
                  {/* Una sezione si riordina dal foglio del suo titolo. */}
                  {!moving && !(isOpening && depth > 0) && (
                    <button
                      type="button"
                      className="tome-action shrink-0"
                      aria-label={`Sposta ${name}`}
                      onClick={() => onPick(point.key)}
                    >
                      <ArrowUpDown className="size-4" />
                      Sposta
                    </button>
                  )}
                </li>
                {/* Con il filtro la riga sotto può mancare: il posto c'è lo stesso. */}
                {!shown.has(index + 1) && gap(index + 1)}
              </Fragment>
            );
          })}
          {shown.size === 0 && (
            <li className="py-4">Nessuna pagina con questo nome.</li>
          )}
        </ol>
      </SheetContent>
    </Drawer>
  );
}
