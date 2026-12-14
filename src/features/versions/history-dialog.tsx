"use client";

import { Loader2, RotateCcw } from "lucide-react";
import { useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAllEntities, useEntityMutations } from "@/features/entities/data";
import { useNoteMutations } from "@/features/party/diary/data";
import type { Version, VersionOrigin } from "@/types/versions";

import { describeValue } from "./conflict";
import { pathLabel, type VersionedType } from "./content";
import { stateBefore, stateNow, useVersions } from "./data";
import { diffWords } from "./diff";
import { sameValue } from "./merge";

const ORIGINS: Record<VersionOrigin, string> = {
  book: "dal libro",
  sheet: "dalla scheda originale",
  restore: "ripristino",
};

function formatWhen(version: Version): string {
  return (
    version.createdAt?.toDate().toLocaleString("it-IT", {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) ?? "Adesso"
  );
}

/** La cronologia di una voce, di una pagina o di una nota. */
export function HistoryDialog({
  target,
  onClose,
}: {
  target: { id: string; type: VersionedType; name: string };
  onClose: () => void;
}) {
  const { data: versions, isError } = useVersions(target.id);
  const { data: entities } = useAllEntities();
  const { restore: restoreEntity } = useEntityMutations();
  const { restore: restoreNote } = useNoteMutations();
  const [selected, setSelected] = useState(0);
  const [sinceThen, setSinceThen] = useState(false);

  const restore = target.type === "note" ? restoreNote : restoreEntity;
  const version = versions?.[selected];
  const before = version
    ? sinceThen
      ? stateBefore(versions, selected)
      : version.before
    : {};
  const after = version
    ? sinceThen
      ? stateNow(versions, selected)
      : version.after
    : {};
  const paths = Object.keys(before).filter(
    (path) => !sameValue(before[path], after[path])
  );
  const inWords = (path: string, value: unknown) =>
    path === "parentId" && value
      ? (entities?.find((entity) => entity.id === value)?.name ?? "Voce eliminata")
      : describeValue(value, path);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="tome tome-dialog sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="tome-title !text-left !text-xl">
            Cronologia di «{target.name}»
          </DialogTitle>
          <DialogDescription className="text-[color:var(--tome-ink-soft)]">
            Ogni modifica al testo, con ciò che c&rsquo;era prima.
          </DialogDescription>
        </DialogHeader>

        {!versions ? (
          <p className="py-8">
            {isError
              ? "Non riesco a leggere la cronologia. Controlla la connessione."
              : "Cerco le versioni precedenti…"}
          </p>
        ) : !version ? (
          <p className="py-8">
            Nessuna modifica registrata. Da ora in poi, ogni volta che il testo
            cambia, la versione precedente viene conservata qui.
          </p>
        ) : (
          <div className="grid min-h-0 gap-5 md:grid-cols-[15rem_minmax(0,1fr)]">
            <ol
              aria-label="Modifiche, dalla più recente"
              className="max-h-44 overflow-y-auto md:max-h-[60svh]"
            >
              {versions.map((item, index) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={index === selected}
                    className="tome-row"
                    onClick={() => setSelected(index)}
                  >
                    <span className="block">{formatWhen(item)}</span>
                    <span className="tome-row-note">
                      {item.byName}, {ORIGINS[item.origin]}
                    </span>
                  </button>
                </li>
              ))}
            </ol>

            <div className="min-w-0">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <label className="flex min-h-11 items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-[color:var(--tome-rubric)]"
                    checked={sinceThen}
                    onChange={(event) => setSinceThen(event.target.checked)}
                  />
                  Confronta con com&rsquo;è oggi
                </label>
                <button
                  type="button"
                  className="tome-action tome-action-primary ml-auto"
                  disabled={restore.isPending}
                  onClick={() =>
                    restore.mutate(
                      { id: target.id, values: stateBefore(versions, selected) },
                      { onSuccess: onClose }
                    )
                  }
                >
                  {restore.isPending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <RotateCcw className="size-4" />
                  )}
                  Torna a com&rsquo;era prima
                </button>
              </div>
              <div className="max-h-[50svh] space-y-5 overflow-y-auto pr-2">
                {paths.length === 0 && (
                  <p>Oggi il testo è uguale a com&rsquo;era prima di questa modifica.</p>
                )}
                {paths.map((path) => {
                  const parts = diffWords(
                    inWords(path, before[path]),
                    inWords(path, after[path])
                  );
                  const alike = parts.every((part) => part.kind === "same");
                  return (
                    <section key={path}>
                      <h3 className="tome-margin-type !text-sm">
                        {pathLabel(path, target.type)}
                      </h3>
                      {alike ? (
                        <p>
                          {path === "imageUrl" || path === "gallery"
                            ? "Immagine sostituita."
                            : "È cambiata solo la formattazione."}
                        </p>
                      ) : (
                        <p className="whitespace-pre-line wrap-anywhere">
                          {parts.map((part, index) =>
                            part.kind === "added" ? (
                              <ins key={index}>{part.text}</ins>
                            ) : part.kind === "removed" ? (
                              <del key={index}>{part.text}</del>
                            ) : (
                              <span key={index}>{part.text}</span>
                            )
                          )}
                        </p>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
