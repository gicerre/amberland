"use client";

import {
  ArrowUpDown,
  BookMarked,
  Bookmark,
  Eye,
  EyeOff,
  History,
  MessageSquareText,
  MoreHorizontal,
  Pencil,
  SquareArrowOutUpRight,
  Star,
  Trash2,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ENTITIES_KEY,
  entityService,
  useEntityMutations,
} from "@/features/entities/data";
import { useNoteMutations } from "@/features/party/diary/data";
import { PLAYER_VISIBLE } from "@/types/entities";

import {
  itemName,
  recordSourceId,
  type BookRecord,
  type PageItem,
} from "../book";
import { useChapterMutations } from "../chapters-data";
import { sectionsOf } from "../sheets";
import { useTome } from "./tome-context";

/** Che cosa sparisce eliminando ciò che sta sul foglio. */
function deletionOf(item: PageItem | BookRecord) {
  const name = itemName(item);
  switch (item.kind) {
    case "page":
      return {
        label: "Elimina la pagina",
        title: `Eliminare «${name}»?`,
        text: "È una pagina scritta nel libro. Va nel cestino, da cui si può recuperare; le altre pagine restano come sono.",
        confirm: "Sposta nel cestino",
      };
    case "note":
      return {
        label: "Elimina la nota",
        title: `Eliminare la nota «${name}»?`,
        text: "Viene dal Diario di Campagna e sparirà anche da lì. Va nel cestino, da cui si può recuperare.",
        confirm: "Sposta nel cestino",
      };
    case "declaration":
      return {
        label: "Elimina la scheda",
        title: `Eliminare «${name}» da tutta l'app?`,
        text: "Questo capitolo nasce dalla sua scheda originale: eliminandolo spariscono la scheda, i suoi legami e ogni altro capitolo che la racconta. Va nel cestino, da cui si può recuperare.",
        confirm: "Sposta nel cestino",
      };
    case "milestone":
      return {
        label: "Togli questo avvenimento",
        title: "Togliere questo avvenimento?",
        text: `La scheda di «${name}» resta com'è, stato attuale compreso: dal libro sparisce solo il racconto di questo passaggio.`,
        confirm: "Togli",
      };
    case "history":
      return {
        label: "Togli dallo storico",
        title: "Togliere questa voce dallo storico?",
        text: `Sparisce anche dallo storico sulla scheda di «${name}».`,
        confirm: "Togli",
      };
    case "acquisition":
      return null;
  }
}

/** Le azioni su una pagina o su una registrazione. */
export function ItemMenu({
  item,
  onAnnotate,
}: {
  item: PageItem | BookRecord;
  onAnnotate: () => void;
}) {
  const tome = useTome();
  const queryClient = useQueryClient();
  const { remove, setVisibility, update } = useEntityMutations();
  const { remove: removeNote } = useNoteMutations();
  const { assign } = useChapterMutations();
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);

  const name = itemName(item);
  const mark = tome.reader.reader.bookmarks[item.key];
  const canEdit = !tome.reading && tome.canEdit(item);
  const sourceId = item.kind === "page" ? null : recordSourceId(item);
  const deletion =
    !tome.reading && (tome.isMaster || (item.kind === "note" && canEdit))
      ? deletionOf(item)
      : null;

  const entity =
    item.kind === "page"
      ? { id: item.page.id, visibility: item.page.visibility }
      : null;
  const hidden = entity
    ? !PLAYER_VISIBLE.includes(entity.visibility)
    : item.kind === "declaration" && item.hidden;
  const canReveal =
    !tome.reading &&
    tome.isMaster &&
    (item.kind === "page" ||
      (item.kind === "declaration" && item.source.fields.kind !== "PC"));

  const historyTarget =
    item.kind === "page"
      ? { id: item.page.id, type: "chronicle" as const, name }
      : item.kind === "note"
        ? { id: item.note.id, type: "note" as const, name }
        : sourceId && item.kind !== "acquisition"
          ? { id: sourceId, type: item.source.type, name }
          : null;

  const toggleVisibility = async () => {
    const id = entity?.id ?? sourceId;
    const target = id ? await entityService.get(id) : null;
    if (target) {
      setVisibility.mutate({
        entity: target,
        visibility: hidden ? "PUBLIC" : "MASTER_ONLY",
      });
    }
  };

  const confirm = async () => {
    setRemoving(true);
    try {
      if (item.kind === "note") await removeNote.mutateAsync(item.note);
      else if (item.kind === "milestone") {
        const { source, milestoneId, milestone } = item;
        const refresh = () =>
          queryClient.invalidateQueries({ queryKey: [ENTITIES_KEY] });
        await entityService.setMilestone(source.id, milestoneId, null);
        await refresh();
        toast.success("Avvenimento tolto", {
          duration: 10_000,
          action: {
            label: "Annulla",
            onClick: () =>
              void entityService
                .setMilestone(source.id, milestoneId, milestone)
                .then(refresh),
          },
        });
      } else {
        const id = item.kind === "page" ? item.page.id : sourceId;
        const target = id ? await entityService.get(id) : null;
        if (!target) {
          toast.error("Questa voce non esiste più.");
          return;
        }
        if (item.kind === "history") {
          await update.mutateAsync({
            entity: target,
            origin: "book",
            data: {
              history: (target.history ?? []).filter(
                (entry) => entry.id !== item.entryId
              ),
            },
          });
        } else {
          await remove.mutateAsync(target);
        }
      }
      setConfirming(false);
    } catch (error) {
      // Le mutazioni avvisano da sole; l'avvenimento non passa da loro.
      if (item.kind === "milestone") {
        toast.error("Operazione non riuscita", {
          description: error instanceof Error ? error.message : undefined,
        });
      }
    } finally {
      setRemoving(false);
    }
  };

  const chapterOptions = sectionsOf(tome.chapters, null).flatMap((chapter) => [
    { chapter, nested: false },
    ...sectionsOf(tome.chapters, chapter.id).map((section) => ({
      chapter: section,
      nested: true,
    })),
  ]);

  return (
    <div className="tome-tools">
      <button
        type="button"
        className="tome-action"
        aria-pressed={Boolean(mark)}
        aria-label={
          mark ? `Togli il segnalibro da ${name}` : `Metti un segnalibro a ${name}`
        }
        title="Segnalibro"
        onClick={() => tome.reader.toggleBookmark(item.key)}
      >
        <Bookmark className="size-4" fill={mark ? "currentColor" : "none"} />
      </button>
      {canEdit && !tome.busy && (
        <button
          type="button"
          className="tome-action"
          aria-label={`Modifica ${name}`}
          onClick={() => tome.edit(item)}
        >
          <Pencil className="size-4" />
          <span className="max-sm:hidden">Modifica</span>
        </button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="tome-action"
            aria-label={`Altre azioni per ${name}`}
          >
            <MoreHorizontal className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel className="font-normal text-muted-foreground">
            {item.kind === "page"
              ? "Testo del libro"
              : item.kind === "note"
                ? "Collegato alla nota del Diario"
                : sourceId
                  ? "Collegato alla scheda originale"
                  : "Collegato agli oggetti del party"}
          </DropdownMenuLabel>
          <DropdownMenuItem onSelect={onAnnotate}>
            <MessageSquareText className="size-4" />
            Aggiungi una nota a margine
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => tome.reader.toggleFavorite(item.key)}>
            <Star
              className="size-4"
              fill={mark?.favorite ? "currentColor" : "none"}
            />
            {mark?.favorite ? "Togli dai preferiti" : "Metti fra i preferiti"}
          </DropdownMenuItem>
          {sourceId && (
            <DropdownMenuItem asChild>
              <Link href={`/entita/${sourceId}`}>
                <SquareArrowOutUpRight className="size-4" />
                Apri la scheda originale
              </Link>
            </DropdownMenuItem>
          )}
          {canEdit && historyTarget && (
            <DropdownMenuItem onSelect={() => tome.openHistory(historyTarget)}>
              <History className="size-4" />
              Cronologia delle modifiche
            </DropdownMenuItem>
          )}

          {!tome.reading && tome.isMaster && (
            <>
              <DropdownMenuSeparator />
              {canReveal && (
                <DropdownMenuItem onSelect={() => void toggleVisibility()}>
                  {hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                  {hidden ? "Mostra ai giocatori" : "Nascondi ai giocatori"}
                </DropdownMenuItem>
              )}
              {!tome.busy && (
                <DropdownMenuItem onSelect={() => tome.move(item)}>
                  <ArrowUpDown className="size-4" />
                  Sposta in un altro punto
                </DropdownMenuItem>
              )}
              {item.kind !== "page" && item.placed && !tome.busy && (
                <DropdownMenuItem onSelect={() => tome.putBack(item)}>
                  <Undo2 className="size-4" />
                  Rimetti nel suo posto originale
                </DropdownMenuItem>
              )}
              {chapterOptions.length > 0 && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <BookMarked className="size-4" />
                    Metti in un capitolo
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-80 max-w-72 overflow-y-auto">
                    <DropdownMenuRadioGroup
                      value={tome.chapterOf(item.key) ?? ""}
                      onValueChange={(value) =>
                        assign.mutate({ key: item.key, chapterId: value || null })
                      }
                    >
                      <DropdownMenuRadioItem value="">
                        Nessun capitolo
                      </DropdownMenuRadioItem>
                      {chapterOptions.map(({ chapter, nested }) => (
                        <DropdownMenuRadioItem
                          key={chapter.id}
                          value={chapter.id}
                          className={nested ? "ml-4" : undefined}
                        >
                          {chapter.title}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
            </>
          )}
          {deletion && !tome.busy && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setConfirming(true)}
              >
                <Trash2 className="size-4" />
                {deletion.label}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {deletion && (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={deletion.title}
          description={deletion.text}
          confirmLabel={deletion.confirm}
          loading={removing}
          onConfirm={() => void confirm()}
        />
      )}
    </div>
  );
}
