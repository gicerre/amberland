import {
  extractMentionIds,
  richTextToPlainText,
  type RichTextValue,
} from "@/components/shared/rich-text-utils";
import type { Entity, Relation } from "@/types/entities";
import type { PartyItem } from "@/types/items";

import { readLabel } from "./families";
import type { GraphDiagnostics, GraphEdge, GraphModel, GraphNode } from "./types";

/* ============================================================
 * Costruzione del grafo dai dati del portale — funzione pura.
 *
 * Riceve ciò che l'utente può leggere (le query rispettano già la
 * visibilità): un arco verso una voce non leggibile viene scartato, così
 * la mappa non rivela mai l'esistenza di segreti.
 * ============================================================ */

export interface NodeDescription {
  subtitle?: string;
  status?: { value: string; label: string };
}

export interface GraphInput {
  entities: Entity[];
  relations: Relation[];
  partyItems?: PartyItem[];
  /** Sottotitolo e stato dal registro (lasciato fuori nei test). */
  describe?: (entity: Entity) => NodeDescription;
}

type TimestampLike = { toMillis?: () => number; seconds?: number } | null | undefined;

export function toMillis(value: unknown): number | null {
  const stamp = value as TimestampLike;
  if (!stamp) return null;
  if (typeof stamp.toMillis === "function") return stamp.toMillis();
  if (typeof stamp.seconds === "number") return stamp.seconds * 1000;
  return null;
}

function numberOrNull(value: unknown): number | null {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function inWorldOrderOf(entity: Entity): number | null {
  switch (entity.type) {
    case "event":
      return numberOrNull(entity.fields.eventOrder);
    case "chronicle":
      return numberOrNull(entity.pageOrder);
    case "session":
      return numberOrNull(entity.fields.sessionNumber);
    default:
      return null;
  }
}

function toNode(entity: Entity, describe?: GraphInput["describe"]): GraphNode {
  const description = describe?.(entity) ?? {};
  const kind = entity.fields?.kind;
  const text =
    entity.type === "chronicle" && entity.chronicle?.contentText
      ? entity.chronicle.contentText
      : richTextToPlainText(entity.description as RichTextValue);
  return {
    id: entity.id,
    type: entity.type,
    name: entity.name || "Senza nome",
    subtitle: description.subtitle,
    status: description.status,
    imageUrl: entity.imageUrl || "",
    hidden:
      entity.visibility === "MASTER_ONLY" || entity.visibility === "OWNER_ONLY",
    parentId: entity.parentId ?? null,
    text,
    tags: entity.tags ?? [],
    createdAt: toMillis(entity.createdAt),
    inWorldOrder: inWorldOrderOf(entity),
    kind: kind === "PC" || kind === "NPC" ? kind : undefined,
    partyMember: entity.fields?.partyMember === true,
  };
}

export const pairKey = (a: string, b: string) =>
  a < b ? `${a}|${b}` : `${b}|${a}`;

export function buildGraph(input: GraphInput): GraphModel {
  const nodes = input.entities.map((entity) => toNode(entity, input.describe));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const edges: GraphEdge[] = [];
  const related = new Set<string>();
  const diagnostics: GraphDiagnostics = { danglingParents: [], danglingRelations: [] };

  // 1. Relazioni registrate dal Master.
  for (const relation of input.relations) {
    if (!nodeById.has(relation.aId) || !nodeById.has(relation.bId)) {
      diagnostics.danglingRelations.push(relation.id);
      continue;
    }
    if (relation.aId === relation.bId) continue;
    const label = (relation.label ?? "").trim();
    const reading = readLabel(label);
    related.add(pairKey(relation.aId, relation.bId));
    edges.push({
      id: `r:${relation.id}`,
      source: "relation",
      family: reading.family,
      from: relation.aId,
      to: relation.bId,
      label,
      directed: label.length > 0,
      past: reading.past,
      relationId: relation.id,
      createdAt: toMillis(relation.createdAt),
    });
  }

  for (const entity of input.entities) {
    // 2. Gerarchia geografica.
    if (entity.parentId && !nodeById.has(entity.parentId)) {
      diagnostics.danglingParents.push(entity.id);
    }
    if (entity.parentId && nodeById.has(entity.parentId)) {
      edges.push({
        id: `h:${entity.id}`,
        source: "hierarchy",
        family: "hierarchy",
        from: entity.parentId,
        to: entity.id,
        label: "Contiene",
        directed: true,
        past: false,
        createdAt: toMillis(entity.createdAt),
      });
    }
    // 3. Citazioni @ nel testo (solo dove manca già una relazione).
    for (const mentioned of extractMentionIds(entity.description as RichTextValue)) {
      if (mentioned === entity.id || !nodeById.has(mentioned)) continue;
      if (related.has(pairKey(entity.id, mentioned))) continue;
      edges.push({
        id: `m:${entity.id}:${mentioned}`,
        source: "mention",
        family: "mention",
        from: entity.id,
        to: mentioned,
        label: "Cita",
        directed: true,
        past: false,
        createdAt: toMillis(entity.updatedAt ?? entity.createdAt),
      });
    }
    // 4. Rivelazione programmata.
    if (entity.unlockAfterId && nodeById.has(entity.unlockAfterId)) {
      edges.push({
        id: `u:${entity.id}`,
        source: "unlock",
        family: "unlock",
        from: entity.id,
        to: entity.unlockAfterId,
        label: "Si rivela dopo",
        directed: true,
        past: false,
        createdAt: toMillis(entity.createdAt),
      });
    }
  }

  // 5. Oggetti del catalogo negli zaini dei PG.
  const carried = new Set<string>();
  for (const item of input.partyItems ?? []) {
    if (item.location !== "PC" || !item.catalogId || !item.characterId) continue;
    if (!nodeById.has(item.catalogId) || !nodeById.has(item.characterId)) continue;
    const key = `${item.characterId}|${item.catalogId}`;
    if (carried.has(key)) continue;
    carried.add(key);
    edges.push({
      id: `p:${key}`,
      source: "possession",
      family: "possession",
      from: item.characterId,
      to: item.catalogId,
      label: item.equipped ? "Equipaggia" : "Nello zaino",
      directed: true,
      past: false,
      createdAt: toMillis(item.createdAt),
    });
  }

  return indexGraph(nodes, edges, diagnostics);
}

/** Indici compatti per gli algoritmi; riusato anche sui sotto-grafi. */
export function indexGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  diagnostics: GraphDiagnostics = { danglingParents: [], danglingRelations: [] }
): GraphModel {
  const index = new Map(nodes.map((node, position) => [node.id, position]));
  const neighborSets = nodes.map(() => new Set<number>());
  const incident: number[][] = nodes.map(() => []);
  edges.forEach((edge, position) => {
    const a = index.get(edge.from);
    const b = index.get(edge.to);
    if (a === undefined || b === undefined) return;
    neighborSets[a].add(b);
    neighborSets[b].add(a);
    incident[a].push(position);
    incident[b].push(position);
  });
  return {
    nodes,
    edges,
    nodeById: new Map(nodes.map((node) => [node.id, node])),
    index,
    neighbors: neighborSets.map((set) => [...set]),
    incident,
    diagnostics,
  };
}

/** Sotto-grafo con i soli nodi e archi indicati. */
export function subgraph(
  model: GraphModel,
  keepNode: (node: GraphNode) => boolean,
  keepEdge: (edge: GraphEdge) => boolean = () => true
): GraphModel {
  const nodes = model.nodes.filter(keepNode);
  const ids = new Set(nodes.map((node) => node.id));
  const edges = model.edges.filter(
    (edge) => ids.has(edge.from) && ids.has(edge.to) && keepEdge(edge)
  );
  return indexGraph(nodes, edges, model.diagnostics);
}
