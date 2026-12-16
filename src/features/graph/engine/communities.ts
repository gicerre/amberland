import type { EdgeFamily, GraphModel } from "../model/types";

/* ============================================================
 * Rilevamento delle comunità — Louvain (modularità), deterministico.
 *
 * I legami geografici pesano meno: altrimenti ogni comunità sarebbe
 * solo «una città e i suoi luoghi». Le citazioni pesano poco meno di una
 * relazione dichiarata. Le comunità di un solo membro non si contano.
 * ============================================================ */

const FAMILY_WEIGHT: Partial<Record<EdgeFamily, number>> = {
  hierarchy: 0.4,
  mention: 0.7,
  unlock: 0.3,
};

type Adjacency = Map<number, number>[];

function weightedAdjacency(model: GraphModel): Adjacency {
  const adjacency: Adjacency = model.nodes.map(() => new Map());
  for (const edge of model.edges) {
    const a = model.index.get(edge.from);
    const b = model.index.get(edge.to);
    if (a === undefined || b === undefined || a === b) continue;
    const weight = FAMILY_WEIGHT[edge.family] ?? 1;
    adjacency[a].set(b, (adjacency[a].get(b) ?? 0) + weight);
    adjacency[b].set(a, (adjacency[b].get(a) ?? 0) + weight);
  }
  return adjacency;
}

/** Spostamenti locali fino a stabilità; ritorna la partizione. */
function localMoving(adjacency: Adjacency, selfLoops: number[]) {
  const n = adjacency.length;
  const community = Array.from({ length: n }, (_, i) => i);
  const degree = new Float64Array(n);
  let twoM = 0;
  for (let i = 0; i < n; i++) {
    let sum = 2 * selfLoops[i];
    for (const weight of adjacency[i].values()) sum += weight;
    degree[i] = sum;
    twoM += sum;
  }
  if (twoM === 0) return { community, moved: false };
  const total = Float64Array.from(degree);

  let moved = false;
  for (let pass = 0; pass < 30; pass++) {
    let changes = 0;
    for (let i = 0; i < n; i++) {
      const own = community[i];
      const links = new Map<number, number>();
      for (const [j, weight] of adjacency[i]) {
        const c = community[j];
        links.set(c, (links.get(c) ?? 0) + weight);
      }
      total[own] -= degree[i];
      let best = own;
      let bestGain = (links.get(own) ?? 0) - (total[own] * degree[i]) / twoM;
      for (const [c, weight] of links) {
        const gain = weight - (total[c] * degree[i]) / twoM;
        if (gain > bestGain + 1e-12) {
          bestGain = gain;
          best = c;
        }
      }
      total[best] += degree[i];
      if (best !== own) {
        community[i] = best;
        changes++;
        moved = true;
      }
    }
    if (changes === 0) break;
  }
  return { community, moved };
}

export interface CommunityResult {
  /** Comunità per nodo (-1 = nessuna: isolato o da solo). */
  of: number[];
  /** Membri (indici) per comunità, la 0 è la più numerosa. */
  members: number[][];
  modularity: number;
}

export function detectCommunities(model: GraphModel): CommunityResult {
  const n = model.nodes.length;
  let adjacency = weightedAdjacency(model);
  let selfLoops = new Array<number>(n).fill(0);
  // membership[v] = super-nodo corrente del nodo originale v
  let membership = Array.from({ length: n }, (_, i) => i);

  for (let level = 0; level < 10; level++) {
    const { community, moved } = localMoving(adjacency, selfLoops);
    if (!moved) break;
    const renumber = new Map<number, number>();
    for (const c of community) if (!renumber.has(c)) renumber.set(c, renumber.size);
    const size = renumber.size;
    membership = membership.map((superNode) => renumber.get(community[superNode])!);
    // Aggrega: un super-nodo per comunità.
    const nextAdjacency: Adjacency = Array.from({ length: size }, () => new Map());
    const nextSelf = new Array<number>(size).fill(0);
    adjacency.forEach((links, i) => {
      const ci = renumber.get(community[i])!;
      nextSelf[ci] += selfLoops[i];
      for (const [j, weight] of links) {
        const cj = renumber.get(community[j])!;
        if (ci === cj) {
          if (i < j) nextSelf[ci] += weight;
        } else {
          nextAdjacency[ci].set(cj, (nextAdjacency[ci].get(cj) ?? 0) + weight);
        }
      }
    });
    adjacency = nextAdjacency;
    selfLoops = nextSelf;
    if (size === 1) break;
  }

  const groups = new Map<number, number[]>();
  membership.forEach((c, v) => {
    const list = groups.get(c) ?? [];
    list.push(v);
    groups.set(c, list);
  });
  const members = [...groups.values()]
    .filter((list) => list.length > 1)
    .sort((a, b) => b.length - a.length || a[0] - b[0]);
  const of = new Array<number>(n).fill(-1);
  members.forEach((list, c) => list.forEach((v) => (of[v] = c)));

  return { of, members, modularity: modularity(model, of) };
}

/** Modularità di una partizione (archi pesati come sopra). */
export function modularity(model: GraphModel, of: number[]): number {
  const adjacency = weightedAdjacency(model);
  let twoM = 0;
  const total = new Map<number, number>();
  let inside = 0;
  adjacency.forEach((links, i) => {
    let degree = 0;
    for (const [j, weight] of links) {
      twoM += weight;
      degree += weight;
      if (of[i] >= 0 && of[i] === of[j]) inside += weight;
    }
    if (of[i] >= 0) total.set(of[i], (total.get(of[i]) ?? 0) + degree);
  });
  if (twoM === 0) return 0;
  let expected = 0;
  for (const value of total.values()) expected += (value / twoM) ** 2;
  return inside / twoM - expected;
}
