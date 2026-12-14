import type { RichNode, RichTextValue } from "@/components/shared/rich-text-utils";

/* ============================================================
 * Dal testo ricco (Tiptap) a paragrafi semplici — funzioni PURE.
 * Servono alla ricerca e all'esportazione: un paragrafo è un'unità, le
 * parole al suo interno restano intere anche se formattate a metà.
 * ============================================================ */

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  /** La voce del mondo citata: chi impagina può rimandare alla sua pagina. */
  entity?: string;
}

export interface Block {
  kind: "paragraph" | "heading" | "quote" | "bullet" | "numbered" | "rule" | "image";
  runs: Run[];
  /** Solo `numbered`. */
  number?: number;
  /** Solo `image`. */
  src?: string;
}

/** Il grassetto scritto con gli asterischi vale come grassetto. */
function splitBold(text: string, marks: Omit<Run, "text">): Run[] {
  return text
    .split(/(\*\*[^*]+\*\*)/)
    .filter(Boolean)
    .map((part) =>
      /^\*\*[^*]+\*\*$/.test(part)
        ? { ...marks, text: part.slice(2, -2), bold: true }
        : { ...marks, text: part }
    );
}

function inlineRuns(node: RichNode): Run[] {
  if (node.type === "hardBreak") return [{ text: "\n" }];
  if (node.type === "mention") {
    const { id, label } = (node.attrs ?? {}) as { id?: unknown; label?: unknown };
    if (typeof label !== "string") return [];
    return [{ text: label, ...(typeof id === "string" ? { entity: id } : {}) }];
  }
  if (typeof node.text === "string") {
    const marks = (node.marks as { type?: string }[] | undefined) ?? [];
    const has = (type: string) => marks.some((mark) => mark.type === type);
    return splitBold(node.text, {
      ...(has("bold") ? { bold: true } : {}),
      ...(has("italic") ? { italic: true } : {}),
    });
  }
  return (node.content ?? []).flatMap(inlineRuns);
}

export function toBlocks(content: RichTextValue): Block[] {
  if (!content) return [];
  if (typeof content === "string") {
    return content
      .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .split(/\n+/)
      .filter((line) => line.trim())
      .map((line) => ({ kind: "paragraph", runs: splitBold(line.trim(), {}) }));
  }
  const blocks: Block[] = [];
  const walk = (node: RichNode, kind: Block["kind"], number?: number) => {
    switch (node.type) {
      case "paragraph":
      case "heading":
      case "codeBlock": {
        const runs = inlineRuns(node);
        if (runs.some((run) => run.text.trim())) {
          blocks.push({
            kind: node.type === "heading" ? "heading" : kind,
            runs,
            ...(number ? { number } : {}),
          });
        }
        return;
      }
      case "horizontalRule":
        blocks.push({ kind: "rule", runs: [] });
        return;
      case "image": {
        const src = (node.attrs as { src?: unknown } | undefined)?.src;
        if (typeof src === "string") blocks.push({ kind: "image", runs: [], src });
        return;
      }
      case "blockquote":
        node.content?.forEach((child) => walk(child, "quote"));
        return;
      case "bulletList":
        node.content?.forEach((child) => walk(child, "bullet"));
        return;
      case "orderedList":
        node.content?.forEach((child, index) => walk(child, "numbered", index + 1));
        return;
      default:
        node.content?.forEach((child) => walk(child, kind, number));
    }
  };
  walk(content, "paragraph");
  return blocks;
}

export const blockText = (block: Block) =>
  block.runs.map((run) => run.text).join("");

/** Il testo intero, un paragrafo per riga. */
export function toText(content: RichTextValue): string {
  return toBlocks(content).map(blockText).filter(Boolean).join("\n");
}

/* --------------------------- Confronto ---------------------------- */

/**
 * Minuscolo e senza accenti, un carattere per carattere: le posizioni
 * restano quelle del testo originale, così si può evidenziare.
 */
export function fold(text: string): string {
  let folded = "";
  for (let index = 0; index < text.length; index++) {
    const letter = text[index];
    const code = letter.charCodeAt(0);
    if (code < 128) {
      folded += letter.toLowerCase();
    } else if (letter === "’" || letter === "‘") {
      folded += "'";
    } else {
      folded += letter.normalize("NFD")[0].toLowerCase()[0];
    }
  }
  return folded;
}
