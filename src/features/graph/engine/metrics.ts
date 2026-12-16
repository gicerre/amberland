import type { GraphModel } from "../model/types";

/* ============================================================
 * Metriche di rete — funzioni pure su indici compatti.
 * Tutte trattano il grafo come NON orientato: un legame vale nei due
 * sensi per misurare quanto una voce è centrale nel mondo.
 * ============================================================ */

/** Numero di vicini distinti. */
export function degrees(model: GraphModel): number[] {
  return model.neighbors.map((list) => list.length);
}

/**
 * PageRank (damping 0.85) — premia chi è collegato a voci a loro volta
 * importanti. Normalizzato a somma 1.
 */
export function pageRank(model: GraphModel, iterations = 60, damping = 0.85): number[] {
  const n = model.nodes.length;
  if (n === 0) return [];
  let rank = new Array<number>(n).fill(1 / n);
  for (let iteration = 0; iteration < iterations; iteration++) {
    const next = new Array<number>(n).fill((1 - damping) / n);
    let dangling = 0;
    for (let i = 0; i < n; i++) {
      const out = model.neighbors[i];
      if (out.length === 0) {
        dangling += rank[i];
        continue;
      }
      const share = (damping * rank[i]) / out.length;
      for (const j of out) next[j] += share;
    }
    const spread = (damping * dangling) / n;
    let delta = 0;
    for (let i = 0; i < n; i++) {
      next[i] += spread;
      delta += Math.abs(next[i] - rank[i]);
    }
    rank = next;
    if (delta < 1e-9) break;
  }
  return rank;
}

/**
 * Betweenness di Brandes (non pesata), normalizzata in [0,1]: quanto una
 * voce sta sui percorsi più brevi fra le altre — gli snodi del mondo.
 * Oltre `exactLimit` nodi usa un campione di sorgenti (stima).
 */
export function betweenness(
  model: GraphModel,
  exactLimit = 1500,
  samples = 400
): { values: number[]; approximate: boolean } {
  const n = model.nodes.length;
  const values = new Array<number>(n).fill(0);
  if (n < 3) return { values, approximate: false };

  const approximate = n > exactLimit;
  const sources: number[] = [];
  if (approximate) {
    // Campione deterministico, uniforme sugli indici.
    const step = n / samples;
    for (let k = 0; k < samples; k++) sources.push(Math.floor(k * step));
  } else {
    for (let i = 0; i < n; i++) sources.push(i);
  }

  const sigma = new Float64Array(n);
  const distance = new Int32Array(n);
  const delta = new Float64Array(n);
  const predecessors: number[][] = Array.from({ length: n }, () => []);
  const stack: number[] = [];
  const queue = new Int32Array(n);

  for (const s of sources) {
    stack.length = 0;
    for (let i = 0; i < n; i++) {
      predecessors[i].length = 0;
      sigma[i] = 0;
      distance[i] = -1;
      delta[i] = 0;
    }
    sigma[s] = 1;
    distance[s] = 0;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    while (head < tail) {
      const v = queue[head++];
      stack.push(v);
      for (const w of model.neighbors[v]) {
        if (distance[w] < 0) {
          distance[w] = distance[v] + 1;
          queue[tail++] = w;
        }
        if (distance[w] === distance[v] + 1) {
          sigma[w] += sigma[v];
          predecessors[w].push(v);
        }
      }
    }
    while (stack.length > 0) {
      const w = stack.pop()!;
      for (const v of predecessors[w]) {
        delta[v] += (sigma[v] / sigma[w]) * (1 + delta[w]);
      }
      if (w !== s) values[w] += delta[w];
    }
  }

  // Non orientato: ogni coppia contata due volte; poi normalizza.
  const scale = approximate ? n / sources.length : 1;
  const norm = ((n - 1) * (n - 2)) / 2;
  for (let i = 0; i < n; i++) values[i] = ((values[i] / 2) * scale) / norm;
  return { values, approximate };
}

/** Componenti connesse: id di componente per nodo, la 0 è la più grande. */
export function components(model: GraphModel): { of: number[]; sizes: number[] } {
  const n = model.nodes.length;
  const raw = new Array<number>(n).fill(-1);
  const rawSizes: number[] = [];
  for (let start = 0; start < n; start++) {
    if (raw[start] >= 0) continue;
    const id = rawSizes.length;
    let size = 0;
    const queue = [start];
    raw[start] = id;
    while (queue.length > 0) {
      const v = queue.pop()!;
      size++;
      for (const w of model.neighbors[v]) {
        if (raw[w] < 0) {
          raw[w] = id;
          queue.push(w);
        }
      }
    }
    rawSizes.push(size);
  }
  const order = rawSizes
    .map((size, id) => ({ size, id }))
    .sort((a, b) => b.size - a.size || a.id - b.id);
  const remap = new Array<number>(order.length);
  order.forEach((entry, position) => (remap[entry.id] = position));
  return { of: raw.map((id) => remap[id]), sizes: order.map((entry) => entry.size) };
}

/**
 * Punti di articolazione (Tarjan, iterativo): voci la cui rimozione
 * spezza il mondo in parti separate — i veri «ponti» narrativi.
 */
export function articulationPoints(model: GraphModel): Set<number> {
  const n = model.nodes.length;
  const discovery = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const parent = new Int32Array(n).fill(-1);
  const childCount = new Int32Array(n);
  const cursor = new Int32Array(n);
  const result = new Set<number>();
  let time = 0;

  for (let root = 0; root < n; root++) {
    if (discovery[root] >= 0) continue;
    const stack = [root];
    discovery[root] = low[root] = time++;
    while (stack.length > 0) {
      const v = stack[stack.length - 1];
      const list = model.neighbors[v];
      if (cursor[v] < list.length) {
        const w = list[cursor[v]++];
        if (discovery[w] < 0) {
          parent[w] = v;
          childCount[v]++;
          discovery[w] = low[w] = time++;
          stack.push(w);
        } else if (w !== parent[v]) {
          low[v] = Math.min(low[v], discovery[w]);
        }
      } else {
        stack.pop();
        const p = parent[v];
        if (p >= 0) {
          low[p] = Math.min(low[p], low[v]);
          if (parent[p] >= 0 && low[v] >= discovery[p]) result.add(p);
        }
      }
    }
    if (childCount[root] > 1) result.add(root);
  }
  return result;
}

/** Posizione in classifica (1 = primo) per ogni nodo. */
export function ranks(values: number[]): number[] {
  const order = values
    .map((value, index) => ({ value, index }))
    .sort((a, b) => b.value - a.value || a.index - b.index);
  const result = new Array<number>(values.length);
  order.forEach((entry, position) => (result[entry.index] = position + 1));
  return result;
}
