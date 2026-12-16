import type { EntityType } from "@/types/entities";

import type { GraphModel, GraphNode } from "../model/types";
import { sharedNeighborPairs, TYPE_NAME } from "./insights";

/* ============================================================
 * Suggerimenti di collegamento — MAI relazioni canoniche.
 *
 * Ogni suggerimento nasce da un indizio presente nei dati (un nome
 * scritto nel testo, una citazione @, vicini in comune), lo cita come
 * prova e dichiara una confidenza. Diventa relazione solo se il Master
 * lo conferma (e può correggerne etichetta e verso).
 * ============================================================ */

export type SuggestionBasis = "mention" | "name-in-text" | "shared-neighbors";
export type ConfidenceLevel = "alta" | "media" | "bassa";

export interface Suggestion {
  id: string;
  fromId: string;
  toId: string;
  /** Etichetta proposta (modificabile prima di confermare). */
  label: string;
  basis: SuggestionBasis;
  reason: string;
  evidence: string[];
  /** 0–1. */
  confidence: number;
  level: ConfidenceLevel;
}

export function levelOf(confidence: number): ConfidenceLevel {
  if (confidence >= 0.75) return "alta";
  if (confidence >= 0.5) return "media";
  return "bassa";
}

const GEO: EntityType[] = ["world", "region", "city", "location"];
type Kind = EntityType | "geo";

const isKind = (node: GraphNode, kind: Kind) =>
  kind === "geo" ? GEO.includes(node.type) : node.type === kind;

/**
 * Etichetta e verso più naturali per una coppia di tipi, scelti fra le
 * etichette suggerite del portale. Gli estremi tornano in ordine di
 * lettura («from [label] to»).
 */
export function proposeLabel(
  a: GraphNode,
  b: GraphNode
): { from: GraphNode; to: GraphNode; label: string } {
  const rules: [Kind, Kind, string][] = [
    ["character", "faction", "Membro di"],
    ["character", "geo", "Si trova a"],
    ["faction", "geo", "Si trova a"],
    ["creature", "geo", "Si trova a"],
    ["item", "geo", "Si trova a"],
    ["quest", "geo", "Si trova a"],
    ["event", "geo", "Si trova a"],
    ["character", "item", "Possiede"],
    ["faction", "item", "Custodisce"],
    ["character", "quest", "Coinvolto in"],
    ["faction", "quest", "Coinvolto in"],
    ["character", "event", "Coinvolto in"],
    ["faction", "event", "Coinvolto in"],
    ["item", "quest", "Obiettivo di"],
    ["creature", "quest", "Coinvolto in"],
    ["character", "chronicle", "Apparso in"],
    ["faction", "chronicle", "Apparso in"],
    ["item", "chronicle", "Apparso in"],
    ["creature", "chronicle", "Apparso in"],
    ["geo", "chronicle", "Apparso in"],
    ["quest", "chronicle", "Apparso in"],
    ["character", "session", "Apparso in"],
  ];
  for (const [first, second, label] of rules) {
    if (isKind(a, first) && isKind(b, second)) return { from: a, to: b, label };
    if (isKind(b, first) && isKind(a, second)) return { from: b, to: a, label };
  }
  return { from: a, to: b, label: "Collegato a" };
}

/* ------------------------------------------------------------------ */
/* Nomi scritti nel testo                                              */
/* ------------------------------------------------------------------ */

/** Toglie accenti e maiuscole carattere per carattere (stessa lunghezza). */
export function fold(text: string): string {
  let result = "";
  for (const char of text.normalize("NFC")) {
    const base = char.normalize("NFD").replace(/[̀-ͯ]/g, "");
    result += (base.length === char.length ? base : char).toLowerCase();
  }
  return result;
}

const STOP = new Set([
  "il", "lo", "la", "i", "gli", "le", "un", "uno", "una", "di", "del", "della",
  "dei", "degli", "delle", "da", "dal", "dalla", "in", "nel", "nella", "con",
  "su", "sul", "per", "tra", "fra", "e", "ed", "o", "a", "al", "alla", "the",
  "of", "de",
]);

/** Parole troppo comuni perché un nome di una sola parola sia un indizio. */
const COMMON = new Set([
  "porto", "torre", "lago", "bosco", "fiume", "monte", "casa", "tempio",
  "taverna", "mercato", "piazza", "strada", "foresta", "palazzo", "castello",
  "villaggio", "citta", "regno", "isola", "grotta", "ponte", "faro", "nave",
  "luna", "sole", "notte", "fuoco", "acqua", "terra", "ombra", "sangue",
  "pozione", "anello", "spada", "libro", "chiave", "gilda", "chiesa",
  "capitano", "governatore", "mercante", "guardia", "re", "regina",
]);

interface NamePattern {
  node: number;
  tokens: string[];
  strength: number;
}

const tokensOf = (text: string) => fold(text).match(/[a-z0-9]+/g) ?? [];

function namePatterns(model: GraphModel): Map<string, NamePattern[]> {
  const byFirst = new Map<string, NamePattern[]>();
  model.nodes.forEach((node, v) => {
    const tokens = tokensOf(node.name);
    const meaningful = tokens.filter((token) => !STOP.has(token));
    if (meaningful.length === 0) return;
    let strength: number;
    if (meaningful.length >= 2) strength = 0.78;
    else {
      const only = meaningful[0];
      if (only.length < 4 || COMMON.has(only)) return;
      strength = only.length >= 6 ? 0.66 : 0.55;
    }
    const first = tokens[0];
    if (!first) return;
    const list = byFirst.get(first) ?? [];
    list.push({ node: v, tokens, strength });
    byFirst.set(first, list);
  });
  return byFirst;
}

interface TextHit {
  count: number;
  snippet: string;
  strength: number;
}

function findNames(text: string, patterns: Map<string, NamePattern[]>): Map<number, TextHit> {
  const hits = new Map<number, TextHit>();
  if (!text) return hits;
  const original = text.normalize("NFC");
  const folded = fold(original);
  const tokens: { value: string; start: number; end: number }[] = [];
  for (const match of folded.matchAll(/[a-z0-9]+/g)) {
    tokens.push({ value: match[0], start: match.index!, end: match.index! + match[0].length });
  }
  for (let i = 0; i < tokens.length; i++) {
    const candidates = patterns.get(tokens[i].value);
    if (!candidates) continue;
    for (const pattern of candidates) {
      const length = pattern.tokens.length;
      if (i + length > tokens.length) continue;
      let ok = true;
      for (let k = 1; k < length; k++) {
        if (tokens[i + k].value !== pattern.tokens[k]) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const hit = hits.get(pattern.node);
      if (hit) hit.count++;
      else
        hits.set(pattern.node, {
          count: 1,
          strength: pattern.strength,
          snippet: snippetOf(original, tokens[i].start, tokens[i + length - 1].end),
        });
    }
  }
  return hits;
}

function snippetOf(text: string, start: number, end: number): string {
  const from = Math.max(0, start - 50);
  const to = Math.min(text.length, end + 50);
  const body = text.slice(from, to).replace(/\s+/g, " ").trim();
  return `${from > 0 ? "…" : ""}${body}${to < text.length ? "…" : ""}`;
}

/* ------------------------------------------------------------------ */

const PLAUSIBLE: [Kind, Kind][] = [
  ["character", "faction"],
  ["character", "character"],
  ["character", "geo"],
  ["faction", "geo"],
  ["faction", "faction"],
  ["character", "quest"],
  ["character", "item"],
  ["quest", "geo"],
  ["creature", "geo"],
];

function plausiblePair(a: GraphNode, b: GraphNode): boolean {
  return PLAUSIBLE.some(
    ([first, second]) =>
      (isKind(a, first) && isKind(b, second)) || (isKind(b, first) && isKind(a, second))
  );
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export function buildSuggestions(model: GraphModel, limit = 60): Suggestion[] {
  // Collegate «davvero»: relazione, gerarchia, possesso (non la sola citazione).
  const linked = new Set<string>();
  for (const edge of model.edges) {
    if (edge.source !== "mention") linked.add(pairKey(edge.from, edge.to));
  }
  const byPair = new Map<string, Suggestion>();
  const offer = (suggestion: Suggestion) => {
    const pair = pairKey(suggestion.fromId, suggestion.toId);
    const current = byPair.get(pair);
    if (!current) {
      byPair.set(pair, suggestion);
      return;
    }
    if (current.basis === suggestion.basis) return;
    // Indizi indipendenti sulla stessa coppia rafforzano la proposta.
    const confidence = Math.min(0.95, Math.max(current.confidence, suggestion.confidence) + 0.08);
    const [main, extra] =
      suggestion.confidence > current.confidence ? [suggestion, current] : [current, suggestion];
    byPair.set(pair, {
      ...main,
      confidence,
      level: levelOf(confidence),
      evidence: [...main.evidence, ...extra.evidence],
      reason: `${main.reason} Inoltre, ${lowerFirst(extra.reason)}`,
    });
  };

  // 1. Citazioni @ senza relazione.
  for (const edge of model.edges) {
    if (edge.source !== "mention" || linked.has(pairKey(edge.from, edge.to))) continue;
    const a = model.nodeById.get(edge.from)!;
    const b = model.nodeById.get(edge.to)!;
    const proposal = proposeLabel(a, b);
    offer({
      id: `s:${pairKey(a.id, b.id)}`,
      fromId: proposal.from.id,
      toId: proposal.to.id,
      label: proposal.label,
      basis: "mention",
      reason: `${a.name} cita ${b.name} con @ nel testo, ma fra loro non c'è una relazione.`,
      evidence: [`Citazione @${b.name} nella descrizione di ${a.name}`],
      confidence: 0.88,
      level: "alta",
    });
  }

  // 2. Nomi scritti nel testo di un'altra voce.
  const patterns = namePatterns(model);
  for (const node of model.nodes) {
    const ownName = fold(node.name);
    for (const [target, hit] of findNames(node.text, patterns)) {
      const other = model.nodes[target];
      if (other.id === node.id || linked.has(pairKey(node.id, other.id))) continue;
      // Un nome contenuto nel proprio (es. «Vyones» in «Porto di Vyones»).
      if (ownName.includes(fold(other.name))) continue;
      const confidence = Math.min(0.85, hit.strength + Math.min(0.1, (hit.count - 1) * 0.05));
      const proposal = proposeLabel(node, other);
      offer({
        id: `s:${pairKey(node.id, other.id)}`,
        fromId: proposal.from.id,
        toId: proposal.to.id,
        label: proposal.label,
        basis: "name-in-text",
        reason: `Il nome «${other.name}» compare ${hit.count > 1 ? `${hit.count} volte ` : ""}nel testo di ${node.name}.`,
        evidence: [`${TYPE_NAME[node.type].one} «${node.name}»: “${hit.snippet}”`],
        confidence,
        level: levelOf(confidence),
      });
    }
  }

  // 3. Vicini in comune fra coppie plausibili.
  const pairs = sharedNeighborPairs(model, (node) => node.type !== "world" && node.type !== "region")
    .filter((pair) => pair.shared.length >= 2)
    .slice(0, model.nodes.length * 2);
  for (const pair of pairs) {
    const a = model.nodes[pair.a];
    const b = model.nodes[pair.b];
    if (!plausiblePair(a, b) || linked.has(pairKey(a.id, b.id))) continue;
    const shared = pair.shared.map((x) => model.nodes[x]);
    const confidence = Math.min(0.62, 0.22 + shared.length * 0.08 + pair.score * 0.04);
    const proposal = proposeLabel(a, b);
    const names = shared.slice(0, 3).map((node) => node.name).join(", ");
    offer({
      id: `s:${pairKey(a.id, b.id)}`,
      fromId: proposal.from.id,
      toId: proposal.to.id,
      label: proposal.label,
      basis: "shared-neighbors",
      reason: `Condividono ${shared.length} legami (${names}${shared.length > 3 ? "…" : ""}) ma non sono collegati fra loro.`,
      evidence: shared.map((node) => `In comune: ${node.name} (${TYPE_NAME[node.type].one})`),
      confidence,
      level: levelOf(confidence),
    });
  }

  return [...byPair.values()]
    .sort((p, q) => q.confidence - p.confidence)
    .slice(0, limit);
}
