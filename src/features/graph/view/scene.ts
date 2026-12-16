import type { EntityType } from "@/types/entities";
import { ENTITY_TYPES, GEO_TYPES } from "@/types/entities";

import type { Analysis } from "../engine/analyze";
import type { ForceSettings } from "../layout/force";
import { radialTree } from "../layout/force";
import {
  CATEGORY_STYLE,
  communityColor,
  FAMILY_STYLE,
  strokeDash,
} from "../model/style";
import type { EdgeFamily, GraphEdge, GraphModel, GraphNode } from "../model/types";
import type { Hull, Point, RenderEdge, RenderNode } from "../render/renderer";

/* ============================================================
 * Scena: dal grafo completo a ciò che si disegna, secondo modalità,
 * filtri, focus e preferenze. Funzione pura e memoizzata: cambia solo
 * quando cambiano i suoi ingressi, mai a ogni frame o interazione.
 * ============================================================ */

export type MapMode =
  | "universe"
  | "hierarchy"
  | "narrative"
  | "politics"
  | "timeline"
  | "connections"
  | "analytics";

export type SizeBy = "relevance" | "degree" | "pagerank" | "betweenness" | "uniform";

export interface MapFilters {
  hiddenTypes: EntityType[];
  hiddenFamilies: EdgeFamily[];
  connectivity: "all" | "connected" | "isolated";
  minDegree: number;
  /** Stati da mostrare (vuoto = tutti), come `${type}:${value}`. */
  statuses: string[];
  images: "any" | "with" | "without";
  /** Comunità da mostrare (null = tutte). */
  community: number | null;
  minRelevance: number;
  /** Solo Master: voci segrete. */
  secrets: "all" | "only" | "hide";
}

export interface MapPrefs {
  showImages: boolean;
  labels: "auto" | "all" | "none";
  sizeBy: SizeBy;
  colorBy: "category" | "community";
  hulls: boolean;
  arrows: boolean;
  palette: Partial<Record<EntityType, string>>;
  defaultMode: MapMode;
}

export interface Focus {
  ids: string[];
  depth: 1 | 2 | 3;
  /** Attorno al fulcro mostra solo queste categorie (vuoto = tutte). */
  types: EntityType[];
}

export const DEFAULT_FILTERS: MapFilters = {
  hiddenTypes: [],
  hiddenFamilies: [],
  connectivity: "all",
  minDegree: 0,
  statuses: [],
  images: "any",
  community: null,
  minRelevance: 0,
  secrets: "all",
};

export const DEFAULT_PREFS: MapPrefs = {
  showImages: true,
  labels: "auto",
  sizeBy: "relevance",
  colorBy: "category",
  hulls: false,
  arrows: true,
  palette: {},
  defaultMode: "universe",
};

export interface ModeConfig {
  label: string;
  hint: string;
  types: EntityType[] | null;
  families: EdgeFamily[] | null;
  forces: Partial<ForceSettings>;
  hulls: boolean;
  colorBy?: "community";
  sizeBy?: SizeBy;
  flags: boolean;
}

const NARRATIVE_TYPES: EntityType[] = [
  "character", "faction", "quest", "item", "creature", "event", "chronicle", "session",
];

const BASE_FORCES: Partial<ForceSettings> = {
  charge: -300,
  linkDistance: 70,
  gravity: 0.035,
  clusterStrength: 0.02,
  targetStrength: 0,
};

export const MODES: Record<MapMode, ModeConfig> = {
  universe: {
    label: "Universo",
    hint: "L'intero ecosistema del mondo: tutte le voci, tutti i legami.",
    types: null,
    families: null,
    forces: BASE_FORCES,
    hulls: false,
    flags: false,
  },
  hierarchy: {
    label: "Gerarchica",
    hint: "L'atlante: Mondo → Regione → Città → Luoghi, con le altre voci accanto ai loro territori.",
    types: null,
    families: null,
    forces: { charge: -160, linkDistance: 50, gravity: 0.02, clusterStrength: 0, targetStrength: 0.35 },
    hulls: false,
    flags: false,
  },
  narrative: {
    label: "Narrativa",
    hint: "Personaggi, fazioni, quest, oggetti e cronache: la trama, senza la geografia.",
    types: NARRATIVE_TYPES,
    families: null,
    forces: { ...BASE_FORCES, charge: -320, linkDistance: 75, clusterStrength: 0.04 },
    hulls: false,
    flags: false,
  },
  politics: {
    label: "Politica",
    hint: "Appartenenze, alleanze e conflitti fra personaggi e fazioni, dai legami registrati.",
    types: ["character", "faction"],
    families: ["membership", "alliance", "conflict", "personal"],
    forces: { ...BASE_FORCES, charge: -360, linkDistance: 80, gravity: 0.045, clusterStrength: 0.05 },
    hulls: true,
    flags: false,
  },
  timeline: {
    label: "Cronologica",
    hint: "Il mondo com'era registrato nel portale a una certa data: scorri o riproduci l'evoluzione.",
    types: null,
    families: null,
    forces: BASE_FORCES,
    hulls: false,
    flags: false,
  },
  connections: {
    label: "Connessioni",
    hint: "Scegli due voci: la mappa mostra i percorsi che le uniscono, anche indiretti.",
    types: null,
    families: null,
    forces: BASE_FORCES,
    hulls: false,
    flags: false,
  },
  analytics: {
    label: "Analitica",
    hint: "Comunità, centralità, ponti e anomalie: colore per gruppo, dimensione per rilevanza.",
    types: null,
    families: null,
    forces: { ...BASE_FORCES, charge: -280, linkDistance: 65, clusterStrength: 0.09 },
    hulls: true,
    colorBy: "community",
    sizeBy: "relevance",
    flags: true,
  },
};

export const MODE_ORDER: MapMode[] = [
  "universe", "hierarchy", "narrative", "politics", "timeline", "connections", "analytics",
];

const STATUS_COLORS: Record<string, string> = {
  "quest:ACTIVE": "#EACB77",
  "quest:NEXT": "#F0A45A",
  "quest:COMPLETED": "#6CC9A0",
  "quest:FAILED": "#E06A5E",
  "quest:SECRET": "#A79AE6",
  "character:DEAD": "#E06A5E",
  "character:MISSING": "#F0A45A",
  "character:UNKNOWN": "#8B93A1",
  "character:RETIRED": "#9AA3AF",
  "creature:DEAD": "#E06A5E",
  "creature:ALIVE": "#6CC9A0",
  "creature:SIGHTED": "#9AA3AF",
  "event:ONGOING": "#EACB77",
  "event:ANNOUNCED": "#F0A45A",
  "event:CONCLUDED": "#9AA3AF",
};

export function statusColor(key: string): string | undefined {
  return STATUS_COLORS[key];
}

export interface SceneInput {
  model: GraphModel;
  analysis: Analysis | null;
  mode: MapMode;
  filters: MapFilters;
  prefs: MapPrefs;
  focus: Focus | null;
  /** Modalità cronologica: istante (ms) fino a cui mostrare. */
  timeCursor: number | null;
  /** Finestra (ms) entro cui un arrivo è «nuovo». */
  freshWindow: number;
  collapsed: number[];
  pinned: Set<string>;
  flagged: Set<string>;
  isMaster: boolean;
}

export interface Scene {
  nodes: RenderNode[];
  edges: RenderEdge[];
  /** Arco disegnato → archi del grafo che rappresenta. */
  edgeSources: Map<string, GraphEdge[]>;
  groups: Map<string, number>;
  hulls: Hull[];
  targets: Map<string, Point> | null;
  forces: Partial<ForceSettings>;
  /** Voci del grafo visibili (anche dentro un gruppo compresso). */
  visible: Set<string>;
  /** Id disegnato che rappresenta una voce (sé stessa o il suo gruppo). */
  drawnIdOf: Map<string, string>;
  colorBy: "category" | "community";
  sizeBy: SizeBy;
}

const pairOf = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Distanze BFS entro `depth` su una lista di archi (rispetta i filtri). */
function distancesWithin(edges: GraphEdge[], start: string[], depth: number): Map<string, number> {
  const adjacency = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    const list = adjacency.get(a);
    if (list) list.push(b);
    else adjacency.set(a, [b]);
  };
  for (const edge of edges) {
    link(edge.from, edge.to);
    link(edge.to, edge.from);
  }
  const distance = new Map(start.map((id) => [id, 0]));
  let layer = [...start];
  for (let step = 1; step <= depth && layer.length > 0; step++) {
    const next: string[] = [];
    for (const id of layer) {
      for (const other of adjacency.get(id) ?? []) {
        if (distance.has(other)) continue;
        distance.set(other, step);
        next.push(other);
      }
    }
    layer = next;
  }
  return distance;
}

export function buildScene(input: SceneInput): Scene {
  const { model, analysis, mode, filters, prefs, focus } = input;
  const config = MODES[mode];
  const colorBy = config.colorBy ?? prefs.colorBy;
  const sizeBy = config.sizeBy ?? prefs.sizeBy;
  const metrics = analysis?.metrics ?? {};
  const cursor = mode === "timeline" ? input.timeCursor : null;

  /* ---------- 1. Archi ammessi (modalità, famiglie, tempo) ---------- */
  const edgeAllowed = (edge: GraphEdge) => {
    if (config.families && !config.families.includes(edge.family)) return false;
    if (filters.hiddenFamilies.includes(edge.family)) return false;
    if (cursor !== null && edge.createdAt !== null && edge.createdAt > cursor) return false;
    return true;
  };

  /* ---------- 2. Nodi ammessi ---------- */
  const nodeAllowed = (node: GraphNode) => {
    if (config.types && !config.types.includes(node.type)) return false;
    if (filters.hiddenTypes.includes(node.type)) return false;
    if (cursor !== null && node.createdAt !== null && node.createdAt > cursor) return false;
    if (input.isMaster && filters.secrets === "only" && !node.hidden) return false;
    if (input.isMaster && filters.secrets === "hide" && node.hidden) return false;
    if (filters.images === "with" && !node.imageUrl) return false;
    if (filters.images === "without" && node.imageUrl) return false;
    if (filters.statuses.length > 0) {
      // Si filtrano solo le categorie per cui è scelto almeno uno stato.
      const typeFiltered = filters.statuses.some((value) => value.startsWith(`${node.type}:`));
      const status = node.status ? `${node.type}:${node.status.value}` : null;
      if (typeFiltered && (!status || !filters.statuses.includes(status))) return false;
    }
    if (filters.community !== null && (metrics[node.id]?.community ?? -1) !== filters.community) {
      return false;
    }
    if (filters.minRelevance > 0 && (metrics[node.id]?.relevance ?? 0) < filters.minRelevance) {
      return false;
    }
    return true;
  };

  let candidates = model.nodes.filter(nodeAllowed);
  let ids = new Set(candidates.map((node) => node.id));
  let edges = model.edges.filter(
    (edge) => ids.has(edge.from) && ids.has(edge.to) && edgeAllowed(edge)
  );
  const narrow = () => {
    ids = new Set(candidates.map((node) => node.id));
    edges = edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to));
  };

  /* ---------- 3. Grado nel grafo filtrato (connesse/isolate) ---------- */
  if (filters.connectivity !== "all" || filters.minDegree > 0) {
    const around = new Map<string, Set<string>>();
    const add = (a: string, b: string) => {
      const set = around.get(a);
      if (set) set.add(b);
      else around.set(a, new Set([b]));
    };
    for (const edge of edges) {
      add(edge.from, edge.to);
      add(edge.to, edge.from);
    }
    candidates = candidates.filter((node) => {
      const count = around.get(node.id)?.size ?? 0;
      if (filters.connectivity === "connected" && count === 0) return false;
      if (filters.connectivity === "isolated" && count > 0) return false;
      return count >= filters.minDegree;
    });
    narrow();
  }

  /* ---------- 4. Focus: vicinato entro la profondità scelta ---------- */
  if (focus && focus.ids.length > 0) {
    const start = focus.ids.filter((id) => ids.has(id));
    const distance = distancesWithin(edges, start, focus.depth);
    candidates = candidates.filter((node) => {
      if (!distance.has(node.id)) return false;
      if (focus.types.length === 0 || focus.ids.includes(node.id)) return true;
      return focus.types.includes(node.type);
    });
    narrow();
  }

  /* ---------- 5. Gruppi compressi ---------- */
  const collapsed = new Set(input.collapsed);
  const drawnIdOf = new Map<string, string>();
  for (const node of candidates) {
    const community = metrics[node.id]?.community ?? -1;
    drawnIdOf.set(
      node.id,
      community >= 0 && collapsed.has(community) ? `group:${community}` : node.id
    );
  }

  /* ---------- 6. Nodi disegnati ---------- */
  const maxima = { degree: 1, pagerank: 1e-9, betweenness: 1e-9 };
  for (const node of candidates) {
    const m = metrics[node.id];
    if (!m) continue;
    maxima.degree = Math.max(maxima.degree, m.degree);
    maxima.pagerank = Math.max(maxima.pagerank, m.pagerank);
    maxima.betweenness = Math.max(maxima.betweenness, m.betweenness);
  }
  const sizeValue = (id: string) => {
    const m = metrics[id];
    if (!m) return 0;
    switch (sizeBy) {
      case "degree":
        return m.degree / maxima.degree;
      case "pagerank":
        return m.pagerank / maxima.pagerank;
      case "betweenness":
        return m.betweenness / maxima.betweenness;
      case "uniform":
        return 0;
      default:
        return m.relevance;
    }
  };
  const colorOf = (node: GraphNode) =>
    colorBy === "community"
      ? communityColor(metrics[node.id]?.community ?? -1)
      : (prefs.palette[node.type] ?? CATEGORY_STYLE[node.type].color);
  const isFresh = (node: GraphNode) =>
    cursor !== null && node.createdAt !== null && node.createdAt > cursor - input.freshWindow;

  const renderNodes: RenderNode[] = [];
  const groupMembers = new Map<number, GraphNode[]>();
  for (const node of candidates) {
    const drawn = drawnIdOf.get(node.id)!;
    if (drawn !== node.id) {
      const community = Number(drawn.slice("group:".length));
      const list = groupMembers.get(community) ?? [];
      list.push(node);
      groupMembers.set(community, list);
      continue;
    }
    const style = CATEGORY_STYLE[node.type];
    const radius =
      sizeBy === "uniform"
        ? style.radius
        : style.radius * (0.78 + 1.15 * Math.pow(sizeValue(node.id), 0.6));
    const m = metrics[node.id];
    renderNodes.push({
      id: node.id,
      label: node.name,
      color: colorOf(node),
      shape: style.shape,
      radius,
      icon: style.icon,
      image: prefs.showImages && node.imageUrl ? node.imageUrl : null,
      secret: node.hidden,
      statusColor: node.status ? (STATUS_COLORS[`${node.type}:${node.status.value}`] ?? null) : null,
      flagged: config.flags && input.flagged.has(node.id),
      bridge: config.flags && Boolean(m?.bridge),
      importance: m?.relevance ?? 0,
      groupCount: null,
      pinned: input.pinned.has(node.id),
      fresh: isFresh(node),
    });
  }
  for (const [community, members] of groupMembers) {
    const summary = analysis?.communities[community];
    renderNodes.push({
      id: `group:${community}`,
      label: `Gruppo di ${summary?.label ?? community + 1} (${members.length})`,
      color: communityColor(community),
      shape: "circle",
      radius: 14 + Math.sqrt(members.length) * 4,
      icon: "",
      image: null,
      secret: false,
      statusColor: null,
      flagged: false,
      bridge: false,
      importance: 1,
      groupCount: members.length,
      pinned: input.pinned.has(`group:${community}`),
      fresh: false,
    });
  }

  /* ---------- 7. Archi disegnati (corsie per coppie multiple) ---------- */
  const edgeSources = new Map<string, GraphEdge[]>();
  const drawn: { id: string; from: string; to: string; edge: GraphEdge }[] = [];
  for (const edge of edges) {
    const from = drawnIdOf.get(edge.from)!;
    const to = drawnIdOf.get(edge.to)!;
    if (from === to) continue;
    if (from.startsWith("group:") || to.startsWith("group:")) {
      // Verso un gruppo compresso: un solo arco, spessore per numero.
      const key = `g:${pairOf(from, to)}`;
      const list = edgeSources.get(key);
      if (list) list.push(edge);
      else {
        edgeSources.set(key, [edge]);
        drawn.push({ id: key, from, to, edge });
      }
      continue;
    }
    edgeSources.set(edge.id, [edge]);
    drawn.push({ id: edge.id, from, to, edge });
  }
  const lanes = new Map<string, number>();
  const laneOf = new Map<string, number>();
  for (const item of drawn) {
    const key = pairOf(item.from, item.to);
    const lane = lanes.get(key) ?? 0;
    laneOf.set(item.id, lane);
    lanes.set(key, lane + 1);
  }
  const renderEdges: RenderEdge[] = drawn.map((item) => {
    const grouped = item.id.startsWith("g:");
    const style = FAMILY_STYLE[item.edge.family];
    const count = edgeSources.get(item.id)!.length;
    return {
      id: item.id,
      from: item.from,
      to: item.to,
      color: grouped ? "#8B93A1" : style.color,
      dash: grouped ? [] : strokeDash(style.stroke, 1),
      width: grouped
        ? Math.min(4, 1 + Math.log2(count))
        : item.edge.source === "relation"
          ? 1.3
          : 1,
      directed: !grouped && item.edge.directed,
      past: item.edge.past,
      lane: laneOf.get(item.id) ?? 0,
      lanes: lanes.get(pairOf(item.from, item.to)) ?? 1,
    };
  });

  /* ---------- 8. Gruppi (involucri e gravità) ---------- */
  const groups = new Map<string, number>();
  for (const node of renderNodes) {
    if (!node.groupCount) groups.set(node.id, metrics[node.id]?.community ?? -1);
  }
  const hulls: Hull[] = [];
  if ((config.hulls || prefs.hulls) && analysis) {
    const byCommunity = new Map<number, string[]>();
    for (const [id, community] of groups) {
      if (community < 0) continue;
      const list = byCommunity.get(community) ?? [];
      list.push(id);
      byCommunity.set(community, list);
    }
    for (const [community, members] of byCommunity) {
      if (members.length < 3) continue;
      hulls.push({
        id: community,
        color: communityColor(community),
        label: analysis.communities[community]?.label ?? `Gruppo ${community + 1}`,
        members,
      });
    }
  }

  /* ---------- 9. Bersagli della modalità gerarchica ---------- */
  let targets: Map<string, Point> | null = null;
  if (mode === "hierarchy") {
    const geo = renderNodes
      .map((node) => model.nodeById.get(node.id))
      .filter((node): node is GraphNode => Boolean(node && GEO_TYPES.includes(node.type)));
    targets = radialTree(
      geo.map((node) => ({
        id: node.id,
        parentId: node.parentId,
        level: GEO_TYPES.indexOf(node.type),
      }))
    );
  }

  return {
    nodes: renderNodes,
    edges: renderEdges,
    edgeSources,
    groups,
    hulls,
    targets,
    forces: config.forces,
    visible: new Set(candidates.map((node) => node.id)),
    drawnIdOf,
    colorBy,
    sizeBy,
  };
}

/** Categorie presenti nel grafo (filtri e legenda). */
export function presentTypes(model: GraphModel): EntityType[] {
  const set = new Set(model.nodes.map((node) => node.type));
  return ENTITY_TYPES.filter((type) => set.has(type));
}

/** Famiglie di legame presenti, con il loro numero. */
export function presentFamilies(model: GraphModel): Map<EdgeFamily, number> {
  const counts = new Map<EdgeFamily, number>();
  for (const edge of model.edges) counts.set(edge.family, (counts.get(edge.family) ?? 0) + 1);
  return counts;
}

export function presentStatuses(
  model: GraphModel
): { key: string; type: EntityType; label: string; count: number }[] {
  const counts = new Map<string, { type: EntityType; label: string; count: number }>();
  for (const node of model.nodes) {
    if (!node.status) continue;
    const key = `${node.type}:${node.status.value}`;
    const entry = counts.get(key) ?? { type: node.type, label: node.status.label, count: 0 };
    entry.count++;
    counts.set(key, entry);
  }
  return [...counts.entries()]
    .map(([key, entry]) => ({ key, ...entry }))
    .sort((a, b) => a.type.localeCompare(b.type) || b.count - a.count);
}
