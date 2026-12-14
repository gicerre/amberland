import type {
  Content,
  ContentText,
  TDocumentDefinitions,
} from "pdfmake/interfaces";

import type { Block, Run } from "../text";
import { makeReadable } from "./glyphs";
import { fitInto, loadFonts, type BookFonts, type Picture } from "./images";
import {
  BOOK_TITLE,
  inContents,
  mapText,
  NAMES_TITLE,
  namesOf,
  targetsOf,
  type Article,
  type Part,
} from "./model";

/* A4, in punti. */
const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = { side: 68, top: 72, bottom: 76 };
const COLUMN = PAGE.width - MARGIN.side * 2;

export interface PdfStyle {
  paper: string;
  ink: string;
  soft: string;
  rubric: string;
  /** I nomi da cui si può saltare alla loro pagina. */
  link: string;
}
/** Come il tomo a schermo: carta e inchiostro. */
export const TOME_STYLE: PdfStyle = {
  paper: "#f3ead6",
  ink: "#2b2013",
  soft: "#5d4727",
  rubric: "#7b2318",
  link: "#7b2318",
};
/** Da stampare: foglio bianco, il colore solo nei titoli. */
export const PRINT_STYLE: PdfStyle = {
  paper: "#ffffff",
  ink: "#1a1510",
  soft: "#4d4339",
  rubric: "#7b2318",
  // Sulla carta non si salta da nessuna parte: i nomi restano testo.
  link: "",
};

const base64 = (data: Uint8Array) => {
  let binary = "";
  for (let at = 0; at < data.length; at += 0x8000) {
    binary += String.fromCharCode(...data.subarray(at, at + 0x8000));
  }
  return btoa(binary);
};

function rule(width: number, color: string, margin: [number, number, number, number]) {
  return {
    canvas: [
      { type: "line", x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.6, lineColor: color },
    ],
    margin: [(COLUMN - width) / 2, margin[1], 0, margin[3]],
  } as Content;
}

export async function makePdf(
  book: Part[],
  pictures: Map<string, Picture>,
  style: PdfStyle
): Promise<Blob> {
  const [{ default: pdfMake }, fonts] = await Promise.all([
    import("pdfmake/build/pdfmake"),
    loadFonts(),
  ]);
  const parts = mapText(book, makeReadable(Object.values(fonts)));
  const targets = targetsOf(parts);
  const names = namesOf(parts);
  const groupOf = new Map(
    names.flatMap(({ label, entries }) => entries.map((part) => [part, label]))
  );
  const files: Record<keyof BookFonts, string> = {
    title: "title.ttf",
    regular: "regular.ttf",
    bold: "bold.ttf",
    italic: "italic.ttf",
    boldItalic: "bold-italic.ttf",
  };
  pdfMake.addVirtualFileSystem(
    Object.fromEntries(
      (Object.keys(files) as (keyof BookFonts)[]).map((role) => [
        files[role],
        base64(fonts[role]),
      ])
    )
  );
  pdfMake.addFonts({
    Caudex: {
      normal: files.regular,
      bold: files.bold,
      italics: files.italic,
      bolditalics: files.boldItalic,
    },
    Cinzel: {
      normal: files.title,
      bold: files.title,
      italics: files.title,
      bolditalics: files.title,
    },
  });

  const image = (url: string, width: number, height: number): Content[] => {
    const picture = pictures.get(url);
    if (!picture) return [];
    return [
      {
        image: url,
        ...fitInto(picture, width, height),
        alignment: "center",
        margin: [0, 4, 0, 14],
      },
    ];
  };

  const inline = (runs: Run[]) =>
    runs.map((run) => {
      const target = run.entity && targets.get(run.entity);
      return {
        text: run.text,
        bold: run.bold,
        italics: run.italic,
        ...(target && style.link
          ? { linkToDestination: target.key, color: style.link }
          : {}),
      };
    });

  const block = ({ kind, runs, number, src }: Block): Content[] => {
    const text = inline(runs);
    switch (kind) {
      case "heading":
        return [{ text, style: "passage", margin: [0, 10, 0, 4] }];
      case "quote":
        return [
          { text, color: style.soft, italics: true, margin: [18, 2, 18, 9] },
        ];
      case "bullet":
      case "numbered":
        return [
          {
            columns: [
              {
                width: 18,
                text: kind === "bullet" ? "•" : `${number}.`,
                color: style.rubric,
              },
              { width: "*", text },
            ],
            margin: [6, 0, 0, 4],
          },
        ];
      case "rule":
        return [rule(80, style.soft, [0, 8, 0, 14])];
      case "image":
        return src ? image(src, COLUMN * 0.85, 300) : [];
      default:
        return [{ text, alignment: "justify", margin: [0, 0, 0, 8] }];
    }
  };

  const article = (part: Article): Content[] => {
    const tocs = inContents(part) ? ["contents"] : [];
    const group = groupOf.get(part);
    if (group) tocs.push(group);
    const presented = part.entityId ? targets.get(part.entityId) : undefined;
    const head: Content[] = [];
    if (!part.newPage) {
      head.push(rule(110, style.rubric, [0, 22, 0, 26]));
    }
    if (part.rubric) head.push({ text: part.rubric, style: "rubric" });
    head.push({
      text: part.title || "Senza titolo",
      style: "title",
      id: part.key,
      // Il seguito di una voce riporta a dove è stata presentata.
      ...(presented && presented !== part
        ? { linkToDestination: presented.key }
        : {}),
      ...(tocs.length > 0 ? { tocItem: tocs } : {}),
      tocMargin: [part.depth * 14, 2, 8, 2],
    } as ContentText);
    if (part.subtitle) head.push({ text: part.subtitle, style: "subtitle" });
    head.push(rule(70, style.rubric, [0, 12, 0, 18]));
    head.push(...image(part.image, COLUMN * 0.8, part.manual ? 300 : 230));
    if (part.facts.length > 0) {
      head.push({
        table: {
          widths: ["auto", "*"],
          body: part.facts.map(({ label, value }) => [
            { text: label, italics: true, color: style.soft },
            { text: value },
          ]),
        },
        layout: {
          hLineWidth: (line, node) =>
            line === 0 || line === node.table.body.length ? 0.6 : 0,
          vLineWidth: () => 0,
          hLineColor: () => style.soft,
          paddingTop: (row) => (row === 0 ? 7 : 2),
          paddingBottom: (row, node) =>
            row === node.table.body.length - 1 ? 7 : 2,
          paddingLeft: () => 4,
          paddingRight: () => 10,
        },
        margin: [0, 0, 0, 14],
      });
    }

    const [first, ...rest] = part.blocks;
    return [
      {
        // Un titolo non resta mai solo in fondo alla pagina.
        unbreakable: true,
        stack: head,
        ...(part.newPage ? { pageBreak: "before" } : {}),
      } as Content,
      ...(first ? block(first) : []),
      ...rest.flatMap(block),
      ...part.passages.flatMap(({ label, blocks }) => [
        { text: label, style: "passage", margin: [0, 10, 0, 4] } as Content,
        ...blocks.flatMap(block),
      ]),
      ...(part.signature
        ? [
            {
              text: part.signature,
              italics: true,
              color: style.soft,
              alignment: "right",
              margin: [0, 6, 0, 6],
            } as Content,
          ]
        : []),
      ...part.gallery.flatMap((url) => image(url, COLUMN * 0.7, 240)),
      ...[
        { label: "Legami", value: part.links },
        { label: "Segni", value: [{ text: part.tags }] },
      ]
        .filter(({ value }) => value.some(({ text }) => text))
        .map(
          ({ label, value }): Content => ({
            text: [
              { text: `${label}  `, font: "Cinzel", fontSize: 8.5 },
              ...inline(value),
            ],
            color: style.soft,
            fontSize: 10,
            margin: [0, 6, 0, 0],
          })
        ),
    ];
  };

  const opening = (part: Extract<Part, { kind: "opening" }>): Content[] => [
    {
      text: part.level === 1 ? "Capitolo" : "Sezione",
      style: "rubric",
      pageBreak: "before",
      margin: [0, 210, 0, 10],
    },
    {
      text: part.title,
      style: "opening",
      tocItem: ["contents"],
      tocStyle: "tocChapter",
      tocMargin: [(part.level - 1) * 14, 8, 8, 2],
    } as ContentText,
    ...(part.subtitle ? [{ text: part.subtitle, style: "subtitle" } as Content] : []),
    rule(90, style.rubric, [0, 20, 0, 0]),
  ];

  const definition: TDocumentDefinitions = {
    pageSize: "A4",
    pageMargins: [MARGIN.side, MARGIN.top, MARGIN.side, MARGIN.bottom],
    info: { title: BOOK_TITLE },
    background: () => ({
      canvas: [
        {
          type: "rect",
          x: 0,
          y: 0,
          w: PAGE.width,
          h: PAGE.height,
          color: style.paper,
        },
      ],
    }),
    footer: (page) =>
      page === 1
        ? ""
        : {
            text: String(page),
            alignment: "center",
            fontSize: 10.5,
            color: style.soft,
            margin: [0, 30, 0, 0],
          },
    images: Object.fromEntries(
      [...pictures].map(([url, picture]) => [url, picture.dataUrl])
    ),
    defaultStyle: {
      font: "Caudex",
      fontSize: 11.5,
      lineHeight: 1.28,
      color: style.ink,
    },
    styles: {
      rubric: {
        font: "Cinzel",
        fontSize: 9.5,
        color: style.rubric,
        alignment: "center",
        characterSpacing: 0.6,
      },
      title: { font: "Cinzel", fontSize: 19, alignment: "center", lineHeight: 1.15 },
      opening: { font: "Cinzel", fontSize: 28, alignment: "center", lineHeight: 1.15 },
      subtitle: {
        italics: true,
        color: style.soft,
        alignment: "center",
        margin: [30, 6, 30, 0],
      },
      passage: { font: "Cinzel", fontSize: 11, color: style.rubric },
      tocHead: {
        font: "Cinzel",
        fontSize: 19,
        alignment: "center",
        margin: [0, 0, 0, 18],
      },
      tocChapter: { font: "Cinzel", fontSize: 10.5, color: style.rubric },
      indexHead: {
        font: "Cinzel",
        fontSize: 11,
        color: style.rubric,
        margin: [0, 14, 0, 4],
      },
    },
    content: [
      { text: "Cronache", font: "Cinzel", fontSize: 44, alignment: "center", margin: [0, 250, 0, 0] },
      {
        text: "di Amberland",
        italics: true,
        fontSize: 18,
        color: style.soft,
        alignment: "center",
      },
      rule(110, style.rubric, [0, 22, 0, 0]),
      {
        pageBreak: "before",
        toc: {
          id: "contents",
          title: { text: "Indice", style: "tocHead" },
          outlines: true,
        },
      } as Content,
      ...parts.flatMap((part) =>
        part.kind === "opening" ? opening(part) : article(part)
      ),
      ...(names.length > 0
        ? [
            {
              text: NAMES_TITLE,
              style: "tocHead",
              pageBreak: "before",
              margin: [0, 0, 0, 4],
              // Anche nell'indice iniziale, altrimenti nessuno sa che c'è.
              tocItem: ["contents"],
              tocStyle: "tocChapter",
              tocMargin: [0, 8, 8, 2],
            } as ContentText,
            ...names.map(
              ({ label }) =>
                ({
                  toc: {
                    id: label,
                    title: {
                      text: label,
                      style: "indexHead",
                      outline: true,
                    },
                    sortBy: "title",
                    sortLocale: "it",
                  },
                }) as Content
            ),
          ]
        : []),
    ],
  };
  return await pdfMake.createPdf(definition).getBlob();
}
