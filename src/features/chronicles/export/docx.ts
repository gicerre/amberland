import type { IRunOptions, ParagraphChild } from "docx";

import type { Block, Run } from "../text";
import { fitInto, loadFonts, type Picture } from "./images";
import {
  BOOK_TITLE,
  inContents,
  NAMES_TITLE,
  namesOf,
  targetsOf,
  type Article,
  type Part,
} from "./model";

const INK = "2B2013";
const SOFT = "5D4727";
const RUBRIC = "7B2318";
/** Larghezza del testo: in ventesimi di punto, e in pixel per le immagini. */
const COLUMN_TWIPS = 9070;
const COLUMN_PIXELS = 600;

/** Il segnalibro di ogni parte: l'indice vi rimanda. */
const bookmarkOf = (index: number) => `parte_${index}`;
const NAMES_BOOKMARK = "nomi";

export async function makeDocx(
  parts: Part[],
  pictures: Map<string, Picture>
): Promise<Blob> {
  const [docx, fonts] = await Promise.all([import("docx"), loadFonts()]);
  const {
    AlignmentType,
    Bookmark,
    Document,
    Footer,
    HeadingLevel,
    ImageRun,
    InternalHyperlink,
    LevelFormat,
    Packer,
    PageNumber,
    PageReference,
    Paragraph,
    TabStopType,
    TextRun,
  } = docx;

  // Gli a capo dentro un paragrafo sono interruzioni di riga, non caratteri.
  const positions = new Map(parts.map((part, index) => [part, index]));
  const targets = targetsOf(parts);
  const inline = (runs: Run[], extra: IRunOptions = {}) =>
    runs.flatMap((run): ParagraphChild[] => {
      const target = run.entity ? targets.get(run.entity) : undefined;
      const children = run.text.split("\n").map(
        (text, line) =>
          new TextRun({
            ...extra,
            text,
            bold: run.bold,
            italics: run.italic || extra.italics,
            ...(target ? { color: RUBRIC } : {}),
            ...(line > 0 ? { break: 1 } : {}),
          })
      );
      if (!target) return children;
      const anchor = bookmarkOf(positions.get(target)!);
      return [new InternalHyperlink({ anchor, children })];
    });
  const runsOf = (block: Block, extra?: IRunOptions) => inline(block.runs, extra);

  const image = (url: string, width: number, height: number) => {
    const picture = pictures.get(url);
    if (!picture) return [];
    return [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 80, after: 220 },
        children: [
          new ImageRun({
            type: "jpg",
            data: picture.data,
            transformation: fitInto(picture, width, height),
          }),
        ],
      }),
    ];
  };

  const ornament = (color: string, space: number) =>
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: space, after: space },
      children: [new TextRun({ text: "· · ·", color })],
    });

  let lists = 0;
  const blocksOf = (blocks: Block[]) =>
    blocks.flatMap((block, index) => {
      switch (block.kind) {
        case "heading":
          return [new Paragraph({ style: "Passaggio", children: runsOf(block) })];
        case "quote":
          return [
            new Paragraph({
              indent: { left: 400, right: 400 },
              spacing: { after: 160 },
              children: runsOf(block, { italics: true, color: SOFT }),
            }),
          ];
        case "bullet":
          return [
            new Paragraph({
              numbering: { reference: "punti", level: 0 },
              spacing: { after: 80 },
              children: runsOf(block),
            }),
          ];
        case "numbered":
          // Ogni elenco riparte da uno.
          if (blocks[index - 1]?.kind !== "numbered" || block.number === 1) lists++;
          return [
            new Paragraph({
              numbering: { reference: "numeri", level: 0, instance: lists },
              spacing: { after: 80 },
              children: runsOf(block),
            }),
          ];
        case "rule":
          return [ornament(SOFT, 160)];
        case "image":
          return block.src ? image(block.src, COLUMN_PIXELS * 0.85, 400) : [];
        default:
          return [
            new Paragraph({
              alignment: AlignmentType.JUSTIFIED,
              spacing: { after: 160 },
              children: runsOf(block),
            }),
          ];
      }
    });

  const titleOf = (part: Part, index: number) =>
    new Bookmark({
      id: bookmarkOf(index),
      children: [new TextRun(part.title || "Senza titolo")],
    });
  const subtitle = (text: string) =>
    text ? [new Paragraph({ style: "Sottotitolo", children: [new TextRun(text)] })] : [];

  const article = (part: Article, index: number) => [
    ...(part.newPage ? [] : [ornament(RUBRIC, 400)]),
    ...(part.rubric
      ? [
          new Paragraph({
            style: "Titoletto",
            pageBreakBefore: part.newPage,
            children: [new TextRun(part.rubric)],
          }),
        ]
      : []),
    new Paragraph({
      heading: [
        HeadingLevel.HEADING_1,
        HeadingLevel.HEADING_2,
        HeadingLevel.HEADING_3,
      ][part.depth],
      pageBreakBefore: part.newPage && !part.rubric,
      children: [titleOf(part, index)],
    }),
    ...subtitle(part.subtitle),
    ...image(part.image, COLUMN_PIXELS * 0.8, part.manual ? 400 : 300),
    ...part.facts.map(
      ({ label, value }, row) =>
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: row === part.facts.length - 1 ? 240 : 20 },
          children: [
            new TextRun({ text: `${label}: `, italics: true, color: SOFT }),
            new TextRun(value),
          ],
        })
    ),
    ...blocksOf(part.blocks),
    ...part.passages.flatMap(({ label, blocks }) => [
      new Paragraph({ style: "Passaggio", children: [new TextRun(label)] }),
      ...blocksOf(blocks),
    ]),
    ...(part.signature
      ? [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { before: 120, after: 120 },
            children: [
              new TextRun({ text: part.signature, italics: true, color: SOFT }),
            ],
          }),
        ]
      : []),
    ...part.gallery.flatMap((url) => image(url, COLUMN_PIXELS * 0.7, 320)),
    ...[
      { label: "Legami", value: part.links },
      { label: "Segni", value: [{ text: part.tags }] },
    ]
      .filter(({ value }) => value.some(({ text }) => text))
      .map(
        ({ label, value }) =>
          new Paragraph({
            spacing: { before: 120 },
            children: [
              new TextRun({ text: `${label}  `, font: "Cinzel", size: 17, color: SOFT }),
              ...inline(value, { size: 20, color: SOFT }),
            ],
          })
      ),
  ];

  const body = parts.flatMap((part, index) =>
    part.kind === "article"
      ? article(part, index)
      : [
          new Paragraph({
            style: "Titoletto",
            pageBreakBefore: true,
            spacing: { before: 4200, after: 120 },
            children: [new TextRun(part.level === 1 ? "Capitolo" : "Sezione")],
          }),
          new Paragraph({
            heading: part.level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2,
            children: [titleOf(part, index)],
          }),
          ...subtitle(part.subtitle),
        ]
  );

  const line = (title: string, anchor: string, indent: number, chapter = false) => {
    const children: ParagraphChild[] = [
      new InternalHyperlink({
        anchor,
        children: [
          new TextRun({
            text: title || "Senza titolo",
            ...(chapter ? { font: "Cinzel", color: RUBRIC } : {}),
          }),
        ],
      }),
      new TextRun("\t"),
      new PageReference(anchor, { hyperlink: true }),
    ];
    return new Paragraph({
      indent: { left: indent * 280 },
      spacing: { before: chapter ? 120 : 0, after: 30 },
      tabStops: [{ type: TabStopType.RIGHT, position: COLUMN_TWIPS, leader: "dot" }],
      children,
    });
  };
  const head = (...children: ParagraphChild[]) =>
    new Paragraph({ style: "Indice", pageBreakBefore: true, children });

  const names = namesOf(parts).flatMap(({ label, entries }) => [
    new Paragraph({ style: "Passaggio", children: [new TextRun(label)] }),
    ...entries.map((part) =>
      line(part.title, bookmarkOf(positions.get(part)!), 0)
    ),
  ]);

  // La libreria dichiara `Buffer` ma le bastano i byte.
  const bytes = (data: Uint8Array) => data as unknown as Buffer;
  const heading = (size: number) => ({
    run: { font: "Cinzel", size, bold: true, color: INK },
    paragraph: {
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { after: 240 },
    },
  });

  const file = new Document({
    title: BOOK_TITLE,
    creator: "Amberland",
    // I numeri di pagina li conosce solo Word: li calcola all'apertura.
    features: { updateFields: true },
    fonts: [
      {
        name: "Caudex",
        data: bytes(fonts.regular),
        bold: bytes(fonts.bold),
        italic: bytes(fonts.italic),
        boldItalic: bytes(fonts.boldItalic),
      },
      { name: "Cinzel", data: bytes(fonts.title), bold: bytes(fonts.title) },
    ],
    numbering: {
      config: [
        {
          reference: "punti",
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: "•",
              alignment: AlignmentType.LEFT,
              style: {
                paragraph: { indent: { left: 500, hanging: 260 } },
                run: { color: RUBRIC },
              },
            },
          ],
        },
        {
          reference: "numeri",
          levels: [
            {
              level: 0,
              format: LevelFormat.DECIMAL,
              text: "%1.",
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 560, hanging: 360 } } },
            },
          ],
        },
      ],
    },
    styles: {
      default: {
        document: {
          run: { font: "Caudex", size: 23, color: INK },
          paragraph: { spacing: { line: 320 } },
        },
        heading1: heading(40),
        heading2: heading(36),
        heading3: heading(32),
      },
      paragraphStyles: [
        {
          id: "Titoletto",
          name: "Titoletto",
          basedOn: "Normal",
          run: { font: "Cinzel", size: 19, color: RUBRIC },
          paragraph: {
            alignment: AlignmentType.CENTER,
            keepNext: true,
            spacing: { after: 60 },
          },
        },
        {
          id: "Sottotitolo",
          name: "Sottotitolo del libro",
          basedOn: "Normal",
          run: { italics: true, color: SOFT },
          paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 280 } },
        },
        {
          id: "Passaggio",
          name: "Passaggio",
          basedOn: "Normal",
          run: { font: "Cinzel", size: 22, color: RUBRIC },
          paragraph: { keepNext: true, spacing: { before: 240, after: 80 } },
        },
        {
          id: "Indice",
          name: "Indice del libro",
          basedOn: "Normal",
          run: { font: "Cinzel", size: 38, color: INK },
          paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 320 } },
        },
      ],
    },
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1440, bottom: 1440, left: 1418, right: 1418 },
          },
        },
        footers: {
          first: new Footer({ children: [new Paragraph("")] }),
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: "Cinzel",
                    size: 18,
                    color: SOFT,
                  }),
                ],
              }),
            ],
          }),
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 4800, line: 240 },
            children: [new TextRun({ text: "Cronache", font: "Cinzel", size: 88 })],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: "di Amberland",
                italics: true,
                size: 36,
                color: SOFT,
              }),
            ],
          }),
          head(new TextRun("Indice")),
          ...parts.flatMap((part, index) => {
            if (!inContents(part)) return [];
            return part.kind === "opening"
              ? line(part.title, bookmarkOf(index), part.level - 1, true)
              : line(part.title, bookmarkOf(index), part.depth);
          }),
          ...(names.length > 0 ? [line(NAMES_TITLE, NAMES_BOOKMARK, 0, true)] : []),
          ...body,
          ...(names.length > 0 ? [
                head(
                  new Bookmark({
                    id: NAMES_BOOKMARK,
                    children: [new TextRun(NAMES_TITLE)],
                  })
                ),
                ...names,
              ] : []),
        ],
      },
    ],
  });
  return Packer.toBlob(file);
}
