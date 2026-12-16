import type { EntityType } from "@/types/entities";

import { normalizeLabel } from "../model/families";
import type { EdgeFamily, GraphEdge, GraphModel, GraphNode } from "../model/types";
import type { CommunityResult } from "./communities";
import { edgesBetween, pathEdgeIds, shortestPath } from "./paths";

/* ============================================================
 * Motore degli insight — scopre ciò che i dati già contengono.
 *
 * Regola d'oro: ogni insight cita le prove (voci e legami registrati)
 * e dichiara il proprio grado di certezza. Un'anomalia non è un errore
 * finché non lo dicono i dati: si distingue fra problema CERTO,
 * POSSIBILE incongruenza e semplice PARTICOLARITÀ narrativa.
 * ============================================================ */

export type InsightCategory =
  | "connections"
  | "patterns"
  | "central"
  | "communities"
  | "anomalies"
  | "paths"
  | "isolated";

/**
 *  - certain:   fatto strutturale verificabile (duplicato identico, riferimento rotto)
 *  - possible:  possibile incongruenza da verificare
 *  - narrative: particolarità, forse voluta
 *  - metric:    misura di rete (centralità, gruppi), non un giudizio
 */
export type Certainty = "certain" | "possible" | "narrative" | "metric";

export interface Insight {
  id: string;
  category: InsightCategory;
  certainty: Certainty;
  /** 0–100: ordina il pannello, i più rilevanti in alto. */
  priority: number;
  title: string;
  detail: string;
  /** Prove: frasi brevi che citano dati registrati. */
  evidence: string[];
  /** Voci coinvolte (la prima è la protagonista, se c'è). */
  nodeIds: string[];
  edgeIds: string[];
  /** Percorso ordinato da evidenziare, se l'insight è un cammino. */
  path?: string[];
}

export interface NodeMetrics {
  degree: number;
  pagerank: number;
  betweenness: number;
  rankPageRank: number;
  rankBetweenness: number;
  community: number;
  component: number;
  /** Punto di articolazione: toglierlo spezza il grafo. */
  bridge: boolean;
  /** Rilevanza 0–1 (mix di PageRank e betweenness: dimensioni ed etichette). */
  relevance: number;
}

export interface CommunitySummary {
  id: number;
  label: string;
  hubId: string;
  memberIds: string[];
  density: number;
  composition: Partial<Record<EntityType, number>>;
}

export interface InsightContext {
  model: GraphModel;
  metrics: NodeMetrics[];
  communities: CommunityResult;
  summaries: CommunitySummary[];
  componentSizes: number[];
  /** Vista completa (Master): solo così un riferimento mancante è un errore certo. */
  complete: boolean;
}

export const TYPE_NAME: Record<EntityType, { one: string; many: string }> = {
  world: { one: "Mondo", many: "Mondi" },
  region: { one: "Regione", many: "Regioni" },
  city: { one: "Città", many: "Città" },
  location: { one: "Luogo", many: "Luoghi" },
  character: { one: "Personaggio", many: "Personaggi" },
  faction: { one: "Fazione", many: "Fazioni" },
  quest: { one: "Quest", many: "Quest" },
  item: { one: "Oggetto", many: "Oggetti" },
  creature: { one: "Creatura", many: "Creature" },
  event: { one: "Evento", many: "Eventi" },
  chronicle: { one: "Cronaca", many: "Cronache" },
  session: { one: "Sessione", many: "Sessioni" },
};

const GEO: EntityType[] = ["world", "region", "city", "location"];
const CONTEXT: EntityType[] = ["quest", "chronicle", "event", "session"];
const NARRATIVE: EntityType[] = [
  "character", "faction", "quest", "item", "creature", "event", "chronicle", "session",
];

const named = (node: GraphNode) => `${node.name} (${TYPE_NAME[node.type].one})`;

function joinAnd(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}`;
}

function listNames(nodes: GraphNode[], max = 4): string {
  const shown = nodes.slice(0, max).map((node) => node.name);
  const rest = nodes.length - shown.length;
  return rest > 0 ? `${shown.join(", ")} e altri ${rest}` : joinAnd(shown);
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

/** Vicini di un indice, con l'arco che li unisce. */
function linksOf(model: GraphModel, v: number): { node: GraphNode; edge: GraphEdge }[] {
  const id = model.nodes[v].id;
  return model.incident[v].map((position) => {
    const edge = model.edges[position];
    const other = edge.from === id ? edge.to : edge.from;
    return { node: model.nodeById.get(other)!, edge };
  });
}

function describeEdge(edge: GraphEdge, model: GraphModel): string {
  const from = model.nodeById.get(edge.from)!;
  const to = model.nodeById.get(edge.to)!;
  return edge.label
    ? `${from.name} → «${edge.label}» → ${to.name}`
    : `${from.name} — ${to.name}`;
}

function edgesAmong(model: GraphModel, indices: number[]): string[] {
  const ids = new Set(indices.map((v) => model.nodes[v].id));
  const result = new Set<string>();
  for (const v of indices) {
    for (const position of model.incident[v]) {
      const edge = model.edges[position];
      if (ids.has(edge.from) && ids.has(edge.to)) result.add(edge.id);
    }
  }
  return [...result];
}

function countNeighborTypes(model: GraphModel, v: number, types: EntityType[]): number {
  return model.neighbors[v].filter((w) => types.includes(model.nodes[w].type)).length;
}

/* ------------------------------------------------------------------ */
/* A. Entità centrali                                                  */
/* ------------------------------------------------------------------ */

function centralInsights(context: InsightContext): Insight[] {
  const { model, metrics } = context;
  const n = model.nodes.length;
  if (n < 5) return [];
  const result: Insight[] = [];
  const byPageRank = [...model.nodes.keys()].sort(
    (a, b) => metrics[b].pagerank - metrics[a].pagerank
  );

  byPageRank.slice(0, 3).forEach((v, position) => {
    const node = model.nodes[v];
    const m = metrics[v];
    if (m.degree < 3) return;
    const links = linksOf(model, v);
    const types = new Set(links.map((link) => link.node.type));
    result.push({
      id: `central:hub:${node.id}`,
      category: "central",
      certainty: "metric",
      priority: 78 - position * 4,
      title:
        position === 0
          ? `${node.name} è il fulcro del mondo`
          : `${node.name} è uno snodo principale`,
      detail: `${position + 1}ª per PageRank: collegata a ${plural(m.degree, "voce", "voci")} di ${plural(types.size, "categoria", "categorie")}, molte delle quali a loro volta centrali.`,
      evidence: [
        `${m.degree} legami diretti`,
        `${m.rankBetweenness}ª per intermediazione (betweenness)`,
        `Collegata a: ${listNames(links.map((link) => link.node), 5)}`,
      ],
      nodeIds: [node.id, ...links.map((link) => link.node.id)],
      edgeIds: links.map((link) => link.edge.id),
    });
  });

  const leaders: {
    type: EntityType;
    title: (name: string) => string;
    score: (v: number) => number;
    explain: (v: number, score: number) => string;
    min: number;
  }[] = [
    {
      type: "character",
      title: (name) => `${name} è il personaggio con più legami`,
      score: (v) => metrics[v].degree,
      explain: (_v, score) => `${score} legami diretti, più di ogni altro personaggio.`,
      min: 3,
    },
    {
      type: "faction",
      title: (name) => `${name} è la fazione più influente`,
      score: (v) => metrics[v].pagerank * n,
      explain: (v) =>
        `Prima fra le fazioni per PageRank: ${metrics[v].degree} legami, verso voci a loro volta centrali.`,
      min: 1.2,
    },
    {
      type: "city",
      title: (name) => `${name} è al centro delle vicende`,
      score: (v) => countNeighborTypes(model, v, ["quest", "event", "chronicle", "character", "faction"]),
      explain: (_v, score) => `${score} fra personaggi, fazioni, quest e cronache vi sono collegati.`,
      min: 3,
    },
    {
      type: "location",
      title: (name) => `${name} ricorre nelle storie`,
      score: (v) => countNeighborTypes(model, v, ["quest", "event", "chronicle", "character"]),
      explain: (_v, score) => `Collegato a ${score} fra personaggi, quest e cronache.`,
      min: 3,
    },
    {
      type: "item",
      title: (name) => `${name} passa per molte mani`,
      score: (v) => countNeighborTypes(model, v, ["character", "quest", "chronicle", "event"]),
      explain: (_v, score) => `Legato a ${score} fra personaggi, quest e cronache.`,
      min: 2,
    },
    {
      type: "chronicle",
      title: (name) => `«${name}» è la pagina più intrecciata`,
      score: (v) => metrics[v].degree,
      explain: (_v, score) => `È legata a ${score} voci del mondo.`,
      min: 4,
    },
  ];
  for (const leader of leaders) {
    let best = -1;
    let bestScore = -Infinity;
    model.nodes.forEach((node, v) => {
      if (node.type !== leader.type) return;
      const score = leader.score(v);
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    });
    if (best < 0 || bestScore < leader.min) continue;
    const node = model.nodes[best];
    if (result.some((insight) => insight.nodeIds[0] === node.id)) continue;
    const links = linksOf(model, best);
    result.push({
      id: `central:${leader.type}:${node.id}`,
      category: "central",
      certainty: "metric",
      priority: 64,
      title: leader.title(node.name),
      detail: leader.explain(best, Math.round(bestScore * 10) / 10),
      evidence: [`Collegata a: ${listNames(links.map((link) => link.node), 6)}`],
      nodeIds: [node.id, ...links.map((link) => link.node.id)],
      edgeIds: links.map((link) => link.edge.id),
    });
  }

  // Intermediari nascosti: tanta intermediazione con pochi legami.
  const brokers = [...model.nodes.keys()]
    .filter((v) => metrics[v].degree >= 2 && metrics[v].degree <= 6)
    .sort((a, b) => metrics[b].betweenness - metrics[a].betweenness)
    .slice(0, 2);
  for (const v of brokers) {
    const m = metrics[v];
    if (m.rankBetweenness > Math.max(8, n * 0.05)) continue;
    const node = model.nodes[v];
    const links = linksOf(model, v);
    result.push({
      id: `central:broker:${node.id}`,
      category: "central",
      certainty: "metric",
      priority: 66,
      title: `${node.name}: pochi legami, ma decisivi`,
      detail: `Ha solo ${plural(m.degree, "legame", "legami")}, eppure è ${m.rankBetweenness}ª per intermediazione: molti percorsi fra voci lontane passano da qui.`,
      evidence: [`Collega: ${listNames(links.map((link) => link.node), 6)}`],
      nodeIds: [node.id, ...links.map((link) => link.node.id)],
      edgeIds: links.map((link) => link.edge.id),
    });
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* B. Connessioni nascoste                                             */
/* ------------------------------------------------------------------ */

export interface SharedPair {
  a: number;
  b: number;
  score: number;
  shared: number[];
}

/**
 * Coppie NON collegate direttamente che condividono vicini (Adamic–Adar:
 * un vicino in comune poco connesso pesa più di un grande hub).
 */
export function sharedNeighborPairs(
  model: GraphModel,
  eligible: (node: GraphNode) => boolean,
  hubLimit = 80
): SharedPair[] {
  const n = model.nodes.length;
  const adjacent = model.neighbors.map((list) => new Set(list));
  const pairs = new Map<number, SharedPair>();
  for (let x = 0; x < n; x++) {
    const around = model.neighbors[x];
    if (around.length < 2 || around.length > hubLimit) continue;
    const weight = 1 / Math.log(around.length + 1);
    for (let i = 0; i < around.length; i++) {
      const a = around[i];
      if (!eligible(model.nodes[a])) continue;
      for (let j = 0; j < around.length; j++) {
        const b = around[j];
        if (b <= a || !eligible(model.nodes[b]) || adjacent[a].has(b)) continue;
        const key = a * n + b;
        const pair = pairs.get(key) ?? { a, b, score: 0, shared: [] };
        pair.score += weight;
        pair.shared.push(x);
        pairs.set(key, pair);
      }
    }
  }
  return [...pairs.values()].sort((p, q) => q.score - p.score);
}

function connectionInsights(context: InsightContext): Insight[] {
  const { model } = context;
  const eligible = (node: GraphNode) => NARRATIVE.includes(node.type);
  // Varietà: ogni voce compare al massimo in tre connessioni.
  const uses = new Map<number, number>();
  const chosen = sharedNeighborPairs(model, eligible)
    .filter((pair) => pair.shared.length >= 2)
    .filter((pair) => {
      if ((uses.get(pair.a) ?? 0) >= 3 || (uses.get(pair.b) ?? 0) >= 3) return false;
      uses.set(pair.a, (uses.get(pair.a) ?? 0) + 1);
      uses.set(pair.b, (uses.get(pair.b) ?? 0) + 1);
      return true;
    })
    .slice(0, 14);
  return chosen
    .map((pair) => {
      const a = model.nodes[pair.a];
      const b = model.nodes[pair.b];
      const shared = pair.shared.map((x) => model.nodes[x]);
      const kinds = new Set(shared.map((node) => node.type));
      return {
        id: `connections:${a.id}:${b.id}`,
        category: "connections",
        certainty: "metric",
        priority: Math.min(74, 48 + pair.score * 8 + kinds.size * 2),
        title: `${a.name} e ${b.name} hanno ${plural(shared.length, "legame", "legami")} in comune`,
        detail: `Non sono collegati direttamente, ma condividono ${listNames(shared, 5)}.${
          kinds.size > 1 ? " Punti in comune di natura diversa: un intreccio da esplorare." : ""
        }`,
        evidence: shared.map((x) => {
          const viaA = edgesBetween(model, a.id, x.id)[0];
          const viaB = edgesBetween(model, b.id, x.id)[0];
          return `${named(x)}: «${viaA?.label || "legame"}» / «${viaB?.label || "legame"}»`;
        }),
        nodeIds: [a.id, b.id, ...shared.map((node) => node.id)],
        edgeIds: shared.flatMap((x) => [
          ...edgesBetween(model, a.id, x.id).map((edge) => edge.id),
          ...edgesBetween(model, b.id, x.id).map((edge) => edge.id),
        ]),
      } satisfies Insight;
    });
}

/* ------------------------------------------------------------------ */
/* C. Pattern ricorrenti                                               */
/* ------------------------------------------------------------------ */

/** Coppie (anche già collegate) che condividono vicini di un certo tipo. */
function coOccurrences(
  model: GraphModel,
  eligible: (node: GraphNode) => boolean,
  through: (node: GraphNode) => boolean,
  viaEdge: (edge: GraphEdge) => boolean = () => true
): SharedPair[] {
  const n = model.nodes.length;
  const pairs = new Map<number, SharedPair>();
  model.nodes.forEach((middle, x) => {
    if (!through(middle)) return;
    const unique = [
      ...new Set(
        linksOf(model, x)
          .filter((link) => viaEdge(link.edge) && eligible(link.node))
          .map((link) => model.index.get(link.node.id)!)
      ),
    ];
    for (let i = 0; i < unique.length; i++) {
      for (let j = i + 1; j < unique.length; j++) {
        const a = Math.min(unique[i], unique[j]);
        const b = Math.max(unique[i], unique[j]);
        const key = a * n + b;
        const pair = pairs.get(key) ?? { a, b, score: 0, shared: [] };
        pair.score += 1;
        pair.shared.push(x);
        pairs.set(key, pair);
      }
    }
  });
  return [...pairs.values()].sort((p, q) => q.score - p.score);
}

/** Unisce coppie in gruppi (union–find), raccogliendo i contesti. */
function mergePairs(pairs: SharedPair[], n: number) {
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (const pair of pairs) parent[find(pair.a)] = find(pair.b);
  const groups = new Map<number, { members: Set<number>; contexts: Set<number> }>();
  for (const pair of pairs) {
    const root = find(pair.a);
    const group = groups.get(root) ?? { members: new Set(), contexts: new Set() };
    group.members.add(pair.a);
    group.members.add(pair.b);
    pair.shared.forEach((x) => group.contexts.add(x));
    groups.set(root, group);
  }
  return [...groups.values()]
    .map((group) => ({ members: [...group.members], contexts: [...group.contexts] }))
    .sort((p, q) => q.contexts.length - p.contexts.length);
}

function patternInsights(context: InsightContext): Insight[] {
  const { model, metrics } = context;
  const result: Insight[] = [];
  const n = model.nodes.length;

  // 1. Personaggi che compaiono spesso insieme (≥ 2 contesti comuni).
  const together = coOccurrences(
    model,
    (node) => node.type === "character",
    (node) => CONTEXT.includes(node.type)
  ).filter((pair) => pair.shared.length >= 2);
  mergePairs(together, n)
    .slice(0, 5)
    .forEach((group) => {
      const members = group.members.map((v) => model.nodes[v]);
      const contexts = group.contexts.map((x) => model.nodes[x]);
      result.push({
        id: `patterns:together:${members.map((m) => m.id).sort().join(",")}`,
        category: "patterns",
        certainty: "metric",
        priority: 60 + Math.min(10, contexts.length * 2),
        title: `${listNames(members, 3)} compaiono spesso insieme`,
        detail: `Condividono ${plural(contexts.length, "contesto", "contesti")} fra quest, cronache ed eventi: un gruppo ricorrente della storia.`,
        evidence: contexts.map((x) => named(x)),
        nodeIds: [...members.map((m) => m.id), ...contexts.map((x) => x.id)],
        edgeIds: edgesAmong(model, [...group.members, ...group.contexts]),
      });
    });

  // 2. Fazioni con alleati, nemici o membri comuni.
  coOccurrences(
    model,
    (node) => node.type === "faction",
    () => true,
    (edge) => ["alliance", "conflict", "membership"].includes(edge.family)
  )
    .filter((pair) => pair.shared.length >= 2)
    .slice(0, 4)
    .forEach((pair) => {
      const a = model.nodes[pair.a];
      const b = model.nodes[pair.b];
      const shared = pair.shared.map((x) => model.nodes[x]);
      result.push({
        id: `patterns:factions:${a.id}:${b.id}`,
        category: "patterns",
        certainty: "metric",
        priority: 62,
        title: `${a.name} e ${b.name} condividono alleati o membri`,
        detail: `Legami di appartenenza, alleanza o conflitto verso le stesse voci: ${listNames(shared, 4)}.`,
        evidence: shared.map((x) => named(x)),
        nodeIds: [a.id, b.id, ...shared.map((x) => x.id)],
        edgeIds: edgesAmong(model, [pair.a, pair.b, ...pair.shared]),
      });
    });

  // 3. Luoghi ricorrenti in più quest.
  model.nodes.forEach((node, v) => {
    if (node.type !== "location" && node.type !== "city" && node.type !== "region") return;
    const quests = model.neighbors[v].filter((w) => model.nodes[w].type === "quest");
    if (quests.length < 2) return;
    const questNodes = quests.map((w) => model.nodes[w]);
    result.push({
      id: `patterns:place-quests:${node.id}`,
      category: "patterns",
      certainty: "metric",
      priority: 52 + Math.min(12, quests.length * 3),
      title: `${node.name} ritorna in ${quests.length} quest`,
      detail: `Un palcoscenico ricorrente: ${listNames(questNodes, 4)}.`,
      evidence: questNodes.map((quest) => named(quest)),
      nodeIds: [node.id, ...questNodes.map((quest) => quest.id)],
      edgeIds: edgesAmong(model, [v, ...quests]),
    });
  });

  // 4. Oggetti che attraversano più storie.
  model.nodes.forEach((node, v) => {
    if (node.type !== "item") return;
    const around = model.neighbors[v].filter((w) =>
      ["character", "quest", "chronicle", "event", "faction"].includes(model.nodes[w].type)
    );
    const kinds = new Set(around.map((w) => model.nodes[w].type));
    if (around.length < 3 || kinds.size < 2) return;
    const others = around.map((w) => model.nodes[w]);
    result.push({
      id: `patterns:item:${node.id}`,
      category: "patterns",
      certainty: "metric",
      priority: 56 + Math.min(10, around.length * 2),
      title: `${node.name} attraversa più storie`,
      detail: `Legato a ${plural(around.length, "voce", "voci")} di ${plural(kinds.size, "categoria", "categorie")}: ${listNames(others, 4)}.`,
      evidence: others.map((other) => named(other)),
      nodeIds: [node.id, ...others.map((other) => other.id)],
      edgeIds: edgesAmong(model, [v, ...around]),
    });
  });

  // 5. Personaggi in vicende apparentemente indipendenti (i 4 più marcati).
  const crossings: Insight[] = [];
  model.nodes.forEach((node, v) => {
    if (node.type !== "character") return;
    const stories = model.neighbors[v].filter((w) => CONTEXT.includes(model.nodes[w].type));
    if (stories.length < 2) return;
    const groups = new Set(stories.map((w) => metrics[w].community));
    const linked = stories.some((w, i) =>
      stories.slice(i + 1).some((u) => model.neighbors[w].includes(u))
    );
    if (linked || groups.size < 2) return;
    const storyNodes = stories.map((w) => model.nodes[w]);
    crossings.push({
      id: `patterns:crossing:${node.id}`,
      category: "patterns",
      certainty: "metric",
      priority: 54 + Math.min(8, stories.length * 2),
      title: `${node.name} attraversa vicende separate`,
      detail: `Compare in ${listNames(storyNodes, 4)}, che non sono collegate fra loro e stanno in gruppi diversi.`,
      evidence: storyNodes.map((story) => named(story)),
      nodeIds: [node.id, ...storyNodes.map((story) => story.id)],
      edgeIds: edgesAmong(model, [v, ...stories]),
    });
  });
  crossings.sort((a, b) => b.nodeIds.length - a.nodeIds.length);
  result.push(...crossings.slice(0, 4));

  return result;
}

/* ------------------------------------------------------------------ */
/* Gruppi, comunità e ponti                                            */
/* ------------------------------------------------------------------ */

/**
 * Quante voci resterebbero tagliate fuori togliendo `v`: tutte tranne
 * il pezzo più grande che rimane.
 */
function detachedBy(model: GraphModel, v: number): number {
  const seen = new Uint8Array(model.nodes.length);
  seen[v] = 1;
  const sizes: number[] = [];
  for (const start of model.neighbors[v]) {
    if (seen[start]) continue;
    let size = 0;
    const stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const x = stack.pop()!;
      size++;
      for (const w of model.neighbors[x]) {
        if (!seen[w]) {
          seen[w] = 1;
          stack.push(w);
        }
      }
    }
    sizes.push(size);
  }
  if (sizes.length < 2) return 0;
  return sizes.reduce((sum, size) => sum + size, 0) - Math.max(...sizes);
}

/** Mondo di appartenenza di ogni voce geografica (risalendo i genitori). */
function worldsByGeo(model: GraphModel): Map<string, string> {
  const result = new Map<string, string>();
  for (const node of model.nodes) {
    if (!GEO.includes(node.type)) continue;
    let current: GraphNode | undefined = node;
    for (let depth = 0; depth < 6 && current; depth++) {
      if (current.type === "world") {
        result.set(node.id, current.id);
        break;
      }
      current = current.parentId ? model.nodeById.get(current.parentId) : undefined;
    }
  }
  return result;
}

function communityInsights(context: InsightContext): Insight[] {
  const { model, metrics, summaries, componentSizes } = context;
  const result: Insight[] = [];

  summaries
    .filter((summary) => summary.memberIds.length >= 3)
    .slice(0, 8)
    .forEach((summary, position) => {
      const composition = Object.entries(summary.composition)
        .sort((a, b) => b[1] - a[1])
        .map(([type, count]) =>
          `${count} ${TYPE_NAME[type as EntityType][count === 1 ? "one" : "many"].toLowerCase()}`
        );
      const members = summary.memberIds.map((id) => model.nodeById.get(id)!);
      result.push({
        id: `communities:group:${summary.hubId}`,
        category: "communities",
        certainty: "metric",
        priority: 57 - position * 2 + Math.min(8, summary.density * 10),
        title: `Il gruppo di ${summary.label}`,
        detail: `${plural(summary.memberIds.length, "voce", "voci")} più legate fra loro che al resto del mondo (densità interna ${Math.round(summary.density * 100)}%).`,
        evidence: [`Composizione: ${composition.join(", ")}`, `Membri: ${listNames(members, 8)}`],
        nodeIds: summary.memberIds,
        edgeIds: edgesAmong(model, summary.memberIds.map((id) => model.index.get(id)!)),
      });
    });

  // Ponti fra gruppi: vicini in ≥ 3 comunità diverse, o punti di articolazione.
  model.nodes
    .map((node, v) => ({
      node,
      v,
      groups: new Set(model.neighbors[v].map((w) => metrics[w].community).filter((c) => c >= 0)),
    }))
    .filter(({ v, groups }) => groups.size >= 3 || (metrics[v].bridge && metrics[v].degree >= 3))
    .sort(
      (p, q) =>
        q.groups.size - p.groups.size || metrics[q.v].betweenness - metrics[p.v].betweenness
    )
    .slice(0, 6)
    .forEach(({ node, v, groups }) => {
      const labels = [...groups].map((c) => summaries[c]?.label).filter(Boolean) as string[];
      const links = linksOf(model, v);
      const cut = metrics[v].bridge ? detachedBy(model, v) : 0;
      result.push({
        id: `communities:bridge:${node.id}`,
        category: "communities",
        certainty: "metric",
        priority: 63 + Math.min(8, groups.size * 2),
        title: `${node.name} fa da ponte fra ${plural(Math.max(groups.size, 2), "gruppo", "gruppi")}`,
        detail:
          cut > 0
            ? `${plural(cut, "voce raggiunge", "voci raggiungono")} il resto del mondo solo passando da ${node.name}.`
            : "I suoi legami arrivano in gruppi che altrimenti si parlano poco.",
        evidence:
          labels.length > 0 ? [`Gruppi toccati: ${joinAnd(labels.map((label) => `«${label}»`))}`] : [],
        nodeIds: [node.id, ...links.map((link) => link.node.id)],
        edgeIds: links.map((link) => link.edge.id),
      });
    });

  // Isole separate (componenti oltre la principale, con ≥ 2 voci).
  const islands = componentSizes
    .map((size, id) => ({ size, id }))
    .filter((entry) => entry.id > 0 && entry.size >= 2);
  if (islands.length > 0) {
    const islandNodes = islands.map((island) =>
      model.nodes.filter((_, v) => metrics[v].component === island.id)
    );
    const flat = islandNodes.flat();
    result.push({
      id: "communities:islands",
      category: "communities",
      certainty: "narrative",
      priority: 61,
      title: `${plural(islands.length, "gruppo isolato", "gruppi isolati")} dal resto del mondo`,
      detail: "Voci collegate fra loro, ma senza alcun percorso verso il resto della mappa.",
      evidence: islandNodes.map((nodes) => listNames(nodes, 4)),
      nodeIds: flat.map((node) => node.id),
      edgeIds: edgesAmong(model, flat.map((node) => model.index.get(node.id)!)),
    });
  }

  // Voci che collegano mondi diversi.
  const worldOf = worldsByGeo(model);
  if (new Set(worldOf.values()).size > 1) {
    model.nodes.forEach((node, v) => {
      if (GEO.includes(node.type)) return;
      const worlds = new Set(
        model.neighbors[v]
          .map((w) => worldOf.get(model.nodes[w].id))
          .filter((id): id is string => Boolean(id))
      );
      if (worlds.size < 2) return;
      const names = [...worlds].map((id) => model.nodeById.get(id)!.name);
      result.push({
        id: `communities:worlds:${node.id}`,
        category: "communities",
        certainty: "metric",
        priority: 70,
        title: `${node.name} unisce ${worlds.size} mondi`,
        detail: `Ha legami con territori di ${joinAnd(names)}.`,
        evidence: [],
        nodeIds: [node.id, ...worlds],
        edgeIds: linksOf(model, v).map((link) => link.edge.id),
      });
    });
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Percorsi significativi                                              */
/* ------------------------------------------------------------------ */

function stepsOf(model: GraphModel, path: string[]): string[] {
  const steps: string[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const edge = edgesBetween(model, path[i], path[i + 1])[0];
    if (edge) steps.push(describeEdge(edge, model));
  }
  return steps;
}

function pathInsights(context: InsightContext): Insight[] {
  const { model, metrics, summaries } = context;
  const result: Insight[] = [];
  // Come si raggiungono i fulcri di gruppi diversi.
  const hubs = summaries.slice(0, 5).map((summary) => summary.hubId);
  for (let i = 0; i < hubs.length && result.length < 5; i++) {
    for (let j = i + 1; j < hubs.length && result.length < 5; j++) {
      const path = shortestPath(model, hubs[i], hubs[j]);
      if (!path || path.length < 4) continue;
      const nodes = path.map((id) => model.nodeById.get(id)!);
      result.push({
        id: `paths:${hubs[i]}:${hubs[j]}`,
        category: "paths",
        certainty: "metric",
        priority: 50 + Math.min(8, path.length),
        title: `Da ${nodes[0].name} a ${nodes[nodes.length - 1].name}`,
        detail: `Il cammino più breve fra due gruppi distinti passa per ${plural(path.length - 2, "intermediario", "intermediari")}: ${listNames(nodes.slice(1, -1), 4)}.`,
        evidence: stepsOf(model, path),
        nodeIds: path,
        edgeIds: pathEdgeIds(model, path),
        path,
      });
    }
  }
  // Personaggi centrali non collegati direttamente, a tre passi.
  const characters = model.nodes
    .map((node, v) => ({ node, v }))
    .filter(({ node }) => node.type === "character")
    .sort((p, q) => metrics[q.v].pagerank - metrics[p.v].pagerank)
    .slice(0, 6);
  for (let i = 0; i < characters.length && result.length < 9; i++) {
    for (let j = i + 1; j < characters.length && result.length < 9; j++) {
      const a = characters[i].node;
      const b = characters[j].node;
      const path = shortestPath(model, a.id, b.id);
      if (!path || path.length !== 4) continue;
      result.push({
        id: `paths:characters:${a.id}:${b.id}`,
        category: "paths",
        certainty: "metric",
        priority: 54,
        title: `${a.name} e ${b.name}: a tre passi`,
        detail: `Due figure centrali, non collegate direttamente: le uniscono ${joinAnd(
          path.slice(1, -1).map((id) => model.nodeById.get(id)!.name)
        )}.`,
        evidence: stepsOf(model, path),
        nodeIds: path,
        edgeIds: pathEdgeIds(model, path),
        path,
      });
    }
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* D. Anomalie ed entità isolate                                       */
/* ------------------------------------------------------------------ */

const GEO_PARENT: Partial<Record<EntityType, EntityType>> = {
  region: "world",
  city: "region",
  location: "city",
};

function anomalyInsights(context: InsightContext): Insight[] {
  const { model, metrics, complete } = context;
  const result: Insight[] = [];

  // Isolate, per categoria.
  const isolatedByType = new Map<EntityType, GraphNode[]>();
  model.nodes.forEach((node, v) => {
    if (metrics[v].degree > 0) return;
    const list = isolatedByType.get(node.type) ?? [];
    list.push(node);
    isolatedByType.set(node.type, list);
  });
  for (const [type, nodes] of isolatedByType) {
    const expectLinks = type === "quest" || type === "chronicle" || type === "faction";
    const name = TYPE_NAME[type];
    result.push({
      id: `isolated:${type}`,
      category: "isolated",
      certainty: expectLinks ? "possible" : "narrative",
      priority: expectLinks ? 58 : 40,
      title: `${plural(nodes.length, name.one, name.many)} senza alcun legame`,
      detail: expectLinks
        ? `Di solito ${name.many.toLowerCase()} coinvolgono personaggi o luoghi: forse mancano dei collegamenti.`
        : "Nessuna relazione, gerarchia o citazione: voci ancora da intrecciare, o volutamente a sé.",
      evidence: [listNames(nodes, 10)],
      nodeIds: nodes.map((node) => node.id),
      edgeIds: [],
    });
  }

  // Luoghi agganciati solo alla geografia.
  const onlyGeo = model.nodes.filter((node, v) => {
    if (node.type !== "location" && node.type !== "city") return false;
    const links = linksOf(model, v);
    return links.length > 0 && links.every((link) => link.edge.family === "hierarchy");
  });
  if (onlyGeo.length >= 2) {
    result.push({
      id: "isolated:only-geo",
      category: "isolated",
      certainty: "narrative",
      priority: 34,
      title: `${onlyGeo.length} luoghi sono solo sulla carta`,
      detail: "Sono collocati nell'atlante, ma nessun personaggio, quest o cronaca vi è legato.",
      evidence: [listNames(onlyGeo, 10)],
      nodeIds: onlyGeo.map((node) => node.id),
      edgeIds: [],
    });
  }

  // Personaggi con un solo legame.
  const thin = model.nodes.filter(
    (node, v) => node.type === "character" && metrics[v].degree === 1
  );
  if (thin.length >= 3) {
    result.push({
      id: "isolated:thin-characters",
      category: "isolated",
      certainty: "narrative",
      priority: 32,
      title: `${thin.length} personaggi hanno un solo legame`,
      detail: "Figure di contorno, o storie ancora da intrecciare.",
      evidence: [listNames(thin, 10)],
      nodeIds: thin.map((node) => node.id),
      edgeIds: [],
    });
  }

  // Relazioni multiple sulla stessa coppia.
  const byPair = new Map<string, GraphEdge[]>();
  for (const edge of model.edges) {
    if (edge.source !== "relation") continue;
    const key = edge.from < edge.to ? `${edge.from}|${edge.to}` : `${edge.to}|${edge.from}`;
    const list = byPair.get(key) ?? [];
    list.push(edge);
    byPair.set(key, list);
  }
  for (const [key, edges] of byPair) {
    if (edges.length < 2) continue;
    const [aId, bId] = key.split("|");
    const a = model.nodeById.get(aId)!;
    const b = model.nodeById.get(bId)!;
    const labels = edges.map((edge) => normalizeLabel(edge.label));
    const identical = new Set(labels).size === 1;
    result.push({
      id: `anomalies:duplicate:${key}`,
      category: "anomalies",
      certainty: identical ? "certain" : "narrative",
      priority: identical ? 84 : 44,
      title: identical
        ? `Relazione duplicata fra ${a.name} e ${b.name}`
        : `${a.name} e ${b.name} hanno ${edges.length} legami diversi`,
      detail: identical
        ? `${edges.length} relazioni identiche${labels[0] ? ` («${edges[0].label}»)` : " senza etichetta"}: una è di troppo.`
        : "Etichette diverse sulla stessa coppia: può essere voluto (un rapporto con più facce) o un doppione.",
      evidence: edges.map((edge) => describeEdge(edge, model)),
      nodeIds: [aId, bId],
      edgeIds: edges.map((edge) => edge.id),
    });
  }

  // Legami contraddittori: alleanza e conflitto attuali sulla stessa coppia.
  for (const [key, edges] of byPair) {
    const families = new Set<EdgeFamily>(
      edges.filter((edge) => !edge.past).map((edge) => edge.family)
    );
    if (!(families.has("alliance") && families.has("conflict"))) continue;
    const [aId, bId] = key.split("|");
    result.push({
      id: `anomalies:contradiction:${key}`,
      category: "anomalies",
      certainty: "possible",
      priority: 72,
      title: `Alleati e nemici: ${model.nodeById.get(aId)!.name} e ${model.nodeById.get(bId)!.name}`,
      detail: "Sulla stessa coppia convivono un legame di alleanza e uno di conflitto. Un doppio gioco, o un'etichetta da aggiornare (es. «ex alleato»)?",
      evidence: edges.map((edge) => describeEdge(edge, model)),
      nodeIds: [aId, bId],
      edgeIds: edges.map((edge) => edge.id),
    });
  }

  // Gerarchia: livelli saltati o voci geografiche fuori dall'atlante.
  const hasWorld = model.nodes.some((node) => node.type === "world");
  const skipped: GraphNode[] = [];
  const outside: GraphNode[] = [];
  for (const node of model.nodes) {
    const expected = GEO_PARENT[node.type];
    if (!expected) continue;
    const parent = node.parentId ? model.nodeById.get(node.parentId) : undefined;
    if (parent && parent.type !== expected) skipped.push(node);
    if (!node.parentId && hasWorld) outside.push(node);
  }
  if (skipped.length > 0) {
    result.push({
      id: "anomalies:geo-skip",
      category: "anomalies",
      certainty: "possible",
      priority: 60,
      title: `${plural(skipped.length, "voce salta", "voci saltano")} un livello dell'atlante`,
      detail: "L'atlante prevede Mondo → Regione → Città → Luogo; queste voci sono appese a un livello diverso.",
      evidence: skipped.map((node) => {
        const parent = model.nodeById.get(node.parentId!)!;
        return `${named(node)} dentro ${named(parent)}`;
      }),
      nodeIds: skipped.map((node) => node.id),
      edgeIds: skipped.map((node) => `h:${node.id}`),
    });
  }
  if (outside.length > 0) {
    result.push({
      id: "anomalies:geo-outside",
      category: "anomalies",
      certainty: "possible",
      priority: 52,
      title: `${plural(outside.length, "voce geografica è", "voci geografiche sono")} fuori dall'atlante`,
      detail: "Non hanno un territorio genitore: non compaiono nell'albero del mondo.",
      evidence: [listNames(outside, 10)],
      nodeIds: outside.map((node) => node.id),
      edgeIds: [],
    });
  }

  // Riferimenti rotti (certi solo con la vista completa del Master).
  if (complete && model.diagnostics.danglingParents.length > 0) {
    const nodes = model.diagnostics.danglingParents
      .map((id) => model.nodeById.get(id))
      .filter((node): node is GraphNode => Boolean(node));
    result.push({
      id: "anomalies:dangling-parent",
      category: "anomalies",
      certainty: "certain",
      priority: 88,
      title: `${plural(nodes.length, "voce punta", "voci puntano")} a un territorio che non esiste più`,
      detail: "Il genitore geografico è stato eliminato o spostato nel cestino.",
      evidence: [listNames(nodes, 10)],
      nodeIds: nodes.map((node) => node.id),
      edgeIds: [],
    });
  }
  if (complete && model.diagnostics.danglingRelations.length > 0) {
    const count = model.diagnostics.danglingRelations.length;
    result.push({
      id: "anomalies:dangling-relations",
      category: "anomalies",
      certainty: "certain",
      priority: 86,
      title: `${plural(count, "relazione punta", "relazioni puntano")} a voci eliminate`,
      detail: "Restano nel database ma uno dei due estremi non esiste più: non sono disegnate.",
      evidence: [],
      nodeIds: [],
      edgeIds: [],
    });
  }

  // Quest senza personaggi o senza luoghi (quando hanno altri legami).
  model.nodes.forEach((node, v) => {
    if (node.type !== "quest" || metrics[v].degree === 0) return;
    const types = new Set(model.neighbors[v].map((w) => model.nodes[w].type));
    const missing: string[] = [];
    if (!types.has("character") && !types.has("faction")) missing.push("chi la affida");
    if (!GEO.some((type) => types.has(type))) missing.push("un luogo");
    if (missing.length === 0) return;
    const links = linksOf(model, v);
    result.push({
      id: `anomalies:quest:${node.id}`,
      category: "anomalies",
      certainty: "possible",
      priority: 46,
      title: `${node.name}: manca ${joinAnd(missing)}`,
      detail: "La quest ha dei legami, ma nessuno verso personaggi/fazioni o verso un luogo, quando ne mancano.",
      evidence: links.map((link) => describeEdge(link.edge, model)),
      nodeIds: [node.id, ...links.map((link) => link.node.id)],
      edgeIds: links.map((link) => link.edge.id),
    });
  });

  // Personaggi che «vivono» in più posti.
  model.nodes.forEach((node, v) => {
    if (node.type !== "character") return;
    const homes = linksOf(model, v).filter(
      (link) =>
        link.edge.from === node.id &&
        !link.edge.past &&
        /\b(vive|abita|residente)\b/.test(normalizeLabel(link.edge.label))
    );
    const places = new Set(homes.map((link) => link.node.id));
    if (places.size < 2) return;
    result.push({
      id: `anomalies:homes:${node.id}`,
      category: "anomalies",
      certainty: "narrative",
      priority: 42,
      title: `${node.name} vive in ${places.size} posti`,
      detail: "Più residenze attuali: una casa e un rifugio, oppure un trasloco da registrare come «ex».",
      evidence: homes.map((link) => describeEdge(link.edge, model)),
      nodeIds: [node.id, ...places],
      edgeIds: homes.map((link) => link.edge.id),
    });
  });

  return result;
}

/* ------------------------------------------------------------------ */

export function buildInsights(context: InsightContext): Insight[] {
  const all = [
    ...centralInsights(context),
    ...connectionInsights(context),
    ...patternInsights(context),
    ...communityInsights(context),
    ...pathInsights(context),
    ...anomalyInsights(context),
  ];
  const seen = new Set<string>();
  return all
    .filter((insight) => {
      if (seen.has(insight.id)) return false;
      seen.add(insight.id);
      return true;
    })
    .map((insight) => ({ ...insight, priority: Math.round(insight.priority) }))
    .sort((a, b) => b.priority - a.priority);
}
