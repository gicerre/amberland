"use client";

import { Link2, Plus, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useAllEntities } from "@/features/entities/data";
import { ENTITY_REGISTRY } from "@/features/entities/registry";
import { ENTITY_TYPES, type Entity } from "@/types/entities";

/** Un collegamento della pagina; `relationId` è null finché non è salvato. */
export interface PageLink {
  relationId: string | null;
  entity: Entity;
  label: string;
}

/**
 * Il margine della pagina: le voci del mondo a cui è collegata, per tipo.
 * Con `onAdd`/`onRemove` si gestiscono sul posto.
 */
export function PageLinks({
  links,
  pageId,
  navigable = true,
  onAdd,
  onRemove,
}: {
  links: PageLink[];
  /** La pagina stessa, da escludere dalla ricerca. */
  pageId?: string;
  /** Mentre si scrive i nomi non sono link: un tocco farebbe perdere il testo. */
  navigable?: boolean;
  onAdd?: (entity: Entity, label: string) => void;
  onRemove?: (link: PageLink) => void;
}) {
  const groups = ENTITY_TYPES.map((type) => ({
    type,
    items: links
      .filter((link) => link.entity.type === type)
      .sort((a, b) => a.entity.name.localeCompare(b.entity.name, "it")),
  })).filter((group) => group.items.length > 0);

  return (
    <aside className="tome-margin" aria-label="Collegamenti della pagina">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
        {groups.map(({ type, items }) => (
          <div key={type}>
            <p className="tome-margin-type">{ENTITY_REGISTRY[type].plural}</p>
            <ul>
              {items.map((link) => (
                <li
                  key={link.relationId ?? link.entity.id}
                  className="flex items-start justify-between gap-1"
                >
                  <span className="min-w-0 py-1">
                    {navigable ? (
                      <Link
                        href={`/entita/${link.entity.id}`}
                        className="tome-link"
                      >
                        {link.entity.name}
                      </Link>
                    ) : (
                      link.entity.name
                    )}
                    {link.label && (
                      <span className="block text-[0.9em] text-[color:var(--tome-ink-soft)] italic">
                        {link.label}
                      </span>
                    )}
                  </span>
                  {onRemove && (
                    <button
                      type="button"
                      className="tome-action -my-1 shrink-0"
                      aria-label={`Togli il collegamento a ${link.entity.name}`}
                      onClick={() => onRemove(link)}
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {onAdd && <LinkPicker links={links} pageId={pageId} onAdd={onAdd} />}
    </aside>
  );
}

function LinkPicker({
  links,
  pageId,
  onAdd,
}: {
  links: PageLink[];
  pageId?: string;
  onAdd: (entity: Entity, label: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [label, setLabel] = useState("");
  const { data: entities } = useAllEntities();

  const term = search.trim().toLowerCase();
  const results = useMemo(() => {
    if (!term) return [];
    const linked = new Set(links.map((link) => link.entity.id));
    const rank = (entity: Entity) =>
      entity.name.toLowerCase().startsWith(term) ? 0 : 1;
    return (entities ?? [])
      .filter(
        (entity) =>
          entity.id !== pageId &&
          !linked.has(entity.id) &&
          entity.name.toLowerCase().includes(term)
      )
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 8);
  }, [entities, links, pageId, term]);

  const add = (entity: Entity) => {
    onAdd(entity, label.trim());
    setSearch("");
    setLabel("");
  };

  if (!open) {
    return (
      <button
        type="button"
        className="tome-action mt-2 -ml-2.5"
        onClick={() => setOpen(true)}
      >
        <Link2 className="size-4" />
        Collega al mondo
      </button>
    );
  }

  return (
    <div
      className="mt-3"
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
      }}
    >
      <input
        autoFocus
        type="search"
        className="tome-field min-h-11"
        aria-label="Cerca una voce del mondo"
        placeholder="Personaggio, luogo, oggetto…"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (results[0]) add(results[0]);
        }}
      />
      <input
        className="tome-field min-h-11"
        aria-label="Tipo di legame, facoltativo"
        placeholder="Legame (facoltativo)"
        value={label}
        onChange={(event) => setLabel(event.target.value)}
      />
      {term && (
        <ul className="mt-1" aria-label="Risultati">
          {results.map((entity) => (
            <li key={entity.id}>
              <button
                type="button"
                className="tome-action w-full !justify-start !px-1 text-left"
                onClick={() => add(entity)}
              >
                <Plus className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1">
                  {entity.name}
                  <span className="block text-xs opacity-85">
                    {ENTITY_REGISTRY[entity.type].label}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {results.length === 0 && (
            <li className="py-2 text-[color:var(--tome-ink-soft)] italic">
              Nessuna voce da collegare con questo nome.
            </li>
          )}
        </ul>
      )}
      <button
        type="button"
        className="tome-action -ml-2.5"
        onClick={() => setOpen(false)}
      >
        Chiudi
      </button>
    </div>
  );
}
