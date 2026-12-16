"use client";

import { useReducedMotion } from "framer-motion";
import {
  BookOpen,
  Layers,
  Loader2,
  Maximize,
  Minus,
  PinOff,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/features/auth/auth-provider";
import { EntityFormSheet } from "@/features/entities/components/entity-form-sheet";
import { useAllEntities, useRelationMutations } from "@/features/entities/data";
import { ENTITY_REGISTRY } from "@/features/entities/registry";
import { cn } from "@/lib/utils";
import type { Entity, EntityType } from "@/types/entities";

import { useGraphAnalysis, useGraphModel } from "../data";
import type { Insight } from "../engine/insights";
import { alternativePaths, pathEdgeIds, shortestPath } from "../engine/paths";
import type { Suggestion } from "../engine/suggestions";
import type { KnownPositions } from "../layout/force";
import { pairKey, subgraph } from "../model/build";
import { CATEGORY_STYLE, FAMILY_ORDER, FAMILY_STYLE } from "../model/style";
import type { EdgeFamily } from "../model/types";
import { downloadBlob, exportPdf, exportPng, exportSvg } from "../render/export";
import type { Highlight } from "../render/renderer";
import {
  buildScene,
  DEFAULT_FILTERS,
  MODE_ORDER,
  MODES,
  type Focus,
  type MapFilters,
  type MapMode,
} from "../view/scene";
import { useMapStorage, type SavedView } from "../view/storage";
import { EntityPanel, SelectionPanel } from "./entity-panel";
import {
  activeFilterCount,
  FiltersPanel,
  type ExportKind,
  type FiltersTab,
} from "./filters-panel";
import { CATEGORY_LABEL, InsightsPanel } from "./insights-panel";
import { MapCanvas, type EdgeHover, type MapCanvasHandle } from "./map-canvas";
import {
  AcceptSuggestionDialog,
  ConnectionsBar,
  EdgeTooltip,
  ExplanationCard,
  FocusBar,
  Legend,
  MapSearch,
  ModeSwitch,
  NodeTooltip,
  TimelineBar,
} from "./map-overlays";
import { certaintyLabel, ToolButton } from "./map-ui";

/* ============================================================
 * Mappa delle Relazioni — strumento di intelligence narrativa.
 *
 * Area di lavoro a tutto schermo (portale sul body, dentro la cornice
 * dell'app: sidebar e barre mobili restano raggiungibili). Lo stato
 * vive qui; scena, layout, disegno e analisi sono moduli separati:
 *   dati → buildGraph → analisi (worker)
 *        → buildScene(modalità, filtri, focus) → MapCanvas
 * ============================================================ */

const EMPTY_HIGHLIGHT: Highlight = {
  active: false,
  nodes: new Set(),
  edges: new Set(),
  primary: new Set(),
  path: null,
};
const EMPTY_SET = new Set<string>();
const isMode = (value: string | null): value is MapMode =>
  value !== null && (MODE_ORDER as string[]).includes(value);
const isSmallScreen = () => typeof window !== "undefined" && window.innerWidth < 640;

type LeftPanel = "insights" | "filters" | null;

export function RelationshipMap() {
  const { user, isMaster } = useAuth();
  const { model, loading, error } = useGraphModel();
  const { analysis, computing } = useGraphAnalysis(model);
  const entities = useAllEntities();
  const { add: addRelation } = useRelationMutations();
  const storage = useMapStorage(user?.uid ?? null);
  const reducedMotion = useReducedMotion() ?? false;
  const searchParams = useSearchParams();

  const canvas = useRef<MapCanvasHandle>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const mouse = useRef({ x: 0, y: 0 });

  const [mounted, setMounted] = useState(false);
  const [mode, setModeState] = useState<MapMode>("universe");
  const [filters, setFilters] = useState<MapFilters>(DEFAULT_FILTERS);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [activeInsight, setActiveInsight] = useState<Insight | null>(null);
  const [examined, setExamined] = useState<Suggestion | null>(null);
  const [preview, setPreview] = useState<string[] | null>(null);
  const [pathEnds, setPathEnds] = useState<{ from: string | null; to: string | null }>({
    from: null,
    to: null,
  });
  const [pathIndex, setPathIndex] = useState(0);
  const [collapsed, setCollapsed] = useState<number[]>([]);
  const [pinned, setPinned] = useState<Set<string>>(() => new Set());
  const [known, setKnown] = useState<KnownPositions>(() => new Map());
  const [pendingPositions, setPendingPositions] = useState<KnownPositions | null>(null);
  const [pendingFit, setPendingFit] = useState<{ ids?: string[]; delay: number } | null>(null);
  const [timeCursor, setTimeCursor] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [edgeHover, setEdgeHover] = useState<EdgeHover | null>(null);
  const [nodeHover, setNodeHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [leftPanel, setLeftPanel] = useState<LeftPanel>(null);
  const [insightsTab, setInsightsTab] = useState<"insights" | "suggestions">("insights");
  const [filtersTab, setFiltersTab] = useState<FiltersTab>("filters");
  const [legendOpen, setLegendOpen] = useState(false);
  const [editing, setEditing] = useState<Entity | null>(null);
  const [accepting, setAccepting] = useState<Suggestion | null>(null);
  const [exporting, setExporting] = useState<ExportKind | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [seenAtOpen, setSeenAtOpen] = useState<Set<string> | null>(null);

  useEffect(() => setMounted(true), []);

  // L'area di lavoro occupa lo schermo: niente scroll della pagina sotto.
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = previous;
    };
  }, []);

  const prefs = storage.prefs;
  const announce = useCallback((text: string) => setAnnouncement(text), []);

  /* ---------------- Modalità iniziale e parametri dell'URL ---------------- */

  const booted = useRef(false);
  useEffect(() => {
    if (booted.current || !storage.ready || !model) return;
    booted.current = true;
    const fromUrl = searchParams.get("mode");
    setModeState(isMode(fromUrl) ? fromUrl : storage.prefs.defaultMode);
    const focusId = searchParams.get("focus");
    if (focusId && model.nodeById.has(focusId)) {
      setSelection([focusId]);
      setHistory([focusId]);
      setFocus({ ids: [focusId], depth: 1, types: [] });
      setPendingFit({ ids: [focusId], delay: 450 });
    }
  }, [storage.ready, storage.prefs.defaultMode, model, searchParams]);

  // Primo accesso: ciò che c'è già conta come visto (i «Nuovo» verranno dopo).
  useEffect(() => {
    if (analysis && storage.ready && storage.seen.length === 0) {
      storage.markSeen(analysis.insights.map((insight) => insight.id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis, storage.ready]);

  /* ---------------- Cronologia (date di registrazione) ---------------- */

  const timeRange = useMemo(() => {
    if (!model) return null;
    let min = Infinity;
    let max = -Infinity;
    for (const item of [...model.nodes, ...model.edges]) {
      if (item.createdAt === null) continue;
      min = Math.min(min, item.createdAt);
      max = Math.max(max, item.createdAt);
    }
    return Number.isFinite(min) && max > min ? { min, max } : null;
  }, [model]);

  useEffect(() => {
    if (mode === "timeline" && timeRange && timeCursor === null) setTimeCursor(timeRange.max);
  }, [mode, timeRange, timeCursor]);

  useEffect(() => {
    if (!playing || !timeRange) return;
    const step = (timeRange.max - timeRange.min) / 90;
    const timer = window.setInterval(() => {
      setTimeCursor((value) => Math.min(timeRange.max, (value ?? timeRange.min) + step));
    }, 140);
    return () => window.clearInterval(timer);
  }, [playing, timeRange]);

  useEffect(() => {
    if (playing && timeRange && timeCursor !== null && timeCursor >= timeRange.max) {
      setPlaying(false);
    }
  }, [playing, timeRange, timeCursor]);

  /* ---------------- Scena ---------------- */

  const flagged = useMemo(() => {
    const set = new Set<string>();
    for (const insight of analysis?.insights ?? []) {
      if (insight.category !== "anomalies") continue;
      if (insight.certainty !== "certain" && insight.certainty !== "possible") continue;
      if (insight.nodeIds[0]) set.add(insight.nodeIds[0]);
    }
    return set;
  }, [analysis]);

  const scene = useMemo(
    () =>
      model
        ? buildScene({
            model,
            analysis,
            mode,
            filters,
            prefs,
            focus,
            timeCursor,
            freshWindow: timeRange ? (timeRange.max - timeRange.min) / 12 : 0,
            collapsed,
            pinned: EMPTY_SET,
            flagged,
            isMaster,
          })
        : null,
    [model, analysis, mode, filters, prefs, focus, timeCursor, timeRange, collapsed, flagged, isMaster]
  );

  // Gli spilli cambiano solo il badge: la scena non si ricalcola.
  const renderNodes = useMemo(
    () =>
      scene?.nodes.map((node) => (pinned.has(node.id) ? { ...node, pinned: true } : node)) ?? [],
    [scene, pinned]
  );

  /* ---------------- Percorsi (modalità Connessioni) ---------------- */

  const paths = useMemo(() => {
    if (!model || !scene || !pathEnds.from || !pathEnds.to) return [];
    const visibleEdges = new Set<string>();
    for (const list of scene.edgeSources.values()) {
      for (const edge of list) visibleEdges.add(edge.id);
    }
    const graph = subgraph(
      model,
      (node) => scene.visible.has(node.id),
      (edge) => visibleEdges.has(edge.id)
    );
    return alternativePaths(graph, pathEnds.from, pathEnds.to, 3, 8);
  }, [model, scene, pathEnds]);

  useEffect(() => setPathIndex(0), [pathEnds]);

  // Trovato un percorso, la mappa lo inquadra per intero.
  const shownPath = mode === "connections" ? paths[pathIndex] : undefined;
  useEffect(() => {
    if (shownPath) setPendingFit({ ids: shownPath, delay: 120 });
  }, [shownPath]);

  /* ---------------- Evidenziazione ---------------- */

  const highlight = useMemo<Highlight>(() => {
    if (!scene || !model) return EMPTY_HIGHLIGHT;
    const drawn = (id: string) => scene.drawnIdOf.get(id) ?? id;
    const edgesAmong = (ids: Set<string>) => {
      const result = new Set<string>();
      for (const edge of scene.edges) {
        if (ids.has(edge.from) && ids.has(edge.to)) result.add(edge.id);
      }
      return result;
    };
    const fromPath = (path: string[], primary: string[]): Highlight => ({
      active: true,
      nodes: new Set(path.map(drawn)),
      edges: new Set(pathEdgeIds(model, path)),
      primary: new Set(primary.map(drawn)),
      path: path.map(drawn),
    });

    if (preview && preview.length > 0) {
      const nodes = new Set(preview.map(drawn));
      return {
        active: true,
        nodes,
        edges: edgesAmong(nodes),
        primary: new Set([drawn(preview[0])]),
        path: null,
      };
    }
    if (mode === "connections" && paths[pathIndex] && pathEnds.from && pathEnds.to) {
      return fromPath(paths[pathIndex], [pathEnds.from, pathEnds.to]);
    }
    if (activeInsight) {
      const path = activeInsight.path;
      if (path && path.length > 1) {
        const base = fromPath(path, [path[0], path[path.length - 1]]);
        activeInsight.nodeIds.forEach((id) => base.nodes.add(drawn(id)));
        return base;
      }
      const nodes = new Set(activeInsight.nodeIds.map(drawn));
      const edges = new Set(activeInsight.edgeIds);
      if (edges.size === 0) edgesAmong(nodes).forEach((id) => edges.add(id));
      return {
        active: true,
        nodes,
        edges,
        primary: new Set(activeInsight.nodeIds.slice(0, 1).map(drawn)),
        path: null,
      };
    }
    if (examined) {
      // Il cammino che già unisce le due voci spiega il suggerimento.
      const path = shortestPath(model, examined.fromId, examined.toId);
      if (path && path.length <= 6) return fromPath(path, [examined.fromId, examined.toId]);
      const nodes = new Set([drawn(examined.fromId), drawn(examined.toId)]);
      return { active: true, nodes, edges: new Set(), primary: nodes, path: null };
    }
    if (selection.length > 0) {
      const chosen = new Set(selection.map(drawn));
      const nodes = new Set(chosen);
      const edges = new Set<string>();
      for (const edge of scene.edges) {
        if (chosen.has(edge.from) || chosen.has(edge.to)) {
          edges.add(edge.id);
          nodes.add(edge.from);
          nodes.add(edge.to);
        }
      }
      return { active: true, nodes, edges, primary: chosen, path: null };
    }
    return EMPTY_HIGHLIGHT;
  }, [scene, model, preview, mode, paths, pathIndex, pathEnds, activeInsight, examined, selection]);

  const selectionSet = useMemo(
    () => new Set(scene ? selection.map((id) => scene.drawnIdOf.get(id) ?? id) : selection),
    [selection, scene]
  );

  /* ---------------- Dopo la scena: posizioni salvate e inquadrature ---------------- */

  useEffect(() => {
    if (!pendingPositions) return;
    canvas.current?.applyPositions(
      new Map(
        [...pendingPositions].map(([id, p]) => [id, { x: p.x, y: p.y, pinned: Boolean(p.pinned) }])
      )
    );
    setPendingPositions(null);
  }, [pendingPositions, scene]);

  // Pannelli aperti su schermi larghi: le inquadrature usano lo spazio libero.
  const rightPanelOpen = selection.length > 0;
  useEffect(() => {
    const wide = typeof window !== "undefined" && window.innerWidth >= 640;
    canvas.current?.setInsets({
      left: wide && leftPanel ? 384 : 0,
      right: wide && rightPanelOpen ? 384 : 0,
    });
  }, [leftPanel, rightPanelOpen, scene]);

  // Il timer vive in un ref: azzerare `pendingFit` non deve cancellarlo.
  const fitTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!pendingFit) return;
    const { ids, delay } = pendingFit;
    const drawnIds = ids?.map((id) => scene?.drawnIdOf.get(id) ?? id);
    window.clearTimeout(fitTimer.current);
    fitTimer.current = window.setTimeout(
      () => {
        if (drawnIds && drawnIds.length === 1) canvas.current?.centerOn(drawnIds[0], 1.3);
        else canvas.current?.fit(drawnIds, { maxScale: 1.4, padding: 110 });
      },
      reducedMotion ? 0 : delay
    );
    // Consuma solo questa richiesta: una nuova arrivata nel frattempo resta.
    setPendingFit((current) => (current === pendingFit ? null : current));
  }, [pendingFit, scene, reducedMotion]);
  useEffect(() => () => window.clearTimeout(fitTimer.current), []);

  /* ---------------- Azioni ---------------- */

  const setMode = useCallback(
    (next: MapMode) => {
      setModeState(next);
      setPlaying(false);
      if (next !== "connections") setPathEnds({ from: null, to: null });
      if (next === "timeline" && timeRange) setTimeCursor(timeRange.max);
      announce(`Modalità ${MODES[next].label}: ${MODES[next].hint}`);
      setPendingFit({ delay: 650 });
    },
    [announce, timeRange]
  );

  /** Se filtri, focus o modalità nascondono delle voci, li allarga. */
  const reveal = useCallback(
    (ids: string[]) => {
      if (!scene || ids.every((id) => scene.visible.has(id))) return false;
      const config = MODES[mode];
      if (config.types !== null || config.families !== null || mode === "timeline") {
        setModeState("universe");
      }
      setFilters(DEFAULT_FILTERS);
      setFocus(null);
      setCollapsed([]);
      toast("Vista allargata", {
        description: "Ho tolto filtri e focus per mostrarti le voci coinvolte.",
      });
      return true;
    },
    [scene, mode]
  );

  const select = useCallback(
    (id: string, options: { center?: boolean } = {}) => {
      const node = model?.nodeById.get(id);
      if (!node) return;
      setSelection([id]);
      setActiveInsight(null);
      setExamined(null);
      setPreview(null);
      setHistory((list) => (list[list.length - 1] === id ? list : [...list, id].slice(-50)));
      if (isSmallScreen()) setLeftPanel(null);
      const revealed = reveal([id]);
      if (options.center !== false) setPendingFit({ ids: [id], delay: revealed ? 500 : 0 });
      announce(`${node.name}, ${ENTITY_REGISTRY[node.type].label}`);
    },
    [model, reveal, announce]
  );

  const goBack = useCallback(() => {
    const previous = history[history.length - 2];
    if (!previous) return;
    setHistory((list) => list.slice(0, -1));
    setSelection([previous]);
    setPendingFit({ ids: [previous], delay: 0 });
  }, [history]);

  const applyInsight = useCallback(
    (insight: Insight) => {
      setActiveInsight(insight);
      setExamined(null);
      setPreview(null);
      if (isSmallScreen()) {
        setLeftPanel(null);
        setSelection([]);
      }
      const revealed = reveal(insight.nodeIds);
      setPendingFit({ ids: insight.nodeIds, delay: revealed ? 550 : 0 });
      announce(
        `${CATEGORY_LABEL[insight.category]}, ${certaintyLabel(insight.certainty)}: ${insight.title}`
      );
    },
    [reveal, announce]
  );

  const examine = useCallback(
    (suggestion: Suggestion) => {
      setExamined(suggestion);
      setActiveInsight(null);
      setPreview(null);
      if (isSmallScreen()) setLeftPanel(null);
      const revealed = reveal([suggestion.fromId, suggestion.toId]);
      setPendingFit({ ids: [suggestion.fromId, suggestion.toId], delay: revealed ? 550 : 0 });
      announce(`Suggerimento: ${suggestion.reason}`);
    },
    [reveal, announce]
  );

  const clearContext = useCallback(() => {
    setActiveInsight(null);
    setExamined(null);
    setPreview(null);
  }, []);

  const entityById = useMemo(
    () => new Map((entities.data ?? []).map((entity) => [entity.id, entity])),
    [entities.data]
  );

  const confirmSuggestion = async (fromId: string, toId: string, label: string) => {
    const from = entityById.get(fromId);
    const to = entityById.get(toId);
    if (!from || !to) {
      toast.error("Voci non trovate", { description: "Ricarica la pagina e riprova." });
      return;
    }
    try {
      await addRelation.mutateAsync({ from, to, label });
      setAccepting(null);
      setExamined(null);
      announce(`Legame creato: ${from.name} ${label} ${to.name}`);
    } catch {
      // Il messaggio d'errore arriva già dalla mutazione condivisa del portale.
    }
  };

  const ignoreSuggestion = (suggestion: Suggestion) => {
    storage.ignore(pairKey(suggestion.fromId, suggestion.toId));
    if (examined?.id === suggestion.id) setExamined(null);
    toast("Suggerimento ignorato", { description: "Puoi ripristinarlo dal pannello Analisi." });
  };

  const setPinnedFlag = (id: string, value: boolean) =>
    setPinned((current) => {
      const copy = new Set(current);
      if (value) copy.add(id);
      else copy.delete(id);
      return copy;
    });

  const togglePin = (id: string) => {
    const next = !pinned.has(id);
    canvas.current?.setPinned(id, next);
    setPinnedFlag(id, next);
  };

  const unpinAll = () => {
    canvas.current?.unpinAll();
    setPinned(new Set());
  };

  const collapsibleCommunities = useMemo(() => {
    if (!analysis) return [];
    const keep = new Set(selection.map((id) => analysis.metrics[id]?.community));
    return analysis.communities
      .filter((community) => community.memberIds.length >= 4 && !keep.has(community.id))
      .map((community) => community.id);
  }, [analysis, selection]);

  const toggleCollapse = () => {
    if (collapsed.length > 0) {
      setCollapsed([]);
      announce("Gruppi espansi");
    } else {
      setCollapsed(collapsibleCommunities);
      announce(
        `${collapsibleCommunities.length} gruppi compressi: clicca un gruppo per riaprirlo`
      );
    }
    setPendingFit({ delay: 600 });
  };

  const resetAll = () => {
    setFilters(DEFAULT_FILTERS);
    setFocus(null);
    setCollapsed([]);
    setSelection([]);
    clearContext();
    setPathEnds({ from: null, to: null });
    unpinAll();
    setModeState(prefs.defaultMode);
    canvas.current?.reheat();
    setPendingFit({ delay: 700 });
    announce("Vista iniziale ripristinata");
  };

  const saveView = (name: string) => {
    const snapshot = canvas.current?.snapshot();
    const positions: SavedView["positions"] = {};
    snapshot?.positions.forEach((p, id) => {
      positions[id] = [Math.round(p.x), Math.round(p.y), p.pinned];
    });
    storage.saveView({
      id:
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : String(Date.now()),
      name,
      createdAt: Date.now(),
      mode,
      filters,
      focus,
      collapsed,
      positions,
    });
    toast.success("Vista salvata", { description: name });
  };

  const loadView = (view: SavedView) => {
    const positions: KnownPositions = new Map(
      Object.entries(view.positions).map(([id, [x, y, isPinned]]) => [
        id,
        { x, y, pinned: isPinned },
      ])
    );
    setModeState(view.mode);
    setFilters({ ...DEFAULT_FILTERS, ...view.filters });
    setFocus(view.focus);
    setCollapsed(view.collapsed);
    setKnown(positions);
    setPinned(new Set([...positions].filter(([, p]) => p.pinned).map(([id]) => id)));
    setPendingPositions(positions);
    clearContext();
    setSelection([]);
    announce(`Vista «${view.name}» caricata`);
  };

  const runExport = async (kind: ExportKind) => {
    const handle = canvas.current;
    if (!handle || !scene || !model) return;
    setExporting(kind);
    const snapshot = handle.snapshot();
    const exportScene = {
      nodes: renderNodes,
      edges: scene.edges,
      hulls: scene.hulls,
      positions: snapshot.positions,
    };
    const stamp = new Date().toISOString().slice(0, 10);
    const base = `amberland-mappa-${mode}-${stamp}`;
    const title = `Mappa delle Relazioni · ${MODES[mode].label}`;
    try {
      if (kind === "svg") {
        const svg = exportSvg(exportScene, { title });
        downloadBlob(new Blob([svg], { type: "image/svg+xml" }), `${base}.svg`);
      } else {
        const { blob, withoutImages } = await exportPng(exportScene, handle.renderTo, {
          scale: kind === "pdf" ? 2.5 : 2,
          images: prefs.showImages,
        });
        if (withoutImages) {
          toast("Ritratti omessi", {
            description: "Alcune immagini non consentono l'esportazione: restano le icone.",
          });
        }
        if (kind === "png") {
          downloadBlob(blob, `${base}.png`);
        } else {
          const typeCounts = new Map<EntityType, number>();
          const familyCounts = new Map<EdgeFamily, number>();
          for (const id of scene.visible) {
            const node = model.nodeById.get(id);
            if (node) typeCounts.set(node.type, (typeCounts.get(node.type) ?? 0) + 1);
          }
          let relationCount = 0;
          for (const list of scene.edgeSources.values()) {
            for (const edge of list) {
              familyCounts.set(edge.family, (familyCounts.get(edge.family) ?? 0) + 1);
              relationCount++;
            }
          }
          const pdf = await exportPdf(blob, {
            title,
            subtitle: new Date().toLocaleDateString("it-IT", {
              day: "numeric",
              month: "long",
              year: "numeric",
            }),
            categories: [...typeCounts].map(([type, count]) => ({
              label: ENTITY_REGISTRY[type].plural,
              color: prefs.palette[type] ?? CATEGORY_STYLE[type].color,
              count,
            })),
            families: FAMILY_ORDER.filter((family) => familyCounts.has(family)).map((family) => ({
              label: FAMILY_STYLE[family].label,
              color: FAMILY_STYLE[family].color,
              count: familyCounts.get(family)!,
            })),
            stats: [
              { label: "Voci mostrate", value: String(scene.visible.size) },
              { label: "Legami mostrati", value: String(relationCount) },
              ...(analysis
                ? [
                    {
                      label: "Gruppi (almeno 3 voci)",
                      value: String(
                        analysis.communities.filter((c) => c.memberIds.length >= 3).length
                      ),
                    },
                    { label: "Parti separate del mondo", value: String(analysis.stats.components) },
                    { label: "Voci senza legami", value: String(analysis.stats.isolated) },
                  ]
                : []),
            ],
            insights: (analysis?.insights ?? [])
              .filter((insight) => insight.priority >= 45)
              .sort((a, b) => b.priority - a.priority)
              .slice(0, 12)
              .map((insight) => ({
                title: insight.title,
                detail: insight.detail,
                certainty: certaintyLabel(insight.certainty),
              })),
          });
          downloadBlob(pdf, `${base}.pdf`);
        }
      }
      toast.success(`Mappa esportata in ${kind.toUpperCase()}`);
    } catch (cause) {
      toast.error("Esportazione non riuscita", {
        description: cause instanceof Error ? cause.message : undefined,
      });
    } finally {
      setExporting(null);
    }
  };

  /* ---------------- Interazioni dalla tela ---------------- */

  /** In modalità Connessioni ogni voce scelta diventa un estremo del percorso. */
  const pickEndpoint = (id: string) =>
    setPathEnds((ends) => {
      if (!ends.from || ends.to) return { from: id, to: null };
      return ends.from === id ? ends : { from: ends.from, to: id };
    });

  const onNodeClick = (id: string, { additive }: { additive: boolean }) => {
    if (id.startsWith("group:")) {
      const community = Number(id.slice("group:".length));
      setCollapsed((list) => list.filter((value) => value !== community));
      announce("Gruppo espanso");
      return;
    }
    if (mode === "connections") pickEndpoint(id);
    if (additive) {
      setSelection((list) =>
        list.includes(id) ? list.filter((item) => item !== id) : [...list, id]
      );
      clearContext();
      return;
    }
    select(id, { center: false });
  };

  const onNodeDoubleClick = (id: string) => {
    if (id.startsWith("group:")) {
      onNodeClick(id, { additive: false });
      return;
    }
    setFocus((current) =>
      current && current.ids.length === 1 && current.ids[0] === id
        ? null
        : { ids: [id], depth: 1, types: [] }
    );
    setSelection([id]);
    setPendingFit({ ids: [id], delay: 500 });
  };

  const onBackgroundClick = () => {
    if (activeInsight || examined) clearContext();
    else setSelection([]);
  };

  /* ---------------- Scorciatoie da tastiera ---------------- */

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (document.querySelector("[role='dialog']")) return;
      if (event.key === "Escape") {
        if (typing) return;
        if (activeInsight || examined || preview) clearContext();
        else if (selection.length) setSelection([]);
        else if (legendOpen) setLegendOpen(false);
        else if (leftPanel) setLeftPanel(null);
        else if (focus) setFocus(null);
        return;
      }
      if (typing || event.ctrlKey || event.metaKey) return;
      if (event.altKey) {
        if (event.key === "ArrowLeft") {
          event.preventDefault();
          goBack();
        }
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "/") {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (key === "f") {
        canvas.current?.fit();
      } else if (key === "a") {
        setLeftPanel((panel) => (panel === "insights" ? null : "insights"));
      } else if (key === "v") {
        setLeftPanel((panel) => (panel === "filters" ? null : "filters"));
      } else if (key === "l") {
        setLegendOpen((open) => !open);
      } else if (/^[1-7]$/.test(key)) {
        setMode(MODE_ORDER[Number(key) - 1]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeInsight, examined, preview, selection, legendOpen, leftPanel, focus, goBack, clearContext, setMode]);

  /* ---------------- Insight «nuovi» ---------------- */

  const seen = useMemo(() => new Set(storage.seen), [storage.seen]);
  const newInsights = useMemo(
    () => (analysis?.insights ?? []).filter((insight) => !seen.has(insight.id)).length,
    [analysis, seen]
  );
  const ignored = useMemo(() => new Set(storage.ignored), [storage.ignored]);

  // All'apertura del pannello si fotografa cosa era già visto, poi si segna tutto.
  useEffect(() => {
    if (leftPanel !== "insights" || !analysis) {
      if (leftPanel !== "insights") setSeenAtOpen(null);
      return;
    }
    setSeenAtOpen((current) => current ?? new Set(storage.seen));
    storage.markSeen(analysis.insights.map((insight) => insight.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leftPanel, analysis]);

  const openLeft = (panel: Exclude<LeftPanel, null>) => {
    setLeftPanel((current) => (current === panel ? null : panel));
    if (isSmallScreen()) setSelection([]);
  };

  /* ---------------- Render ---------------- */

  if (!mounted) return null;

  const primary = selection.length === 1 ? (model?.nodeById.get(selection[0]) ?? null) : null;
  const hoveredEdges =
    edgeHover && scene ? (scene.edgeSources.get(edgeHover.edgeId) ?? []) : [];
  const hoveredNode = nodeHover && model ? (model.nodeById.get(nodeHover.id) ?? null) : null;
  const filterCount = activeFilterCount(filters);
  const visibleRelations = scene
    ? [...scene.edgeSources.values()].reduce((sum, list) => sum + list.length, 0)
    : 0;
  const bigCommunities =
    analysis?.communities.filter((community) => community.memberIds.length >= 3).length ?? 0;

  const workspace = (
    <TooltipProvider delayDuration={350}>
      <div
        className="fixed inset-x-0 top-12 bottom-16 z-30 overflow-hidden bg-surface-0 sm:top-13 lg:top-0 lg:bottom-0 lg:left-72"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 50% 40%, rgba(255,255,255,0.025), transparent 65%)",
        }}
        onPointerMove={(event) => {
          mouse.current = { x: event.clientX, y: event.clientY };
        }}
      >
        <h1 className="sr-only">Mappa delle Relazioni</h1>
        <div aria-live="polite" className="sr-only">
          {announcement}
        </div>

        {model && scene ? (
          <div className="absolute inset-0">
            <MapCanvas
              ref={canvas}
              nodes={renderNodes}
              edges={scene.edges}
              groups={scene.groups}
              hulls={scene.hulls}
              highlight={highlight}
              selection={selectionSet}
              labels={prefs.labels}
              arrows={prefs.arrows}
              images={prefs.showImages}
              forces={scene.forces}
              targets={scene.targets}
              known={known}
              reducedMotion={reducedMotion}
              onNodeClick={onNodeClick}
              onNodeDoubleClick={onNodeDoubleClick}
              onBackgroundClick={onBackgroundClick}
              onHoverNode={(id) =>
                setNodeHover(id ? { id, x: mouse.current.x, y: mouse.current.y } : null)
              }
              onHoverEdge={setEdgeHover}
              onLasso={(ids, additive) => {
                const real = ids.filter((id) => !id.startsWith("group:"));
                setSelection((list) => (additive ? [...new Set([...list, ...real])] : real));
                clearContext();
                announce(`${real.length} voci selezionate`);
              }}
              onPinChange={setPinnedFlag}
              ariaLabel={`Mappa delle relazioni, modalità ${MODES[mode].label}: ${scene.visible.size} voci e ${visibleRelations} legami. Cerca una voce con il tasto barra; frecce per spostarti, più e meno per lo zoom, F per inquadrare tutto.`}
            />
          </div>
        ) : null}

        {loading || (!model && !error) ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
            <Loader2
              className="size-6 animate-spin text-gold/70 motion-reduce:animate-none"
              aria-hidden
            />
            Preparo la mappa del mondo…
          </div>
        ) : null}
        {error ? (
          <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
            Non riesco a caricare le voci del mondo. Ricarica la pagina.
          </div>
        ) : null}
        {model && model.nodes.length === 0 ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="font-heading text-lg text-parchment">Il mondo è ancora da scrivere</p>
            <p className="text-sm text-muted-foreground">
              Quando nasceranno voci e legami, la mappa li mostrerà qui.
            </p>
          </div>
        ) : null}
        {model && scene && model.nodes.length > 0 && scene.nodes.length === 0 ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
            <div className="glass elev-3 pointer-events-auto rounded-xl px-5 py-4 text-center">
              <p className="text-sm text-parchment">Nessuna voce corrisponde a modalità e filtri.</p>
              <button
                type="button"
                className="mt-2 text-[13px] text-gold hover:underline"
                onClick={resetAll}
              >
                Torna alla vista iniziale
              </button>
            </div>
          </div>
        ) : null}

        {/* Barra superiore */}
        {model ? (
          <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex items-center gap-2">
            <div className="glass elev-3 pointer-events-auto flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-1.5 lg:flex-none">
              <span className="hidden pl-1.5 font-heading text-[14px] tracking-wide whitespace-nowrap text-parchment md:inline">
                Mappa delle Relazioni
              </span>
              <span className="mx-1 hidden h-5 w-px bg-hairline md:inline" aria-hidden />
              <MapSearch
                model={model}
                visible={scene?.visible ?? EMPTY_SET}
                onPick={(id) => {
                  if (mode === "connections") pickEndpoint(id);
                  select(id);
                }}
                inputRef={searchRef}
              />
              <ModeSwitch mode={mode} onMode={setMode} />
            </div>
            <div className="hidden flex-1 lg:block" />
            <div className="glass elev-3 pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-xl p-1">
              <ToolButton
                icon={Sparkles}
                label="Analisi: insight e legami suggeriti"
                shortcut="A"
                active={leftPanel === "insights"}
                badge={newInsights || null}
                onClick={() => openLeft("insights")}
              />
              <ToolButton
                icon={SlidersHorizontal}
                label="Filtri, aspetto, viste ed export"
                shortcut="V"
                active={leftPanel === "filters"}
                badge={filterCount || null}
                onClick={() => openLeft("filters")}
              />
            </div>
          </div>
        ) : null}

        {model ? (
          <ExplanationCard
            insight={activeInsight}
            suggestion={examined}
            model={model}
            isMaster={isMaster}
            onClose={clearContext}
            onOpen={(id) => select(id)}
            onAccept={setAccepting}
          />
        ) : null}

        {/* Pannelli */}
        {model && leftPanel === "insights" ? (
          <InsightsPanel
            model={model}
            analysis={analysis}
            computing={computing}
            activeId={activeInsight?.id ?? null}
            seen={seenAtOpen ?? seen}
            ignored={ignored}
            isMaster={isMaster}
            tab={insightsTab}
            onTab={setInsightsTab}
            onClose={() => setLeftPanel(null)}
            onInsight={applyInsight}
            onExamine={examine}
            onAccept={setAccepting}
            onIgnore={ignoreSuggestion}
            onRestoreIgnored={storage.restoreIgnored}
          />
        ) : null}
        {model && leftPanel === "filters" ? (
          <FiltersPanel
            tab={filtersTab}
            onTab={setFiltersTab}
            model={model}
            analysis={analysis}
            mode={mode}
            filters={filters}
            onFilters={setFilters}
            prefs={prefs}
            onPrefs={storage.setPrefs}
            onResetPrefs={storage.resetPrefs}
            isMaster={isMaster}
            views={storage.views}
            onSaveView={saveView}
            onLoadView={loadView}
            onDeleteView={storage.deleteView}
            onExport={(kind) => void runExport(kind)}
            exporting={exporting}
            onResetLayout={resetAll}
            onClose={() => setLeftPanel(null)}
          />
        ) : null}
        {model && primary && scene ? (
          <EntityPanel
            key={primary.id}
            node={primary}
            model={model}
            analysis={analysis}
            visible={scene.visible}
            isMaster={isMaster}
            pinned={pinned.has(primary.id)}
            insights={(analysis?.insights ?? []).filter((insight) =>
              insight.nodeIds.includes(primary.id)
            )}
            suggestions={(analysis?.suggestions ?? []).filter(
              (suggestion) =>
                (suggestion.fromId === primary.id || suggestion.toId === primary.id) &&
                !ignored.has(pairKey(suggestion.fromId, suggestion.toId))
            )}
            focusDepth={
              focus && focus.ids.length === 1 && focus.ids[0] === primary.id ? focus.depth : null
            }
            canGoBack={history.length > 1}
            onClose={() => setSelection([])}
            onSelect={(id) => select(id)}
            onPreview={setPreview}
            onFocus={(depth) => {
              setFocus(depth ? { ids: [primary.id], depth, types: [] } : null);
              setPendingFit({ ids: [primary.id], delay: 500 });
            }}
            onPathFrom={(id) => {
              setModeState("connections");
              setPathEnds({ from: id, to: null });
              announce("Modalità Connessioni: clicca la seconda voce");
            }}
            onTogglePin={() => togglePin(primary.id)}
            onCenter={() => canvas.current?.centerOn(primary.id, 1.4)}
            onEdit={() => {
              const entity = entityById.get(primary.id);
              if (entity) setEditing(entity);
            }}
            onInsight={applyInsight}
            onExamine={examine}
            onAccept={setAccepting}
            onIgnore={ignoreSuggestion}
            onBack={goBack}
          />
        ) : null}
        {model && selection.length > 1 ? (
          <SelectionPanel
            nodes={selection
              .map((id) => model.nodeById.get(id))
              .filter((node) => node !== undefined)}
            onClose={() => setSelection([])}
            onSelect={(id) => select(id)}
            onFit={() => setPendingFit({ ids: selection, delay: 0 })}
            onFocus={() => {
              setFocus({ ids: selection, depth: 1, types: [] });
              setPendingFit({ ids: selection, delay: 500 });
            }}
            onPath={() => {
              setModeState("connections");
              setPathEnds({ from: selection[0], to: selection[1] });
            }}
            onRemove={(id) => setSelection((list) => list.filter((item) => item !== id))}
          />
        ) : null}

        {legendOpen && model ? (
          <Legend
            model={model}
            isMaster={isMaster}
            analytic={MODES[mode].flags}
            palette={prefs.palette}
            onClose={() => setLegendOpen(false)}
          />
        ) : null}

        {/* Barra contestuale (focus, cronologia, percorsi): sopra la barra inferiore,
            centrata nello spazio lasciato libero dai pannelli. */}
        {model && scene ? (
          <div
            className={cn(
              "pointer-events-none absolute inset-x-3 bottom-[60px] z-10 flex justify-center sm:bottom-3 sm:px-[150px]",
              leftPanel && "sm:left-[384px] sm:pl-0",
              selection.length > 0 && "sm:right-[384px] sm:pr-0"
            )}
          >
              {mode === "connections" ? (
                <ConnectionsBar
                  model={model}
                  from={pathEnds.from}
                  to={pathEnds.to}
                  paths={paths}
                  index={pathIndex}
                  onIndex={setPathIndex}
                  onSwap={() => setPathEnds(({ from, to }) => ({ from: to, to: from }))}
                  onClear={() => setPathEnds({ from: null, to: null })}
                  onOpen={(id) => select(id)}
                />
              ) : mode === "timeline" && timeRange && timeCursor !== null ? (
                <TimelineBar
                  min={timeRange.min}
                  max={timeRange.max}
                  value={timeCursor}
                  playing={playing}
                  count={scene.visible.size}
                  onChange={(value) => {
                    setPlaying(false);
                    setTimeCursor(value);
                  }}
                  onPlay={() => {
                    if (!playing && timeCursor >= timeRange.max) setTimeCursor(timeRange.min);
                    setPlaying((value) => !value);
                  }}
                />
              ) : focus ? (
                <FocusBar
                  focus={focus}
                  model={model}
                  onDepth={(depth) => setFocus({ ...focus, depth })}
                  onType={(type) => setFocus({ ...focus, types: type ? [type] : [] })}
                  onClear={() => {
                    setFocus(null);
                    setPendingFit({ delay: 600 });
                  }}
                />
              ) : null}
          </div>
        ) : null}

        {/* Barra inferiore: legenda e statistiche, contesto, navigazione */}
        {model && scene ? (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex items-end gap-2">
            <div className="glass elev-3 pointer-events-auto flex shrink-0 items-center gap-1 rounded-xl p-1 sm:pr-3">
              <ToolButton
                icon={BookOpen}
                label="Legenda"
                shortcut="L"
                side="top"
                active={legendOpen}
                onClick={() => setLegendOpen((open) => !open)}
              />
              <p className="hidden text-[12px] whitespace-nowrap text-muted-foreground tabular-nums sm:block">
                <span className="text-foreground">{scene.visible.size}</span> voci ·{" "}
                <span className="text-foreground">{visibleRelations}</span> legami
                {analysis ? (
                  <span className="hidden md:inline">
                    {" "}
                    · <span className="text-foreground">{bigCommunities}</span> gruppi
                  </span>
                ) : null}
                {computing ? (
                  <Loader2
                    className="ml-1.5 inline size-3 animate-spin align-[-2px] motion-reduce:animate-none"
                    aria-label="Analisi in corso"
                  />
                ) : null}
              </p>
            </div>

            <div className="flex-1" />

            <div className="glass elev-3 pointer-events-auto flex shrink-0 flex-col items-center gap-0.5 rounded-xl p-1 sm:flex-row">
              <ToolButton
                icon={Plus}
                label="Avvicina"
                shortcut="+"
                side="top"
                onClick={() => canvas.current?.zoomBy(1.3)}
              />
              <ToolButton
                icon={Minus}
                label="Allontana"
                shortcut="−"
                side="top"
                onClick={() => canvas.current?.zoomBy(0.77)}
              />
              <ToolButton
                icon={Maximize}
                label="Inquadra tutto"
                shortcut="F"
                side="top"
                onClick={() => canvas.current?.fit()}
              />
              <ToolButton
                icon={Layers}
                label={collapsed.length ? "Espandi i gruppi" : "Comprimi ogni gruppo in un nodo"}
                side="top"
                active={collapsed.length > 0}
                disabled={!analysis || (collapsed.length === 0 && collapsibleCommunities.length === 0)}
                onClick={toggleCollapse}
              />
              {pinned.size > 0 ? (
                <ToolButton
                  icon={PinOff}
                  label={`Sblocca ${pinned.size} ${pinned.size === 1 ? "nodo" : "nodi"}`}
                  side="top"
                  onClick={unpinAll}
                />
              ) : null}
              <ToolButton
                icon={RotateCcw}
                label="Torna alla vista iniziale"
                side="top"
                onClick={resetAll}
              />
            </div>
          </div>
        ) : null}

        {model && edgeHover && hoveredEdges.length > 0 ? (
          <EdgeTooltip edges={hoveredEdges} model={model} x={edgeHover.x} y={edgeHover.y} />
        ) : null}
        {model && hoveredNode && nodeHover && !edgeHover ? (
          <NodeTooltip
            node={hoveredNode}
            degree={analysis?.metrics[hoveredNode.id]?.degree ?? 0}
            x={nodeHover.x}
            y={nodeHover.y}
          />
        ) : null}

        <Link
          href="/mondo"
          className="sr-only focus:not-sr-only focus:absolute focus:top-16 focus:left-3 focus:z-40 focus:rounded-md focus:bg-surface-2 focus:px-3 focus:py-2 focus:text-sm"
        >
          Torna all&apos;Atlante del mondo
        </Link>
      </div>

      {editing ? (
        <EntityFormSheet
          open
          onOpenChange={(open) => (!open ? setEditing(null) : undefined)}
          entity={editing}
        />
      ) : null}
      {accepting && model && isMaster ? (
        <AcceptSuggestionDialog
          key={accepting.id}
          suggestion={accepting}
          model={model}
          pending={addRelation.isPending}
          onCancel={() => setAccepting(null)}
          onConfirm={(from, to, label) => void confirmSuggestion(from, to, label)}
        />
      ) : null}
    </TooltipProvider>
  );

  return createPortal(workspace, document.body);
}
