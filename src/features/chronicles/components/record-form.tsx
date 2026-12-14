"use client";

import { Loader2 } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import type { RichTextValue } from "@/components/shared/rich-text-utils";
import { useAuth } from "@/features/auth/auth-provider";
import { characterStatusPatch } from "@/features/characters/data";
import {
  useAllEntities,
  useEntity,
  useEntityMutations,
  type EntityInput,
} from "@/features/entities/data";
import { ENTITY_REGISTRY, type FieldDef } from "@/features/entities/registry";
import { questStatusFields } from "@/features/entities/status";
import { useItemMutations } from "@/features/items/data";
import { useNoteMutations } from "@/features/party/diary/data";
import type {
  CharacterStatus,
  Entity,
  FieldValue,
  RichText,
} from "@/types/entities";
import type { NoteContent } from "@/types/notes";

import type {
  AcquisitionRecord,
  BookRecord,
  HistoryRecord,
  NoteRecord,
} from "../book";
import { recordSourceId } from "../book";
import { addRelations, removeRelations, usePageLinks } from "../data";
import { Field, FormBar, TitleField } from "./form-parts";
import { ImageField } from "./image-field";
import { PageLinks, type PageLink } from "./page-links";

const PageEditor = dynamic(
  () => import("./page-prose").then((module) => module.PageEditor),
  { ssr: false, loading: () => <div className="min-h-64" /> }
);

/* ============================================================
 * Modifica di una registrazione sul suo foglio. Non esiste una copia per
 * il libro: si scrive la fonte (scheda, nota, oggetto), con le stesse
 * regole e gli stessi permessi della sua pagina originale.
 * ============================================================ */

export function RecordForm({
  record,
  onClose,
}: {
  record: BookRecord;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "start" });
  }, []);

  let form: ReactNode;
  if (record.kind === "note") {
    form = <NoteForm record={record} onClose={onClose} />;
  } else if (record.kind === "history") {
    form = <HistoryForm record={record} onClose={onClose} />;
  } else if (record.kind === "acquisition" && !record.sourceId) {
    form = <FreeItemForm record={record} onClose={onClose} />;
  } else {
    form = <SourceForm id={recordSourceId(record)!} onClose={onClose} />;
  }
  return (
    <div ref={ref} className="scroll-mt-16">
      {form}
    </div>
  );
}

/** Dice, prima di scrivere, dove finirà la modifica. */
function SyncedWith({ children }: { children: ReactNode }) {
  return <p className="tome-synced">{children}</p>;
}

/* ----------------------------- La scheda ---------------------------- */

function SourceForm({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: entity } = useEntity(id);
  // La copia di partenza: i dati che si ricaricano non toccano il modulo.
  const [base, setBase] = useState<Entity | null>(null);
  useEffect(() => {
    if (entity) setBase((current) => current ?? entity);
  }, [entity]);

  if (!base) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3">
        {entity === null ? (
          "Questa scheda non esiste più."
        ) : (
          <Loader2 className="size-5 animate-spin" aria-label="Apro la scheda" />
        )}
        <button type="button" className="tome-action" onClick={onClose}>
          Chiudi
        </button>
      </div>
    );
  }
  return <EntityForm base={base} onClose={onClose} />;
}

/** I campi che si cambiano solo dalla scheda, dove hanno altri effetti. */
function editableFields(entity: Entity): FieldDef[] {
  const isPC = entity.fields.kind === "PC";
  return ENTITY_REGISTRY[entity.type].fields.filter(({ key }) => {
    if (key === "conservabile" || key === "partyMember") return false;
    if (key === "eventOrder") return false;
    if (entity.type !== "character") return true;
    if (isPC) return key === "race" || key === "status";
    // Razza e classe nascoste ai giocatori stanno fra i dati riservati.
    if (key === "race") return entity.fields.showRace !== false;
    if (key === "class") {
      return entity.fields.showClass !== false && entity.fields.npcComplete !== true;
    }
    return true;
  });
}

function EntityForm({ base, onClose }: { base: Entity; onClose: () => void }) {
  const { isMaster } = useAuth();
  const { data: entities } = useAllEntities();
  const { data: savedLinks } = usePageLinks(base.id);
  const { update } = useEntityMutations();
  const { syncQuestEvent } = useNoteMutations();

  const isPC = base.fields.kind === "PC";
  // Le Rules lasciano ai giocatori il solo avanzamento delle missioni.
  const onlyStatus = base.type === "quest" && !isMaster;
  const fields = editableFields(base).filter(
    ({ key }) => !onlyStatus || key === "status"
  );

  const [name, setName] = useState(base.name);
  const [imageUrl, setImageUrl] = useState(base.imageUrl);
  const [text, setText] = useState<RichText>(base.description);
  const [tags, setTags] = useState(base.tags.join(", "));
  const [values, setValues] = useState<Record<string, FieldValue>>(base.fields);
  const [added, setAdded] = useState<PageLink[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [uploading, setUploading] = useState(false);

  const edit = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setDirty(true);
  };
  const setField = (key: string, value: FieldValue) => {
    setValues((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };

  const links = [
    ...(savedLinks ?? []).filter(
      (link) => !link.relationId || !removed.includes(link.relationId)
    ),
    ...added,
  ];

  const save = () => {
    if (name.trim().length < 2) {
      toast.error("Il nome è troppo corto");
      return;
    }
    const status = String(values.status ?? "");
    const statusChanged = status !== String(base.fields.status ?? "");
    let nextFields = values;
    let history: Entity["history"];
    if (statusChanged && base.type === "quest") {
      nextFields = questStatusFields(values, status);
    } else if (statusChanged && base.type === "character") {
      const patch = characterStatusPatch(base, status as CharacterStatus);
      nextFields = { ...values, ...{ status, isDead: patch.fields.isDead } };
      history = patch.history;
    }
    const data: Partial<EntityInput> = onlyStatus
      ? { fields: nextFields }
      : {
          name: name.trim(),
          imageUrl,
          fields: nextFields,
          ...(isPC
            ? {}
            : {
                description: text,
                tags: tags
                  .split(",")
                  .map((tag) => tag.trim())
                  .filter(Boolean),
              }),
          ...(history ? { history } : {}),
        };
    update.mutate(
      {
        entity: base,
        data,
        ask: true,
        origin: "book",
        also: (tx) => {
          removeRelations(tx, removed);
          addRelations(tx, { ...base, name: name.trim() }, added);
        },
      },
      {
        onSuccess: () => {
          if (statusChanged && base.type === "quest") {
            syncQuestEvent.mutate({
              entity: { ...base, name: name.trim(), fields: nextFields },
              status,
            });
          }
          onClose();
        },
      }
    );
  };

  const short = fields.filter(({ kind }) => kind !== "textarea");
  const long = fields.filter(({ kind }) => kind === "textarea");

  return (
    <div>
      <SyncedWith>
        Stai modificando la scheda originale di «{base.name}»: il cambiamento vale
        in tutta l&rsquo;app.
        {isPC && (
          <>
            {" "}
            Storia, classi ed equipaggiamento si cambiano{" "}
            <Link
              href={`/entita/${base.id}`}
              target="_blank"
              className="tome-link"
            >
              sulla scheda di gioco
            </Link>
            .
          </>
        )}
      </SyncedWith>

      {onlyStatus ? (
        <h2 className="tome-title mb-6">{base.name}</h2>
      ) : (
        <>
          <div className="mb-5">
            <TitleField value={name} label="Nome" onChange={edit(setName)} />
          </div>
          <ImageField
            value={imageUrl}
            folder={base.type}
            onChange={edit(setImageUrl)}
            onBusy={setUploading}
          />
        </>
      )}

      {short.length > 0 && (
        <div className="mb-7 grid gap-x-8 gap-y-4 sm:grid-cols-2">
          {short.map((field) => (
            <ShortField
              key={field.key}
              field={field}
              value={values[field.key]}
              onChange={(value) => setField(field.key, value)}
            />
          ))}
        </div>
      )}

      {!isPC && !onlyStatus && (
        <>
          <PageEditor
            value={base.description as RichTextValue}
            entities={entities ?? []}
            label="Descrizione"
            placeholder="Storia, atmosfere, dettagli. Con @ citi un'altra voce del mondo…"
            onChange={(value) => edit(setText)(value as RichText)}
          />
          {long.map((field) => (
            <section key={field.key} className="mt-6">
              <h3 className="tome-margin-type">{field.label}</h3>
              {typeof (base.fields[field.key] ?? "") === "string" ? (
                <textarea
                  rows={2}
                  className="tome-field"
                  aria-label={field.label}
                  placeholder="Una voce per riga"
                  value={String(values[field.key] ?? "")}
                  onChange={(event) => setField(field.key, event.target.value)}
                />
              ) : (
                <PageEditor
                  compact
                  value={base.fields[field.key] as RichTextValue}
                  entities={entities ?? []}
                  label={field.label}
                  placeholder={field.label}
                  onChange={(value) => setField(field.key, value as FieldValue)}
                />
              )}
            </section>
          ))}
          <div className="mt-6">
            <Field label="Segni, separati da virgola">
              <input
                className="tome-field min-h-11"
                value={tags}
                onChange={(event) => edit(setTags)(event.target.value)}
              />
            </Field>
          </div>
        </>
      )}

      {isMaster && (
        <div className="mt-8">
          <PageLinks
            links={links}
            pageId={base.id}
            navigable={false}
            onAdd={(entity, label) => {
              setAdded((current) => [...current, { relationId: null, entity, label }]);
              setDirty(true);
            }}
            onRemove={(link) => {
              if (link.relationId) {
                setRemoved((current) => [...current, link.relationId!]);
              } else {
                setAdded((current) =>
                  current.filter((other) => other.entity.id !== link.entity.id)
                );
              }
              setDirty(true);
            }}
          />
        </div>
      )}

      <FormBar
        dirty={dirty}
        saving={update.isPending}
        disabled={uploading}
        saveLabel="Salva nella scheda"
        onSave={save}
        onClose={onClose}
      />
    </div>
  );
}

function ShortField({
  field,
  value,
  onChange,
}: {
  field: FieldDef;
  value: FieldValue | undefined;
  onChange: (value: FieldValue) => void;
}) {
  if (field.kind === "switch") {
    return (
      <label className="flex min-h-11 items-center gap-3 self-end">
        <input
          type="checkbox"
          className="size-4 accent-[color:var(--tome-rubric)]"
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
        />
        {field.label}
      </label>
    );
  }
  return (
    <Field label={field.label}>
      {field.kind === "select" ? (
        <select
          className="tome-field min-h-11"
          value={String(value ?? "")}
          onChange={(event) => onChange(event.target.value)}
        >
          {!field.options?.some((option) => option.value === value) && (
            <option value={String(value ?? "")}>{String(value || "Non indicato")}</option>
          )}
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          className="tome-field min-h-11"
          type={field.kind === "number" ? "number" : "text"}
          placeholder={field.placeholder}
          value={String(value ?? "")}
          onChange={(event) =>
            onChange(
              field.kind === "number" && event.target.value !== ""
                ? event.target.valueAsNumber
                : event.target.value
            )
          }
        />
      )}
    </Field>
  );
}

/* ---------------------- Nota, storico, oggetto ---------------------- */

function NoteForm({ record, onClose }: { record: NoteRecord; onClose: () => void }) {
  const [base] = useState(record.note);
  const { data: entities } = useAllEntities();
  const { update } = useNoteMutations();
  const [title, setTitle] = useState(base.title);
  const [content, setContent] = useState<NoteContent>(base.content);
  const [dirty, setDirty] = useState(false);

  return (
    <div>
      <SyncedWith>
        Stai modificando la nota di {base.authorName} nel Diario di Campagna: cambierà
        anche lì.
      </SyncedWith>
      <div className="mb-5">
        <TitleField
          value={title}
          label="Titolo della nota"
          onChange={(value) => {
            setTitle(value);
            setDirty(true);
          }}
        />
      </div>
      <PageEditor
        value={base.content as RichTextValue}
        entities={entities ?? []}
        label="Testo della nota"
        placeholder="Scrivi qui la nota…"
        onChange={(value) => {
          setContent(value);
          setDirty(true);
        }}
      />
      <FormBar
        dirty={dirty}
        saving={update.isPending}
        disabled={title.trim().length < 2}
        saveLabel="Salva nel Diario"
        onSave={() =>
          update.mutate(
            {
              note: base,
              title,
              content,
              visibility: base.visibility,
              origin: "book",
            },
            { onSuccess: onClose }
          )
        }
        onClose={onClose}
      />
    </div>
  );
}

function HistoryForm({
  record,
  onClose,
}: {
  record: HistoryRecord;
  onClose: () => void;
}) {
  const { data: entity } = useEntity(record.source.id);
  const { update } = useEntityMutations();
  const [title, setTitle] = useState(record.title);
  const [detail, setDetail] = useState(record.detail);
  const dirty = title !== record.title || detail !== record.detail;

  const save = () => {
    if (!entity) return;
    update.mutate(
      {
        entity,
        origin: "book",
        data: {
          history: (entity.history ?? []).map((entry) =>
            entry.id === record.entryId
              ? { ...entry, title: title.trim(), detail: detail.trim() }
              : entry
          ),
        },
      },
      { onSuccess: onClose }
    );
  };

  return (
    <div>
      <SyncedWith>
        Stai modificando lo storico sulla scheda di «{record.source.name}».
      </SyncedWith>
      <Field label="Titolo">
        <input
          className="tome-field min-h-11"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>
      <div className="mt-4">
        <Field label="Racconto">
          <textarea
            rows={4}
            className="tome-field"
            value={detail}
            onChange={(event) => setDetail(event.target.value)}
          />
        </Field>
      </div>
      <FormBar
        dirty={dirty}
        saving={update.isPending}
        disabled={!entity || !title.trim()}
        saveLabel="Salva nella scheda"
        onSave={save}
        onClose={onClose}
      />
    </div>
  );
}

function FreeItemForm({
  record,
  onClose,
}: {
  record: AcquisitionRecord;
  onClose: () => void;
}) {
  const { update } = useItemMutations();
  const [name, setName] = useState(record.name);
  const [notes, setNotes] = useState(record.description);
  const [imageUrl, setImageUrl] = useState(record.imageUrl);
  const [uploading, setUploading] = useState(false);
  const dirty =
    name !== record.name ||
    notes !== record.description ||
    imageUrl !== record.imageUrl;
  const itemId = record.itemId!;

  const save = () => {
    const before = {
      name: record.name,
      notes: record.description,
      imageUrl: record.imageUrl,
    };
    update.mutate(
      { itemId, patch: { name: name.trim(), notes, imageUrl } },
      {
        onSuccess: () => {
          toast.success("Oggetto aggiornato", {
            duration: 10_000,
            action: {
              label: "Annulla",
              onClick: () => update.mutate({ itemId, patch: before }),
            },
          });
          onClose();
        },
      }
    );
  };

  return (
    <div>
      <SyncedWith>
        Stai modificando l&rsquo;oggetto del party: cambierà anche nella borsa di chi lo
        porta.
      </SyncedWith>
      <div className="mb-5">
        <TitleField value={name} label="Nome dell'oggetto" onChange={setName} />
      </div>
      <ImageField
        value={imageUrl}
        folder="item"
        onChange={setImageUrl}
        onBusy={setUploading}
      />
      <Field label="Descrizione">
        <textarea
          rows={4}
          className="tome-field"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
        />
      </Field>
      <FormBar
        dirty={dirty}
        saving={update.isPending}
        disabled={uploading || !name.trim()}
        saveLabel="Salva nell'oggetto"
        onSave={save}
        onClose={onClose}
      />
    </div>
  );
}
