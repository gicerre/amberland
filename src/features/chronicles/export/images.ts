/** Un'immagine pronta per entrare in un documento. */
export interface Picture {
  data: Uint8Array;
  dataUrl: string;
  width: number;
  height: number;
}

/** Lato massimo: nitido a piena larghezza su un foglio A4, senza pesare. */
const MAX_SIDE = 1000;
const QUALITY = 0.76;
const AT_ONCE = 4;

/**
 * Riporta un'immagine a JPEG: i documenti non leggono WebP e simili. La
 * trasparenza diventa il colore del foglio.
 */
async function loadPicture(url: string, paper: string): Promise<Picture> {
  const response = await fetch(url, { mode: "cors" });
  if (!response.ok) throw new Error(String(response.status));
  const bitmap = await createImageBitmap(await response.blob());
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = paper;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL("image/jpeg", QUALITY);
  const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  return {
    data: Uint8Array.from(binary, (letter) => letter.charCodeAt(0)),
    dataUrl,
    width: canvas.width,
    height: canvas.height,
  };
}

/** Le immagini del documento; quelle che non si riescono a leggere mancano. */
export async function loadPictures(
  urls: string[],
  paper: string,
  onProgress: (done: number) => void
): Promise<Map<string, Picture>> {
  const pictures = new Map<string, Picture>();
  const queue = [...urls];
  let done = 0;
  const work = async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      try {
        pictures.set(url, await loadPicture(url, paper));
      } catch {
        // Il documento si fa lo stesso: chi esporta viene avvisato.
      }
      onProgress(++done);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return pictures;
}

/** Misure che stanno in un riquadro, senza deformare né ingrandire. */
export function fitInto(picture: Picture, width: number, height: number) {
  const scale = Math.min(1, width / picture.width, height / picture.height);
  return {
    width: Math.round(picture.width * scale),
    height: Math.round(picture.height * scale),
  };
}

const FONTS = {
  title: "Cinzel-Bold",
  regular: "Caudex-Regular",
  bold: "Caudex-Bold",
  italic: "Caudex-Italic",
  boldItalic: "Caudex-BoldItalic",
};
export type BookFonts = Record<keyof typeof FONTS, Uint8Array>;

/** I caratteri del libro, da incorporare nel documento. */
export async function loadFonts(): Promise<BookFonts> {
  const entries = await Promise.all(
    Object.entries(FONTS).map(async ([role, file]) => {
      const response = await fetch(`/fonts/${file}.ttf`);
      if (!response.ok) throw new Error("Caratteri del libro non disponibili.");
      return [role, new Uint8Array(await response.arrayBuffer())];
    })
  );
  return Object.fromEntries(entries) as BookFonts;
}
