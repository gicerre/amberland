"use client";

import { ArrowRight, ChevronDown, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import type { Analysis } from "../engine/analyze";
import type { Insight, InsightCategory } from "../engine/insights";
import type { Suggestion } from "../engine/suggestions";
import { pairKey } from "../model/build";
import type { GraphModel } from "../model/types";
import { TextAction } from "./entity-panel";
import { CategoryGlyph } from "./glyphs";
import { CertaintyBadge, Chip, ConfidenceBadge, EmptyState, Panel } from "./map-ui";

/* ============================================================
 * Pannello Analisi: insight ordinati per priorità e suggerimenti di
 * collegamento. Ogni voce è cliccabile: la mappa centra, evidenzia e
 * spiega. Le ipotesi sono sempre marcate come tali.
 * ============================================================ */

export const CATEGORY_LABEL: Record<InsightCategory, string> = {
  central: "Entità centrali",
  connections: "Connessioni interessanti",
  patterns: "Schemi ricorrenti",
  communities: "Gruppi e comunità",
  paths: "Percorsi significativi",
  anomalies: "Anomalie",
  isolated: "Entità isolate",
};

const CATEGORY_ORDER: InsightCategory[] = [
  "central",
  "connections",
  "patterns",
  "communities",
  "paths",
  "anomalies",
  "isolated",
];

interface InsightsPanelProps {
  model: GraphModel;
  analysis: Analysis | null;
  computing: boolean;
  activeId: string | null;
  seen: Set<string>;
  ignored: Set<string>;
  isMaster: boolean;
  tab: "insights" | "suggestions";
  onTab(tab: "insights" | "suggestions"): void;
  onClose(): void;
  onInsight(insight: Insight): void;
  onExamine(suggestion: Suggestion): void;
  onAccept(suggestion: Suggestion): void;
  onIgnore(suggestion: Suggestion): void;
  onRestoreIgnored(): void;
}

export function InsightsPanel(props: InsightsPanelProps) {
  const { analysis } = props;
  const [category, setCategory] = useState<InsightCategory | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const counts = useMemo(() => {
    const map = new Map<InsightCategory, number>();
    for (const insight of analysis?.insights ?? []) {
      map.set(insight.category, (map.get(insight.category) ?? 0) + 1);
    }
    return map;
  }, [analysis]);

  const insights = useMemo(
    () =>
      (analysis?.insights ?? [])
        .filter((insight) => !category || insight.category === category)
        .sort((a, b) => b.priority - a.priority),
    [analysis, category]
  );

  const suggestions = useMemo(
    () =>
      (analysis?.suggestions ?? []).filter(
        (suggestion) => !props.ignored.has(pairKey(suggestion.fromId, suggestion.toId))
      ),
    [analysis, props.ignored]
  );
  const ignoredCount = (analysis?.suggestions.length ?? 0) - suggestions.length;

  return (
    <Panel
      side="left"
      onClose={props.onClose}
      title="Analisi del mondo"
      subtitle={
        analysis
          ? `${analysis.insights.length} insight · ${suggestions.length} suggerimenti · ${analysis.durationMs} ms`
          : "Analisi in corso…"
      }
    >
      <div
        role="tablist"
        aria-label="Sezioni dell'analisi"
        className="flex gap-1 border-b border-hairline px-3 pt-2"
      >
        {(
          [
            ["insights", "Insight"],
            ["suggestions", "Legami suggeriti"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            role="tab"
            type="button"
            aria-selected={props.tab === value}
            onClick={() => props.onTab(value)}
            className={cn(
              "-mb-px border-b-2 px-3 pb-2 text-[13px] transition-colors",
              props.tab === value
                ? "border-gold text-parchment"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {!analysis ? (
        <div className="flex flex-1 items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          Analizzo il grafo…
        </div>
      ) : props.tab === "insights" ? (
        <>
          <div className="flex gap-1.5 overflow-x-auto border-b border-hairline px-3 py-2.5 [scrollbar-width:none]">
            <Chip active={category === null} onClick={() => setCategory(null)} className="shrink-0">
              Tutti <span className="tabular-nums opacity-70">{analysis.insights.length}</span>
            </Chip>
            {CATEGORY_ORDER.filter((item) => counts.has(item)).map((item) => (
              <Chip
                key={item}
                active={category === item}
                onClick={() => setCategory(category === item ? null : item)}
                className="shrink-0"
              >
                {CATEGORY_LABEL[item]}{" "}
                <span className="tabular-nums opacity-70">{counts.get(item)}</span>
              </Chip>
            ))}
          </div>
          <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain px-3 py-3">
            {insights.length === 0 ? <EmptyState>Nessun insight in questa categoria.</EmptyState> : null}
            {insights.map((insight) => {
              const open = expanded === insight.id;
              return (
                <li key={insight.id}>
                  <div
                    className={cn(
                      "rounded-lg border transition-colors",
                      props.activeId === insight.id
                        ? "border-gold/50 bg-gold/[0.05]"
                        : "border-hairline hover:border-hairline-strong"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => props.onInsight(insight)}
                      className="block w-full rounded-lg px-3 pt-2.5 pb-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
                    >
                      <span className="mb-1.5 flex items-center gap-2">
                        <Priority value={insight.priority} />
                        <CertaintyBadge certainty={insight.certainty} />
                        {!props.seen.has(insight.id) ? (
                          <span
                            className="ml-auto rounded bg-gold/15 px-1.5 text-[10px] font-medium text-gold"
                            title="Emerso dall'ultima visita"
                          >
                            Nuovo
                          </span>
                        ) : null}
                      </span>
                      <span className="block text-[13.5px] leading-snug text-parchment">
                        {insight.title}
                      </span>
                      <span className="mt-1 block text-[12.5px] leading-snug text-muted-foreground">
                        {insight.detail}
                      </span>
                    </button>
                    {insight.evidence.length > 0 ? (
                      <div className="px-3 pb-2">
                        <button
                          type="button"
                          aria-expanded={open}
                          onClick={() => setExpanded(open ? null : insight.id)}
                          className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground"
                        >
                          <ChevronDown
                            className={cn("size-3 transition-transform", open && "rotate-180")}
                            aria-hidden
                          />
                          Prove dai dati ({insight.evidence.length})
                        </button>
                        {open ? (
                          <ul className="mt-1.5 space-y-1 border-l border-hairline pl-3">
                            {insight.evidence.map((line, i) => (
                              <li key={i} className="text-[12px] leading-snug text-foreground/80">
                                {line}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3">
          <p className="mb-3 rounded-lg border border-hairline px-3 py-2 text-[12px] leading-snug text-muted-foreground">
            Ipotesi ricavate da citazioni, nomi presenti nei testi e voci in comune. Nessuna diventa
            un legame finché {props.isMaster ? "non la confermi tu" : "il Master non la conferma"}.
          </p>
          {suggestions.length === 0 ? <EmptyState>Nessun suggerimento da mostrare.</EmptyState> : null}
          <ul className="space-y-2">
            {suggestions.map((suggestion) => {
              const from = props.model.nodeById.get(suggestion.fromId);
              const to = props.model.nodeById.get(suggestion.toId);
              if (!from || !to) return null;
              const open = expanded === suggestion.id;
              return (
                <li
                  key={suggestion.id}
                  className="rounded-lg border border-dashed border-hairline-strong px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px]">
                    <CategoryGlyph type={from.type} size={12} />
                    <span className="text-parchment">{from.name}</span>
                    <ArrowRight className="size-3 text-muted-foreground" aria-hidden />
                    <span className="text-muted-foreground italic">{suggestion.label}</span>
                    <ArrowRight className="size-3 text-muted-foreground" aria-hidden />
                    <CategoryGlyph type={to.type} size={12} />
                    <span className="text-parchment">{to.name}</span>
                  </div>
                  <p className="mt-1.5 text-[12px] leading-snug text-muted-foreground">
                    {suggestion.reason}
                  </p>
                  {suggestion.evidence.length > 0 ? (
                    <>
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setExpanded(open ? null : suggestion.id)}
                        className="mt-1 inline-flex items-center gap-1 text-[11.5px] text-muted-foreground hover:text-foreground"
                      >
                        <ChevronDown
                          className={cn("size-3 transition-transform", open && "rotate-180")}
                          aria-hidden
                        />
                        Elementi a supporto ({suggestion.evidence.length})
                      </button>
                      {open ? (
                        <ul className="mt-1.5 space-y-1 border-l border-hairline pl-3">
                          {suggestion.evidence.map((line, i) => (
                            <li key={i} className="font-lore text-[13px] leading-snug text-foreground/80">
                              {line}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </>
                  ) : null}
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
          {ignoredCount > 0 ? (
            <button
              type="button"
              onClick={props.onRestoreIgnored}
              className="mt-3 w-full rounded-md py-2 text-center text-[12px] text-muted-foreground hover:text-foreground"
            >
              Ripristina {ignoredCount}{" "}
              {ignoredCount === 1 ? "suggerimento ignorato" : "suggerimenti ignorati"}
            </button>
          ) : null}
        </div>
      )}
      {props.computing && analysis ? (
        <p className="border-t border-hairline px-4 py-1.5 text-[11px] text-muted-foreground">
          Aggiornamento dell&apos;analisi in corso…
        </p>
      ) : null}
    </Panel>
  );
}

function Priority({ value }: { value: number }) {
  const level = value >= 70 ? 3 : value >= 45 ? 2 : 1;
  const label = level === 3 ? "Priorità alta" : level === 2 ? "Priorità media" : "Priorità bassa";
  return (
    <span className="inline-flex items-end gap-px" title={label} aria-label={label} role="img">
      {[1, 2, 3].map((bar) => (
        <span
          key={bar}
          className={cn("w-[3px] rounded-sm", bar <= level ? "bg-gold/80" : "bg-hairline-strong")}
          style={{ height: 4 + bar * 3 }}
        />
      ))}
    </span>
  );
}
