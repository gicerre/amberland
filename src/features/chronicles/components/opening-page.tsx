"use client";

import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Eye,
  EyeOff,
  ListPlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { TomeChapter } from "@/types/chronicles";

import { useChapterMutations } from "../chapters-data";
import { sectionsOf, type OpeningSheet } from "../sheets";
import { Folio } from "./folio";
import { Field, FormBar, TitleField } from "./form-parts";
import { useTome } from "./tome-context";

export interface ContentsLine {
  key: string;
  name: string;
  number: number;
}

/** Il foglio di titolo di un capitolo o di una sezione. */
export function OpeningPage({
  sheet,
  number,
  total,
  contents,
  onMove,
  onCollect,
}: {
  sheet: OpeningSheet;
  number: number;
  total: number;
  contents: ContentsLine[];
  onMove: (chapter: TomeChapter) => void;
  onCollect: (chapter: TomeChapter) => void;
}) {
  const tome = useTome();
  const { edit, shift, remove, create } = useChapterMutations();
  const [mode, setMode] = useState<"read" | "edit" | "section">("read");
  const [confirming, setConfirming] = useState(false);
  const { chapter } = sheet;
  const isSection = sheet.chapterId !== sheet.rootId;
  const kind = isSection ? "sezione" : "capitolo";
  const siblings = sectionsOf(
    tome.chapters,
    isSection ? chapter.parentId : null
  );
  const index = siblings.findIndex(({ id }) => id === chapter.id);
  const hidden = chapter.visibility !== "PUBLIC";

  if (mode !== "read") {
    const adding = mode === "section";
    return (
      <ChapterForm
        initial={adding ? { title: "", subtitle: "" } : chapter}
        kind={adding ? "sezione" : kind}
        saving={edit.isPending || create.isPending}
        onSave={(draft) => {
          const done = { onSuccess: () => setMode("read") };
          if (adding) {
            create.mutate({ draft, position: Date.now(), parentId: chapter.id }, done);
          } else {
            edit.mutate({ id: chapter.id, changes: draft }, done);
          }
        }}
        onClose={() => setMode("read")}
      />
    );
  }

  return (
    <article
      className="tome-sheet tome-opening"
      data-item={sheet.key}
      aria-label={`${isSection ? "Sezione" : "Capitolo"}, ${chapter.title}`}
    >
      {tome.isMaster && !tome.reading && !tome.busy && (
        <div className="tome-tools">
          <button type="button" className="tome-action" onClick={() => setMode("edit")}>
            <Pencil className="size-4" />
            Modifica
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="tome-action"
                aria-label={`Altre azioni per ${chapter.title}`}
              >
                <MoreHorizontal className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem onSelect={() => onCollect(chapter)}>
                <ListPlus className="size-4" />
                Scegli le pagine
              </DropdownMenuItem>
              {!isSection && (
                <DropdownMenuItem onSelect={() => setMode("section")}>
                  <Plus className="size-4" />
                  Aggiungi una sezione
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              {index > 0 && (
                <DropdownMenuItem
                  onSelect={() =>
                    shift.mutate({ chapter, chapters: tome.chapters, direction: -1 })
                  }
                >
                  <ArrowUp className="size-4" />
                  Porta prima di «{siblings[index - 1].title}»
                </DropdownMenuItem>
              )}
              {index < siblings.length - 1 && (
                <DropdownMenuItem
                  onSelect={() =>
                    shift.mutate({ chapter, chapters: tome.chapters, direction: 1 })
                  }
                >
                  <ArrowDown className="size-4" />
                  Porta dopo «{siblings[index + 1].title}»
                </DropdownMenuItem>
              )}
              {!isSection && (
                <DropdownMenuItem onSelect={() => onMove(chapter)}>
                  <ArrowUpDown className="size-4" />
                  Sposta in un altro punto
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={() =>
                  edit.mutate({
                    id: chapter.id,
                    changes: { visibility: hidden ? "PUBLIC" : "MASTER_ONLY" },
                  })
                }
              >
                {hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                {hidden ? "Mostra il titolo ai giocatori" : "Nascondi il titolo ai giocatori"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setConfirming(true)}
              >
                <Trash2 className="size-4" />
                Sciogli {isSection ? "la sezione" : "il capitolo"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      <div className="tome-opening-body">
        <p className="tome-rubric">
          <span>{isSection ? "Sezione" : "Capitolo"}</span>
        </p>
        <h2 className="tome-title">{chapter.title}</h2>
        {chapter.subtitle && <p className="tome-subtitle mt-3">{chapter.subtitle}</p>}
        {hidden && (
          <p className="tome-chapter-hidden">
            <EyeOff className="size-4" aria-hidden />
            Titolo nascosto ai giocatori
          </p>
        )}
        <div className="tome-rule" aria-hidden />
        {contents.length > 0 ? (
          <ol className="tome-contents">
            {contents.map((line) => (
              <li key={line.key}>
                <Link href={tome.hrefOf(line.key)} scroll={false}>
                  <span>{line.name}</span>
                  <span>{line.number}</span>
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          tome.isMaster &&
          !tome.reading && (
            <p className="text-center">
              È ancora vuoto.{" "}
              <button
                type="button"
                className="tome-action"
                onClick={() => onCollect(chapter)}
              >
                <ListPlus className="size-4" />
                Scegli le pagine
              </button>
            </p>
          )
        )}
      </div>
      <Folio number={number} total={total} />

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Sciogliere «${chapter.title}»?`}
        description={
          isSection
            ? "Sparisce solo la divisione: le sue pagine tornano nella sequenza del libro, intatte."
            : "Sparisce solo la divisione, con le sue sezioni: le pagine tornano nella sequenza del libro, intatte."
        }
        confirmLabel="Sciogli"
        loading={remove.isPending}
        onConfirm={() =>
          remove.mutate(
            { chapter, chapters: tome.chapters },
            { onSuccess: () => setConfirming(false) }
          )
        }
      />
    </article>
  );
}

/** Titolo e sottotitolo di un capitolo, nuovo o esistente. */
export function ChapterForm({
  initial,
  kind,
  saving,
  onSave,
  onClose,
}: {
  initial: { title: string; subtitle: string };
  kind: "capitolo" | "sezione";
  saving: boolean;
  onSave: (draft: { title: string; subtitle: string }) => void;
  onClose: () => void;
}) {
  const [start] = useState(initial);
  const [title, setTitle] = useState(start.title);
  const [subtitle, setSubtitle] = useState(start.subtitle);
  return (
    <article className="tome-sheet" aria-label={`Titolo: ${kind}`}>
      <div className="tome-opening-body">
        <TitleField
          value={title}
          label={kind === "sezione" ? "Titolo della sezione" : "Titolo del capitolo"}
          onChange={setTitle}
        />
        <div className="mt-6">
          <Field label="Sottotitolo, facoltativo">
            <input
              className="tome-field min-h-11"
              value={subtitle}
              onChange={(event) => setSubtitle(event.target.value)}
            />
          </Field>
        </div>
      </div>
      <FormBar
        dirty={title !== start.title || subtitle !== start.subtitle}
        saving={saving}
        disabled={!title.trim()}
        saveLabel={kind === "sezione" ? "Salva la sezione" : "Salva il capitolo"}
        onSave={() => onSave({ title: title.trim(), subtitle: subtitle.trim() })}
        onClose={onClose}
      />
    </article>
  );
}
