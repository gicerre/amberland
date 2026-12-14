"use client";

import { EyeOff } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useState } from "react";

import {
  isEmptyRichText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import { useRelationMutations } from "@/features/entities/data";
import { PLAYER_VISIBLE } from "@/types/entities";

import type { PageItem } from "../book";
import { usePageLinks } from "../data";
import { Folio } from "./folio";
import { ItemMenu } from "./item-menu";
import { MarginNotes } from "./margin-notes";
import { PageLinks } from "./page-links";
import { useTome } from "./tome-context";

const PageText = dynamic(
  () => import("./page-prose").then((module) => module.PageText),
  { ssr: false, loading: () => <div className="min-h-64" /> }
);

/** Una pagina scritta a mano, in lettura. */
export function TomePage({
  item,
  number,
  total,
}: {
  item: PageItem;
  /** Numero della pagina, da 1, fra quelle visibili al lettore. */
  number: number;
  total: number;
}) {
  const { page } = item;
  const tome = useTome();
  const canWrite = tome.isMaster && !tome.reading;
  const [annotating, setAnnotating] = useState(false);
  const { data: links } = usePageLinks(page.id);
  const { add, remove: unlink } = useRelationMutations();

  const hidden = !PLAYER_VISIBLE.includes(page.visibility);
  const hasMargin = canWrite || (links ?? []).length > 0;
  const text = page.description as RichTextValue;

  return (
    <article
      className="tome-sheet tome-reading"
      data-margin={hasMargin}
      data-item={item.key}
      aria-labelledby={`pagina-${page.id}`}
    >
      <ItemMenu item={item} onAnnotate={() => setAnnotating(true)} />
      {hidden && (
        <p className="tome-chapter-hidden mb-3">
          <EyeOff className="size-4" aria-hidden />
          Nascosta ai giocatori
        </p>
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

      <MarginNotes
        itemKey={item.key}
        adding={annotating}
        onDone={() => setAnnotating(false)}
      />
      <Folio number={number} total={total} />
    </article>
  );
}
