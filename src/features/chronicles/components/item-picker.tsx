"use client";

import { Loader2 } from "lucide-react";
import { useMemo, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import type { SearchEntry } from "../search";
import { fold } from "../text";

/** Un elenco da spuntare di pagine e registrazioni, con una ricerca. */
export function ItemChecklist({
  entries,
  chosen,
  onChange,
  noteOf,
}: {
  entries: SearchEntry[];
  chosen: Set<string>;
  onChange: (chosen: Set<string>) => void;
  /** Riga sotto il nome: dove si trova già, per esempio. */
  noteOf?: (entry: SearchEntry) => string;
}) {
  const [filter, setFilter] = useState("");
  const shown = useMemo(() => {
    const term = fold(filter.trim());
    if (!term) return entries;
    return entries.filter(
      (entry) =>
        entry.foldedName.includes(term) || fold(entry.rubric).includes(term)
    );
  }, [entries, filter]);

  const toggle = (keys: string[], on: boolean) => {
    const next = new Set(chosen);
    for (const key of keys) {
      if (on) next.add(key);
      else next.delete(key);
    }
    onChange(next);
  };
  const allShown = shown.length > 0 && shown.every((entry) => chosen.has(entry.key));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <input
        type="search"
        className="tome-field min-h-11"
        aria-label="Filtra per nome o tipo"
        placeholder="Nome, oppure «città», «missione», «pagina»…"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span>{chosen.size} scelte</span>
        <button
          type="button"
          className="tome-action"
          disabled={shown.length === 0}
          onClick={() => toggle(shown.map((entry) => entry.key), !allShown)}
        >
          {allShown ? "Togli tutte" : "Scegli tutte"}
          {filter.trim() && " quelle trovate"}
        </button>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {shown.map((entry) => (
          <li key={entry.key} className="tome-lazy-row">
            <label className="tome-row flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-1.5 size-4 shrink-0 accent-[color:var(--tome-rubric)]"
                checked={chosen.has(entry.key)}
                onChange={(event) => toggle([entry.key], event.target.checked)}
              />
              <span className="min-w-0">
                {entry.name}
                <span className="tome-row-note">
                  {[entry.rubric, noteOf?.(entry)].filter(Boolean).join(", ")}
                </span>
              </span>
            </label>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="py-4">Nessuna pagina con questo nome.</li>
        )}
      </ul>
    </div>
  );
}

/** Scelta delle pagine di un capitolo. */
export function ItemPickerDialog({
  title,
  entries,
  initial,
  saving,
  noteOf,
  onSave,
  onClose,
}: {
  title: string;
  entries: SearchEntry[];
  initial: string[];
  saving: boolean;
  noteOf: (entry: SearchEntry) => string;
  onSave: (keys: string[]) => void;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState(() => new Set(initial));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="tome tome-dialog flex h-[85svh] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="tome-title !text-left !text-xl">{title}</DialogTitle>
          <DialogDescription className="text-[color:var(--tome-ink-soft)]">
            Ciò che scegli si sposta qui, anche da un altro capitolo. I testi non
            cambiano.
          </DialogDescription>
        </DialogHeader>
        <ItemChecklist
          entries={entries}
          chosen={chosen}
          onChange={setChosen}
          noteOf={noteOf}
        />
        <div className="flex justify-end gap-2">
          <button type="button" className="tome-action" onClick={onClose}>
            Annulla
          </button>
          <button
            type="button"
            className="tome-action tome-action-primary"
            disabled={saving}
            onClick={() => onSave([...chosen])}
          >
            {saving && <Loader2 className="size-4 animate-spin" />}
            Salva
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
