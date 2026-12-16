"use client";

import { useCallback, useEffect, useState } from "react";

import type { Focus, MapFilters, MapMode, MapPrefs } from "./scene";
import { DEFAULT_PREFS } from "./scene";

/* ============================================================
 * Configurazioni personali della mappa — per utente, nel browser.
 *
 * Sono preferenze di visualizzazione, non dati del mondo: restano sul
 * dispositivo (localStorage) e non toccano Firestore né le sue regole.
 * ============================================================ */

export interface SavedView {
  id: string;
  name: string;
  createdAt: number;
  mode: MapMode;
  filters: MapFilters;
  focus: Focus | null;
  collapsed: number[];
  /** Posizioni: id → [x, y, bloccato]. */
  positions: Record<string, [number, number, boolean]>;
}

interface Stored {
  prefs: MapPrefs;
  views: SavedView[];
  /** Coppie (pairKey) dei suggerimenti ignorati. */
  ignored: string[];
  /** Insight già visti (per segnalare quelli nuovi). */
  seen: string[];
}

const EMPTY: Stored = { prefs: DEFAULT_PREFS, views: [], ignored: [], seen: [] };
const VERSION = 1;

const keyFor = (uid: string | null) => `amberland:map:v${VERSION}:${uid ?? "anon"}`;

function read(uid: string | null): Stored {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(keyFor(uid));
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<Stored>;
    return {
      prefs: { ...DEFAULT_PREFS, ...(parsed.prefs ?? {}) },
      views: Array.isArray(parsed.views) ? parsed.views : [],
      ignored: Array.isArray(parsed.ignored) ? parsed.ignored : [],
      seen: Array.isArray(parsed.seen) ? parsed.seen : [],
    };
  } catch {
    return EMPTY;
  }
}

function write(uid: string | null, value: Stored) {
  try {
    window.localStorage.setItem(keyFor(uid), JSON.stringify(value));
  } catch {
    // Spazio esaurito o navigazione privata: la mappa funziona lo stesso.
  }
}

export function useMapStorage(uid: string | null) {
  const [stored, setStored] = useState<Stored>(EMPTY);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setStored(read(uid));
    setReady(true);
  }, [uid]);

  const update = useCallback(
    (change: (current: Stored) => Stored) => {
      setStored((current) => {
        const next = change(current);
        if (next !== current) write(uid, next);
        return next;
      });
    },
    [uid]
  );

  const setPrefs = useCallback(
    (prefs: Partial<MapPrefs>) =>
      update((current) => ({ ...current, prefs: { ...current.prefs, ...prefs } })),
    [update]
  );
  const resetPrefs = useCallback(
    () => update((current) => ({ ...current, prefs: DEFAULT_PREFS })),
    [update]
  );
  const saveView = useCallback(
    (view: SavedView) =>
      update((current) => ({
        ...current,
        views: [view, ...current.views.filter((item) => item.id !== view.id)].slice(0, 20),
      })),
    [update]
  );
  const deleteView = useCallback(
    (id: string) =>
      update((current) => ({ ...current, views: current.views.filter((view) => view.id !== id) })),
    [update]
  );
  const ignore = useCallback(
    (pair: string) =>
      update((current) => ({ ...current, ignored: [...new Set([...current.ignored, pair])] })),
    [update]
  );
  const restoreIgnored = useCallback(
    () => update((current) => ({ ...current, ignored: [] })),
    [update]
  );
  const markSeen = useCallback(
    (ids: string[]) =>
      update((current) => {
        const set = new Set(current.seen);
        const before = set.size;
        ids.forEach((id) => set.add(id));
        if (set.size === before) return current;
        return { ...current, seen: [...set].slice(-2000) };
      }),
    [update]
  );

  return {
    ready,
    prefs: stored.prefs,
    views: stored.views,
    ignored: stored.ignored,
    seen: stored.seen,
    setPrefs,
    resetPrefs,
    saveView,
    deleteView,
    ignore,
    restoreIgnored,
    markSeen,
  };
}

export type MapStorage = ReturnType<typeof useMapStorage>;
