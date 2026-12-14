"use client";

import {
  ArrowUpDown,
  Eye,
  EyeOff,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useState } from "react";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
  isEmptyRichText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  useEntityMutations,
  useRelationMutations,
} from "@/features/entities/data";
import { PLAYER_VISIBLE, type Entity } from "@/types/entities";

import { usePageLinks } from "../data";
import { Folio } from "./folio";
import { PageLinks } from "./page-links";

const PageText = dynamic(
  () => import("./page-prose").then((module) => module.PageText),
  { ssr: false, loading: () => <div className="min-h-64" /> }
);

/** Una pagina del libro, in lettura. */
export function TomePage({
  page,
  number,
  total,
  canWrite,
  onEdit,
  onMove,
}: {
  page: Entity;
  /** Numero della pagina, da 1, fra quelle visibili al lettore. */
  number: number;
  total: number;
  canWrite: boolean;
  /** Assente mentre si sta già scrivendo un'altra pagina. */
  onEdit?: () => void;
  onMove?: () => void;
}) {
  const { data: links } = usePageLinks(page.id);
  const { add, remove: unlink } = useRelationMutations();
  const { remove, setVisibility } = useEntityMutations();
  const [deleteOpen, setDeleteOpen] = useState(false);

  const hidden = !PLAYER_VISIBLE.includes(page.visibility);
  const hasMargin = canWrite || (links ?? []).length > 0;
  const text = page.description as RichTextValue;

  return (
    <article
      className="tome-sheet tome-reading"
      data-margin={hasMargin}
      aria-labelledby={`pagina-${page.id}`}
    >
      {canWrite && (
        <div className="-mt-5 mb-2 flex flex-wrap items-center justify-end sm:-mt-8 sm:-mr-5">
          {hidden && (
            <span className="mr-auto flex items-center gap-1.5 text-[0.9375rem] text-[color:var(--tome-ink-soft)] italic">
              <EyeOff className="size-4" aria-hidden />
              Nascosta ai giocatori
            </span>
          )}
          {onEdit && (
            <button type="button" className="tome-action" onClick={onEdit}>
              <Pencil className="size-4" />
              Modifica
            </button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="tome-action"
                aria-label={`Altre azioni per ${page.name}`}
              >
                <MoreHorizontal className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem
                onSelect={() =>
                  setVisibility.mutate({
                    entity: page,
                    visibility: hidden ? "PUBLIC" : "MASTER_ONLY",
                  })
                }
              >
                {hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                {hidden ? "Mostra ai giocatori" : "Nascondi ai giocatori"}
              </DropdownMenuItem>
              {onMove && (
                <DropdownMenuItem onSelect={onMove}>
                  <ArrowUpDown className="size-4" />
                  Sposta in un altro punto
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setDeleteOpen(true)}
              >
                <Trash2 className="size-4" />
                Elimina la pagina
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      <header className="tome-heading">
        <h2 id={`pagina-${page.id}`} className="tome-title">
          {page.name}
        </h2>
        {page.chronicle?.subtitle && (
          <p className="tome-subtitle mt-2">{page.chronicle.subtitle}</p>
        )}
        <div className="tome-rule" aria-hidden />
      </header>

      <div className="tome-body" data-margin={hasMargin}>
        <div className="tome-prose-column">
          {page.imageUrl && (
            <Image
              src={page.imageUrl}
              alt={`Illustrazione: ${page.name}`}
              width={1280}
              height={800}
              className="mx-auto mb-7 h-auto max-h-[34rem] w-auto max-w-full sepia-[.18]"
            />
          )}
          {!isEmptyRichText(text) && <PageText content={text} />}
          {page.chronicle?.authorInWorld && (
            <p className="tome-signature mt-6">{page.chronicle.authorInWorld}</p>
          )}
        </div>
        {hasMargin && (
          <PageLinks
            links={links ?? []}
            pageId={page.id}
            onAdd={
              canWrite
                ? (entity, label) => add.mutate({ from: page, to: entity, label })
                : undefined
            }
            onRemove={
              canWrite
                ? (link) => link.relationId && unlink.mutate(link.relationId)
                : undefined
            }
          />
        )}
      </div>

      <Folio number={number} total={total} />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Eliminare «${page.name}»?`}
        description="La pagina e i suoi collegamenti spariranno per sempre. Le altre pagine restano come sono."
        loading={remove.isPending}
        onConfirm={() =>
          remove.mutate(page, { onSuccess: () => setDeleteOpen(false) })
        }
      />
    </article>
  );
}
