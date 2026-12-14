import type { Block, Run } from "../text";
import { loadFonts, type Picture } from "./images";
import {
  BOOK_TITLE,
  inContents,
  NAMES_TITLE,
  namesOf,
  targetsOf,
  type Article,
  type Opening,
  type Part,
} from "./model";

/* EPUB 3: un archivio di pagine XHTML. Le regole che contano: `mimetype`
 * per primo e non compresso, e ogni file elencato nel manifesto. */

const escape = (text: string) =>
  text
    // Caratteri di controllo: in XML rendono illeggibile l'intero file.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const STYLE = `
@font-face { font-family: Caudex; src: url(fonts/regular.ttf); }
@font-face { font-family: Caudex; font-weight: bold; src: url(fonts/bold.ttf); }
@font-face { font-family: Caudex; font-style: italic; src: url(fonts/italic.ttf); }
@font-face { font-family: Caudex; font-weight: bold; font-style: italic; src: url(fonts/boldItalic.ttf); }
@font-face { font-family: Cinzel; font-weight: bold; src: url(fonts/title.ttf); }
body { font-family: Caudex, serif; line-height: 1.6; margin: 0 5%; }
h1, h2, .rubric { font-family: Cinzel, serif; font-weight: bold; text-align: center; }
h1 { font-size: 1.6em; line-height: 1.25; margin: 0.2em 0 1em; }
h2 { font-size: 1.1em; color: #7b2318; text-align: left; margin: 1.4em 0 0.4em; }
.rubric { font-size: 0.85em; color: #7b2318; margin: 1.5em 0 0; }
.subtitle { font-style: italic; text-align: center; margin: 0 0 1.5em; }
.ornament { text-align: center; color: #7b2318; margin: 2.5em 0 1em; }
p { margin: 0 0 0.8em; }
blockquote { font-style: italic; margin: 1em 1.5em; }
figure { text-align: center; margin: 1em 0 1.5em; }
img { max-width: 100%; max-height: 28em; }
dl { text-align: center; margin: 0 0 1.5em; }
dt, dd { display: inline; margin: 0; }
dt { font-style: italic; }
.signature { font-style: italic; text-align: right; }
.links { font-size: 0.9em; }
a { color: #7b2318; text-decoration: none; }
.opening { margin-top: 30%; }
.opening h1 { font-size: 2.2em; }
ol.contents, .contents ol { list-style: none; padding-left: 1em; }
`;

const page = (title: string, body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="it" xml:lang="it">
<head><meta charset="UTF-8"/><title>${escape(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${body}
</body>
</html>`;

export async function makeEpub(
  parts: Part[],
  pictures: Map<string, Picture>
): Promise<Blob> {
  const [{ zip, strToU8 }, fonts] = await Promise.all([import("fflate"), loadFonts()]);
  const imageNames = new Map(
    [...pictures.keys()].map((url, index) => [url, `images/${index + 1}.jpg`])
  );

  const image = (url: string) => {
    const name = imageNames.get(url);
    return name ? `<figure><img src="${name}" alt=""/></figure>` : "";
  };

  // Un file per foglio: le registrazioni brevi stanno insieme, come nel libro.
  const files: { id: string; title: string; body: string }[] = [];
  const places = new Map<Part, string>();
  parts.forEach((part, index) => {
    const id = `p${index + 1}`;
    if (part.kind === "opening" || part.newPage || files.length === 0) {
      files.push({ id, title: part.title, body: "" });
    }
    places.set(part, `${files[files.length - 1].id}.xhtml#${id}`);
  });
  const fileById = new Map(files.map((file) => [file.id, file]));
  const targets = targetsOf(parts);

  const inlineRuns = (runs: Run[]) =>
    runs
      .map((run) => {
        let text = escape(run.text).replace(/\n/g, "<br/>");
        if (run.italic) text = `<em>${text}</em>`;
        if (run.bold) text = `<strong>${text}</strong>`;
        const target = run.entity && targets.get(run.entity);
        return target ? `<a href="${places.get(target)}">${text}</a>` : text;
      })
      .join("");
  const inline = (block: Block) => inlineRuns(block.runs);
  const blocksOf = (blocks: Block[]) => {
    let html = "";
    let list: "ul" | "ol" | null = null;
    for (const block of blocks) {
      const wanted =
        block.kind === "bullet" ? "ul" : block.kind === "numbered" ? "ol" : null;
      if (list && (list !== wanted || block.number === 1)) {
        html += `</${list}>`;
        list = null;
      }
      if (wanted && !list) {
        html += `<${wanted}>`;
        list = wanted;
      }
      if (wanted) html += `<li>${inline(block)}</li>`;
      else if (block.kind === "heading") html += `<h2>${inline(block)}</h2>`;
      else if (block.kind === "quote") {
        html += `<blockquote><p>${inline(block)}</p></blockquote>`;
      } else if (block.kind === "rule") html += "<hr/>";
      else if (block.kind === "image") html += image(block.src ?? "");
      else html += `<p>${inline(block)}</p>`;
    }
    return list ? `${html}</${list}>` : html;
  };

  const article = (part: Article, id: string) =>
    [
      `<section id="${id}">`,
      !part.newPage && `<p class="ornament">· · ·</p>`,
      part.rubric && `<p class="rubric">${escape(part.rubric)}</p>`,
      `<h1>${escape(part.title || "Senza titolo")}</h1>`,
      part.subtitle && `<p class="subtitle">${escape(part.subtitle)}</p>`,
      image(part.image),
      part.facts.length > 0 &&
        `<dl>${part.facts
          .map(
            ({ label, value }) =>
              `<div><dt>${escape(label)}:</dt> <dd>${escape(value)}</dd></div>`
          )
          .join("")}</dl>`,
      blocksOf(part.blocks),
      ...part.passages.map(
        ({ label, blocks }) => `<h2>${escape(label)}</h2>${blocksOf(blocks)}`
      ),
      part.signature && `<p class="signature">${escape(part.signature)}</p>`,
      ...part.gallery.map(image),
      part.links.length > 0 &&
        `<p class="links"><strong>Legami</strong> ${inlineRuns(part.links)}</p>`,
      part.tags && `<p class="links"><strong>Segni</strong> ${escape(part.tags)}</p>`,
      `</section>`,
    ]
      .filter(Boolean)
      .join("\n");
  const opening = (part: Opening, id: string) =>
    `<section id="${id}" class="opening">
<p class="rubric">${part.level === 1 ? "Capitolo" : "Sezione"}</p>
<h1>${escape(part.title)}</h1>
${part.subtitle ? `<p class="subtitle">${escape(part.subtitle)}</p>` : ""}
</section>`;

  for (const [part, place] of places) {
    const [fileId, id] = place.split(".xhtml#");
    fileById.get(fileId)!.body +=
      part.kind === "opening" ? opening(part, id) : article(part, id);
  }

  const entry = (part: Part, children = "") =>
    `<li><a href="${places.get(part)}">${escape(part.title || "Senza titolo")}</a>${
      children && `<ol>${children}</ol>`
    }</li>`;
  // Capitoli e sezioni contengono ciò che segue, fino al prossimo titolo.
  const contentsFrom = (from: number, level: number): [string, number] => {
    let html = "";
    let at = from;
    while (at < parts.length) {
      const part = parts[at];
      const depth = part.kind === "opening" ? part.level - 1 : part.depth;
      if (depth < level) break;
      if (part.kind === "opening") {
        const [children, next] = contentsFrom(at + 1, part.level);
        html += entry(part, children);
        at = next;
      } else {
        if (inContents(part)) html += entry(part);
        at++;
      }
    }
    return [html, at];
  };

  const names = namesOf(parts).map(({ label, entries }) => {
    const list = entries.map((part) => entry(part)).join("");
    return `<h2>${label}</h2><ol class="contents">${list}</ol>`;
  });

  const pages = new Map<string, string>([
    [
      "copertina",
      page(
        BOOK_TITLE,
        `<section class="opening"><h1>Cronache</h1><p class="subtitle">di Amberland</p></section>`
      ),
    ],
    [
      "nav",
      page(
        "Indice",
        `<nav epub:type="toc" class="contents"><h1>Indice</h1><ol>${contentsFrom(0, 0)[0]}${
          names.length > 0 ? `<li><a href="nomi.xhtml">${NAMES_TITLE}</a></li>` : ""
        }</ol></nav>`
      ),
    ],
    ...files.map(
      ({ id, title, body }) => [id, page(title, body)] as [string, string]
    ),
  ]);
  if (names.length > 0) {
    pages.set(
      "nomi",
      page(NAMES_TITLE, `<h1>${NAMES_TITLE}</h1>${names.join("\n")}`)
    );
  }

  const manifest = [
    ...[...pages.keys()].map(
      (id) =>
        `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"${
          id === "nav" ? ' properties="nav"' : ""
        }/>`
    ),
    `<item id="style" href="style.css" media-type="text/css"/>`,
    ...[...imageNames.values()].map(
      (name, index) =>
        `<item id="img${index + 1}" href="${name}" media-type="image/jpeg"/>`
    ),
    ...Object.keys(fonts).map(
      (role) => `<item id="font-${role}" href="fonts/${role}.ttf" media-type="font/ttf"/>`
    ),
  ];
  const now = new Date();

  const archive: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
    "META-INF/container.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    ),
    "OEBPS/book.opf": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="it">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">amberland-cronache-${now.getTime()}</dc:identifier>
<dc:title>${BOOK_TITLE}</dc:title>
<dc:language>it</dc:language>
<meta property="dcterms:modified">${now.toISOString().slice(0, 19)}Z</meta>
</metadata>
<manifest>
${manifest.join("\n")}
</manifest>
<spine>
${[...pages.keys()].map((id) => `<itemref idref="${id}"/>`).join("\n")}
</spine>
</package>`
    ),
    "OEBPS/style.css": strToU8(STYLE),
  };
  for (const [id, html] of pages) archive[`OEBPS/${id}.xhtml`] = strToU8(html);
  for (const [url, name] of imageNames) {
    archive[`OEBPS/${name}`] = [pictures.get(url)!.data, { level: 0 }];
  }
  for (const [role, data] of Object.entries(fonts)) {
    archive[`OEBPS/fonts/${role}.ttf`] = data;
  }

  const data = await new Promise<Uint8Array>((resolve, reject) =>
    zip(archive, (error, result) => (error ? reject(error) : resolve(result)))
  );
  return new Blob([data as BlobPart], { type: "application/epub+zip" });
}
