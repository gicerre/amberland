/* ============================================================
 * Quali segni sa scrivere un carattere. Nel PDF un simbolo mancante (una
 * faccina, una stellina) diventa un quadratino: meglio toglierlo.
 * ============================================================ */

/** Legge la tabella dei segni (cmap, formato 4) di un file TrueType. */
function coverage(font: Uint8Array): (code: number) => boolean {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const tables = view.getUint16(4);
  for (let table = 0; table < tables; table++) {
    const record = 12 + table * 16;
    if (view.getUint32(record) !== 0x636d6170) continue; // "cmap"
    const cmap = view.getUint32(record + 8);
    for (let entry = 0; entry < view.getUint16(cmap + 2); entry++) {
      const at = cmap + view.getUint32(cmap + 4 + entry * 8 + 4);
      if (view.getUint16(at) !== 4) continue;
      const size = view.getUint16(at + 6);
      const ranges: [number, number][] = [];
      for (let offset = 0; offset < size; offset += 2) {
        const end = view.getUint16(at + 14 + offset);
        const start = view.getUint16(at + 16 + size + offset);
        if (start !== 0xffff) ranges.push([start, end]);
      }
      return (code) => ranges.some(([start, end]) => code >= start && code <= end);
    }
  }
  return () => true;
}

/**
 * Riscrive un testo con i soli segni disponibili in tutti i caratteri dati:
 * una lettera accentata sconosciuta perde l'accento, un simbolo sparisce.
 */
export function makeReadable(fonts: Uint8Array[]): (text: string) => string {
  const covers = fonts.map(coverage);
  const known = new Map<string, string>();
  const has = (letter: string) =>
    covers.every((cover) => cover(letter.codePointAt(0)!));
  const rewrite = (letter: string) => {
    if (letter === "\n" || has(letter)) return letter;
    const plain = letter.normalize("NFKD")[0];
    return plain !== letter && has(plain) ? plain : "";
  };
  return (text) =>
    Array.from(text, (letter) => {
      let written = known.get(letter);
      if (written === undefined) {
        written = rewrite(letter);
        known.set(letter, written);
      }
      return written;
    }).join("");
}
