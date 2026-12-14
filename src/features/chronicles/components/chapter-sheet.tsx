"use client";

import { EyeOff } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { Fragment, useState, type ReactNode } from "react";

import {
  isEmptyRichText,
  richTextToPlainText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import { HISTORY_TYPE_LABELS } from "@/features/characters/constants";
import type { EntityType } from "@/types/entities";

import {
  chapterRubric,
  milestoneSentence,
  recordName,
  type AcquisitionRecord,
  type BookRecord,
  type DeclarationRecord,
  type NoteRecord,
  type RecordLink,
  type RecordSource,
} from "../book";
import {
  outcomeOf,
  passageLines,
  readFacts,
  type Fact,
  type LongFact,
} from "../facts";
import type { RegisterSheet } from "../sheets";
import { Folio } from "./folio";
import { ItemMenu } from "./item-menu";
import { MarginNotes } from "./margin-notes";
import { RecordForm } from "./record-form";
import { useTome } from "./tome-context";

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

/** Sotto questa lunghezza un capolettera pesa più del testo. */
const DROP_CAP_FROM = 280;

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
  const lines = passageLines(value);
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
  const { note, signature, links } = record;
  return (
    <>
      <Heading record={record} name={note.title || "Senza titolo"} href={null} />
      <div className="tome-letter">
        <PageText content={note.content as RichTextValue} />
        {signature && <p className="tome-signature">{signature}</p>}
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
export function registerName({ records: [first] }: RegisterSheet): string {
  return `${chapterRubric(first)}, ${recordName(first)}`;
}

/** Una registrazione sul suo foglio: in lettura, o in modifica sul posto. */
function RecordSection({ record }: { record: BookRecord }) {
  const tome = useTome();
  const [annotating, setAnnotating] = useState(false);
  const editing = tome.editing === record.key;
  return (
    <section className="tome-chapter" data-item={record.key}>
      {editing ? (
        <RecordForm record={record} onClose={tome.stopEditing} />
      ) : (
        <>
          <ItemMenu item={record} onAnnotate={() => setAnnotating(true)} />
          <Chapter record={record} />
        </>
      )}
      <MarginNotes
        itemKey={record.key}
        adding={annotating}
        onDone={() => setAnnotating(false)}
      />
    </section>
  );
}

/**
 * Un foglio di registrazioni, lette dalle loro fonti. Modificarle qui
 * significa modificare la fonte (record-form).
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
  const tome = useTome();
  return (
    <article className="tome-sheet" aria-label={registerName(sheet)}>
      {sheet.records.map((record, index) => (
        <Fragment key={record.key}>
          {index > 0 && tome.dropBetween(sheet.records[index - 1].key, record.key)}
          <RecordSection record={record} />
        </Fragment>
      ))}
      <Folio number={number} total={total} />
    </article>
  );
}
