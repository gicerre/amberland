"use client";

import { Loader2, X } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
  extractMentionIds,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import { useAllEntities } from "@/features/entities/data";
import type { Entity, RichText } from "@/types/entities";

import { usePageLinks, usePageMutations } from "../data";
import type { Slot } from "../order";
import { PageLinks, type PageLink } from "./page-links";

const PageEditor = dynamic(
  () => import("./page-prose").then((module) => module.PageEditor),
  { ssr: false, loading: () => <div className="min-h-64" /> }
);

/** Avvisa prima di lasciare la pagina con testo non salvato. */
function useUnsavedGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    const onClick = (event: MouseEvent) => {
      const anchor =
        event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!anchor || anchor.getAttribute("target") === "_blank") return;
      if (window.confirm("La pagina non è salvata. Vuoi uscire lo stesso?")) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);
}

/** Il foglio in scrittura: una pagina nuova (`page` null) o una esistente. */
export function PageForm({
  page,
  slot,
  onClose,
}: {
  page: Entity | null;
  /** Dove nasce la pagina nuova; ignorata in modifica. */
  slot: Slot;
  onClose: () => void;
}) {
  const { data: entities } = useAllEntities();
  const { data: saved } = usePageLinks(page?.id);
  const { write, rewrite } = usePageMutations();

  const [name, setName] = useState(page?.name ?? "");
  const [subtitle, setSubtitle] = useState(page?.chronicle?.subtitle ?? "");
  const [author, setAuthor] = useState(page?.chronicle?.authorInWorld ?? "");
  const [imageUrl, setImageUrl] = useState(page?.imageUrl ?? "");
  const [text, setText] = useState<RichText>(page?.description ?? "");
  const [added, setAdded] = useState<PageLink[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  // Le menzioni già presenti non vanno ricollegate: solo quelle nuove.
  const mentioned = useRef<Set<string> | null>(null);
  mentioned.current ??= new Set(
    extractMentionIds(page?.description as RichTextValue)
  );

  const saving = write.isPending || rewrite.isPending;
  useUnsavedGuard(dirty && !saving);

  const kept = (saved ?? []).filter(
    (link) => !link.relationId || !removed.includes(link.relationId)
  );
  const fresh = added.filter(
    (link) => !kept.some((other) => other.entity.id === link.entity.id)
  );
  const links = [...kept, ...fresh];

  const edit = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setDirty(true);
  };

  const addLink = (entity: Entity, label: string) => {
    setAdded((current) =>
      current.some((link) => link.entity.id === entity.id)
        ? current
        : [...current, { relationId: null, entity, label }]
    );
    setDirty(true);
  };

  const removeLink = (link: PageLink) => {
    if (link.relationId) {
      setRemoved((current) => [...current, link.relationId!]);
    }
    // Anche se salvato: una copia appena aggiunta non deve ricomparire.
    setAdded((current) =>
      current.filter((other) => other.entity.id !== link.entity.id)
    );
    setDirty(true);
  };

  const changeText = (value: RichText) => {
    setText(value);
    setDirty(true);
    for (const id of extractMentionIds(value as RichTextValue)) {
      if (mentioned.current!.has(id)) continue;
      mentioned.current!.add(id);
      const entity = (entities ?? []).find((candidate) => candidate.id === id);
      if (entity && id !== page?.id) addLink(entity, "");
    }
  };

  const save = () => {
    if (!name.trim()) {
      toast.error("Dai un titolo alla pagina");
      return;
    }
    const draft = { name, subtitle, authorInWorld: author, imageUrl, description: text };
    const done = { onSuccess: onClose };
    if (page) {
      rewrite.mutate({ page, draft, added: fresh, removed }, done);
    } else {
      write.mutate({ draft, slot, links: fresh }, done);
    }
  };

  return (
    <article
      className="tome-sheet"
      data-margin="true"
      aria-label={page ? "Modifica della pagina" : "Pagina nuova"}
    >
      <header className="tome-heading">
      <div className="tome-title">
        <textarea
          autoFocus={!page}
          rows={1}
          className="tome-field"
          aria-label="Titolo della pagina"
          placeholder="Titolo della pagina"
          value={name}
          onChange={(event) =>
            edit(setName)(event.target.value.replace(/\n/g, " "))
          }
        />
      </div>
      <div className="tome-subtitle mt-2">
        <textarea
          rows={1}
          className="tome-field"
          aria-label="Sottotitolo, facoltativo"
          placeholder="Sottotitolo (facoltativo)"
          value={subtitle}
          onChange={(event) =>
            edit(setSubtitle)(event.target.value.replace(/\n/g, " "))
          }
        />
      </div>
        <div className="tome-rule" aria-hidden />
      </header>

      <div className="tome-body" data-margin="true">
        <div className="tome-prose-column">
          {imageUrl && (
            <div className="mb-6">
              <Image
                src={imageUrl}
                alt=""
                width={1280}
                height={800}
                className="mx-auto h-auto max-h-[28rem] w-auto max-w-full"
              />
              <button
                type="button"
                className="tome-action"
                onClick={() => edit(setImageUrl)("")}
              >
                <X className="size-4" />
                Togli l&rsquo;illustrazione
              </button>
            </div>
          )}
          <PageEditor
            value={page?.description as RichTextValue}
            entities={entities ?? []}
            onChange={(value) => changeText(value as RichText)}
          />
          <div className="tome-signature mt-4">
            <input
              className="tome-field"
              aria-label="Firma, facoltativa"
              placeholder="Firma di chi scrive (facoltativa)"
              value={author}
              onChange={(event) => edit(setAuthor)(event.target.value)}
            />
          </div>
        </div>
        <PageLinks
          links={links}
          pageId={page?.id}
          navigable={false}
          onAdd={addLink}
          onRemove={removeLink}
        />
      </div>

      <div className="tome-bar tome-bar-bottom">
        <button
          type="button"
          className="tome-action"
          disabled={saving}
          onClick={() => (dirty ? setConfirmLeave(true) : onClose())}
        >
          Annulla
        </button>
        <button
          type="button"
          className="tome-action tome-action-primary"
          disabled={saving}
          onClick={save}
        >
          {saving && <Loader2 className="size-4 animate-spin" />}
          Salva la pagina
        </button>
      </div>

      <ConfirmDialog
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        title="Lasciare la pagina senza salvare?"
        description="Quello che hai scritto da quando l'hai aperta andrà perso."
        confirmLabel="Esci senza salvare"
        onConfirm={onClose}
      />
    </article>
  );
}
