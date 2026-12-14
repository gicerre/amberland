"use client";

import { useEffect, useState } from "react";

import {
  richTextToPlainText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { pathLabel, type VersionedType } from "./content";
import { applyChanges, ConflictError, type Changes } from "./merge";

/* ============================================================
 * Due persone hanno cambiato lo stesso campo: si mostrano entrambe le
 * versioni e sceglie chi sta salvando. Nulla viene scritto prima.
 * ============================================================ */

type Choice = "mine" | "theirs";
interface Question {
  type: VersionedType;
  error: ConflictError;
  answer: (choices: Record<string, Choice> | null) => void;
}

let show: ((question: Question) => void) | null = null;

const ask = (type: VersionedType, error: ConflictError) =>
  new Promise<Record<string, Choice> | null>((answer) => {
    if (show) show({ type, error, answer });
    else answer(null);
  });

/**
 * Salva; se c'è un conflitto chiede e riprova partendo dalla versione
 * attuale. `save` riceve i dati da scrivere e la copia con cui confrontarli.
 */
export async function saveAskingOnConflict<T extends object, B extends object, R>(
  type: VersionedType,
  data: T,
  base: B,
  save: (data: T, base: B) => Promise<R>
): Promise<R> {
  let attempt = data;
  let start = base;
  for (;;) {
    try {
      return await save(attempt, start);
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      const choices = await ask(type, error);
      if (!choices) {
        throw new Error("Hai interrotto il salvataggio: il tuo testo è ancora qui.");
      }
      // Da qui in poi la base contiene le versioni altrui, così non sono più
      // un conflitto; dove si tiene la propria, la modifica resta nei dati.
      const seen: Changes = new Map(
        error.conflicts.map(({ path, theirs }) => [path, theirs])
      );
      const dropped: Changes = new Map(
        [...seen].filter(([path]) => choices[path] === "theirs")
      );
      start = applyChanges(start, seen);
      attempt = applyChanges(attempt, dropped);
    }
  }
}

/** Il valore di un campo, in parole. */
export function describeValue(value: unknown, path = ""): string {
  if (value === null || value === undefined || value === "") return "Vuoto";
  if (value === true) return "Sì";
  if (value === false) return "No";
  if (path === "imageUrl") return "Un'immagine";
  if (Array.isArray(value)) {
    if (value.length === 0) return "Vuoto";
    return path === "gallery"
      ? `${value.length} immagini`
      : value.every((item) => typeof item === "string")
        ? value.join(", ")
        : `${value.length} elementi`;
  }
  if (typeof value === "object") {
    return richTextToPlainText(value as RichTextValue) || "Vuoto";
  }
  return String(value);
}

/** Ospita la domanda; montato una volta sola nei provider. */
export function ConflictHost() {
  const [question, setQuestion] = useState<Question | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});

  useEffect(() => {
    show = (next) => {
      setChoices({});
      setQuestion(next);
    };
    return () => {
      show = null;
    };
  }, []);

  if (!question) return null;
  const { type, error } = question;
  const close = (answer: Record<string, Choice> | null) => {
    setQuestion(null);
    question.answer(answer);
  };
  const complete = error.conflicts.every(({ path }) => choices[path]);

  return (
    <Dialog open onOpenChange={(open) => !open && close(null)}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-heading">
            Qualcun altro ha cambiato lo stesso testo
          </DialogTitle>
          <DialogDescription>
            Scegli quale versione tenere. L&rsquo;altra, se è un testo della
            scheda, resta nella cronologia.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-6">
          {error.conflicts.map(({ path, mine, theirs }) => (
            <fieldset key={path}>
              <legend className="mb-2 font-semibold">{pathLabel(path, type)}</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["mine", "La tua versione", mine],
                    ["theirs", "Quella salvata ora", theirs],
                  ] as const
                ).map(([choice, label, value]) => (
                  <label
                    key={choice}
                    className="flex cursor-pointer gap-3 rounded-lg border border-hairline-strong p-3 has-checked:border-gold"
                  >
                    <input
                      type="radio"
                      name={path}
                      className="mt-1 size-4 shrink-0 accent-gold"
                      checked={choices[path] === choice}
                      onChange={() =>
                        setChoices((current) => ({ ...current, [path]: choice }))
                      }
                    />
                    <span className="min-w-0">
                      <span className="block text-sm text-muted-foreground">
                        {label}
                      </span>
                      <span className="mt-1 block max-h-56 overflow-y-auto whitespace-pre-line wrap-anywhere">
                        {describeValue(value, path)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => close(null)}>
            Torna al testo
          </Button>
          <Button disabled={!complete} onClick={() => close(choices)}>
            Salva così
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
