"use client";

import {
  Download,
  FileImage,
  FileText,
  Loader2,
  RotateCcw,
  Save,
  Trash2,
  Waypoints,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { Switch } from "@/components/ui/switch";
import { ENTITY_REGISTRY } from "@/features/entities/registry";
import { cn } from "@/lib/utils";
import type { EntityType } from "@/types/entities";

import type { Analysis } from "../engine/analyze";
import {
  CATEGORY_STYLE,
  communityColor,
  FAMILY_ORDER,
  FAMILY_STYLE,
  SHAPE_LABEL,
} from "../model/style";
import type { GraphModel } from "../model/types";
import {
  DEFAULT_FILTERS,
  MODE_ORDER,
  MODES,
  presentFamilies,
  presentStatuses,
  presentTypes,
  type MapFilters,
  type MapMode,
  type MapPrefs,
  type SizeBy,
} from "../view/scene";
import type { SavedView } from "../view/storage";
import { CategoryGlyph, FamilyStroke } from "./glyphs";
import { Chip, EmptyState, Panel, SectionTitle } from "./map-ui";

/* ============================================================
 * Filtri combinabili, aspetto della mappa, viste salvate ed export.
 * Ogni modifica aggiorna la mappa subito senza perdere posizioni e
 * selezione (il layout è incrementale).
 * ============================================================ */

export type FiltersTab = "filters" | "display" | "views";
export type ExportKind = "png" | "svg" | "pdf";

interface FiltersPanelProps {
  tab: FiltersTab;
  onTab(tab: FiltersTab): void;
  model: GraphModel;
  analysis: Analysis | null;
  mode: MapMode;
  filters: MapFilters;
  onFilters(filters: MapFilters): void;
  prefs: MapPrefs;
  onPrefs(prefs: Partial<MapPrefs>): void;
  onResetPrefs(): void;
  isMaster: boolean;
  views: SavedView[];
  onSaveView(name: string): void;
  onLoadView(view: SavedView): void;
  onDeleteView(id: string): void;
  onExport(kind: ExportKind): void;
  exporting: ExportKind | null;
  onResetLayout(): void;
  onClose(): void;
}

export function activeFilterCount(filters: MapFilters): number {
  return [
    filters.hiddenTypes.length > 0,
    filters.hiddenFamilies.length > 0,
    filters.connectivity !== "all",
    filters.minDegree > 0,
    filters.statuses.length > 0,
    filters.images !== "any",
    filters.community !== null,
    filters.minRelevance > 0,
    filters.secrets !== "all",
  ].filter(Boolean).length;
}

const toggle = <T,>(list: T[], value: T) =>
  list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

const TABS: [FiltersTab, string][] = [
  ["filters", "Filtri"],
  ["display", "Aspetto"],
  ["views", "Viste ed export"],
];

export function FiltersPanel(props: FiltersPanelProps) {
  return (
    <Panel
      side="left"
      onClose={props.onClose}
      title="Filtri e vista"
      subtitle="Ogni modifica si applica subito."
    >
      <div role="tablist" aria-label="Sezioni" className="flex gap-1 border-b border-hairline px-3 pt-2">
        {TABS.map(([value, label]) => (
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
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        {props.tab === "filters" ? <FiltersTabBody {...props} /> : null}
        {props.tab === "display" ? <DisplayTabBody {...props} /> : null}
        {props.tab === "views" ? <ViewsTabBody {...props} /> : null}
      </div>
    </Panel>
  );
}

function ShowAll({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="text-[11.5px] text-gold hover:underline" onClick={onClick}>
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */

function FiltersTabBody({ model, analysis, filters, onFilters, mode, isMaster }: FiltersPanelProps) {
  const types = useMemo(() => presentTypes(model), [model]);
  const families = useMemo(() => presentFamilies(model), [model]);
  const statuses = useMemo(() => presentStatuses(model), [model]);
  const typeCounts = useMemo(() => {
    const map = new Map<EntityType, number>();
    for (const node of model.nodes) map.set(node.type, (map.get(node.type) ?? 0) + 1);
    return map;
  }, [model]);
  const set = (patch: Partial<MapFilters>) => onFilters({ ...filters, ...patch });
  const modeTypes = MODES[mode].types;
  const modeFamilies = MODES[mode].families;
  const communities = (analysis?.communities ?? []).filter(
    (community) => community.memberIds.length >= 3
  );

  return (
    <div className="space-y-6">
      <section>
        <SectionTitle>Filtri rapidi</SectionTitle>
        <div className="flex flex-wrap gap-1.5">
          <Chip
            active={filters.connectivity === "connected"}
            onClick={() =>
              set({ connectivity: filters.connectivity === "connected" ? "all" : "connected" })
            }
          >
            Solo collegate
          </Chip>
          <Chip
            active={filters.connectivity === "isolated"}
            onClick={() =>
              set({ connectivity: filters.connectivity === "isolated" ? "all" : "isolated" })
            }
          >
            Solo isolate
          </Chip>
          <Chip
            active={filters.minRelevance >= 0.2}
            onClick={() => set({ minRelevance: filters.minRelevance >= 0.2 ? 0 : 0.2 })}
            title="Solo le voci con rilevanza di rete almeno del 20%"
          >
            Le più rilevanti
          </Chip>
          <Chip
            active={filters.images === "with"}
            onClick={() => set({ images: filters.images === "with" ? "any" : "with" })}
          >
            Con immagine
          </Chip>
          <Chip
            active={filters.hiddenFamilies.includes("hierarchy")}
            onClick={() => set({ hiddenFamilies: toggle(filters.hiddenFamilies, "hierarchy") })}
            title="Nasconde i fili Mondo → Regione → Città → Luogo"
          >
            Senza geografia
          </Chip>
        </div>
      </section>

      <section>
        <SectionTitle
          action={
            filters.hiddenTypes.length ? (
              <ShowAll onClick={() => set({ hiddenTypes: [] })}>Mostra tutte</ShowAll>
            ) : null
          }
        >
          Categorie
        </SectionTitle>
        <div className="grid grid-cols-2 gap-1.5">
          {types.map((type) => {
            const shown = !filters.hiddenTypes.includes(type);
            const outOfMode = modeTypes !== null && !modeTypes.includes(type);
            return (
              <button
                key={type}
                type="button"
                aria-pressed={shown}
                onClick={() => set({ hiddenTypes: toggle(filters.hiddenTypes, type) })}
                title={
                  outOfMode
                    ? `Esclusa dalla modalità ${MODES[mode].label}`
                    : `${ENTITY_REGISTRY[type].plural} · forma: ${SHAPE_LABEL[CATEGORY_STYLE[type].shape]}`
                }
                className={cn(
                  "flex items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60",
                  shown
                    ? "border-hairline-strong text-foreground"
                    : "border-hairline text-muted-foreground opacity-60",
                  outOfMode && "opacity-40"
                )}
              >
                <CategoryGlyph type={type} size={14} color={shown ? undefined : "#5B6270"} />
                <span className="min-w-0 flex-1 truncate">{ENTITY_REGISTRY[type].plural}</span>
                <span className="text-muted-foreground tabular-nums">{typeCounts.get(type)}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section>
        <SectionTitle
          action={
            filters.hiddenFamilies.length ? (
              <ShowAll onClick={() => set({ hiddenFamilies: [] })}>Mostra tutti</ShowAll>
            ) : null
          }
        >
          Tipi di legame
        </SectionTitle>
        <ul className="space-y-0.5">
          {FAMILY_ORDER.filter((family) => families.has(family)).map((family) => {
            const shown = !filters.hiddenFamilies.includes(family);
            const outOfMode = modeFamilies !== null && !modeFamilies.includes(family);
            return (
              <li key={family}>
                <button
                  type="button"
                  aria-pressed={shown}
                  onClick={() => set({ hiddenFamilies: toggle(filters.hiddenFamilies, family) })}
                  title={FAMILY_STYLE[family].hint}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[12.5px] hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60",
                    !shown && "opacity-45",
                    outOfMode && "opacity-35"
                  )}
                >
                  <FamilyStroke family={family} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-foreground">{FAMILY_STYLE[family].label}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {FAMILY_STYLE[family].hint}
                    </span>
                  </span>
                  <span className="text-muted-foreground tabular-nums">{families.get(family)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <SectionTitle>Connessioni</SectionTitle>
        <div className="mb-3 flex gap-1.5">
          {(
            [
              ["all", "Tutte"],
              ["connected", "Collegate"],
              ["isolated", "Isolate"],
            ] as const
          ).map(([value, label]) => (
            <Chip
              key={value}
              active={filters.connectivity === value}
              onClick={() => set({ connectivity: value })}
            >
              {label}
            </Chip>
          ))}
        </div>
        <label className="block text-[12.5px] text-muted-foreground">
          Almeno{" "}
          <span className="font-semibold text-foreground tabular-nums">{filters.minDegree}</span>{" "}
          legami
          <input
            type="range"
            min={0}
            max={12}
            value={filters.minDegree}
            onChange={(event) => set({ minDegree: Number(event.target.value) })}
            className="mt-1.5 block w-full accent-[#D6B25E]"
          />
        </label>
        <label className="mt-3 block text-[12.5px] text-muted-foreground">
          Rilevanza minima{" "}
          <span className="font-semibold text-foreground tabular-nums">
            {Math.round(filters.minRelevance * 100)}%
          </span>
          <input
            type="range"
            min={0}
            max={80}
            step={5}
            value={Math.round(filters.minRelevance * 100)}
            onChange={(event) => set({ minRelevance: Number(event.target.value) / 100 })}
            className="mt-1.5 block w-full accent-[#D6B25E]"
          />
        </label>
      </section>

      {statuses.length > 0 ? (
        <section>
          <SectionTitle>Stato</SectionTitle>
          <div className="flex flex-wrap gap-1.5">
            {statuses.map((status) => (
              <Chip
                key={status.key}
                active={filters.statuses.includes(status.key)}
                onClick={() => set({ statuses: toggle(filters.statuses, status.key) })}
              >
                <CategoryGlyph type={status.type} size={12} />
                {status.label}
                <span className="tabular-nums opacity-60">{status.count}</span>
              </Chip>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-muted-foreground">
            Uno stato filtra solo la sua categoria; le altre restano visibili.
          </p>
        </section>
      ) : null}

      {communities.length > 0 ? (
        <section>
          <SectionTitle>Gruppo</SectionTitle>
          <div className="flex flex-wrap gap-1.5">
            <Chip active={filters.community === null} onClick={() => set({ community: null })}>
              Tutti
            </Chip>
            {communities.slice(0, 16).map((community) => (
              <Chip
                key={community.id}
                active={filters.community === community.id}
                onClick={() =>
                  set({ community: filters.community === community.id ? null : community.id })
                }
              >
                <span
                  className="size-2 rounded-full"
                  style={{ background: communityColor(community.id) }}
                  aria-hidden
                />
                {community.label}
                <span className="tabular-nums opacity-60">{community.memberIds.length}</span>
              </Chip>
            ))}
          </div>
        </section>
      ) : null}

      <section>
        <SectionTitle>Immagine</SectionTitle>
        <div className="flex gap-1.5">
          {(
            [
              ["any", "Indifferente"],
              ["with", "Con immagine"],
              ["without", "Senza"],
            ] as const
          ).map(([value, label]) => (
            <Chip key={value} active={filters.images === value} onClick={() => set({ images: value })}>
              {label}
            </Chip>
          ))}
        </div>
      </section>

      {isMaster ? (
        <section>
          <SectionTitle>Voci segrete</SectionTitle>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "Tutte"],
                ["hide", "Come le vedono i giocatori"],
                ["only", "Solo segrete"],
              ] as const
            ).map(([value, label]) => (
              <Chip key={value} active={filters.secrets === value} onClick={() => set({ secrets: value })}>
                {label}
              </Chip>
            ))}
          </div>
        </section>
      ) : null}

      <button
        type="button"
        onClick={() => onFilters(DEFAULT_FILTERS)}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-hairline-strong py-2 text-[13px] text-foreground/85 hover:bg-surface-2"
      >
        <RotateCcw className="size-3.5" aria-hidden /> Azzera i filtri
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */

const SIZE_OPTIONS: [SizeBy, string, string][] = [
  ["relevance", "Rilevanza", "Mix di influenza e intermediazione"],
  ["degree", "Legami", "Numero di collegamenti diretti"],
  ["pagerank", "Influenza", "PageRank: legata a voci importanti"],
  ["betweenness", "Snodo", "Betweenness: sta sui percorsi fra le altre"],
  ["uniform", "Uniforme", "Stessa taglia per categoria"],
];

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <p className="text-[13px] text-foreground">{label}</p>
        {hint ? <p className="text-[11.5px] text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </div>
  );
}

function DisplayTabBody({ model, prefs, onPrefs, onResetPrefs, mode }: FiltersPanelProps) {
  const types = useMemo(() => presentTypes(model), [model]);
  const forced = MODES[mode];
  const sizeBy = forced.sizeBy ?? prefs.sizeBy;
  const colorBy = forced.colorBy ?? prefs.colorBy;
  return (
    <div className="space-y-6">
      <section>
        <SectionTitle>Nodi</SectionTitle>
        <Row label="Ritratti" hint="Compaiono avvicinandosi (miniature leggere).">
          <Switch
            checked={prefs.showImages}
            onCheckedChange={(value) => onPrefs({ showImages: value })}
            aria-label="Mostra ritratti"
          />
        </Row>
        <Row label="Frecce di direzione" hint="Il verso dei legami con etichetta.">
          <Switch
            checked={prefs.arrows}
            onCheckedChange={(value) => onPrefs({ arrows: value })}
            aria-label="Mostra frecce"
          />
        </Row>
        <Row label="Contorni dei gruppi" hint="Aree trasparenti attorno alle comunità.">
          <Switch
            checked={prefs.hulls || forced.hulls}
            disabled={forced.hulls}
            onCheckedChange={(value) => onPrefs({ hulls: value })}
            aria-label="Mostra contorni dei gruppi"
          />
        </Row>
        <div className="mt-3">
          <p className="mb-1.5 text-[13px] text-foreground">Etichette</p>
          <div className="flex gap-1.5">
            {(
              [
                ["auto", "Automatiche"],
                ["all", "Tutte"],
                ["none", "Nessuna"],
              ] as const
            ).map(([value, label]) => (
              <Chip key={value} active={prefs.labels === value} onClick={() => onPrefs({ labels: value })}>
                {label}
              </Chip>
            ))}
          </div>
        </div>
        <div className="mt-4">
          <p className="mb-1.5 text-[13px] text-foreground">
            Dimensione per
            {forced.sizeBy ? (
              <span className="text-muted-foreground"> · fissata dalla modalità {forced.label}</span>
            ) : null}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {SIZE_OPTIONS.map(([value, label, hint]) => (
              <Chip
                key={value}
                active={sizeBy === value}
                disabled={Boolean(forced.sizeBy)}
                title={hint}
                onClick={() => onPrefs({ sizeBy: value })}
              >
                {label}
              </Chip>
            ))}
          </div>
        </div>
        <div className="mt-4">
          <p className="mb-1.5 text-[13px] text-foreground">Colore per</p>
          <div className="flex gap-1.5">
            <Chip
              active={colorBy === "category"}
              disabled={Boolean(forced.colorBy)}
              onClick={() => onPrefs({ colorBy: "category" })}
            >
              Categoria
            </Chip>
            <Chip
              active={colorBy === "community"}
              disabled={Boolean(forced.colorBy)}
              onClick={() => onPrefs({ colorBy: "community" })}
            >
              Gruppo
            </Chip>
          </div>
        </div>
      </section>

      <section>
        <SectionTitle>Modalità all&apos;apertura</SectionTitle>
        <div className="flex flex-wrap gap-1.5">
          {MODE_ORDER.map((value) => (
            <Chip
              key={value}
              active={prefs.defaultMode === value}
              onClick={() => onPrefs({ defaultMode: value })}
            >
              {MODES[value].label}
            </Chip>
          ))}
        </div>
      </section>

      <section>
        <SectionTitle
          action={
            Object.keys(prefs.palette).length ? (
              <ShowAll onClick={() => onPrefs({ palette: {} })}>Ripristina</ShowAll>
            ) : null
          }
        >
          Palette
        </SectionTitle>
        <p className="mb-2 text-[11.5px] text-muted-foreground">
          Le forme restano diverse per categoria: il colore aiuta, ma non è l&apos;unico segnale.
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {types.map((type) => {
            const color = prefs.palette[type] ?? CATEGORY_STYLE[type].color;
            return (
              <label
                key={type}
                className="flex cursor-pointer items-center gap-2 rounded-md border border-hairline px-2 py-1.5 text-[12.5px] hover:border-hairline-strong"
              >
                <input
                  type="color"
                  value={color}
                  onChange={(event) =>
                    onPrefs({ palette: { ...prefs.palette, [type]: event.target.value } })
                  }
                  className="size-5 cursor-pointer rounded border-0 bg-transparent p-0"
                  aria-label={`Colore di ${ENTITY_REGISTRY[type].plural}`}
                />
                <CategoryGlyph type={type} size={13} color={color} />
                <span className="truncate">{ENTITY_REGISTRY[type].plural}</span>
              </label>
            );
          })}
        </div>
      </section>

      <button
        type="button"
        onClick={onResetPrefs}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-hairline-strong py-2 text-[13px] text-foreground/85 hover:bg-surface-2"
      >
        <RotateCcw className="size-3.5" aria-hidden /> Ripristina l&apos;aspetto predefinito
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */

const EXPORTS = [
  ["png", "PNG", FileImage, "Immagine ad alta risoluzione"],
  ["svg", "SVG", Waypoints, "Vettoriale, modificabile"],
  ["pdf", "PDF", FileText, "Tavola A3 con legenda"],
] as const;

function ViewsTabBody({
  views,
  onSaveView,
  onLoadView,
  onDeleteView,
  onExport,
  exporting,
  onResetLayout,
}: FiltersPanelProps) {
  const [name, setName] = useState("");
  return (
    <div className="space-y-6">
      <section>
        <SectionTitle>Salva la vista</SectionTitle>
        <p className="mb-2 text-[11.5px] text-muted-foreground">
          Modalità, filtri, focus, gruppi compressi e posizione dei nodi. Restano su questo
          dispositivo.
        </p>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim()) return;
            onSaveView(name.trim());
            setName("");
          }}
        >
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Es. Intrighi del porto"
            maxLength={60}
            className="h-9 min-w-0 flex-1 rounded-lg border border-hairline-strong bg-surface-1 px-3 text-sm text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
            aria-label="Nome della vista"
          />
          <button
            type="submit"
            disabled={!name.trim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-hairline-strong px-3 text-sm text-foreground/85 hover:bg-surface-2 disabled:opacity-40"
          >
            <Save className="size-4" aria-hidden /> Salva
          </button>
        </form>
      </section>

      <section>
        <SectionTitle>Viste salvate</SectionTitle>
        {views.length === 0 ? (
          <EmptyState>Nessuna vista salvata.</EmptyState>
        ) : (
          <ul className="space-y-1">
            {views.map((view) => (
              <li key={view.id} className="flex items-center gap-1 rounded-md border border-hairline">
                <button
                  type="button"
                  onClick={() => onLoadView(view)}
                  className="min-w-0 flex-1 rounded-md px-3 py-2 text-left hover:bg-surface-2"
                >
                  <span className="block truncate text-[13px] text-foreground">{view.name}</span>
                  <span className="block text-[11px] text-muted-foreground">
                    {MODES[view.mode].label} ·{" "}
                    {new Date(view.createdAt).toLocaleDateString("it-IT")}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteView(view.id)}
                  aria-label={`Elimina la vista ${view.name}`}
                  className="mr-1 inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-2 hover:text-crimson-light"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle>Esporta ciò che vedi</SectionTitle>
        <div className="grid grid-cols-3 gap-1.5">
          {EXPORTS.map(([kind, label, Icon, hint]) => (
            <button
              key={kind}
              type="button"
              title={hint}
              disabled={exporting !== null}
              onClick={() => onExport(kind)}
              className="flex flex-col items-center gap-1 rounded-lg border border-hairline-strong px-2 py-3 text-[12.5px] text-foreground/85 hover:bg-surface-2 disabled:opacity-50"
            >
              {exporting === kind ? (
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
              ) : (
                <Icon className="size-4" aria-hidden />
              )}
              {label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 flex items-center gap-1 text-[11px] text-muted-foreground">
          <Download className="size-3" aria-hidden /> La vista corrente, inquadrata per intero.
        </p>
      </section>

      <button
        type="button"
        onClick={onResetLayout}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-hairline-strong py-2 text-[13px] text-foreground/85 hover:bg-surface-2"
      >
        <RotateCcw className="size-3.5" aria-hidden /> Torna alla vista iniziale
      </button>
    </div>
  );
}
