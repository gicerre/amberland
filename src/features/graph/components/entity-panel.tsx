"use client";

import {
  ArrowLeft,
  ArrowRight,
  Crosshair,
  ExternalLink,
  EyeOff,
  GitBranch,
  Lightbulb,
  Pencil,
  Pin,
  PinOff,
  Route,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";

import { FantasyImage } from "@/components/shared/fantasy-image";
import { ENTITY_REGISTRY } from "@/features/entities/registry";
import { cn } from "@/lib/utils";

import type { Analysis } from "../engine/analyze";
import type { Insight } from "../engine/insights";
import type { Suggestion } from "../engine/suggestions";
import { CATEGORY_STYLE, FAMILY_ORDER, FAMILY_STYLE, SOURCE_LABEL } from "../model/style";
import type { EdgeFamily, GraphEdge, GraphModel, GraphNode } from "../model/types";
import { statusColor } from "../view/scene";
import { CategoryGlyph, FamilyStroke } from "./glyphs";
import { CertaintyBadge, ConfidenceBadge, Panel, SectionTitle } from "./map-ui";

/* ============================================================
 * Pannello dell'entità selezionata: riusa i dati già caricati (niente
 * nuove query) e rimanda alla scheda del portale per tutto il resto.
 * ============================================================ */

interface LinkRow {
  edge: GraphEdge;
  other: GraphNode;
  outgoing: boolean;
}

interface EntityPanelProps {
  node: GraphNode;
  model: GraphModel;
  analysis: Analysis | null;
  visible: Set<string>;
  isMaster: boolean;
  pinned: boolean;
  insights: Insight[];
  suggestions: Suggestion[];
  focusDepth: 1 | 2 | 3 | null;
  canGoBack: boolean;
  onClose(): void;
  onSelect(id: string): void;
  onPreview(ids: string[] | null): void;
  onFocus(depth: 1 | 2 | 3 | null): void;
  onPathFrom(id: string): void;
  onTogglePin(): void;
  onCenter(): void;
  onEdit(): void;
  onInsight(insight: Insight): void;
  onExamine(suggestion: Suggestion): void;
  onAccept(suggestion: Suggestion): void;
  onIgnore(suggestion: Suggestion): void;
  onBack(): void;
}

/** Tipi che si modificano dentro la propria scheda (Codex, Libro). */
const EDIT_IN_PAGE = new Set(["character", "chronicle"]);

const TEXT_LIMIT = 320;

export function EntityPanel(props: EntityPanelProps) {
  const { node, model, analysis } = props;
  const config = ENTITY_REGISTRY[node.type];
  const style = CATEGORY_STYLE[node.type];
  const metrics = analysis?.metrics[node.id];
  const community =
    metrics && metrics.community >= 0 ? analysis?.communities[metrics.community] : null;
  const [showAllText, setShowAllText] = useState(false);

  const links = useMemo(() => {
    const grouped = new Map<EdgeFamily, LinkRow[]>();
    const index = model.index.get(node.id);
    if (index === undefined) return grouped;
    for (const e of model.incident[index]) {
      const edge = model.edges[e];
      const outgoing = edge.from === node.id;
      const other = model.nodeById.get(outgoing ? edge.to : edge.from);
      if (!other) continue;
      const list = grouped.get(edge.family) ?? [];
      list.push({ edge, other, outgoing });
      grouped.set(edge.family, list);
    }
    for (const list of grouped.values()) {
      list.sort((a, b) => a.other.name.localeCompare(b.other.name, "it"));
    }
    return grouped;
  }, [model, node.id]);

  const rows = [...links.values()].flat();
  const hiddenLinks = rows.filter((row) => !props.visible.has(row.other.id)).length;

  // Voci a due passi non collegate direttamente, per numero di intermediari.
  const indirect = useMemo(() => {
    const v = model.index.get(node.id);
    if (v === undefined) return [];
    const direct = new Set(model.neighbors[v]);
    const via = new Map<number, number[]>();
    for (const w of model.neighbors[v]) {
      for (const x of model.neighbors[w]) {
        if (x === v || direct.has(x)) continue;
        const list = via.get(x) ?? [];
        list.push(w);
        via.set(x, list);
      }
    }
    const relevance = (id: string) => analysis?.metrics[id]?.relevance ?? 0;
    return [...via.entries()]
      .map(([x, middles]) => ({
        node: model.nodes[x],
        via: middles.map((m) => model.nodes[m]),
      }))
      .sort((a, b) => b.via.length - a.via.length || relevance(b.node.id) - relevance(a.node.id))
      .slice(0, 6);
  }, [model, node.id, analysis]);

  const text = node.text.trim();
  const excerpt =
    showAllText || text.length <= TEXT_LIMIT ? text : `${text.slice(0, TEXT_LIMIT - 20).trimEnd()}…`;

  const secondaryButton =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-hairline-strong px-3 text-sm text-foreground/85 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60";

  return (
    <Panel
      side="right"
      onClose={props.onClose}
      title={
        <span className="flex items-center gap-2">
          <CategoryGlyph type={node.type} size={16} />
          <span className="truncate">{node.name}</span>
        </span>
      }
      subtitle={
        <span className="flex flex-wrap items-center gap-x-1.5">
          <span style={{ color: style.color }}>{config.label}</span>
          {node.subtitle ? <span>· {node.subtitle}</span> : null}
        </span>
      }
      headerExtra={
        props.canGoBack ? (
          <button
            type="button"
            onClick={props.onBack}
            title="Torna alla voce precedente (Alt + ←)"
            aria-label="Torna alla voce precedente"
            className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
          >
            <ArrowLeft className="size-4" />
          </button>
        ) : null
      }
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {node.imageUrl ? (
          <FantasyImage
            src={node.imageUrl}
            alt={node.name}
            className="aspect-[2/1] w-full border-b border-hairline"
            sizes="360px"
            maxWidth={720}
            fallbackIcon={config.icon}
          />
        ) : null}

        <div className="space-y-5 px-4 py-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {node.status ? (
              <span
                className="inline-flex items-center gap-1.5 rounded border border-hairline-strong px-1.5 py-px text-[11px]"
                style={{ color: statusColor(`${node.type}:${node.status.value}`) }}
              >
                <span className="size-1.5 rounded-full bg-current" aria-hidden />
                {node.status.label}
              </span>
            ) : null}
            {node.hidden ? (
              <span className="inline-flex items-center gap-1 rounded border border-hairline-strong px-1.5 py-px text-[11px] text-muted-foreground">
                <EyeOff className="size-3" aria-hidden /> Nascosta ai giocatori
              </span>
            ) : null}
            {node.partyMember ? (
              <span className="rounded border border-gold/40 px-1.5 py-px text-[11px] text-gold">
                Party
              </span>
            ) : null}
            {metrics?.bridge ? (
              <span
                className="rounded border border-gold/40 px-1.5 py-px text-[11px] text-gold"
                title="Senza questa voce alcune parti del mondo resterebbero scollegate."
              >
                Nodo ponte
              </span>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Link
              href={`/entita/${node.id}`}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-gold px-3 text-sm font-semibold text-[#0a0c10] hover:bg-gold-bright focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
            >
              <ExternalLink className="size-4" aria-hidden /> Apri scheda
            </Link>
            {props.isMaster && EDIT_IN_PAGE.has(node.type) ? (
              <Link
                href={`/entita/${node.id}`}
                className={secondaryButton}
                title="Questa voce si modifica direttamente nella sua scheda"
              >
                <Pencil className="size-4" aria-hidden /> Modifica
              </Link>
            ) : props.isMaster ? (
              <button type="button" onClick={props.onEdit} className={secondaryButton}>
                <Pencil className="size-4" aria-hidden /> Modifica
              </button>
            ) : (
              <button type="button" onClick={props.onCenter} className={secondaryButton}>
                <Crosshair className="size-4" aria-hidden /> Centra
              </button>
            )}
          </div>

          <div>
            <SectionTitle>Esplora da qui</SectionTitle>
            <div className="flex flex-wrap items-center gap-1.5">
              <div
                role="group"
                aria-label="Profondità del focus"
                className="inline-flex items-center rounded-md border border-hairline p-0.5"
              >
                <span className="px-2 text-[12px] text-muted-foreground">Focus</span>
                {([1, 2, 3] as const).map((depth) => (
                  <button
                    key={depth}
                    type="button"
                    aria-pressed={props.focusDepth === depth}
                    onClick={() => props.onFocus(props.focusDepth === depth ? null : depth)}
                    title={`Solo le voci entro ${depth} ${depth === 1 ? "passo" : "passi"}`}
                    className={cn(
                      "h-7 min-w-7 rounded px-1.5 text-[12.5px] tabular-nums",
                      props.focusDepth === depth
                        ? "bg-gold/15 text-gold"
                        : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                    )}
                  >
                    {depth}
                  </button>
                ))}
              </div>
              <SmallAction
                icon={Route}
                onClick={() => props.onPathFrom(node.id)}
                title="Cerca i percorsi da questa voce a un'altra"
              >
                Percorso
              </SmallAction>
              <SmallAction
                icon={props.pinned ? PinOff : Pin}
                onClick={props.onTogglePin}
                title={props.pinned ? "Lascia muovere il nodo" : "Blocca il nodo dov'è"}
              >
                {props.pinned ? "Sblocca" : "Blocca"}
              </SmallAction>
              {props.isMaster ? (
                <SmallAction icon={Crosshair} onClick={props.onCenter} title="Centra la mappa qui">
                  Centra
                </SmallAction>
              ) : null}
            </div>
          </div>

          {metrics ? (
            <dl className="grid grid-cols-3 gap-2 text-center">
              <Metric
                label="Legami"
                value={String(rows.length)}
                hint="Collegamenti registrati e strutturali di questa voce."
              />
              <Metric
                label="Influenza"
                value={`#${metrics.rankPageRank + 1}`}
                hint="Posizione per PageRank: collegata a voci a loro volta importanti."
              />
              <Metric
                label="Snodo"
                value={metrics.betweenness > 0 ? `#${metrics.rankBetweenness + 1}` : "—"}
                hint="Posizione per betweenness: quanto spesso sta sui percorsi più brevi fra le altre voci."
              />
            </dl>
          ) : null}
          {community && community.memberIds.length >= 3 ? (
            <p className="text-xs text-muted-foreground">
              Nel gruppo di <span className="text-foreground">{community.label}</span> ·{" "}
              {community.memberIds.length} voci
            </p>
          ) : null}

          {excerpt ? (
            <div>
              <p className="font-lore text-[14.5px] leading-relaxed whitespace-pre-line text-foreground/90">
                {excerpt}
              </p>
              {text.length > TEXT_LIMIT ? (
                <button
                  type="button"
                  className="mt-1 text-xs text-gold hover:underline"
                  onClick={() => setShowAllText((value) => !value)}
                >
                  {showAllText ? "Mostra meno" : "Leggi tutto"}
                </button>
              ) : null}
            </div>
          ) : null}

          <div>
            <SectionTitle>
              Legami{" "}
              <span className="ml-1 tracking-normal text-foreground/70 normal-case">{rows.length}</span>
            </SectionTitle>
            {rows.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nessun legame registrato.</p>
            ) : (
              <div className="space-y-3">
                {FAMILY_ORDER.filter((family) => links.has(family)).map((family) => (
                  <div key={family}>
                    <div className="mb-1 flex items-center gap-2 text-[12px] text-muted-foreground">
                      <FamilyStroke family={family} width={18} />
                      {FAMILY_STYLE[family].label}
                      <span className="tabular-nums">{links.get(family)!.length}</span>
                    </div>
                    <ul className="space-y-0.5">
                      {links.get(family)!.map(({ edge, other, outgoing }) => (
                        <li key={edge.id}>
                          <button
                            type="button"
                            onClick={() => props.onSelect(other.id)}
                            onMouseEnter={() => props.onPreview([node.id, other.id])}
                            onMouseLeave={() => props.onPreview(null)}
                            onFocus={() => props.onPreview([node.id, other.id])}
                            onBlur={() => props.onPreview(null)}
                            className={cn(
                              "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60",
                              !props.visible.has(other.id) && "opacity-55"
                            )}
                          >
                            <CategoryGlyph type={other.type} size={13} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13.5px] text-foreground">
                                {other.name}
                              </span>
                              <span className="flex items-center gap-1 text-[11.5px] text-muted-foreground">
                                {edge.directed ? (
                                  outgoing ? (
                                    <ArrowRight className="size-3" aria-label="verso" />
                                  ) : (
                                    <ArrowLeft className="size-3" aria-label="da" />
                                  )
                                ) : null}
                                <span className="truncate">
                                  {edge.label ||
                                    (edge.source === "relation"
                                      ? "Legame senza etichetta"
                                      : SOURCE_LABEL[edge.source])}
                                  {edge.past ? " · passato" : ""}
                                </span>
                              </span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {hiddenLinks > 0 ? (
                  <p className="text-[11.5px] text-muted-foreground">
                    {hiddenLinks === 1
                      ? "1 voce collegata è nascosta"
                      : `${hiddenLinks} voci collegate sono nascoste`}{" "}
                    da filtri o modalità (attenuate).
                  </p>
                ) : null}
              </div>
            )}
          </div>

          {indirect.length > 0 ? (
            <div>
              <SectionTitle>A due passi</SectionTitle>
              <ul className="space-y-0.5">
                {indirect.map(({ node: other, via }) => (
                  <li key={other.id}>
                    <button
                      type="button"
                      onClick={() => props.onSelect(other.id)}
                      onMouseEnter={() =>
                        props.onPreview([node.id, ...via.map((m) => m.id), other.id])
                      }
                      onMouseLeave={() => props.onPreview(null)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
                    >
                      <CategoryGlyph type={other.type} size={13} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px]">{other.name}</span>
                        <span className="block truncate text-[11.5px] text-muted-foreground">
                          tramite {via.slice(0, 3).map((m) => m.name).join(", ")}
                          {via.length > 3 ? ` e altri ${via.length - 3}` : ""}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {props.insights.length > 0 ? (
            <div>
              <SectionTitle>Schemi e insight</SectionTitle>
              <ul className="space-y-1.5">
                {props.insights.slice(0, 6).map((insight) => (
                  <li key={insight.id}>
                    <button
                      type="button"
                      onClick={() => props.onInsight(insight)}
                      className="w-full rounded-lg border border-hairline px-3 py-2 text-left hover:border-hairline-strong hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
                    >
                      <span className="mb-1 flex items-center gap-2">
                        <GitBranch className="size-3.5 text-muted-foreground" aria-hidden />
                        <CertaintyBadge certainty={insight.certainty} />
                      </span>
                      <span className="block text-[13px] leading-snug text-foreground">
                        {insight.title}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {props.suggestions.length > 0 ? (
            <div>
              <SectionTitle>Legami suggeriti</SectionTitle>
              <p className="mb-2 text-[11.5px] text-muted-foreground">
                Ipotesi dal testo e dalle voci in comune: non sono legami registrati finché non li
                confermi.
              </p>
              <ul className="space-y-2">
                {props.suggestions.slice(0, 5).map((suggestion) => {
                  const otherId = suggestion.fromId === node.id ? suggestion.toId : suggestion.fromId;
                  const other = model.nodeById.get(otherId);
                  if (!other) return null;
                  return (
                    <li
                      key={suggestion.id}
                      className="rounded-lg border border-dashed border-hairline-strong px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <Lightbulb className="size-3.5 text-muted-foreground" aria-hidden />
                        <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
                          {suggestion.label} ·{" "}
                          <span className="text-foreground">{other.name}</span>
                        </span>
                      </div>
                      <p className="mt-1 text-[11.5px] text-muted-foreground">{suggestion.reason}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <ConfidenceBadge level={suggestion.level} confidence={suggestion.confidence} />
                        <span className="flex-1" />
                        <TextAction onClick={() => props.onExamine(suggestion)}>Esamina</TextAction>
                        <TextAction onClick={() => props.onIgnore(suggestion)}>Ignora</TextAction>
                        {props.isMaster ? (
                          <TextAction strong onClick={() => props.onAccept(suggestion)}>
                            Crea…
                          </TextAction>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

export function TextAction({
  children,
  onClick,
  strong,
}: {
  children: ReactNode;
  onClick: () => void;
  strong?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded px-1 text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60",
        strong ? "font-medium text-gold hover:underline" : "text-muted-foreground hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}

function SmallAction({
  icon: Icon,
  children,
  onClick,
  title,
}: {
  icon: LucideIcon;
  children: ReactNode;
  onClick: () => void;
  title: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-hairline px-2.5 text-[12.5px] text-muted-foreground hover:border-hairline-strong hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
    >
      <Icon className="size-3.5" aria-hidden />
      {children}
    </button>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-lg border border-hairline px-2 py-2" title={hint}>
      <dt className="text-[10.5px] tracking-[0.12em] text-muted-foreground uppercase">{label}</dt>
      <dd className="mt-0.5 text-base font-semibold text-parchment tabular-nums">{value}</dd>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Selezione multipla                                                  */
/* ------------------------------------------------------------------ */

export function SelectionPanel({
  nodes,
  onClose,
  onSelect,
  onFocus,
  onPath,
  onFit,
  onRemove,
}: {
  nodes: GraphNode[];
  onClose(): void;
  onSelect(id: string): void;
  onFocus(): void;
  onPath(): void;
  onFit(): void;
  onRemove(id: string): void;
}) {
  return (
    <Panel
      side="right"
      onClose={onClose}
      title={`${nodes.length} voci selezionate`}
      subtitle="Maiusc + clic aggiunge o toglie; Maiusc + trascina seleziona un'area."
    >
      <div className="flex flex-wrap gap-1.5 border-b border-hairline px-4 py-3">
        <SmallAction icon={Crosshair} onClick={onFit} title="Inquadra le voci selezionate">
          Inquadra
        </SmallAction>
        <SmallAction
          icon={Waypoints}
          onClick={onFocus}
          title="Solo queste voci e i loro legami diretti"
        >
          Focus
        </SmallAction>
        {nodes.length >= 2 ? (
          <SmallAction icon={Route} onClick={onPath} title="Percorsi fra le prime due voci">
            Percorso fra le prime due
          </SmallAction>
        ) : null}
      </div>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 py-2">
        {nodes.map((node) => (
          <li key={node.id} className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onSelect(node.id)}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-surface-2"
            >
              <CategoryGlyph type={node.type} size={13} />
              <span className="truncate text-[13.5px]">{node.name}</span>
            </button>
            <button
              type="button"
              onClick={() => onRemove(node.id)}
              aria-label={`Togli ${node.name} dalla selezione`}
              className="rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            >
              Togli
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

