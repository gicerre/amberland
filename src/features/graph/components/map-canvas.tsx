"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";

import { ForceLayout, type ForceSettings, type KnownPositions } from "../layout/force";
import { ImageCache } from "../render/images";
import {
  controlPoint,
  distanceToEdge,
  drawFrame,
  type FrameInput,
  type Highlight,
  type Hull,
  type Point,
  type RenderEdge,
  type RenderNode,
  type View,
} from "../render/renderer";

/* ============================================================
 * Tela della mappa: layout, disegno e interazione su <canvas>.
 * Imperativa per prestazioni (60 fps con migliaia di nodi): React
 * passa i dati, la tela ridisegna solo quando qualcosa cambia.
 * ============================================================ */

export interface EdgeHover {
  edgeId: string;
  x: number;
  y: number;
}

export interface MapSnapshot {
  view: View;
  width: number;
  height: number;
  positions: Map<string, { x: number; y: number; pinned: boolean }>;
}

export interface MapCanvasHandle {
  fit(ids?: string[], options?: { padding?: number; maxScale?: number }): void;
  zoomBy(factor: number): void;
  centerOn(id: string, scale?: number): void;
  /** Spazio coperto dai pannelli (px): le inquadrature lo evitano. */
  setInsets(insets: { left: number; right: number }): void;
  unpinAll(): void;
  setPinned(id: string, pinned: boolean): void;
  reheat(): void;
  snapshot(): MapSnapshot;
  /** Riapplica posizioni salvate (viste personali). */
  applyPositions(positions: Map<string, { x: number; y: number; pinned: boolean }>): void;
  /** Disegna su un canvas esterno (export PNG). */
  renderTo(
    canvas: HTMLCanvasElement,
    view: View,
    width: number,
    height: number,
    options: { background: string; images: boolean }
  ): void;
}

interface MapCanvasProps {
  nodes: RenderNode[];
  edges: RenderEdge[];
  groups: Map<string, number>;
  hulls: Hull[];
  highlight: Highlight;
  selection: Set<string>;
  labels: "auto" | "all" | "none";
  arrows: boolean;
  images: boolean;
  forces: Partial<ForceSettings>;
  /** Bersagli fissi (modalità gerarchica). */
  targets: Map<string, Point> | null;
  known: KnownPositions;
  reducedMotion: boolean;
  onNodeClick(id: string, modifiers: { additive: boolean }): void;
  onNodeDoubleClick(id: string): void;
  onBackgroundClick(): void;
  onHoverNode(id: string | null): void;
  onHoverEdge(hover: EdgeHover | null): void;
  onLasso(ids: string[], additive: boolean): void;
  onPinChange(id: string, pinned: boolean): void;
  ariaLabel: string;
}

const MIN_SCALE = 0.08;
const MAX_SCALE = 4;

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  props,
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layout = useRef(new ForceLayout());
  const view = useRef<View>({ x: 0, y: 0, scale: 1 });
  const size = useRef({ width: 0, height: 0, dpr: 1 });
  const dirty = useRef(true);
  const frame = useRef(0);
  const fitted = useRef(false);
  const viewAnimation = useRef<{ from: View; to: View; start: number; duration: number } | null>(
    null
  );
  const hover = useRef<{ node: string | null; edge: string | null }>({ node: null, edge: null });
  const lasso = useRef<FrameInput["lasso"]>(null);
  const fontFamily = useRef("Inter, system-ui, sans-serif");
  const insets = useRef({ left: 0, right: 0 });
  const propsRef = useRef(props);
  propsRef.current = props;

  const images = useRef<{ full: ImageCache; icons: ImageCache } | null>(null);
  if (images.current === null && typeof window !== "undefined") {
    const full = new ImageCache(() => invalidate());
    // Con le immagini spente restano le icone di categoria.
    const icons = {
      get: (url: string, asIs = false) => (asIs ? full.get(url, true) : null),
    } as unknown as ImageCache;
    images.current = { full, icons };
  }

  const nodeById = useMemo(
    () => new Map(props.nodes.map((node) => [node.id, node])),
    [props.nodes]
  );
  const neighbors = useMemo(() => {
    const map = new Map<string, Set<string>>();
    const add = (a: string, b: string) => {
      const set = map.get(a);
      if (set) set.add(b);
      else map.set(a, new Set([b]));
    };
    for (const edge of props.edges) {
      add(edge.from, edge.to);
      add(edge.to, edge.from);
    }
    return map;
  }, [props.edges]);
  // Il layout riparte solo se cambia la struttura (non per uno spillo o un colore).
  const structure = useMemo(
    () => props.nodes.map((node) => `${node.id}:${Math.round(node.radius)}`).join("|"),
    [props.nodes]
  );
  const derived = useRef({ nodeById, neighbors });
  derived.current = { nodeById, neighbors };

  /* ---------------- Ciclo di disegno ---------------- */

  function position(id: string): Point | undefined {
    const index = layout.current.index.get(id);
    return index === undefined ? undefined : layout.current.nodes[index];
  }

  function needsMotion() {
    const current = propsRef.current;
    return (
      !current.reducedMotion &&
      (current.highlight.path !== null || current.nodes.some((node) => node.fresh))
    );
  }

  function buildFrame(time: number, withImages = propsRef.current.images): FrameInput {
    const current = propsRef.current;
    return {
      width: size.current.width,
      height: size.current.height,
      view: view.current,
      position,
      nodes: current.nodes,
      nodeById: derived.current.nodeById,
      edges: current.edges,
      neighbors: derived.current.neighbors,
      highlight: current.highlight,
      hoverNode: hover.current.node,
      hoverEdge: hover.current.edge,
      selection: current.selection,
      hulls: current.hulls,
      labels: current.labels,
      arrows: current.arrows,
      images: images.current ? (withImages ? images.current.full : images.current.icons) : null,
      time,
      motion: !current.reducedMotion,
      font: fontFamily.current,
      lasso: lasso.current,
    };
  }

  function loop(time: number) {
    frame.current = 0;
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const sim = layout.current;
    let animating = false;

    if (sim.running) {
      // Più passi per frame sui grafi piccoli: assestamento più rapido.
      const steps = sim.nodes.length < 400 ? 2 : 1;
      for (let i = 0; i < steps; i++) sim.tick();
      dirty.current = true;
      animating = true;
      if (!fitted.current && sim.alpha < 0.35) {
        fitted.current = true;
        fitTo(undefined, { animate: false });
      }
    }
    const animation = viewAnimation.current;
    if (animation) {
      const t = Math.min(1, (time - animation.start) / animation.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      view.current = {
        x: animation.from.x + (animation.to.x - animation.from.x) * ease,
        y: animation.from.y + (animation.to.y - animation.from.y) * ease,
        scale: animation.from.scale + (animation.to.scale - animation.from.scale) * ease,
      };
      if (t >= 1) viewAnimation.current = null;
      dirty.current = true;
      animating = true;
    }
    if (needsMotion()) {
      dirty.current = true;
      animating = true;
    }
    if (dirty.current) {
      dirty.current = false;
      const { dpr } = size.current;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawFrame(context, buildFrame(time));
    }
    if (animating) schedule();
  }

  function schedule() {
    if (frame.current === 0 && typeof window !== "undefined") {
      frame.current = requestAnimationFrame(loop);
    }
  }

  function invalidate() {
    dirty.current = true;
    schedule();
  }

  /* ---------------- Vista ---------------- */

  function setView(next: View, animate: boolean) {
    const clamped = { ...next, scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, next.scale)) };
    if (!animate || propsRef.current.reducedMotion) {
      viewAnimation.current = null;
      view.current = clamped;
      invalidate();
      return;
    }
    viewAnimation.current = {
      from: { ...view.current },
      to: clamped,
      start: performance.now(),
      duration: 480,
    };
    schedule();
  }

  function fitTo(
    ids?: string[],
    {
      padding = 70,
      maxScale = 1.6,
      animate = true,
    }: { padding?: number; maxScale?: number; animate?: boolean } = {}
  ) {
    const list =
      ids && ids.length > 0
        ? ids.map((id) => position(id)).filter((point): point is Point => Boolean(point))
        : layout.current.nodes;
    const { width, height } = size.current;
    if (list.length === 0 || width === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of list) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
    const spanX = Math.max(maxX - minX, 60);
    const spanY = Math.max(maxY - minY, 60);
    // Area libera: la tela meno i pannelli (se lasciano abbastanza spazio).
    const covered = insets.current.left + insets.current.right;
    const useInsets = width - covered > 320;
    const freeLeft = useInsets ? insets.current.left : 0;
    const freeWidth = useInsets ? width - covered : width;
    const pad = Math.min(padding, freeWidth / 5, height / 5);
    const scale = Math.min(maxScale, (freeWidth - pad * 2) / spanX, (height - pad * 2) / spanY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    setView(
      { x: freeLeft + freeWidth / 2 - cx * scale, y: height / 2 - cy * scale, scale },
      animate
    );
  }

  function zoomAround(factor: number) {
    const { width, height } = size.current;
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.current.scale * factor));
    const cx = width / 2;
    const cy = height / 2;
    setView(
      {
        scale,
        x: cx - ((cx - view.current.x) / view.current.scale) * scale,
        y: cy - ((cy - view.current.y) / view.current.scale) * scale,
      },
      true
    );
  }

  /* ---------------- Dati → layout ---------------- */

  useEffect(() => {
    const sim = layout.current;
    sim.setSettings(props.forces);
    sim.setGraph(
      props.nodes.map((node) => ({
        id: node.id,
        radius: node.radius,
        group: props.groups.get(node.id) ?? -1,
      })),
      props.edges,
      props.known
    );
    for (const node of sim.nodes) {
      const target = props.targets?.get(node.id);
      node.tx = target?.x ?? null;
      node.ty = target?.y ?? null;
    }
    sim.reheat(props.targets ? 0.9 : 0.3);
    if (props.reducedMotion || sim.nodes.length > 1500) {
      // Niente animazione d'assestamento: si mostra il risultato.
      sim.settle(props.reducedMotion ? 400 : 140);
    } else if (!fitted.current && sim.nodes.length > 0) {
      sim.settle(Math.min(160, Math.round(40000 / sim.nodes.length)));
    }
    if (!fitted.current && sim.nodes.length > 0 && !sim.running) {
      fitted.current = true;
      fitTo(undefined, { animate: false });
    }
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structure, props.edges, props.groups, props.targets, props.forces]);

  useEffect(() => {
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.nodes, props.highlight, props.selection, props.hulls, props.labels, props.arrows, props.images]);

  /* ---------------- Dimensioni ---------------- */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const inter = getComputedStyle(document.documentElement).getPropertyValue("--font-inter").trim();
    fontFamily.current = `${inter || "Inter"}, system-ui, sans-serif`;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const previous = size.current;
      size.current = { width: rect.width, height: rect.height, dpr };
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      if (previous.width === 0) {
        view.current = { x: rect.width / 2, y: rect.height / 2, scale: 1 };
        if (layout.current.nodes.length > 0) {
          fitted.current = true;
          fitTo(undefined, { animate: false });
        }
      } else {
        // Il centro resta al centro durante il ridimensionamento.
        view.current = {
          ...view.current,
          x: view.current.x + (rect.width - previous.width) / 2,
          y: view.current.y + (rect.height - previous.height) / 2,
        };
      }
      invalidate();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      if (frame.current) cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------------- Interazione ---------------- */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const local = (event: { clientX: number; clientY: number }) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const toWorld = (point: Point) => ({
      x: (point.x - view.current.x) / view.current.scale,
      y: (point.y - view.current.y) / view.current.scale,
    });

    const hitNode = (point: Point): string | null => {
      const world = toWorld(point);
      const tolerance = 4 / view.current.scale;
      let best: string | null = null;
      let bestDistance = Infinity;
      for (const node of propsRef.current.nodes) {
        const p = position(node.id);
        if (!p) continue;
        const distance = Math.hypot(p.x - world.x, p.y - world.y);
        if (distance < node.radius * 1.25 + tolerance && distance < bestDistance) {
          best = node.id;
          bestDistance = distance;
        }
      }
      return best;
    };

    const hitEdge = (point: Point): string | null => {
      const world = toWorld(point);
      let best: string | null = null;
      let bestDistance = 6 / view.current.scale;
      for (const edge of propsRef.current.edges) {
        const a = position(edge.from);
        const b = position(edge.to);
        if (!a || !b) continue;
        const pad = 40;
        if (
          world.x < Math.min(a.x, b.x) - pad ||
          world.x > Math.max(a.x, b.x) + pad ||
          world.y < Math.min(a.y, b.y) - pad ||
          world.y > Math.max(a.y, b.y) + pad
        ) {
          continue;
        }
        const distance = distanceToEdge(world, a, b, controlPoint(a, b, edge.lane, edge.lanes));
        if (distance < bestDistance) {
          bestDistance = distance;
          best = edge.id;
        }
      }
      return best;
    };

    type Gesture =
      | { kind: "none" }
      | { kind: "pan"; start: Point; origin: View; moved: boolean }
      | { kind: "node"; id: string; start: Point; moved: boolean }
      | { kind: "lasso"; additive: boolean }
      | { kind: "pinch"; distance: number; origin: View; center: Point };
    let gesture: Gesture = { kind: "none" };
    const pointers = new Map<number, Point>();

    const onPointerDown = (event: PointerEvent) => {
      canvas.setPointerCapture(event.pointerId);
      const point = local(event);
      pointers.set(event.pointerId, point);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        lasso.current = null;
        gesture = {
          kind: "pinch",
          distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
          origin: { ...view.current },
          center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        };
        return;
      }
      viewAnimation.current = null;
      const id = hitNode(point);
      if (id) {
        gesture = { kind: "node", id, start: point, moved: false };
      } else if (event.shiftKey) {
        gesture = { kind: "lasso", additive: event.ctrlKey || event.metaKey };
        lasso.current = { x0: point.x, y0: point.y, x1: point.x, y1: point.y };
      } else {
        gesture = { kind: "pan", start: point, origin: { ...view.current }, moved: false };
        canvas.style.cursor = "grabbing";
      }
    };

    let hoverQueued = false;
    let lastMove: PointerEvent | null = null;
    const updateHover = () => {
      hoverQueued = false;
      if (!lastMove || gesture.kind !== "none") return;
      const point = local(lastMove);
      const node = hitNode(point);
      const edge = node ? null : hitEdge(point);
      if (node !== hover.current.node || edge !== hover.current.edge) {
        hover.current = { node, edge };
        propsRef.current.onHoverNode(node);
        invalidate();
      }
      propsRef.current.onHoverEdge(
        edge ? { edgeId: edge, x: lastMove.clientX, y: lastMove.clientY } : null
      );
      canvas.style.cursor = node ? "pointer" : edge ? "help" : "grab";
    };

    const onPointerMove = (event: PointerEvent) => {
      const point = local(event);
      if (pointers.has(event.pointerId)) pointers.set(event.pointerId, point);
      if (gesture.kind === "pinch" && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const ratio = Math.hypot(a.x - b.x, a.y - b.y) / gesture.distance;
        const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, gesture.origin.scale * ratio));
        const { center, origin } = gesture;
        view.current = {
          scale,
          x: center.x - ((center.x - origin.x) / origin.scale) * scale,
          y: center.y - ((center.y - origin.y) / origin.scale) * scale,
        };
        invalidate();
        return;
      }
      if (gesture.kind === "pan") {
        const dx = point.x - gesture.start.x;
        const dy = point.y - gesture.start.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) gesture.moved = true;
        view.current = { ...gesture.origin, x: gesture.origin.x + dx, y: gesture.origin.y + dy };
        invalidate();
        return;
      }
      if (gesture.kind === "node") {
        const travel = Math.abs(point.x - gesture.start.x) + Math.abs(point.y - gesture.start.y);
        if (!gesture.moved && travel < 4) return;
        gesture.moved = true;
        const index = layout.current.index.get(gesture.id);
        if (index === undefined) return;
        const node = layout.current.nodes[index];
        const world = toWorld(point);
        node.x = world.x;
        node.y = world.y;
        node.pinned = true;
        layout.current.reheat(0.22);
        invalidate();
        return;
      }
      if (gesture.kind === "lasso" && lasso.current) {
        lasso.current = { ...lasso.current, x1: point.x, y1: point.y };
        invalidate();
        return;
      }
      lastMove = event;
      if (!hoverQueued) {
        hoverQueued = true;
        requestAnimationFrame(updateHover);
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
      const current = propsRef.current;
      if (gesture.kind === "node") {
        if (gesture.moved) {
          // Resta dove l'utente l'ha lasciato: bloccato (spillo).
          current.onPinChange(gesture.id, true);
        } else {
          current.onNodeClick(gesture.id, {
            additive: event.shiftKey || event.ctrlKey || event.metaKey,
          });
        }
      } else if (gesture.kind === "pan" && !gesture.moved) {
        current.onBackgroundClick();
      } else if (gesture.kind === "lasso" && lasso.current) {
        const { x0, y0, x1, y1 } = lasso.current;
        const a = toWorld({ x: Math.min(x0, x1), y: Math.min(y0, y1) });
        const b = toWorld({ x: Math.max(x0, x1), y: Math.max(y0, y1) });
        const ids = current.nodes
          .filter((node) => {
            const p = position(node.id);
            return p !== undefined && p.x >= a.x && p.x <= b.x && p.y >= a.y && p.y <= b.y;
          })
          .map((node) => node.id);
        lasso.current = null;
        current.onLasso(ids, gesture.additive);
        invalidate();
      }
      if (pointers.size === 0) gesture = { kind: "none" };
      canvas.style.cursor = "grab";
    };

    const onPointerLeave = () => {
      if (gesture.kind !== "none") return;
      if (hover.current.node || hover.current.edge) {
        hover.current = { node: null, edge: null };
        propsRef.current.onHoverNode(null);
        propsRef.current.onHoverEdge(null);
        invalidate();
      }
    };

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      viewAnimation.current = null;
      const point = local(event);
      // Pinch del trackpad (ctrlKey) più sensibile della rotella.
      const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.012 : 0.0016));
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.current.scale * factor));
      view.current = {
        scale,
        x: point.x - ((point.x - view.current.x) / view.current.scale) * scale,
        y: point.y - ((point.y - view.current.y) / view.current.scale) * scale,
      };
      invalidate();
    };

    const onDoubleClick = (event: MouseEvent) => {
      const id = hitNode(local(event));
      if (id) propsRef.current.onNodeDoubleClick(id);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const step = 60;
      const actions: Record<string, () => void> = {
        "+": () => zoomAround(1.25),
        "=": () => zoomAround(1.25),
        "-": () => zoomAround(0.8),
        "0": () => fitTo(),
        ArrowLeft: () => setView({ ...view.current, x: view.current.x + step }, false),
        ArrowRight: () => setView({ ...view.current, x: view.current.x - step }, false),
        ArrowUp: () => setView({ ...view.current, y: view.current.y + step }, false),
        ArrowDown: () => setView({ ...view.current, y: view.current.y - step }, false),
      };
      const action = actions[event.key];
      if (action) {
        event.preventDefault();
        action();
      }
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("dblclick", onDoubleClick);
    canvas.addEventListener("keydown", onKeyDown);
    return () => {
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("dblclick", onDoubleClick);
      canvas.removeEventListener("keydown", onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(ref, () => ({
    fit: (ids, options) => fitTo(ids, options),
    zoomBy: zoomAround,
    centerOn(id, scale) {
      const point = position(id);
      if (!point) return;
      const { width, height } = size.current;
      const target = scale ?? Math.max(view.current.scale, 1.1);
      const covered = insets.current.left + insets.current.right;
      const cx =
        width - covered > 320
          ? insets.current.left + (width - covered) / 2
          : width / 2;
      setView(
        { scale: target, x: cx - point.x * target, y: height / 2 - point.y * target },
        true
      );
    },
    setInsets(next) {
      insets.current = next;
    },
    unpinAll() {
      for (const node of layout.current.nodes) node.pinned = false;
      layout.current.reheat(0.4);
      invalidate();
    },
    setPinned(id, pinned) {
      const index = layout.current.index.get(id);
      if (index === undefined) return;
      layout.current.nodes[index].pinned = pinned;
      if (!pinned) layout.current.reheat(0.3);
      invalidate();
    },
    reheat() {
      layout.current.reheat(0.7);
      invalidate();
    },
    snapshot() {
      return {
        view: { ...view.current },
        width: size.current.width,
        height: size.current.height,
        positions: new Map(
          layout.current.nodes.map((node) => [
            node.id,
            { x: node.x, y: node.y, pinned: node.pinned },
          ])
        ),
      };
    },
    applyPositions(positions) {
      for (const node of layout.current.nodes) {
        const saved = positions.get(node.id);
        if (!saved) continue;
        node.x = saved.x;
        node.y = saved.y;
        node.vx = 0;
        node.vy = 0;
        node.pinned = saved.pinned;
      }
      layout.current.reheat(0.05);
      fitTo(undefined, { animate: true });
      invalidate();
    },
    renderTo(target, targetView, width, height, options) {
      const context = target.getContext("2d");
      if (!context) return;
      drawFrame(context, {
        ...buildFrame(0, options.images),
        width,
        height,
        view: targetView,
        hoverNode: null,
        hoverEdge: null,
        lasso: null,
        motion: false,
        background: options.background,
      });
    },
  }));

  return (
    <canvas
      ref={canvasRef}
      tabIndex={0}
      role="img"
      aria-label={props.ariaLabel}
      className="block h-full w-full cursor-grab touch-none outline-none"
    />
  );
});
