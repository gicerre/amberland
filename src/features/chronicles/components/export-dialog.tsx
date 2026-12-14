"use client";

import { Loader2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { TomeChapter } from "@/types/chronicles";

import type { BookRecord, PageItem } from "../book";
import { loadPictures } from "../export/images";
import { BOOK_TITLE, composeBook, imagesOf } from "../export/model";
import type { SearchEntry } from "../search";
import { sectionsOf } from "../sheets";
import { ItemChecklist } from "./item-picker";

const FORMATS = {
  pdf: { label: "PDF", note: "Impaginato come il tomo" },
  docx: { label: "Word", note: "Da modificare a piacere" },
  epub: { label: "EPUB", note: "Per e-reader e telefono" },
  print: { label: "Stampa", note: "A4, su fondo bianco" },
} as const;
type Format = keyof typeof FORMATS;
type Scope = "all" | "chapters" | "pages";

const WHITE = "#ffffff";
const CHECK = "size-4 shrink-0 accent-[color:var(--tome-rubric)]";

/** Consegna il file al browser. */
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Apre la finestra di stampa del browser sul documento impaginato. */
function print(blob: Blob) {
  // Serve finché la finestra di stampa è aperta: si toglie alla prossima.
  document.querySelector("iframe[data-tome-print]")?.remove();
  const frame = document.createElement("iframe");
  frame.dataset.tomePrint = "";
  frame.title = "Stampa";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
  frame.src = URL.createObjectURL(blob);
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  };
  document.body.append(frame);
}

/** Esporta o stampa il libro: tutto, alcuni capitoli o pagine scelte. */
export function ExportDialog({
  items,
  chapters,
  entries,
  isMaster,
  onClose,
}: {
  items: (PageItem | BookRecord)[];
  chapters: TomeChapter[];
  entries: SearchEntry[];
  isMaster: boolean;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<Format>("pdf");
  const [scope, setScope] = useState<Scope>("all");
  const [chosenChapters, setChosenChapters] = useState<Set<string>>(new Set());
  const [chosenPages, setChosenPages] = useState<Set<string>>(new Set());
  const [includeHidden, setIncludeHidden] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const cancelled = useRef(false);
  const working = progress !== null;

  const roots = sectionsOf(chapters, null);
  const keys = useMemo(() => {
    if (scope === "all") return null;
    if (scope === "pages") return chosenPages;
    return new Set(
      chapters
        .filter(
          ({ id, parentId }) =>
            chosenChapters.has(id) || (parentId && chosenChapters.has(parentId))
        )
        .flatMap(({ members }) => members)
    );
  }, [scope, chosenPages, chosenChapters, chapters]);
  const parts = useMemo(
    () => composeBook({ items, chapters, keys, includeHidden }),
    [items, chapters, keys, includeHidden]
  );
  const count = parts.filter((part) => part.kind === "article").length;
  const available = useMemo(
    () => entries.filter((entry) => includeHidden || !entry.hidden),
    [entries, includeHidden]
  );

  const close = () => {
    cancelled.current = true;
    onClose();
  };

  const run = async () => {
    cancelled.current = false;
    setProgress("Preparo il documento…");
    try {
      const pdf =
        format === "pdf" || format === "print" ? await import("../export/pdf") : null;
      const style = pdf && (format === "pdf" ? pdf.TOME_STYLE : pdf.PRINT_STYLE);
      const urls = imagesOf(parts);
      const pictures = await loadPictures(urls, style?.paper ?? WHITE, (done) =>
        setProgress(`Raccolgo le immagini: ${done} di ${urls.length}`)
      );
      if (cancelled.current) return;
      setProgress("Impagino…");
      let blob: Blob;
      if (pdf && style) {
        blob = await pdf.makePdf(parts, pictures, style);
      } else if (format === "docx") {
        blob = await (await import("../export/docx")).makeDocx(parts, pictures);
      } else {
        blob = await (await import("../export/epub")).makeEpub(parts, pictures);
      }
      if (cancelled.current) return;
      if (format === "print") print(blob);
      else download(blob, `${BOOK_TITLE}.${format}`);

      const missing = urls.length - pictures.size;
      if (missing > 0) {
        toast.warning(
          missing === 1
            ? "Manca un'immagine: il sito che la ospita non permette di copiarla."
            : `Mancano ${missing} immagini: i siti che le ospitano non permettono di copiarle.`
        );
      }
      onClose();
    } catch (error) {
      toast.error("Esportazione non riuscita", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setProgress(null);
    }
  };

  const toggleChapter = (id: string, on: boolean) => {
    const next = new Set(chosenChapters);
    if (on) next.add(id);
    else next.delete(id);
    setChosenChapters(next);
  };
  const scopes: [Scope, string][] = [
    ["all", "Tutto il libro"],
    ...(roots.length > 0 ? [["chapters", "Alcuni capitoli"] as [Scope, string]] : []),
    ["pages", "Pagine scelte"],
  ];

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="tome tome-dialog flex max-h-[85svh] flex-col overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="tome-title !text-left !text-xl">
            Esporta o stampa
          </DialogTitle>
          <DialogDescription className="text-[color:var(--tome-ink-soft)]">
            Con illustrazioni, legami da seguire e indice dei nomi.
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={working}>
          <legend className="tome-margin-type">Formato</legend>
          <div className="grid grid-cols-2 gap-x-4">
            {(Object.keys(FORMATS) as Format[]).map((value) => (
              <label key={value} className="flex min-h-14 items-center gap-3">
                <input
                  type="radio"
                  name="format"
                  className={CHECK}
                  checked={format === value}
                  onChange={() => setFormat(value)}
                />
                <span>
                  {FORMATS[value].label}
                  <span className="tome-row-note">{FORMATS[value].note}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset disabled={working}>
          <legend className="tome-margin-type">Che cosa</legend>
          <div className="flex flex-wrap gap-x-6">
            {scopes.map(([value, label]) => (
              <label key={value} className="flex min-h-11 items-center gap-3">
                <input
                  type="radio"
                  name="scope"
                  className={CHECK}
                  checked={scope === value}
                  onChange={() => setScope(value)}
                />
                {label}
              </label>
            ))}
          </div>
          {scope === "chapters" && (
            <ul className="max-h-60 overflow-y-auto">
              {roots.map((chapter) => (
                <li key={chapter.id}>
                  <label className="flex min-h-11 items-center gap-3 pl-7">
                    <input
                      type="checkbox"
                      className={CHECK}
                      checked={chosenChapters.has(chapter.id)}
                      onChange={(event) =>
                        toggleChapter(chapter.id, event.target.checked)
                      }
                    />
                    {chapter.title}
                  </label>
                </li>
              ))}
            </ul>
          )}
          {scope === "pages" && (
            <div className="flex h-72 flex-col">
              <ItemChecklist
                entries={available}
                chosen={chosenPages}
                onChange={setChosenPages}
              />
            </div>
          )}
        </fieldset>

        {isMaster && (
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className={CHECK}
              disabled={working}
              checked={includeHidden}
              onChange={(event) => setIncludeHidden(event.target.checked)}
            />
            Includi ciò che è nascosto ai giocatori
          </label>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <p role="status" className="mr-auto">
            {progress ??
              (count === 0
                ? "Scegli almeno una pagina."
                : count === 1
                  ? "1 voce"
                  : `${count} voci`)}
          </p>
          <button type="button" className="tome-action" onClick={close}>
            Annulla
          </button>
          <button
            type="button"
            className="tome-action tome-action-primary"
            disabled={working || count === 0}
            onClick={() => void run()}
          >
            {working && <Loader2 className="size-4 animate-spin" />}
            {format === "print" ? "Stampa" : "Esporta"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
