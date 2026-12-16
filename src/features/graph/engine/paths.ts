import type { GraphEdge, GraphModel } from "../model/types";

/* ============================================================
 * Percorsi e vicinati — BFS su grafo non orientato.
 * ============================================================ */

/** Percorso (id dei nodi, estremi inclusi) o null se non collegati. */
export function shortestPath(
  model: GraphModel,
  fromId: string,
  toId: string,
  avoid: Set<number> = new Set()
): string[] | null {
  const start = model.index.get(fromId);
  const goal = model.index.get(toId);
  if (start === undefined || goal === undefined) return null;
  if (start === goal) return [fromId];
  const previous = new Int32Array(model.nodes.length).fill(-1);
  const seen = new Uint8Array(model.nodes.length);
  seen[start] = 1;
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    const v = queue[head];
    for (const w of model.neighbors[v]) {
      if (seen[w] || (avoid.has(w) && w !== goal)) continue;
      seen[w] = 1;
      previous[w] = v;
      if (w === goal) {
        const path: string[] = [];
        for (let at = goal; at !== -1; at = previous[at]) path.push(model.nodes[at].id);
        return path.reverse();
      }
      queue.push(w);
    }
  }
  return null;
}

/**
 * Fino a `k` percorsi DIVERSI fra due voci: il più breve, poi quelli che
 * evitano, uno alla volta, gli intermediari già trovati.
 */
export function alternativePaths(
  model: GraphModel,
  fromId: string,
  toId: string,
  k = 3,
  maxLength = 7
): string[][] {
  const first = shortestPath(model, fromId, toId);
  if (!first) return [];
  const found: string[][] = [first];
  const keys = new Set([first.join(">")]);
  const frontier = [first];
  while (found.length < k && frontier.length > 0) {
    const path = frontier.shift()!;
    for (const middle of path.slice(1, -1)) {
      const avoid = new Set<number>([model.index.get(middle)!]);
      const alternative = shortestPath(model, fromId, toId, avoid);
      if (!alternative || alternative.length - 1 > maxLength) continue;
      const key = alternative.join(">");
      if (keys.has(key)) continue;
      keys.add(key);
      found.push(alternative);
      frontier.push(alternative);
      if (found.length >= k) break;
    }
  }
  return found.sort((a, b) => a.length - b.length);
}

/** Distanza (in passi) dai nodi di partenza, entro `depth`. */
export function neighborhood(
  model: GraphModel,
  startIds: Iterable<string>,
  depth: number
): Map<string, number> {
  const distance = new Map<string, number>();
  let layer: number[] = [];
  for (const id of startIds) {
    const index = model.index.get(id);
    if (index === undefined || distance.has(id)) continue;
    distance.set(id, 0);
    layer.push(index);
  }
  for (let step = 1; step <= depth && layer.length > 0; step++) {
    const next: number[] = [];
    for (const v of layer) {
      for (const w of model.neighbors[v]) {
        const id = model.nodes[w].id;
        if (distance.has(id)) continue;
        distance.set(id, step);
        next.push(w);
      }
    }
    layer = next;
  }
  return distance;
}

/** Archi fra due voci (in qualunque verso). */
export function edgesBetween(model: GraphModel, a: string, b: string): GraphEdge[] {
  const index = model.index.get(a);
  if (index === undefined) return [];
  return model.incident[index]
    .map((position) => model.edges[position])
    .filter(
      (edge) => (edge.from === a && edge.to === b) || (edge.from === b && edge.to === a)
    );
}

/** Id degli archi lungo un percorso. */
export function pathEdgeIds(model: GraphModel, path: string[]): string[] {
  const ids: string[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    for (const edge of edgesBetween(model, path[i], path[i + 1])) ids.push(edge.id);
  }
  return ids;
}
