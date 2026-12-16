/* ============================================================
 * Miniature per la mappa — caricamento progressivo e pigro.
 *
 * Un'immagine si chiede solo quando il suo nodo è visibile e abbastanza
 * grande da mostrarla (LOD): con centinaia di nodi a zoom basso non parte
 * nessun download. Da Cloudinary arriva un ritaglio 96×96 (pochi KB), non
 * l'originale; al massimo 6 download insieme. Se un'immagine manca o non
 * si carica, resta l'icona della categoria.
 * ============================================================ */

const MAX_PARALLEL = 6;

/** Miniatura quadrata da Cloudinary (centrata sul soggetto); altri URL invariati. */
export function thumbnailUrl(url: string, size = 96): string {
  const marker = "/image/upload/";
  const index = url.indexOf(marker);
  if (!url.includes("res.cloudinary.com") || index === -1) return url;
  const rest = url.slice(index + marker.length);
  const first = rest.split("/")[0] ?? "";
  // Una trasformazione già presente viene sostituita dal ritaglio.
  const transformed = /^[a-z]{1,3}_/.test(first) && !/^v\d+$/.test(first);
  const body = transformed ? rest.slice(first.length + 1) : rest;
  return `${url.slice(0, index + marker.length)}c_fill,g_auto,w_${size},h_${size},f_auto,q_auto/${body}`;
}

type Entry =
  | { state: "loading" }
  | { state: "ready"; image: HTMLImageElement }
  | { state: "failed" };

export class ImageCache {
  private entries = new Map<string, Entry>();
  private queue: string[] = [];
  private active = 0;

  constructor(private onReady: () => void) {}

  /**
   * L'immagine se è pronta; altrimenti la mette in coda e torna null.
   * `asIs` = asset locale (icone), senza trasformazioni.
   */
  get(url: string, asIs = false): HTMLImageElement | null {
    const entry = this.entries.get(url);
    if (entry?.state === "ready") return entry.image;
    if (entry) return null;
    this.entries.set(url, { state: "loading" });
    if (asIs) this.load(url, url);
    else {
      this.queue.push(url);
      this.pump();
    }
    return null;
  }

  private pump() {
    while (this.active < MAX_PARALLEL && this.queue.length > 0) {
      const url = this.queue.shift()!;
      this.active++;
      this.load(url, thumbnailUrl(url), () => {
        this.active--;
        this.pump();
      });
    }
  }

  private load(key: string, source: string, done?: () => void) {
    const image = new Image();
    image.decoding = "async";
    // CORS: senza, il canvas si «sporca» e l'export PNG fallirebbe.
    if (!source.startsWith("/")) image.crossOrigin = "anonymous";
    image.onload = () => {
      this.entries.set(key, { state: "ready", image });
      done?.();
      this.onReady();
    };
    image.onerror = () => {
      this.entries.set(key, { state: "failed" });
      done?.();
    };
    image.src = source;
  }
}
