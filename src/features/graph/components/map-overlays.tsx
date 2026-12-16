"use client";

import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronDown,
  EyeOff,
  Pause,
  Pin,
  Play,
  Search,
  X,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ENTITY_REGISTRY, RELATION_LABEL_SUGGESTIONS } from "@/features/entities/registry";
import { cn } from "@/lib/utils";
import type { EntityType } from "@/types/entities";

import type { Insight } from "../engine/insights";
import { fold, type Suggestion } from "../engine/suggestions";
import { CATEGORY_STYLE, FAMILY_ORDER, FAMILY_STYLE, SOURCE_LABEL } from "../model/style";
import type { EdgeFamily, GraphEdge, GraphModel, GraphNode } from "../model/types";
import { MODE_ORDER, MODES, type Focus, type MapMode } from "../view/scene";
import { CategoryGlyph, FamilyStroke } from "./glyphs";
import { CertaintyBadge, ConfidenceBadge } from "./map-ui";

/* ============================================================
 * Elementi sovrapposti alla mappa: ricerca, modalità, legenda,
 * tooltip, barre contestuali e conferma dei legami suggeriti.
 * ============================================================ */

/* ------------------------------------------------------------------ */
/* Ricerca                                                             */
/* ------------------------------------------------------------------ */

export function MapSearch({
  model,
  visible,
  onPick,
  inputRef,
}: {
  model: GraphModel;
  visible: Set<string>;
  onPick(id: string): void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);

  const results = useMemo(() => {
    const q = fold(query.trim());
    if (!q) return [];
    // Una categoria nominata («fazioni», «quest»…) elenca le sue voci.
    const types = (Object.keys(ENTITY_REGISTRY) as EntityType[]).filter((type) => {
      const config = ENTITY_REGISTRY[type];
      return fold(config.plural).startsWith(q) || fold(config.label).startsWith(q);
    });
    const scored: { node: GraphNode; score: number }[] = [];
    for (const node of model.nodes) {
      const name = fold(node.name);
      let score = -1;
      if (name.startsWith(q)) score = 3;
      else if (name.split(/\s+/).some((word) => word.startsWith(q))) score = 2;
      else if (name.includes(q)) score = 1;
      else if (types.includes(node.type)) score = 0.5;
      if (score >= 0) scored.push({ node, score });
    }
    return scored
      .sort((a, b) => b.score - a.score || a.node.name.localeCompare(b.node.name, "it"))
      .slice(0, 14)
      .map((item) => item.node);
  }, [model, query]);

  const pick = (id: string) => {
    onPick(id);
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
  };

  return (
    <div className="relative min-w-0 flex-1 sm:max-w-xs">
      <Search
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-expanded={open && results.length > 0}
        aria-controls="map-search-results"
        aria-autocomplete="list"
        aria-label="Cerca una voce per nome o categoria (tasto /)"
        placeholder="Cerca per nome o categoria…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setCursor(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setCursor((value) => Math.min(value + 1, results.length - 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setCursor((value) => Math.max(value - 1, 0));
          } else if (event.key === "Enter" && results[cursor]) {
            event.preventDefault();
            pick(results[cursor].id);
          } else if (event.key === "Escape") {
            setQuery("");
            inputRef.current?.blur();
          }
        }}
        className="h-9 w-full rounded-lg border border-hairline bg-surface-1/70 pr-3 pl-8 text-[13.5px] text-foreground placeholder:text-muted-foreground/70 focus-visible:border-gold/40 focus-visible:ring-2 focus-visible:ring-gold/30 focus-visible:outline-none"
      />
      {open && results.length > 0 ? (
        <ul
          id="map-search-results"
          role="listbox"
          className="glass elev-3 absolute top-full right-0 left-0 z-30 mt-1.5 max-h-[60vh] min-w-64 overflow-y-auto rounded-xl p-1"
        >
          {results.map((node, i) => (
            <li key={node.id} role="option" aria-selected={i === cursor}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(node.id)}
                onMouseEnter={() => setCursor(i)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left",
                  i === cursor && "bg-surface-2"
                )}
              >
                <CategoryGlyph type={node.type} size={15} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] text-foreground">{node.name}</span>
                  <span className="block truncate text-[11.5px] text-muted-foreground">
                    {ENTITY_REGISTRY[node.type].label}
                    {node.subtitle ? ` · ${node.subtitle}` : ""}
                  </span>
                </span>
                {!visible.has(node.id) ? (
                  <EyeOff
                    className="size-3.5 text-muted-foreground"
                    aria-label="Nascosta dalla vista corrente"
                  />
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modalità                                                            */
/* ------------------------------------------------------------------ */

export function ModeSwitch({ mode, onMode }: { mode: MapMode; onMode(mode: MapMode): void }) {
  return (
    <>
      {/* Schermi larghi: segmenti */}
      <div
        role="radiogroup"
        aria-label="Modalità della mappa"
        className="hidden items-center gap-0.5 rounded-lg border border-hairline p-0.5 2xl:flex"
      >
        {MODE_ORDER.map((value, i) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            title={`${MODES[value].hint} (tasto ${i + 1})`}
            onClick={() => onMode(value)}
            className={cn(
              "h-8 rounded-md px-2.5 text-[12.5px] transition-colors focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:outline-none",
              mode === value
                ? "bg-surface-3 text-gold"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {MODES[value].label}
          </button>
        ))}
      </div>
      {/* Altrove: menu con descrizioni */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-hairline px-2.5 text-[13px] text-foreground hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:outline-none 2xl:hidden"
            aria-label={`Modalità: ${MODES[mode].label}. Cambia modalità`}
          >
            <span className="hidden text-muted-foreground sm:inline">Modalità</span>
            <span className="text-gold">{MODES[mode].label}</span>
            <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-80">
          <DropdownMenuRadioGroup value={mode} onValueChange={(value) => onMode(value as MapMode)}>
            {MODE_ORDER.map((value, i) => (
              <DropdownMenuRadioItem key={value} value={value} className="items-start py-2">
                <span>
                  <span className="block text-[13px]">
                    {MODES[value].label}{" "}
                    <kbd className="ml-1 text-[10.5px] text-muted-foreground">{i + 1}</kbd>
                  </span>
                  <span className="block text-[11.5px] leading-snug text-muted-foreground">
                    {MODES[value].hint}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Legenda                                                             */
/* ------------------------------------------------------------------ */

const legendHeading =
  "mb-2 text-[11px] font-semibold tracking-[0.14em] text-muted-foreground uppercase";

export function Legend({
  model,
  isMaster,
  analytic,
  palette,
  onClose,
}: {
  model: GraphModel;
  isMaster: boolean;
  analytic: boolean;
  palette: Partial<Record<EntityType, string>>;
  onClose(): void;
}) {
  const types = useMemo(() => {
    const counts = new Map<EntityType, number>();
    for (const node of model.nodes) counts.set(node.type, (counts.get(node.type) ?? 0) + 1);
    return [...counts.entries()];
  }, [model]);
  const families = useMemo(() => {
    const counts = new Map<EdgeFamily, number>();
    for (const edge of model.edges) counts.set(edge.family, (counts.get(edge.family) ?? 0) + 1);
    return FAMILY_ORDER.filter((family) => counts.has(family)).map(
      (family) => [family, counts.get(family)!] as const
    );
  }, [model]);

  return (
    <div className="glass elev-3 pointer-events-auto absolute bottom-14 left-3 z-20 max-h-[calc(100%-8rem)] w-[min(560px,calc(100%-1.5rem))] overflow-y-auto rounded-xl p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-heading text-[14px] tracking-wide text-parchment">Legenda</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Chiudi legenda"
          className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <p className={legendHeading}>Categorie · forma e colore</p>
          <ul className="space-y-1">
            {types.map(([type, count]) => (
              <li key={type} className="flex items-center gap-2 text-[12.5px]">
                <CategoryGlyph type={type} size={15} color={palette[type]} />
                <span className="flex-1 text-foreground">{ENTITY_REGISTRY[type].plural}</span>
                <span className="text-muted-foreground tabular-nums">{count}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className={legendHeading}>Legami · tratto e colore</p>
          <ul className="space-y-1">
            {families.map(([family, count]) => (
              <li
                key={family}
                className="flex items-center gap-2 text-[12.5px]"
                title={FAMILY_STYLE[family].hint}
              >
                <FamilyStroke family={family} />
                <span className="flex-1 text-foreground">{FAMILY_STYLE[family].label}</span>
                <span className="text-muted-foreground tabular-nums">{count}</span>
              </li>
            ))}
          </ul>
          <p className={cn(legendHeading, "mt-4")}>Segnali</p>
          <ul className="space-y-1.5 text-[12px] text-muted-foreground">
            <li className="flex items-center gap-2">
              <ArrowRight className="size-3.5 text-foreground" aria-hidden /> Verso del legame:
              «da → etichetta → a»
            </li>
            <li className="flex items-center gap-2">
              <span className="h-px w-4 bg-foreground/30" aria-hidden /> Linea tenue: legame
              passato («ex»)
            </li>
            <li className="flex items-center gap-2">
              <span className="size-3 rounded-full ring-2 ring-gold" aria-hidden /> Voce
              selezionata
            </li>
            {isMaster ? (
              <li className="flex items-center gap-2">
                <span
                  className="size-3 rounded-full border border-dashed border-foreground/70"
                  aria-hidden
                />{" "}
                Bordo tratteggiato: nascosta ai giocatori
              </li>
            ) : null}
            {analytic ? (
              <>
                <li className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full bg-gold" aria-hidden /> Nodo ponte: senza
                  di lui il mondo si spezza
                </li>
                <li className="flex items-center gap-2">
                  <span className="size-2.5 rotate-45 bg-[#E06A5E]" aria-hidden /> Anomalia da
                  verificare
                </li>
              </>
            ) : null}
            <li className="flex items-center gap-2">
              <Pin className="size-3.5 text-foreground" aria-hidden /> Nodo bloccato (spostato a
              mano)
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tooltip                                                             */
/* ------------------------------------------------------------------ */

function FloatingCard({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  // Resta nello schermo vicino ai bordi.
  const width = typeof window === "undefined" ? 1920 : window.innerWidth;
  const height = typeof window === "undefined" ? 1080 : window.innerHeight;
  const left = x > width - 300 ? x - 296 : x + 14;
  const top = y > height - 160 ? y - 120 : y + 16;
  return (
    <div
      role="tooltip"
      className="glass elev-3 pointer-events-none fixed z-50 max-w-[280px] rounded-lg px-3 py-2 text-[12.5px]"
      style={{ left, top }}
    >
      {children}
    </div>
  );
}

export function EdgeTooltip({
  edges,
  model,
  x,
  y,
}: {
  edges: GraphEdge[];
  model: GraphModel;
  x: number;
  y: number;
}) {
  const edge = edges[0];
  if (!edge) return null;
  if (edges.length > 1) {
    return (
      <FloatingCard x={x} y={y}>
        <p className="text-foreground">{edges.length} legami verso il gruppo</p>
        <p className="mt-0.5 text-muted-foreground">Clicca sul gruppo per espanderlo.</p>
      </FloatingCard>
    );
  }
  const from = model.nodeById.get(edge.from);
  const to = model.nodeById.get(edge.to);
  const style = FAMILY_STYLE[edge.family];
  const arrow = edge.directed ? "→" : "·";
  const date =
    edge.createdAt && edge.source === "relation"
      ? new Date(edge.createdAt).toLocaleDateString("it-IT", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : null;
  return (
    <FloatingCard x={x} y={y}>
      <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <FamilyStroke family={edge.family} width={18} />
        <span style={{ color: style.color }}>{style.label}</span>
        <span>· {SOURCE_LABEL[edge.source]}</span>
      </p>
      <p className="mt-1 leading-snug">
        <span className="text-parchment">{from?.name}</span>{" "}
        {edge.label ? (
          <>
            <span className="text-muted-foreground">{arrow}</span>{" "}
            <span className="text-gold/90">{edge.label}</span>{" "}
            <span className="text-muted-foreground">{arrow}</span>{" "}
          </>
        ) : (
          <span className="text-muted-foreground">— </span>
        )}
        <span className="text-parchment">{to?.name}</span>
      </p>
      {edge.past ? <p className="mt-0.5 text-[11.5px] text-muted-foreground">Legame passato</p> : null}
      {!edge.label && edge.source === "relation" ? (
        <p className="mt-0.5 text-[11.5px] text-muted-foreground">Registrato senza etichetta</p>
      ) : null}
      {date ? <p className="mt-0.5 text-[11px] text-muted-foreground">Registrato il {date}</p> : null}
    </FloatingCard>
  );
}

export function NodeTooltip({
  node,
  degree,
  x,
  y,
}: {
  node: GraphNode;
  degree: number;
  x: number;
  y: number;
}) {
  return (
    <FloatingCard x={x} y={y}>
      <p className="flex items-center gap-2">
        <CategoryGlyph type={node.type} size={14} />
        <span className="truncate text-parchment">{node.name}</span>
      </p>
      <p className="mt-0.5 text-[11.5px] text-muted-foreground">
        <span style={{ color: CATEGORY_STYLE[node.type].color }}>
          {ENTITY_REGISTRY[node.type].label}
        </span>
        {node.subtitle ? ` · ${node.subtitle}` : ""} · {degree}{" "}
        {degree === 1 ? "legame" : "legami"}
      </p>
    </FloatingCard>
  );
}

/* ------------------------------------------------------------------ */
/* Spiegazione contestuale (insight / suggerimento)                    */
/* ------------------------------------------------------------------ */

export function PathChain({
  path,
  model,
  onOpen,
}: {
  path: string[];
  model: GraphModel;
  onOpen(id: string): void;
}) {
  return (
    <ol className="mt-2 flex flex-wrap items-center gap-1 text-[12px]">
      {path.map((id, i) => {
        const node = model.nodeById.get(id);
        return (
          <li key={`${id}-${i}`} className="flex items-center gap-1">
            {i > 0 ? <ArrowRight className="size-3 text-muted-foreground" aria-hidden /> : null}
            <button
              type="button"
              onClick={() => onOpen(id)}
              className="inline-flex items-center gap-1 rounded border border-hairline px-1.5 py-0.5 text-foreground hover:border-hairline-strong"
            >
              {node ? <CategoryGlyph type={node.type} size={11} /> : null}
              {node?.name ?? "?"}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function ExplanationCard({
  insight,
  suggestion,
  model,
  isMaster,
  onClose,
  onOpen,
  onAccept,
}: {
  insight: Insight | null;
  suggestion: Suggestion | null;
  model: GraphModel;
  isMaster: boolean;
  onClose(): void;
  onOpen(id: string): void;
  onAccept(suggestion: Suggestion): void;
}) {
  if (!insight && !suggestion) return null;
  const subject = insight?.nodeIds[0] ? model.nodeById.get(insight.nodeIds[0]) : null;
  return (
    <div
      role="status"
      className="glass elev-3 pointer-events-auto absolute top-[60px] left-1/2 z-10 w-[min(30rem,calc(100%-1.5rem))] -translate-x-1/2 animate-in rounded-xl px-4 py-3 duration-200 fade-in-0 motion-reduce:animate-none"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {insight ? (
            <>
              <div className="mb-1">
                <CertaintyBadge certainty={insight.certainty} />
              </div>
              <p className="text-[13.5px] leading-snug text-parchment">{insight.title}</p>
              <p className="mt-1 text-[12.5px] leading-snug text-muted-foreground">
                {insight.detail}
              </p>
              {insight.path && insight.path.length > 1 ? (
                <PathChain path={insight.path} model={model} onOpen={onOpen} />
              ) : null}
            </>
          ) : suggestion ? (
            <>
              <div className="mb-1">
                <ConfidenceBadge level={suggestion.level} confidence={suggestion.confidence} />
              </div>
              <p className="text-[13.5px] leading-snug text-parchment">
                {model.nodeById.get(suggestion.fromId)?.name}{" "}
                <span className="text-muted-foreground">→ {suggestion.label} →</span>{" "}
                {model.nodeById.get(suggestion.toId)?.name}
              </p>
              <p className="mt-1 text-[12.5px] leading-snug text-muted-foreground">
                {suggestion.reason}
              </p>
              <p className="mt-1 text-[11.5px] text-muted-foreground">
                È un&apos;ipotesi: sulla mappa resta tratteggiata, non è un legame registrato.
              </p>
            </>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Chiudi spiegazione (Esc)"
          className="-mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>
      {subject || (suggestion && isMaster) ? (
        <div className="mt-2 flex flex-wrap gap-3">
          {subject ? (
            <button
              type="button"
              className="text-[12px] text-gold hover:underline"
              onClick={() => onOpen(subject.id)}
            >
              Apri {subject.name}
            </button>
          ) : null}
          {suggestion && isMaster ? (
            <button
              type="button"
              className="text-[12px] font-medium text-gold hover:underline"
              onClick={() => onAccept(suggestion)}
            >
              Crea questo legame…
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Barre contestuali                                                   */
/* ------------------------------------------------------------------ */

export function ContextBar({ children }: { children: ReactNode }) {
  return (
    <div className="glass elev-3 pointer-events-auto flex max-w-full min-w-0 flex-wrap items-center gap-2 rounded-xl px-3 py-2 text-[12.5px]">
      {children}
    </div>
  );
}

const iconButton =
  "inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:outline-none";

export function FocusBar({
  focus,
  model,
  onDepth,
  onType,
  onClear,
}: {
  focus: Focus;
  model: GraphModel;
  onDepth(depth: 1 | 2 | 3): void;
  onType(type: EntityType | null): void;
  onClear(): void;
}) {
  const names = focus.ids.map((id) => model.nodeById.get(id)?.name).filter(Boolean) as string[];
  const types = useMemo(() => {
    const set = new Set(model.nodes.map((node) => node.type));
    return (Object.keys(ENTITY_REGISTRY) as EntityType[]).filter((type) => set.has(type));
  }, [model]);
  return (
    <ContextBar>
      <span className="text-muted-foreground">Focus su</span>
      <span className="max-w-[14rem] truncate text-parchment">
        {names.length > 2 ? `${names.slice(0, 2).join(", ")} e altri ${names.length - 2}` : names.join(", ")}
      </span>
      <div role="group" aria-label="Profondità del focus" className="inline-flex rounded-md border border-hairline p-0.5">
        {([1, 2, 3] as const).map((depth) => (
          <button
            key={depth}
            type="button"
            aria-pressed={focus.depth === depth}
            title={`Entro ${depth} ${depth === 1 ? "passo" : "passi"}`}
            onClick={() => onDepth(depth)}
            className={cn(
              "h-6 min-w-6 rounded px-1 tabular-nums",
              focus.depth === depth ? "bg-gold/15 text-gold" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {depth}
          </button>
        ))}
      </div>
      <select
        value={focus.types[0] ?? ""}
        onChange={(event) => onType((event.target.value || null) as EntityType | null)}
        aria-label="Attorno al fulcro mostra solo una categoria"
        className="h-7 rounded-md border border-hairline bg-surface-1 px-1.5 text-[12px] text-foreground"
      >
        <option value="">Tutte le categorie</option>
        {types.map((type) => (
          <option key={type} value={type}>
            Solo {ENTITY_REGISTRY[type].plural.toLowerCase()}
          </option>
        ))}
      </select>
      <button type="button" onClick={onClear} aria-label="Esci dal focus" className={iconButton}>
        <X className="size-3.5" />
      </button>
    </ContextBar>
  );
}

export function TimelineBar({
  min,
  max,
  value,
  playing,
  count,
  onChange,
  onPlay,
}: {
  min: number;
  max: number;
  value: number;
  playing: boolean;
  count: number;
  onChange(value: number): void;
  onPlay(): void;
}) {
  const label = new Date(value).toLocaleDateString("it-IT", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  return (
    <ContextBar>
      <button
        type="button"
        onClick={onPlay}
        aria-label={playing ? "Metti in pausa" : "Riproduci l'evoluzione"}
        className="inline-flex size-7 items-center justify-center rounded-md border border-hairline text-foreground hover:bg-surface-2"
      >
        {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
      </button>
      <input
        type="range"
        min={min}
        max={max}
        step={Math.max(1, Math.round((max - min) / 400))}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label="Data di registrazione nel portale"
        aria-valuetext={label}
        className="w-36 accent-[#D6B25E] sm:w-64"
      />
      <span className="text-parchment tabular-nums">{label}</span>
      <span
        className="text-muted-foreground"
        title="Date di registrazione nel portale, non la cronologia interna del mondo."
      >
        · {count} voci registrate
      </span>
    </ContextBar>
  );
}

export function ConnectionsBar({
  model,
  from,
  to,
  paths,
  index,
  onIndex,
  onSwap,
  onClear,
  onOpen,
}: {
  model: GraphModel;
  from: string | null;
  to: string | null;
  paths: string[][];
  index: number;
  onIndex(index: number): void;
  onSwap(): void;
  onClear(): void;
  onOpen(id: string): void;
}) {
  const name = (id: string) => model.nodeById.get(id)?.name ?? "?";
  const chip = "max-w-[10rem] truncate rounded border border-gold/40 px-1.5 py-0.5 text-parchment";
  return (
    <ContextBar>
      {!from ? (
        <span className="text-muted-foreground">Clicca la prima voce sulla mappa o cercala.</span>
      ) : (
        <>
          <span className={chip}>{name(from)}</span>
          <ArrowLeftRight className="size-3.5 text-muted-foreground" aria-hidden />
          {to ? (
            <span className={chip}>{name(to)}</span>
          ) : (
            <span className="text-muted-foreground">ora clicca la seconda voce</span>
          )}
          {to ? (
            <button type="button" onClick={onSwap} aria-label="Inverti le due voci" className={iconButton}>
              <ArrowLeftRight className="size-3.5" />
            </button>
          ) : null}
          <button type="button" onClick={onClear} aria-label="Ricomincia la ricerca del percorso" className={iconButton}>
            <X className="size-3.5" />
          </button>
          {to && paths.length === 0 ? (
            <span className="basis-full text-muted-foreground">
              Nessun percorso: stanno in parti separate del mondo, o i filtri nascondono il collegamento.
            </span>
          ) : null}
          {paths.length > 0 ? (
            <div role="group" aria-label="Percorsi alternativi" className="inline-flex flex-wrap gap-1">
              {paths.map((path, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={index === i}
                  onClick={() => onIndex(i)}
                  className={cn(
                    "h-6 rounded px-1.5 text-[11.5px]",
                    index === i ? "bg-gold/15 text-gold" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {i === 0 ? "Più breve" : `Alternativa ${i}`} · {path.length - 1}{" "}
                  {path.length === 2 ? "passo" : "passi"}
                </button>
              ))}
            </div>
          ) : null}
        </>
      )}
      {paths[index] ? (
        <div className="basis-full">
          <PathChain path={paths[index]} model={model} onOpen={onOpen} />
        </div>
      ) : null}
    </ContextBar>
  );
}

/* ------------------------------------------------------------------ */
/* Conferma di un legame suggerito (solo Master)                       */
/* ------------------------------------------------------------------ */

/** Montare con `key={suggestion.id}`: lo stato riparte per ogni proposta. */
export function AcceptSuggestionDialog({
  suggestion,
  model,
  pending,
  onCancel,
  onConfirm,
}: {
  suggestion: Suggestion;
  model: GraphModel;
  pending: boolean;
  onCancel(): void;
  onConfirm(fromId: string, toId: string, label: string): void;
}) {
  const [label, setLabel] = useState(suggestion.label);
  const [reversed, setReversed] = useState(false);
  const fromId = reversed ? suggestion.toId : suggestion.fromId;
  const toId = reversed ? suggestion.fromId : suggestion.toId;
  const from = model.nodeById.get(fromId);
  const to = model.nodeById.get(toId);
  return (
    <Dialog open onOpenChange={(open) => (!open ? onCancel() : undefined)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Registrare questo legame?</DialogTitle>
          <DialogDescription>
            Diventerà un collegamento canonico del mondo, visibile nelle schede e nella mappa.
            Controlla l&apos;etichetta prima di confermare.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-hairline px-3 py-2.5 text-[13.5px]">
            {from ? <CategoryGlyph type={from.type} size={14} /> : null}
            <span className="text-parchment">{from?.name}</span>
            <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />
            {to ? <CategoryGlyph type={to.type} size={14} /> : null}
            <span className="text-parchment">{to?.name}</span>
            <button
              type="button"
              onClick={() => setReversed((value) => !value)}
              className="ml-auto inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground"
            >
              <ArrowLeftRight className="size-3.5" aria-hidden /> Inverti
            </button>
          </div>
          <label className="block text-[12.5px] text-muted-foreground">
            Etichetta · si legge «{from?.name} {label.trim() || "…"} {to?.name}»
            <input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              list="map-relation-labels"
              maxLength={80}
              className="mt-1 h-9 w-full rounded-lg border border-hairline-strong bg-surface-1 px-3 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-gold/60 focus-visible:outline-none"
            />
            <datalist id="map-relation-labels">
              {RELATION_LABEL_SUGGESTIONS.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </label>
          <div className="rounded-lg border border-hairline px-3 py-2 text-[12px] text-muted-foreground">
            <p>{suggestion.reason}</p>
            {suggestion.evidence.slice(0, 2).map((line, i) => (
              <p key={i} className="mt-1 font-lore text-[13px] text-foreground/80">
                {line}
              </p>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel} disabled={pending}>
            Annulla
          </Button>
          <Button onClick={() => onConfirm(fromId, toId, label)} disabled={pending}>
            <Check className="size-4" aria-hidden /> Crea legame
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
