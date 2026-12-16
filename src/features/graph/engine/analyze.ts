import type { EntityType } from "@/types/entities";

import { indexGraph } from "../model/build";
import type { GraphDiagnostics, GraphEdge, GraphModel, GraphNode } from "../model/types";
import { detectCommunities } from "./communities";
import {
  buildInsights,
  type CommunitySummary,
  type Insight,
  type NodeMetrics,
} from "./insights";
import {
  articulationPoints,
  betweenness,
  components,
  degrees,
  pageRank,
  ranks,
} from "./metrics";
import { buildSuggestions, type Suggestion } from "./suggestions";

/* ============================================================
 * Orchestratore dell'analisi — separato dal rendering.
 * Gira in un Web Worker (analysis.worker.ts) e il risultato è cacheato
 * per firma del grafo: interazioni, zoom e filtri non lo ricalcolano.
 * ============================================================ */

export interface GraphStats {
  nodes: number;
  edges: number;
  relations: number;
  components: number;
  isolated: number;
  density: number;
  averageDegree: number;
  byType: Partial<Record<EntityType, number>>;
}

export interface Analysis {
  signature: string;
  metrics: Record<string, NodeMetrics>;
  communities: CommunitySummary[];
  modularity: number;
  /** Betweenness stimata a campione (grafi molto grandi). */
  approximate: boolean;
  insights: Insight[];
  suggestions: Suggestion[];
  stats: GraphStats;
  durationMs: number;
}

/** Ciò che viaggia verso il worker: dati semplici, niente Map. */
export interface AnalysisRequest {
  signature: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  diagnostics: GraphDiagnostics;
  complete: boolean;
}

/** Firma FNV-1a di nodi e archi: cambia solo se cambia il grafo. */
export function graphSignature(model: GraphModel): string {
  let hash = 0x811c9dc5;
  const feed = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
  };
  for (const node of model.nodes) feed(`${node.id}:${node.name}:${node.type};`);
  for (const edge of model.edges) feed(`${edge.id}:${edge.from}>${edge.to}:${edge.label};`);
  return `${model.nodes.length}-${model.edges.length}-${(hash >>> 0).toString(36)}`;
}

export function toRequest(model: GraphModel, complete: boolean): AnalysisRequest {
  return {
    signature: `${graphSignature(model)}${complete ? "-m" : ""}`,
    nodes: model.nodes,
    edges: model.edges,
    diagnostics: model.diagnostics,
    complete,
  };
}

export function runAnalysis(request: AnalysisRequest): Analysis {
  const started = Date.now();
  const model = indexGraph(request.nodes, request.edges, request.diagnostics);
  const n = model.nodes.length;

  const degree = degrees(model);
  const pagerank = pageRank(model);
  const between = betweenness(model);
  const component = components(model);
  const communities = detectCommunities(model);
  const articulation = articulationPoints(model);
  const rankPR = ranks(pagerank);
  const rankBT = ranks(between.values);

  let maxPR = 1e-9;
  let maxBT = 1e-9;
  for (let v = 0; v < n; v++) {
    maxPR = Math.max(maxPR, pagerank[v]);
    maxBT = Math.max(maxBT, between.values[v]);
  }
  const metricsList: NodeMetrics[] = model.nodes.map((_, v) => ({
    degree: degree[v],
    pagerank: pagerank[v],
    betweenness: between.values[v],
    rankPageRank: rankPR[v],
    rankBetweenness: rankBT[v],
    community: communities.of[v],
    component: component.of[v],
    bridge: articulation.has(v),
    relevance: Math.min(1, 0.65 * (pagerank[v] / maxPR) + 0.35 * (between.values[v] / maxBT)),
  }));

  const summaries: CommunitySummary[] = communities.members.map((members, id) => {
    const hub = members.reduce((best, v) => (pagerank[v] > pagerank[best] ? v : best), members[0]);
    const inside = new Set(members);
    let internal = 0;
    for (const v of members) for (const w of model.neighbors[v]) if (inside.has(w)) internal++;
    internal /= 2;
    const possible = (members.length * (members.length - 1)) / 2;
    const composition: Partial<Record<EntityType, number>> = {};
    for (const v of members) {
      const type = model.nodes[v].type;
      composition[type] = (composition[type] ?? 0) + 1;
    }
    return {
      id,
      label: model.nodes[hub].name,
      hubId: model.nodes[hub].id,
      memberIds: members.map((v) => model.nodes[v].id),
      density: possible > 0 ? internal / possible : 0,
      composition,
    };
  });

  const insights = buildInsights({
    model,
    metrics: metricsList,
    communities,
    summaries,
    componentSizes: component.sizes,
    complete: request.complete,
  });
  const suggestions = buildSuggestions(model);

  const byType: Partial<Record<EntityType, number>> = {};
  for (const node of model.nodes) byType[node.type] = (byType[node.type] ?? 0) + 1;
  const undirectedEdges = model.neighbors.reduce((sum, list) => sum + list.length, 0) / 2;

  return {
    signature: request.signature,
    metrics: Object.fromEntries(model.nodes.map((node, v) => [node.id, metricsList[v]])),
    communities: summaries,
    modularity: communities.modularity,
    approximate: between.approximate,
    insights,
    suggestions,
    stats: {
      nodes: n,
      edges: model.edges.length,
      relations: model.edges.filter((edge) => edge.source === "relation").length,
      components: component.sizes.length,
      isolated: degree.filter((value) => value === 0).length,
      density: n > 1 ? undirectedEdges / ((n * (n - 1)) / 2) : 0,
      averageDegree: n > 0 ? (2 * undirectedEdges) / n : 0,
      byType,
    },
    durationMs: Date.now() - started,
  };
}
