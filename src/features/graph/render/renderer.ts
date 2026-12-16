import type { NodeShape } from "../model/style";
import { rgba } from "../model/style";
import type { ImageCache } from "./images";

/* ============================================================
 * Renderer Canvas 2D della mappa — Obsidian.
 *
 * Livelli di dettaglio (LOD) per raggio a schermo:
 *   < 5px   forma piena, niente bordo né icona (migliaia di nodi)
 *   5–14px  forma scura con bordo colorato e icona della categoria
 *   ≥ 14px  ritratto ritagliato nella forma (se le immagini sono attive)
 * Le etichette seguono rilevanza e zoom, senza sovrapporsi.
 * Glow solo sugli stati interattivi (selezione, percorso): Constitution v2.
 * ============================================================ */

export interface RenderNode {
  id: string;
  label: string;
  color: string;
  shape: NodeShape;
  radius: number;
  icon: string;
  image: string | null;
  secret: boolean;
  statusColor: string | null;
  flagged: boolean;
  bridge: boolean;
  /** 0–1: priorità dell'etichetta e ordine di disegno. */
  importance: number;
  /** Nodo-gruppo (comunità compressa): numero di membri. */
  groupCount: number | null;
  pinned: boolean;
  fresh: boolean;
}

export interface RenderEdge {
  id: string;
  from: string;
  to: string;
  color: string;
  dash: number[];
  width: number;
  directed: boolean;
  past: boolean;
  /** Indice fra gli archi della stessa coppia (curve separate). */
  lane: number;
  lanes: number;
}

export interface Hull {
  id: number;
  color: string;
  label: string;
  members: string[];
}

export interface Highlight {
  /** Se attivo, ciò che non è evidenziato si attenua. */
  active: boolean;
  nodes: Set<string>;
  edges: Set<string>;
  /** Protagonisti (soggetto dell'insight, estremi del percorso). */
  primary: Set<string>;
  /** Percorso ordinato: archi animati nel verso del cammino. */
  path: string[] | null;
}

export interface View {
  x: number;
  y: number;
  scale: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface FrameInput {
  width: number;
  height: number;
  view: View;
  position: (id: string) => Point | undefined;
  nodes: RenderNode[];
  nodeById: Map<string, RenderNode>;
  edges: RenderEdge[];
  neighbors: Map<string, Set<string>>;
  highlight: Highlight;
  hoverNode: string | null;
  hoverEdge: string | null;
  selection: Set<string>;
  hulls: Hull[];
  labels: "auto" | "all" | "none";
  arrows: boolean;
  images: ImageCache | null;
  time: number;
  motion: boolean;
  font: string;
  /** Rettangolo di selezione in coordinate schermo. */
  lasso: { x0: number; y0: number; x1: number; y1: number } | null;
  /** Sfondo pieno (export); altrimenti trasparente. */
  background?: string;
}

const SURFACE = "#0E1116";
const INK_HALO = "rgba(6,7,9,0.88)";
const GOLD = "#D6B25E";

/* ------------------------------------------------------------------ */
/* Forme                                                               */
/* ------------------------------------------------------------------ */

function polygon(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  sides: number,
  rotation: number
) {
  for (let i = 0; i < sides; i++) {
    const angle = rotation + (i / sides) * Math.PI * 2;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (i === 0) context.moveTo(px, py);
    else context.lineTo(px, py);
  }
  context.closePath();
}

/** Contorno della forma (stessa geometria anche per l'export SVG). */
export function shapePoints(shape: NodeShape, x: number, y: number, r: number): Point[] | null {
  const ring = (radius: number, sides: number, rotation: number, cx = x, cy = y) =>
    Array.from({ length: sides }, (_, i) => {
      const angle = rotation + (i / sides) * Math.PI * 2;
      return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
    });
  switch (shape) {
    case "hexagon":
      return ring(r * 1.08, 6, Math.PI / 6);
    case "diamond":
      return ring(r * 1.18, 4, -Math.PI / 2);
    case "triangle":
      return ring(r * 1.25, 3, -Math.PI / 2, x, y + r * 0.15);
    case "triangleDown":
      return ring(r * 1.25, 3, Math.PI / 2, x, y - r * 0.15);
    case "octagon":
      return ring(r * 1.04, 8, Math.PI / 8);
    case "spike":
      return Array.from({ length: 16 }, (_, i) => {
        const angle = -Math.PI / 2 + (i / 16) * Math.PI * 2;
        const radius = i % 2 === 0 ? r * 1.2 : r * 0.78;
        return { x: x + Math.cos(angle) * radius, y: y + Math.sin(angle) * radius };
      });
    default:
      return null;
  }
}

export function traceShape(
  context: CanvasRenderingContext2D,
  shape: NodeShape,
  x: number,
  y: number,
  r: number
) {
  context.beginPath();
  const points = shapePoints(shape, x, y, r);
  if (points) {
    points.forEach((point, i) => (i === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y)));
    context.closePath();
    return;
  }
  switch (shape) {
    case "square":
      context.roundRect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8, r * 0.32);
      break;
    case "shield":
      context.moveTo(x - r * 0.92, y - r * 0.9);
      context.lineTo(x + r * 0.92, y - r * 0.9);
      context.lineTo(x + r * 0.92, y - r * 0.1);
      context.quadraticCurveTo(x + r * 0.85, y + r * 0.72, x, y + r * 1.1);
      context.quadraticCurveTo(x - r * 0.85, y + r * 0.72, x - r * 0.92, y - r * 0.1);
      context.closePath();
      break;
    case "book":
      context.roundRect(x - r * 0.78, y - r * 1.02, r * 1.56, r * 2.04, r * 0.18);
      break;
    case "capsule":
      context.roundRect(x - r * 1.2, y - r * 0.72, r * 2.4, r * 1.44, r * 0.72);
      break;
    default:
      context.arc(x, y, r, 0, Math.PI * 2);
  }
}

/* ------------------------------------------------------------------ */
/* Geometria degli archi                                               */
/* ------------------------------------------------------------------ */

/** Punto di controllo della curva: leggera, separata per corsia. */
export function controlPoint(a: Point, b: Point, lane: number, lanes: number): Point {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.sqrt(dx * dx + dy * dy) || 1;
  const offsetIndex = lanes > 1 ? lane - (lanes - 1) / 2 : 0;
  const bend = length * (0.08 + offsetIndex * 0.18);
  return { x: mx - (dy / length) * bend, y: my + (dx / length) * bend };
}

function quadPoint(a: Point, c: Point, b: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
  };
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  const x = a.x + t * dx - p.x;
  const y = a.y + t * dy - p.y;
  return Math.sqrt(x * x + y * y);
}

/** Distanza approssimata punto–curva (passaggio del mouse sugli archi). */
export function distanceToEdge(p: Point, a: Point, b: Point, c: Point): number {
  let best = Infinity;
  let previous = a;
  for (let i = 1; i <= 12; i++) {
    const next = quadPoint(a, c, b, i / 12);
    best = Math.min(best, segmentDistance(p, previous, next));
    previous = next;
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Involucri dei gruppi                                                */
/* ------------------------------------------------------------------ */

export function convexHull(points: Point[]): Point[] {
  if (points.length < 3) return points;
  const sorted = [...points].sort((p, q) => p.x - q.x || p.y - q.y);
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) {
      lower.pop();
    }
    lower.push(point);
  }
  const upper: Point[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const point = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) {
      upper.pop();
    }
    upper.push(point);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

export const HULL_PADDING = 34;

function drawHulls(context: CanvasRenderingContext2D, input: FrameInput) {
  const { view } = input;
  for (const hull of input.hulls) {
    const points = hull.members
      .map((id) => input.position(id))
      .filter((point): point is Point => Boolean(point));
    if (points.length < 2) continue;
    const shape = convexHull(points);
    // Con un'evidenziazione attiva restano accesi solo i gruppi coinvolti.
    const involved =
      !input.highlight.active || hull.members.some((id) => input.highlight.nodes.has(id));
    const alpha = involved ? 0.07 : 0.02;
    context.save();
    context.lineJoin = "round";
    context.lineCap = "round";
    context.beginPath();
    shape.forEach((point, i) =>
      i === 0 ? context.moveTo(point.x, point.y) : context.lineTo(point.x, point.y)
    );
    context.closePath();
    // Tratto spesso = padding arrotondato attorno ai membri.
    context.strokeStyle = rgba(hull.color, alpha);
    context.lineWidth = HULL_PADDING * 2;
    context.stroke();
    context.fillStyle = rgba(hull.color, alpha);
    context.fill();
    context.restore();

    // A zoom basso il gruppo si legge dal suo nome (aggregazione LOD).
    if (view.scale < 0.6 && points.length >= 3) {
      const cx = points.reduce((sum, point) => sum + point.x, 0) / points.length;
      const top = Math.min(...points.map((point) => point.y)) - HULL_PADDING - 6 / view.scale;
      context.save();
      context.font = `600 ${13 / view.scale}px ${input.font}`;
      context.textAlign = "center";
      context.textBaseline = "bottom";
      context.lineWidth = 4 / view.scale;
      context.lineJoin = "round";
      context.strokeStyle = INK_HALO;
      context.strokeText(hull.label, cx, top);
      context.fillStyle = rgba(hull.color, involved ? 0.95 : 0.3);
      context.fillText(hull.label, cx, top);
      context.restore();
    }
  }
}

/* ------------------------------------------------------------------ */
/* Frame                                                               */
/* ------------------------------------------------------------------ */

export function drawFrame(context: CanvasRenderingContext2D, input: FrameInput) {
  const { width, height, view, highlight } = input;
  if (input.background) {
    context.fillStyle = input.background;
    context.fillRect(0, 0, width, height);
  } else {
    context.clearRect(0, 0, width, height);
  }
  context.save();
  context.translate(view.x, view.y);
  context.scale(view.scale, view.scale);

  // Rettangolo visibile in coordinate mondo (culling).
  const margin = 60 / view.scale;
  const left = -view.x / view.scale - margin;
  const top = -view.y / view.scale - margin;
  const right = (width - view.x) / view.scale + margin;
  const bottom = (height - view.y) / view.scale + margin;
  const visible = (point: Point) =>
    point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;

  if (input.hulls.length > 0) drawHulls(context, input);

  const hover = input.hoverNode;
  const dimAll = highlight.active || hover !== null;
  const isLit = (edge: RenderEdge) =>
    highlight.edges.has(edge.id) ||
    (hover !== null && (edge.from === hover || edge.to === hover)) ||
    edge.id === input.hoverEdge;

  /* ---------- Archi: prima quelli spenti, poi quelli accesi ---------- */
  const lit: RenderEdge[] = [];
  const baseAlpha = Math.min(0.55, 0.22 + view.scale * 0.2);
  for (const edge of input.edges) {
    if (isLit(edge)) {
      lit.push(edge);
      continue;
    }
    const alpha = dimAll ? 0.05 : edge.past ? baseAlpha * 0.55 : baseAlpha;
    drawEdge(context, input, edge, alpha, false, visible);
  }
  for (const edge of lit) drawEdge(context, input, edge, 0.95, true, visible);

  /* ---------- Nodi ---------- */
  const ordered = [...input.nodes].sort((a, b) => a.importance - b.importance);
  const labelCandidates: { node: RenderNode; point: Point; priority: number }[] = [];
  for (const node of ordered) {
    const point = input.position(node.id);
    if (!point || !visible(point)) continue;
    const emphasized =
      highlight.nodes.has(node.id) ||
      input.selection.has(node.id) ||
      node.id === hover ||
      (hover !== null && (input.neighbors.get(hover)?.has(node.id) ?? false));
    const screen = node.radius * view.scale;
    drawNode(context, input, node, point, dimAll && !emphasized ? 0.16 : 1, screen);

    if (input.labels !== "none" && (!dimAll || emphasized)) {
      const priority =
        (input.selection.has(node.id) || node.id === hover ? 10 : 0) +
        (highlight.primary.has(node.id) ? 6 : 0) +
        (highlight.nodes.has(node.id) ? 3 : 0) +
        node.importance * 2 +
        Math.min(screen / 20, 1);
      const wanted =
        input.labels === "all" ||
        priority >= 3 ||
        screen >= 9 ||
        node.importance > 1 - view.scale * 0.55 ||
        (hover !== null && emphasized);
      if (wanted) labelCandidates.push({ node, point, priority });
    }
  }

  /* ---------- Etichette senza sovrapposizioni ---------- */
  labelCandidates.sort((a, b) => b.priority - a.priority);
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const size = 11.5;
  context.textAlign = "center";
  context.textBaseline = "top";
  context.lineJoin = "round";
  let drawn = 0;
  for (const { node, point, priority } of labelCandidates) {
    if (drawn > 320) break;
    const strong = priority >= 6;
    context.font = `${strong ? 600 : 500} ${size / view.scale}px ${input.font}`;
    const text = node.label.length > 38 ? `${node.label.slice(0, 36)}…` : node.label;
    const textWidth = context.measureText(text).width;
    const y = point.y + node.radius * 1.25 + 4 / view.scale;
    const box = {
      x0: point.x - textWidth / 2 - 2 / view.scale,
      y0: y,
      x1: point.x + textWidth / 2 + 2 / view.scale,
      y1: y + (size + 3) / view.scale,
    };
    const overlaps = placed.some(
      (other) => box.x0 < other.x1 && box.x1 > other.x0 && box.y0 < other.y1 && box.y1 > other.y0
    );
    if (overlaps && !strong) continue;
    placed.push(box);
    drawn++;
    context.lineWidth = 3.2 / view.scale;
    context.strokeStyle = INK_HALO;
    context.strokeText(text, point.x, y);
    context.fillStyle = strong ? "#F2F4F8" : "rgba(200,205,214,0.86)";
    context.fillText(text, point.x, y);
  }

  context.restore();

  /* ---------- Selezione a rettangolo ---------- */
  if (input.lasso) {
    const { x0, y0, x1, y1 } = input.lasso;
    context.save();
    context.fillStyle = "rgba(214,178,94,0.06)";
    context.strokeStyle = "rgba(214,178,94,0.7)";
    context.lineWidth = 1;
    context.setLineDash([5, 4]);
    const x = Math.min(x0, x1);
    const y = Math.min(y0, y1);
    context.fillRect(x, y, Math.abs(x1 - x0), Math.abs(y1 - y0));
    context.strokeRect(x + 0.5, y + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0));
    context.restore();
  }
}

function drawEdge(
  context: CanvasRenderingContext2D,
  input: FrameInput,
  edge: RenderEdge,
  alpha: number,
  lit: boolean,
  visible: (point: Point) => boolean
) {
  const a = input.position(edge.from);
  const b = input.position(edge.to);
  if (!a || !b) return;
  if (!visible(a) && !visible(b) && !visible({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })) return;
  const { view } = input;
  const c = controlPoint(a, b, edge.lane, edge.lanes);
  const width = (lit ? edge.width * 1.8 : edge.width) / Math.max(view.scale, 0.35);
  context.save();
  context.globalAlpha = alpha;
  context.strokeStyle = edge.color;
  context.lineWidth = width;
  context.lineCap = "round";
  const path = input.highlight.path;
  if (lit && path && input.highlight.edges.has(edge.id)) {
    // Flusso lungo il percorso, nel verso del cammino.
    const forward = path.indexOf(edge.from) < path.indexOf(edge.to);
    context.setLineDash([8 / view.scale, 6 / view.scale]);
    context.lineDashOffset = input.motion ? ((forward ? -1 : 1) * input.time) / 40 / view.scale : 0;
  } else if (edge.dash.length > 0) {
    context.setLineDash(edge.dash.map((value) => value / Math.max(view.scale, 0.5)));
  }
  context.beginPath();
  context.moveTo(a.x, a.y);
  context.quadraticCurveTo(c.x, c.y, b.x, b.y);
  context.stroke();
  context.setLineDash([]);

  // Freccia di verso, sul bordo del nodo d'arrivo.
  if (edge.directed && input.arrows && (lit || view.scale > 0.7)) {
    const target = input.nodeById.get(edge.to);
    const radius = (target?.radius ?? 8) * 1.25 + 2;
    const tx = b.x - c.x;
    const ty = b.y - c.y;
    const length = Math.sqrt(tx * tx + ty * ty) || 1;
    const ux = tx / length;
    const uy = ty / length;
    const tipX = b.x - ux * radius;
    const tipY = b.y - uy * radius;
    const size = Math.max(5 / view.scale, width * 3.2);
    context.beginPath();
    context.moveTo(tipX, tipY);
    context.lineTo(tipX - ux * size - uy * size * 0.55, tipY - uy * size + ux * size * 0.55);
    context.lineTo(tipX - ux * size + uy * size * 0.55, tipY - uy * size - ux * size * 0.55);
    context.closePath();
    context.fillStyle = edge.color;
    context.fill();
  }
  context.restore();
}

function drawBadge(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  scale: number,
  diamond = false
) {
  context.beginPath();
  if (diamond) polygon(context, x, y, radius * 1.25, 4, -Math.PI / 2);
  else context.arc(x, y, radius, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();
  context.lineWidth = 1.2 / scale;
  context.strokeStyle = SURFACE;
  context.stroke();
}

function drawNode(
  context: CanvasRenderingContext2D,
  input: FrameInput,
  node: RenderNode,
  point: Point,
  alpha: number,
  screen: number
) {
  const { view } = input;
  const { x, y } = point;
  const r = node.radius;
  const selected = input.selection.has(node.id);
  const hovered = input.hoverNode === node.id;
  const primary = input.highlight.primary.has(node.id);
  context.save();
  context.globalAlpha = alpha;

  // Anello d'interazione (unico glow ammesso).
  if (selected || primary || hovered) {
    traceShape(context, node.shape, x, y, r + 5 / view.scale);
    context.strokeStyle = selected ? GOLD : primary ? rgba(GOLD, 0.75) : "rgba(242,244,248,0.55)";
    context.lineWidth = (selected ? 2 : 1.5) / view.scale;
    if (selected || primary) {
      context.shadowColor = "rgba(214,178,94,0.45)";
      context.shadowBlur = 14;
    }
    context.stroke();
    context.shadowBlur = 0;
  }
  // Nuovo arrivo (modalità cronologica): alone discreto.
  if (node.fresh) {
    const pulse = input.motion ? 0.5 + 0.5 * Math.sin(input.time / 260) : 0.6;
    traceShape(context, node.shape, x, y, r + (7 + pulse * 4) / view.scale);
    context.strokeStyle = rgba(node.color, 0.35 + pulse * 0.25);
    context.lineWidth = 1.2 / view.scale;
    context.stroke();
  }

  if (screen < 5) {
    traceShape(context, node.shape, x, y, r);
    context.fillStyle = node.color;
    context.fill();
    context.restore();
    return;
  }

  // Orbita del Mondo.
  if (node.shape === "orbit") {
    context.beginPath();
    context.arc(x, y, r * 1.45, 0, Math.PI * 2);
    context.strokeStyle = rgba(node.color, 0.5);
    context.lineWidth = 1 / view.scale;
    context.setLineDash([2 / view.scale, 3 / view.scale]);
    context.stroke();
    context.setLineDash([]);
  }

  // Corpo: superficie scura + bordo del colore di categoria.
  traceShape(context, node.shape, x, y, r);
  context.fillStyle = node.groupCount ? rgba(node.color, 0.22) : SURFACE;
  context.fill();

  const image = node.image && screen >= 14 ? input.images?.get(node.image) : null;
  if (image) {
    context.save();
    traceShape(context, node.shape, x, y, r);
    context.clip();
    const side = r * 2.5;
    context.drawImage(image, x - side / 2, y - side / 2, side, side);
    context.restore();
  } else if (node.groupCount) {
    context.fillStyle = "#F2F4F8";
    context.font = `600 ${Math.max(9 / view.scale, r * 0.7)}px ${input.font}`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(String(node.groupCount), x, y + 0.5);
  } else {
    const icon = input.images?.get(node.icon, true);
    if (icon) {
      const side = r * 1.3;
      context.drawImage(icon, x - side / 2, y - side / 2, side, side);
    } else {
      traceShape(context, node.shape, x, y, r * 0.42);
      context.fillStyle = node.color;
      context.fill();
    }
  }

  traceShape(context, node.shape, x, y, r);
  context.strokeStyle = node.color;
  context.lineWidth = Math.max(1.4, r * 0.16) / Math.max(view.scale, 0.6);
  // Voce segreta (solo il Master la vede): bordo tratteggiato.
  if (node.secret) context.setLineDash([3 / view.scale, 2.5 / view.scale]);
  context.stroke();
  context.setLineDash([]);

  if (screen >= 9) {
    const badge = Math.max(2.6 / view.scale, r * 0.28);
    if (node.statusColor) drawBadge(context, x + r * 0.8, y + r * 0.8, badge, node.statusColor, view.scale);
    if (node.flagged) drawBadge(context, x + r * 0.82, y - r * 0.82, badge, "#EF6B60", view.scale, true);
    if (node.bridge) drawBadge(context, x - r * 0.82, y - r * 0.82, badge, GOLD, view.scale);
    if (node.pinned) drawBadge(context, x - r * 0.82, y + r * 0.82, badge * 0.8, "#F2F4F8", view.scale);
  }
  context.restore();
}
