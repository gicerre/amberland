import type { NodeShape } from "../model/style";
import { rgba } from "../model/style";
import {
  controlPoint,
  convexHull,
  HULL_PADDING,
  shapePoints,
  type Hull,
  type Point,
  type RenderEdge,
  type RenderNode,
  type View,
} from "./renderer";

/* ============================================================
 * Esportazione della mappa: PNG (alta risoluzione), SVG (vettoriale),
 * PDF (tavola + legenda). Si esporta ciò che è a schermo — modalità,
 * filtri e posizioni correnti — inquadrato per intero.
 * ============================================================ */

export const EXPORT_BACKGROUND = "#0A0C10";

export interface ExportScene {
  nodes: RenderNode[];
  edges: RenderEdge[];
  hulls: Hull[];
  positions: Map<string, { x: number; y: number }>;
}

export interface Frame {
  view: View;
  width: number;
  height: number;
}

/** Inquadratura che contiene tutti i nodi, alla scala data. */
export function frameAll(scene: ExportScene, scale: number, padding = 80): Frame {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of scene.nodes) {
    const p = scene.positions.get(node.id);
    if (!p) continue;
    minX = Math.min(minX, p.x - node.radius);
    minY = Math.min(minY, p.y - node.radius);
    maxX = Math.max(maxX, p.x + node.radius);
    // Spazio per l'etichetta sotto il nodo.
    maxY = Math.max(maxY, p.y + node.radius + 18);
  }
  if (!Number.isFinite(minX)) {
    minX = minY = -100;
    maxX = maxY = 100;
  }
  return {
    width: Math.ceil((maxX - minX + padding * 2) * scale),
    height: Math.ceil((maxY - minY + padding * 2) * scale),
    view: { scale, x: (padding - minX) * scale, y: (padding - minY) * scale },
  };
}

/** Scala che tiene l'immagine entro `maxSide` pixel per lato. */
export function fitScale(scene: ExportScene, desired: number, maxSide = 8000): number {
  const unit = frameAll(scene, 1);
  return Math.min(desired, maxSide / Math.max(unit.width, unit.height, 1));
}

/* ------------------------------------------------------------------ */
/* PNG                                                                 */
/* ------------------------------------------------------------------ */

export type Painter = (
  canvas: HTMLCanvasElement,
  view: View,
  width: number,
  height: number,
  options: { background: string; images: boolean }
) => void;

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG vuoto"))), "image/png");
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * PNG ad alta risoluzione. Se un'immagine remota «sporca» la tela
 * (CORS), si ripete senza ritratti: meglio una mappa con le icone che
 * nessuna mappa. Dice anche se i ritratti sono stati omessi.
 */
export async function exportPng(
  scene: ExportScene,
  paint: Painter,
  { scale = 2, images = true }: { scale?: number; images?: boolean } = {}
): Promise<{ blob: Blob; withoutImages: boolean }> {
  const frame = frameAll(scene, fitScale(scene, scale));
  const render = (withImages: boolean) => {
    const canvas = document.createElement("canvas");
    canvas.width = frame.width;
    canvas.height = frame.height;
    paint(canvas, frame.view, frame.width, frame.height, {
      background: EXPORT_BACKGROUND,
      images: withImages,
    });
    return canvasBlob(canvas);
  };
  if (!images) return { blob: await render(false), withoutImages: false };
  try {
    return { blob: await render(true), withoutImages: false };
  } catch {
    return { blob: await render(false), withoutImages: true };
  }
}

/* ------------------------------------------------------------------ */
/* SVG                                                                 */
/* ------------------------------------------------------------------ */

const XML_ESCAPES: Record<string, string> = {
  "<": "&lt;",
  ">": "&gt;",
  "&": "&amp;",
  '"': "&quot;",
  "'": "&apos;",
};
const escapeXml = (text: string) => text.replace(/[<>&"']/g, (c) => XML_ESCAPES[c]);
const n = (value: number) => (Math.round(value * 10) / 10).toString();

function roundRect(x: number, y: number, w: number, h: number, r: number): string {
  return (
    `M${n(x + r)} ${n(y)}h${n(w - 2 * r)}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(r)}` +
    `v${n(h - 2 * r)}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(r)}` +
    `h${n(-(w - 2 * r))}a${n(r)} ${n(r)} 0 0 1 ${n(-r)} ${n(-r)}` +
    `v${n(-(h - 2 * r))}a${n(r)} ${n(r)} 0 0 1 ${n(r)} ${n(-r)}Z`
  );
}

/** Stessa geometria del renderer canvas (traceShape). */
export function shapePath(shape: NodeShape, x: number, y: number, r: number): string {
  const points = shapePoints(shape, x, y, r);
  if (points) return `M${points.map((p) => `${n(p.x)} ${n(p.y)}`).join("L")}Z`;
  switch (shape) {
    case "square":
      return roundRect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8, r * 0.32);
    case "book":
      return roundRect(x - r * 0.78, y - r * 1.02, r * 1.56, r * 2.04, r * 0.18);
    case "capsule":
      return roundRect(x - r * 1.2, y - r * 0.72, r * 2.4, r * 1.44, r * 0.72);
    case "shield":
      return (
        `M${n(x - r * 0.92)} ${n(y - r * 0.9)}L${n(x + r * 0.92)} ${n(y - r * 0.9)}L${n(x + r * 0.92)} ${n(y - r * 0.1)}` +
        `Q${n(x + r * 0.85)} ${n(y + r * 0.72)} ${n(x)} ${n(y + r * 1.1)}` +
        `Q${n(x - r * 0.85)} ${n(y + r * 0.72)} ${n(x - r * 0.92)} ${n(y - r * 0.1)}Z`
      );
    default:
      return `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0Z`;
  }
}

/** SVG vettoriale della scena: gruppi, archi, forme ed etichette. */
export function exportSvg(scene: ExportScene, { title }: { title: string }): string {
  const frame = frameAll(scene, 1);
  const { x: ox, y: oy } = frame.view;
  const pos = (id: string): Point | undefined => {
    const p = scene.positions.get(id);
    return p ? { x: p.x + ox, y: p.y + oy } : undefined;
  };
  const byId = new Map(scene.nodes.map((node) => [node.id, node]));
  const parts: string[] = [];
  const markers = new Map<string, string>();

  for (const hull of scene.hulls) {
    const points: Point[] = [];
    for (const id of hull.members) {
      const p = pos(id);
      if (!p) continue;
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        points.push({
          x: p.x + Math.cos(angle) * HULL_PADDING,
          y: p.y + Math.sin(angle) * HULL_PADDING,
        });
      }
    }
    const shell = convexHull(points);
    if (shell.length < 3) continue;
    parts.push(
      `<path d="M${shell.map((p) => `${n(p.x)} ${n(p.y)}`).join("L")}Z" fill="${rgba(hull.color, 0.06)}" stroke="${rgba(hull.color, 0.3)}" stroke-linejoin="round"/>`
    );
  }

  for (const edge of scene.edges) {
    const a = pos(edge.from);
    const b = pos(edge.to);
    if (!a || !b) continue;
    const c = controlPoint(a, b, edge.lane, edge.lanes);
    let marker = "";
    if (edge.directed) {
      const key = edge.color.replace("#", "");
      if (!markers.has(key)) {
        markers.set(
          key,
          `<marker id="a${key}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1L10 5L0 9Z" fill="${edge.color}"/></marker>`
        );
      }
      marker = ` marker-end="url(#a${key})"`;
    }
    // L'arco si ferma al bordo del nodo d'arrivo, così la freccia si vede.
    const inset = (byId.get(edge.to)?.radius ?? 8) + 2;
    const dx = b.x - c.x;
    const dy = b.y - c.y;
    const length = Math.hypot(dx, dy) || 1;
    const end = { x: b.x - (dx / length) * inset, y: b.y - (dy / length) * inset };
    const dash = edge.dash.length ? ` stroke-dasharray="${edge.dash.join(" ")}"` : "";
    parts.push(
      `<path d="M${n(a.x)} ${n(a.y)}Q${n(c.x)} ${n(c.y)} ${n(end.x)} ${n(end.y)}" fill="none" stroke="${edge.color}" stroke-opacity="${edge.past ? 0.35 : 0.6}" stroke-width="${n(edge.width)}"${dash}${marker}/>`
    );
  }

  // Prima i meno rilevanti: i più rilevanti restano sopra.
  const ordered = [...scene.nodes].sort((a, b) => a.importance - b.importance);
  for (const node of ordered) {
    const p = pos(node.id);
    if (!p) continue;
    const dash = node.secret ? ` stroke-dasharray="3 2"` : "";
    parts.push(
      `<path d="${shapePath(node.shape, p.x, p.y, node.radius)}" fill="#0E1116" stroke="${node.color}" stroke-width="1.6"${dash}><title>${escapeXml(node.label)}</title></path>`
    );
    if (node.groupCount) {
      parts.push(
        `<text x="${n(p.x)}" y="${n(p.y + 4)}" text-anchor="middle" font-size="11" font-weight="600" fill="#F2F4F8">${node.groupCount}</text>`
      );
    } else {
      parts.push(
        `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${n(node.radius * 0.32)}" fill="${node.color}"/>`
      );
    }
  }
  for (const node of ordered) {
    const p = pos(node.id);
    if (!p) continue;
    parts.push(
      `<text x="${n(p.x)}" y="${n(p.y + node.radius + 13)}" text-anchor="middle" font-size="${node.importance > 0.5 ? 12 : 10.5}" fill="#C8CDD6" stroke="${EXPORT_BACKGROUND}" stroke-width="3" paint-order="stroke">${escapeXml(node.label)}</text>`
    );
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="0 0 ${frame.width} ${frame.height}" font-family="Inter, 'Segoe UI', system-ui, sans-serif">`,
    `<title>${escapeXml(title)}</title>`,
    `<defs>${[...markers.values()].join("")}</defs>`,
    `<rect width="100%" height="100%" fill="${EXPORT_BACKGROUND}"/>`,
    ...parts,
    `</svg>`,
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/* PDF                                                                 */
/* ------------------------------------------------------------------ */

export interface PdfLegend {
  title: string;
  subtitle: string;
  categories: { label: string; color: string; count: number }[];
  families: { label: string; color: string; count: number }[];
  stats: { label: string; value: string }[];
  insights: { title: string; detail: string; certainty: string }[];
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * PDF A3 orizzontale: la tavola della mappa (PNG ad alta risoluzione,
 * nitido in stampa) e una pagina di legenda con statistiche e insight
 * principali, nei caratteri del portale (gli stessi del Libro).
 */
export async function exportPdf(png: Blob, legend: PdfLegend): Promise<Blob> {
  const [{ default: pdfMake }, { loadFonts }, image] = await Promise.all([
    import("pdfmake/build/pdfmake"),
    import("@/features/chronicles/export/images"),
    blobToDataUrl(png),
  ]);
  const fonts = await loadFonts();
  pdfMake.addVirtualFileSystem({
    "map-title.ttf": base64(fonts.title),
    "map-regular.ttf": base64(fonts.regular),
    "map-bold.ttf": base64(fonts.bold),
    "map-italic.ttf": base64(fonts.italic),
  });
  pdfMake.addFonts({
    MapBody: {
      normal: "map-regular.ttf",
      bold: "map-bold.ttf",
      italics: "map-italic.ttf",
      bolditalics: "map-bold.ttf",
    },
    MapTitle: {
      normal: "map-title.ttf",
      bold: "map-title.ttf",
      italics: "map-title.ttf",
      bolditalics: "map-title.ttf",
    },
  });

  const swatchRow = (item: { label: string; color: string; count: number }) => ({
    columns: [
      { canvas: [{ type: "rect", x: 0, y: 2, w: 9, h: 9, r: 2, color: item.color }], width: 16 },
      { text: item.label, width: "*" },
      { text: String(item.count), width: 40, alignment: "right", color: "#555555" },
    ],
    margin: [0, 2, 0, 2],
  });

  // A3 orizzontale: 1190.55 × 841.89 pt.
  const definition = {
    pageSize: "A3",
    pageOrientation: "landscape",
    pageMargins: [28, 28, 28, 28],
    defaultStyle: { font: "MapBody", fontSize: 10, color: "#1B2029" },
    info: { title: legend.title, creator: "Amberland" },
    background: (page: number) =>
      page === 1
        ? { canvas: [{ type: "rect", x: 0, y: 0, w: 1190.55, h: 841.89, color: EXPORT_BACKGROUND }] }
        : null,
    content: [
      {
        columns: [
          { text: legend.title, font: "MapTitle", fontSize: 18, color: "#F2F4F8", width: "*" },
          {
            text: legend.subtitle,
            color: "#8B93A1",
            alignment: "right",
            width: "auto",
            margin: [0, 6, 0, 0],
          },
        ],
        margin: [0, 0, 0, 10],
      },
      { image, fit: [1134, 760], alignment: "center" },
      { text: "Legenda", font: "MapTitle", fontSize: 16, pageBreak: "before", margin: [0, 0, 0, 12] },
      {
        columns: [
          [{ text: "Categorie", bold: true, margin: [0, 0, 0, 6] }, ...legend.categories.map(swatchRow)],
          [{ text: "Tipi di legame", bold: true, margin: [0, 0, 0, 6] }, ...legend.families.map(swatchRow)],
          [
            { text: "Il grafo", bold: true, margin: [0, 0, 0, 6] },
            ...legend.stats.map((item) => ({
              columns: [
                { text: item.label, width: "*" },
                { text: item.value, width: "auto", bold: true },
              ],
              margin: [0, 2, 0, 2],
            })),
          ],
        ],
        columnGap: 36,
      },
      ...(legend.insights.length > 0
        ? [
            { text: "Insight principali", font: "MapTitle", fontSize: 14, margin: [0, 24, 0, 8] },
            {
              ul: legend.insights.map((insight) => ({
                text: [
                  { text: insight.title, bold: true },
                  { text: ` — ${insight.detail} `, color: "#333333" },
                  { text: `(${insight.certainty})`, italics: true, color: "#777777" },
                ],
                margin: [0, 2, 0, 4],
              })),
            },
          ]
        : []),
      {
        text:
          "Le linee sono legami registrati nel portale (relazioni, geografia, possesso, citazioni). " +
          "Gli insight sono analisi del grafo: le ipotesi sono indicate come tali, non come fatti.",
        color: "#777777",
        italics: true,
        margin: [0, 18, 0, 0],
      },
    ],
  };
  // pdfmake tipizza le definizioni in modo molto stretto: la struttura è valida.
  return await pdfMake
    .createPdf(definition as unknown as Parameters<typeof pdfMake.createPdf>[0])
    .getBlob();
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
