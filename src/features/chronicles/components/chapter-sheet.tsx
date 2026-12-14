"use client";

import { EyeOff } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import {
  isEmptyRichText,
  richTextToPlainText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import { HISTORY_TYPE_LABELS } from "@/features/characters/constants";
import { ENTITY_REGISTRY } from "@/features/entities/registry";
import type { EntityType } from "@/types/entities";

import {
  chapterRubric,
  milestoneSentence,
  type AcquisitionRecord,
  type BookRecord,
  type DeclarationRecord,
  type MilestoneRecord,
  type NoteRecord,
  type RecordLink,
  type RecordSource,
  type RegisterSheet,
} from "../book";
import { Folio } from "./folio";

const PageText = dynamic(
  () => import("./page-prose").then((module) => module.PageText),
  { ssr: false, loading: () => <div className="min-h-24" /> }
);

/**
 * Come si impagina il capitolo di ogni tipo di voce:
 *  - portrait: ritratto a lato, con i tratti sotto (personaggi, creature)
 *  - view:     veduta larga in apertura (luoghi, eventi)
 *  - relic:    oggetto o emblema al centro (oggetti, fazioni)
 *  - charge:   incarico, con obiettivi e ricompense (missioni)
 */
type Layout = "portrait" | "view" | "relic" | "charge";

const LAYOUTS: Record<EntityType, Layout> = {
  character: "portrait",
  creature: "portrait",
  world: "view",
  region: "view",
  city: "view",
  location: "view",
  event: "view",
  session: "view",
  item: "relic",
  faction: "relic",
  quest: "charge",
  chronicle: "view",
};

/** Campi che il libro racconta altrove, o che servono solo all'app. */
const SKIPPED_FIELDS = new Set(["status", "partyMember", "conservabile"]);
/** Stati di partenza ovvi: non aggiungono nulla alla dichiarazione. */
const PLAIN_STATUSES = new Set(["", "ALIVE", "AVAILABLE"]);
/** Sotto questa lunghezza un capolettera pesa più del testo. */
const DROP_CAP_FROM = 280;

interface Fact {
  label: string;
  value: string;
}
/** Un campo disteso: testo semplice, o formattato se salvato dalla scheda. */
interface LongFact {
  label: string;
  value: RichTextValue;
}

/** I campi della scheda: brevi (tratti) e distesi (paragrafi). */
function readFacts(source: RecordSource, initialStatus?: string) {
  const { fields } = ENTITY_REGISTRY[source.type];
  const short: Fact[] = [];
  const long: LongFact[] = [];
  for (const field of fields) {
    const raw = source.fields[field.key];
    if (SKIPPED_FIELDS.has(field.key) || !raw) continue;
    if (field.kind === "textarea") {
      const value = raw as RichTextValue;
      if (!isEmptyRichText(value)) long.push({ label: field.label, value });
      continue;
    }
    if (typeof raw === "object") continue;
    const value =
      field.kind === "switch"
        ? "Sì"
        : (field.options?.find((option) => option.value === raw)?.label ??
          String(raw));
    short.push({ label: field.label, value });
  }
  const status = fields
    .find((field) => field.key === "status")
    ?.options?.find((option) => option.value === initialStatus);
  if (initialStatus && status && !PLAIN_STATUSES.has(initialStatus)) {
    short.push({ label: "Stato", value: status.label });
  }
  return { short: [...short, ...source.facts], long };
}

/* ------------------------------ Pezzi ------------------------------ */

function Heading({
  record,
  name,
  href,
}: {
  record: BookRecord;
  name: string;
  href: string | null;
}) {
  return (
    <header className="tome-chapter-heading">
      <p className="tome-rubric">
        <span>{chapterRubric(record)}</span>
      </p>
      <h2 className="tome-title">
        {href ? (
          <Link href={href} className="tome-link">
            {name}
          </Link>
        ) : (
          name
        )}
      </h2>
      {record.hidden && (
        <p className="tome-chapter-hidden">
          <EyeOff className="size-4" aria-hidden />
          Nascosto ai giocatori
        </p>
      )}
    </header>
  );
}

function Facts({ facts, inline = false }: { facts: Fact[]; inline?: boolean }) {
  if (facts.length === 0) return null;
  return (
    <dl className={inline ? "tome-facts tome-facts-inline" : "tome-facts"}>
      {facts.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Prose({ text, centred }: { text: RichTextValue; centred: boolean }) {
  if (isEmptyRichText(text)) return null;
  const long = richTextToPlainText(text).length >= DROP_CAP_FROM;
  return (
    <div className={long ? "tome-reading" : centred ? "text-center" : undefined}>
      <PageText content={text} />
    </div>
  );
}

/** Un campo disteso: più righe diventano un elenco. */
function Passage({ label, value }: LongFact) {
  if (typeof value !== "string") {
    return (
      <section className="tome-passage">
        <h3>{label}</h3>
        <PageText content={value} />
      </section>
    );
  }
  const lines = value
    .split("\n")
    .map((line) => line.replace(/^\s*[•\-*–]\s*/, "").trim())
    .filter(Boolean);
  return (
    <section className="tome-passage">
      <h3>{label}</h3>
      {lines.length > 1 ? (
        <ul>
          {lines.map((line, index) => (
            <li key={index}>{line}</li>
          ))}
        </ul>
      ) : (
        <p>{lines[0]}</p>
      )}
    </section>
  );
}

function Gallery({ images, name }: { images: string[]; name: string }) {
  if (images.length === 0) return null;
  return (
    <div className="tome-gallery">
      {images.map((url, index) => (
        <Image
          key={url}
          src={url}
          alt={`${name}, immagine ${index + 2}`}
          width={640}
          height={480}
        />
      ))}
    </div>
  );
}

function Links({ links }: { links: RecordLink[] }) {
  if (links.length === 0) return null;
  return (
    <p className="tome-chapter-links">
      <span className="tome-margin-type">Legami</span>{" "}
      {links.map((link, index) => (
        <Fragment key={link.id}>
          {index > 0 && " · "}
          <Link href={`/entita/${link.id}`} className="tome-link">
            {link.name}
          </Link>
          {link.label && <em> {link.label.toLowerCase()}</em>}
        </Fragment>
      ))}
    </p>
  );
}

/* ----------------------------- Capitoli ---------------------------- */

function Declaration({ record }: { record: DeclarationRecord }) {
  const { source, links, found } = record;
  const layout = LAYOUTS[source.type];
  const { short, long } = readFacts(source, record.initialStatus);
  if (found) {
    short.push({ label: "Custodia", value: found.place });
    if (found.quantity > 1) {
      short.push({ label: "Quantità", value: String(found.quantity) });
    }
  }
  const image = source.imageUrl && (
    <Image
      src={source.imageUrl}
      alt={`Illustrazione: ${source.name}`}
      width={layout === "view" ? 1280 : 640}
      height={layout === "view" ? 720 : 640}
    />
  );

  let opening: ReactNode;
  if (layout === "portrait") {
    opening = (image || short.length > 0) && (
      <div className="tome-portrait">
        {image}
        <Facts facts={short} />
      </div>
    );
  } else {
    opening = (
      <>
        {image && <div className={`tome-figure tome-figure-${layout}`}>{image}</div>}
        <Facts facts={short} inline />
      </>
    );
  }

  return (
    <>
      <Heading record={record} name={source.name} href={`/entita/${source.id}`} />
      <div className="tome-chapter-body">
        {opening}
        <Prose
          text={source.description as RichTextValue}
          centred={layout !== "portrait"}
        />
        {long.length > 0 && (
          <div className="tome-passages">
            {long.map((fact) => (
              <Passage key={fact.label} {...fact} />
            ))}
          </div>
        )}
      </div>
      <Gallery images={source.gallery} name={source.name} />
      <Links links={links} />
      {source.tags.length > 0 && (
        <p className="tome-chapter-links">
          <span className="tome-margin-type">Segni</span> {source.tags.join(" · ")}
        </p>
      )}
    </>
  );
}

/** Di una missione si ricorda cosa chiedeva, o cosa ha lasciato. */
function outcomeOf({ source, milestone }: MilestoneRecord): LongFact[] {
  if (source.type !== "quest") return [];
  const wanted =
    milestone.to === "COMPLETED"
      ? "rewards"
      : milestone.to === "ACTIVE" || milestone.to === "NEXT"
        ? "objectives"
        : null;
  const field = ENTITY_REGISTRY.quest.fields.find(({ key }) => key === wanted);
  const value = field && (source.fields[field.key] as RichTextValue);
  return field && !isEmptyRichText(value) ? [{ label: field.label, value }] : [];
}

function Happening({
  record,
  source,
  children,
}: {
  record: BookRecord;
  source: RecordSource;
  children: ReactNode;
}) {
  return (
    <>
      <Heading record={record} name={source.name} href={`/entita/${source.id}`} />
      <div className="tome-happening">
        {source.imageUrl && (
          <Image src={source.imageUrl} alt="" width={256} height={256} />
        )}
        {children}
      </div>
    </>
  );
}

function Acquisition({ record }: { record: AcquisitionRecord }) {
  const facts: Fact[] = [{ label: "Custodia", value: record.place }];
  if (record.quantity > 1) {
    facts.push({ label: "Quantità", value: String(record.quantity) });
  }
  return (
    <>
      <Heading
        record={record}
        name={record.name}
        href={record.sourceId && `/entita/${record.sourceId}`}
      />
      <div className="tome-chapter-body">
        {record.imageUrl && (
          <div className="tome-figure tome-figure-relic">
            <Image src={record.imageUrl} alt="" width={640} height={640} />
          </div>
        )}
        <Facts facts={facts.filter((fact) => fact.value)} inline />
        {record.description && (
          <p className="text-center whitespace-pre-line">{record.description}</p>
        )}
      </div>
    </>
  );
}

function NoteChapter({ record }: { record: NoteRecord }) {
  const { note, links } = record;
  return (
    <>
      <Heading record={record} name={note.title || "Senza titolo"} href={null} />
      <div className="tome-letter">
        <PageText content={note.content as RichTextValue} />
        <p className="tome-signature">
          {note.authorName}
          {note.lastEditedByName &&
            note.lastEditedByName !== note.authorName &&
            `, con aggiunte di ${note.lastEditedByName}`}
        </p>
      </div>
      <Links links={links} />
    </>
  );
}

function Chapter({ record }: { record: BookRecord }) {
  switch (record.kind) {
    case "declaration":
      return <Declaration record={record} />;
    case "acquisition":
      return <Acquisition record={record} />;
    case "note":
      return <NoteChapter record={record} />;
    case "milestone":
      return (
        <Happening record={record} source={record.source}>
          <p>{milestoneSentence(record.source.type, record.milestone)}</p>
          {outcomeOf(record).map((fact) => (
            <Passage key={fact.label} {...fact} />
          ))}
        </Happening>
      );
    case "history":
      return (
        <Happening record={record} source={record.source}>
          <p className="font-bold">
            {record.title || HISTORY_TYPE_LABELS.NOTE}
          </p>
          {record.detail && <p className="whitespace-pre-line">{record.detail}</p>}
        </Happening>
      );
  }
}

/** Il nome del foglio per chi naviga: quello del suo primo capitolo. */
export function sheetName({ records: [first] }: RegisterSheet): string {
  const name =
    first.kind === "note"
      ? first.note.title
      : first.kind === "acquisition"
        ? first.name
        : first.source.name;
  return `${chapterRubric(first)}, ${name}`;
}

/**
 * Un foglio di capitoli nati dal mondo, letti dalle loro fonti. Non si
 * modificano qui: il titolo porta alla scheda, dove il testo si cambia.
 */
export function ChapterSheet({
  sheet,
  number,
  total,
}: {
  sheet: RegisterSheet;
  number: number;
  total: number;
}) {
  return (
    <article className="tome-sheet" aria-label={sheetName(sheet)}>
      {sheet.records.map((record) => (
        <section key={record.key} className="tome-chapter">
          <Chapter record={record} />
        </section>
      ))}
      <Folio number={number} total={total} />
    </article>
  );
}
