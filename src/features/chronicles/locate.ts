import type { Hit } from "./search";
import { fold } from "./text";

/* ============================================================
 * Ritrovare sul foglio il punto esatto di un risultato.
 *
 * Il testo a schermo è spezzato fra grassetti, citazioni e capoversi: si
 * confronta senza spazi né asterischi, tenendo per ogni lettera il nodo da
 * cui viene. L'evidenziazione non tocca il documento (CSS Highlights).
 * ============================================================ */

const HIGHLIGHT = "tome-found";
const SKIPPED = /[\s*]/;

interface Letter {
  node: Text;
  offset: number;
}

function lettersOf(root: HTMLElement): { text: string; letters: Letter[] } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const letters: Letter[] = [];
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const value = fold(node.nodeValue ?? "");
    for (let offset = 0; offset < value.length; offset++) {
      if (SKIPPED.test(value[offset])) continue;
      text += value[offset];
      letters.push({ node: node as Text, offset });
    }
  }
  return { text, letters };
}

const squeeze = (text: string) => fold(text).replace(/[\s*]/g, "");

function rangeOf(letters: Letter[], start: number, length: number): Range {
  const range = document.createRange();
  const first = letters[start];
  const last = letters[start + length - 1];
  range.setStart(first.node, first.offset);
  range.setEnd(last.node, last.offset + 1);
  return range;
}

/**
 * Il colore dell'evidenziazione. Sta qui e non in tome.css perché Turbopack
 * non conosce `::highlight()` e rifiuta l'intero foglio di stile.
 */
let styled = false;
function addHighlightStyle() {
  if (styled) return;
  styled = true;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    `::highlight(${HIGHLIGHT}) { color: #2b2013; background-color: rgba(190, 128, 24, 0.55); }`
  );
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}

export function clearHighlight() {
  if (typeof CSS !== "undefined" && "highlights" in CSS) {
    CSS.highlights.delete(HIGHLIGHT);
  }
}

/** Evidenzia il risultato dentro `root`; ritorna la sua posizione, se c'è. */
export function findOnSheet(root: HTMLElement, hit: Hit): Range | null {
  const { text, letters } = lettersOf(root);
  const before = squeeze(hit.context.slice(0, hit.contextRange[0]));
  const term = squeeze(hit.context.slice(...hit.contextRange));
  if (!term) return null;
  const at = text.indexOf(squeeze(hit.context));
  const start = at === -1 ? text.indexOf(term) : at + before.length;
  if (start === -1) return null;
  const range = rangeOf(letters, start, term.length);
  if ("highlights" in CSS) {
    addHighlightStyle();
    CSS.highlights.set(HIGHLIGHT, new Highlight(range));
  }
  return range;
}
