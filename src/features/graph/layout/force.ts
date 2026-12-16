/* ============================================================
 * Layout force-directed della mappa — Barnes–Hut, O(n log n).
 *
 * Avvio «a caldo»: chi era già sulla mappa resta dov'era, i nuovi
 * arrivano accanto ai propri vicini. Così filtri, modalità e dati che
 * cambiano non rimescolano il mondo (l'utente non perde il contesto).
 * ============================================================ */

export interface LayoutNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  /** Posizione bloccata dall'utente. */
  pinned: boolean;
  /** Bersaglio (modalità gerarchica): una molla lo richiama lì. */
  tx: number | null;
  ty: number | null;
  /** Comunità (gravità di gruppo), -1 = nessuna. */
  group: number;
}

export interface LayoutEdge {
  a: number;
  b: number;
  distance: number;
  weight: number;
}

export interface ForceSettings {
  charge: number;
  linkDistance: number;
  gravity: number;
  clusterStrength: number;
  targetStrength: number;
}

export const DEFAULT_FORCES: ForceSettings = {
  charge: -300,
  linkDistance: 70,
  gravity: 0.035,
  clusterStrength: 0,
  targetStrength: 0,
};

interface Quad {
  x0: number;
  y0: number;
  size: number;
  mass: number;
  cx: number;
  cy: number;
  body: number;
  children: (Quad | null)[] | null;
}

export type KnownPositions = Map<string, { x: number; y: number; pinned?: boolean }>;

export class ForceLayout {
  nodes: LayoutNode[] = [];
  edges: LayoutEdge[] = [];
  index = new Map<string, number>();
  alpha = 1;
  alphaMin = 0.004;
  alphaDecay = 0.0228;
  velocityDecay = 0.42;
  settings: ForceSettings = { ...DEFAULT_FORCES };
  private degree: number[] = [];

  get running() {
    return this.alpha > this.alphaMin;
  }

  /**
   * Sostituisce il grafo conservando le posizioni note. `known` fornisce
   * posizioni salvate (viste personali) per gli id non ancora presenti.
   */
  setGraph(
    nodes: { id: string; radius: number; group: number }[],
    edges: { from: string; to: string; weight?: number }[],
    known: KnownPositions = new Map()
  ) {
    const previous = new Map(this.nodes.map((node) => [node.id, node]));
    this.index = new Map(nodes.map((node, i) => [node.id, i]));
    const neighborIds = new Map<string, string[]>();
    const link = (a: string, b: string) => {
      const list = neighborIds.get(a);
      if (list) list.push(b);
      else neighborIds.set(a, [b]);
    };
    for (const edge of edges) {
      if (!this.index.has(edge.from) || !this.index.has(edge.to)) continue;
      link(edge.from, edge.to);
      link(edge.to, edge.from);
    }

    let fresh = 0;
    const placed = new Map<string, LayoutNode>();
    const result: LayoutNode[] = nodes.map((node) => {
      const old = previous.get(node.id);
      if (old) {
        const kept = { ...old, radius: node.radius, group: node.group };
        placed.set(node.id, kept);
        return kept;
      }
      const saved = known.get(node.id);
      const created: LayoutNode = {
        id: node.id,
        x: saved?.x ?? NaN,
        y: saved?.y ?? NaN,
        vx: 0,
        vy: 0,
        radius: node.radius,
        pinned: saved?.pinned ?? false,
        tx: null,
        ty: null,
        group: node.group,
      };
      if (saved) placed.set(node.id, created);
      else fresh++;
      return created;
    });

    // I nuovi vicino ai vicini già piazzati; altrimenti su una spirale.
    const spread = 40 * Math.sqrt(nodes.length + 1);
    let spiral = 0;
    for (const node of result) {
      if (Number.isFinite(node.x)) continue;
      const anchors = (neighborIds.get(node.id) ?? [])
        .map((id) => placed.get(id))
        .filter((anchor): anchor is LayoutNode => Boolean(anchor && Number.isFinite(anchor.x)));
      if (anchors.length > 0) {
        const cx = anchors.reduce((sum, anchor) => sum + anchor.x, 0) / anchors.length;
        const cy = anchors.reduce((sum, anchor) => sum + anchor.y, 0) / anchors.length;
        const angle = Math.random() * Math.PI * 2;
        node.x = cx + Math.cos(angle) * 30;
        node.y = cy + Math.sin(angle) * 30;
      } else {
        const angle = spiral * 2.399963;
        const radius = spread * Math.sqrt((spiral + 0.5) / Math.max(nodes.length, 1));
        node.x = Math.cos(angle) * radius;
        node.y = Math.sin(angle) * radius;
        spiral++;
      }
      placed.set(node.id, node);
    }

    this.nodes = result;
    const degree = new Array<number>(result.length).fill(0);
    const seen = new Set<string>();
    this.edges = [];
    for (const edge of edges) {
      const a = this.index.get(edge.from);
      const b = this.index.get(edge.to);
      if (a === undefined || b === undefined || a === b) continue;
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      degree[a]++;
      degree[b]++;
      this.edges.push({ a, b, distance: this.settings.linkDistance, weight: edge.weight ?? 1 });
    }
    this.degree = degree;
    // Riscalda in proporzione a quanto è cambiato.
    const share = fresh / Math.max(result.length, 1);
    this.alpha = Math.max(this.alpha, previous.size === 0 ? 1 : Math.min(0.8, 0.2 + share));
  }

  setSettings(settings: Partial<ForceSettings>) {
    this.settings = { ...this.settings, ...settings };
    for (const edge of this.edges) edge.distance = this.settings.linkDistance;
  }

  reheat(alpha = 0.5) {
    this.alpha = Math.max(this.alpha, alpha);
  }

  /** Porta il layout a convergenza senza animare (reduced motion, export). */
  settle(maxTicks = 400) {
    for (let i = 0; i < maxTicks && this.running; i++) this.tick();
  }

  tick() {
    const nodes = this.nodes;
    const n = nodes.length;
    if (n === 0) {
      this.alpha = 0;
      return;
    }
    const alpha = this.alpha;
    const { charge, gravity, clusterStrength, targetStrength } = this.settings;
    const scaledCharge = charge * Math.min(1, Math.sqrt(400 / n) + 0.25);

    // 1. Repulsione (Barnes–Hut).
    const tree = this.buildTree();
    if (tree) for (let i = 0; i < n; i++) this.repel(tree, i, scaledCharge * alpha);

    // 2. Molle sugli archi.
    for (const edge of this.edges) {
      const a = nodes[edge.a];
      const b = nodes[edge.b];
      let dx = b.x + b.vx - a.x - a.vx;
      let dy = b.y + b.vy - a.y - a.vy;
      const distance = Math.sqrt(dx * dx + dy * dy) || 1e-3;
      const target = edge.distance + a.radius + b.radius;
      const strength = (edge.weight / Math.min(this.degree[edge.a], this.degree[edge.b])) * 0.7;
      const displacement = ((distance - target) / distance) * alpha * strength;
      dx *= displacement;
      dy *= displacement;
      const bias = this.degree[edge.a] / (this.degree[edge.a] + this.degree[edge.b]);
      b.vx -= dx * bias;
      b.vy -= dy * bias;
      a.vx += dx * (1 - bias);
      a.vy += dy * (1 - bias);
    }

    // 3. Gravità di gruppo (comunità).
    if (clusterStrength > 0) {
      const centers = new Map<number, { x: number; y: number; count: number }>();
      for (const node of nodes) {
        if (node.group < 0) continue;
        const center = centers.get(node.group) ?? { x: 0, y: 0, count: 0 };
        center.x += node.x;
        center.y += node.y;
        center.count++;
        centers.set(node.group, center);
      }
      for (const node of nodes) {
        const center = centers.get(node.group);
        if (!center || center.count < 2) continue;
        node.vx += (center.x / center.count - node.x) * clusterStrength * alpha;
        node.vy += (center.y / center.count - node.y) * clusterStrength * alpha;
      }
    }

    // 4. Bersagli, gravità centrale, integrazione.
    for (const node of nodes) {
      if (node.tx !== null && node.ty !== null && targetStrength > 0) {
        node.vx += (node.tx - node.x) * targetStrength * alpha;
        node.vy += (node.ty - node.y) * targetStrength * alpha;
      } else {
        node.vx -= node.x * gravity * alpha;
        node.vy -= node.y * gravity * alpha;
      }
      if (node.pinned) {
        node.vx = 0;
        node.vy = 0;
        continue;
      }
      node.vx *= 1 - this.velocityDecay;
      node.vy *= 1 - this.velocityDecay;
      node.x += node.vx;
      node.y += node.vy;
    }

    this.alpha += (0 - this.alpha) * this.alphaDecay;
  }

  private buildTree(): Quad | null {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of this.nodes) {
      if (node.x < minX) minX = node.x;
      if (node.y < minY) minY = node.y;
      if (node.x > maxX) maxX = node.x;
      if (node.y > maxY) maxY = node.y;
    }
    if (!Number.isFinite(minX)) return null;
    const size = Math.max(maxX - minX, maxY - minY, 1) + 2;
    const root = this.quad(minX - 1, minY - 1, size);
    for (let i = 0; i < this.nodes.length; i++) this.insert(root, i, 0);
    this.accumulate(root);
    return root;
  }

  private quad(x0: number, y0: number, size: number): Quad {
    return { x0, y0, size, mass: 0, cx: 0, cy: 0, body: -1, children: null };
  }

  private insert(quad: Quad, i: number, depth: number) {
    if (quad.children === null && quad.body < 0) {
      quad.body = i;
      return;
    }
    // Nodi sovrapposti oltre questa profondità: li separa la repulsione minima.
    if (depth > 40) return;
    if (quad.children === null) {
      quad.children = [null, null, null, null];
      const existing = quad.body;
      quad.body = -1;
      this.insertChild(quad, existing, depth);
    }
    this.insertChild(quad, i, depth);
  }

  private insertChild(quad: Quad, i: number, depth: number) {
    const node = this.nodes[i];
    const half = quad.size / 2;
    const right = node.x >= quad.x0 + half ? 1 : 0;
    const bottom = node.y >= quad.y0 + half ? 1 : 0;
    const slot = bottom * 2 + right;
    let child = quad.children![slot];
    if (!child) {
      child = this.quad(quad.x0 + right * half, quad.y0 + bottom * half, half);
      quad.children![slot] = child;
    }
    this.insert(child, i, depth + 1);
  }

  private accumulate(quad: Quad) {
    if (quad.children === null) {
      if (quad.body >= 0) {
        const node = this.nodes[quad.body];
        quad.mass = 1;
        quad.cx = node.x;
        quad.cy = node.y;
      }
      return;
    }
    let mass = 0;
    let cx = 0;
    let cy = 0;
    for (const child of quad.children) {
      if (!child) continue;
      this.accumulate(child);
      mass += child.mass;
      cx += child.cx * child.mass;
      cy += child.cy * child.mass;
    }
    quad.mass = mass;
    quad.cx = mass > 0 ? cx / mass : 0;
    quad.cy = mass > 0 ? cy / mass : 0;
  }

  private repel(quad: Quad, i: number, strength: number) {
    if (quad.mass === 0) return;
    const node = this.nodes[i];
    let dx = quad.cx - node.x;
    let dy = quad.cy - node.y;
    let distanceSq = dx * dx + dy * dy;
    if (quad.children === null || (quad.size * quad.size) / distanceSq < 0.81) {
      if (quad.children === null && quad.body === i) return;
      if (distanceSq < 1) {
        dx = Math.random() - 0.5 || 0.5;
        dy = Math.random() - 0.5 || 0.5;
        distanceSq = dx * dx + dy * dy;
      }
      // Distanza minima: niente forze esplosive fra nodi sovrapposti.
      const minimum = (node.radius + 6) ** 2;
      if (distanceSq < minimum) distanceSq = Math.sqrt(distanceSq * minimum);
      const force = (strength * quad.mass) / distanceSq;
      node.vx += dx * force;
      node.vy += dy * force;
      return;
    }
    for (const child of quad.children) if (child) this.repel(child, i, strength);
  }
}

/* ------------------------------------------------------------------ */
/* Layout radiale dell'atlante (modalità gerarchica)                   */
/* ------------------------------------------------------------------ */

export interface TreeInput {
  id: string;
  parentId: string | null;
  /** 0 = mondo, 1 = regione, 2 = città, 3 = luogo. */
  level: number;
}

/**
 * Posizioni radiali: il Mondo al centro, un anello per livello; l'angolo
 * di ogni ramo è proporzionale alle sue foglie. Più mondi = più soli
 * affiancati; le voci senza genitore stanno su un anello esterno.
 */
export function radialTree(items: TreeInput[], ring = 200): Map<string, { x: number; y: number }> {
  const ids = new Set(items.map((item) => item.id));
  const children = new Map<string, TreeInput[]>();
  const roots: TreeInput[] = [];
  for (const item of items) {
    if (item.parentId && ids.has(item.parentId)) {
      const list = children.get(item.parentId) ?? [];
      list.push(item);
      children.set(item.parentId, list);
    } else {
      roots.push(item);
    }
  }
  const leaves = new Map<string, number>();
  const countLeaves = (item: TreeInput): number => {
    const list = children.get(item.id) ?? [];
    const total = list.length === 0 ? 1 : list.reduce((sum, child) => sum + countLeaves(child), 0);
    leaves.set(item.id, total);
    return total;
  };
  roots.forEach(countLeaves);

  const positions = new Map<string, { x: number; y: number }>();
  const place = (
    item: TreeInput,
    start: number,
    end: number,
    depth: number,
    cx: number,
    cy: number
  ) => {
    const middle = (start + end) / 2;
    const radius = depth * ring;
    positions.set(item.id, { x: cx + Math.cos(middle) * radius, y: cy + Math.sin(middle) * radius });
    let cursor = start;
    const total = leaves.get(item.id) ?? 1;
    const list = [...(children.get(item.id) ?? [])].sort((a, b) => a.id.localeCompare(b.id));
    for (const child of list) {
      const share = ((leaves.get(child.id) ?? 1) / total) * (end - start);
      place(child, cursor, cursor + share, depth + 1, cx, cy);
      cursor += share;
    }
  };

  const worlds = roots.filter((root) => root.level === 0);
  const orphans = roots.filter((root) => root.level !== 0);
  const gap = ring * 7.6;
  worlds.forEach((world, i) => {
    place(world, 0, Math.PI * 2, 0, (i - (worlds.length - 1) / 2) * gap, 0);
  });
  const orphanLeaves = orphans.reduce((sum, item) => sum + (leaves.get(item.id) ?? 1), 0);
  let cursor = 0;
  for (const orphan of orphans) {
    const share = ((leaves.get(orphan.id) ?? 1) / Math.max(orphanLeaves, 1)) * Math.PI * 2;
    place(orphan, cursor, cursor + share, 4 + orphan.level - 1, 0, 0);
    cursor += share;
  }
  return positions;
}
