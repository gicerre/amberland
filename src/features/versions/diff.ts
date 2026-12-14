/* Confronto fra due testi, parola per parola — funzione PURA. */

export interface DiffPart {
  kind: "same" | "added" | "removed";
  text: string;
}

/** Oltre questo numero di confronti si mostra il testo intero, prima e dopo. */
const LIMIT = 4_000_000;

export function diffWords(before: string, after: string): DiffPart[] {
  const a = before.match(/\s+|[^\s]+/g) ?? [];
  const b = after.match(/\s+|[^\s]+/g) ?? [];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end++;
  }
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);

  const parts: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    if (!text) return;
    const last = parts.at(-1);
    if (last?.kind === kind) last.text += text;
    else parts.push({ kind, text });
  };

  push("same", a.slice(0, start).join(""));
  if (x.length * y.length > LIMIT) {
    push("removed", x.join(""));
    push("added", y.join(""));
  } else {
    // Sottosequenza comune più lunga, dal fondo.
    const width = y.length + 1;
    const table = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) {
        table[i * width + j] =
          x[i] === y[j]
            ? table[(i + 1) * width + j + 1] + 1
            : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        push("same", x[i]);
        i++;
        j++;
      } else if (
        j >= y.length ||
        (i < x.length && table[(i + 1) * width + j] >= table[i * width + j + 1])
      ) {
        push("removed", x[i++]);
      } else {
        push("added", y[j++]);
      }
    }
  }
  push("same", a.slice(a.length - end).join(""));
  return parts;
}
