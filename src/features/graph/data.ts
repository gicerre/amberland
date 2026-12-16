"use client";

import { useEffect, useMemo, useState } from "react";

import { useAuth } from "@/features/auth/auth-provider";
import { CHARACTER_STATUS_LABELS } from "@/features/characters/constants";
import { useAllEntities, useAllRelations } from "@/features/entities/data";
import {
  CREATURE_STATUS_OPTIONS,
  ENTITY_REGISTRY,
  EVENT_STATUS_OPTIONS,
  QUEST_STATUS_OPTIONS,
} from "@/features/entities/registry";
import { usePartyItems } from "@/features/items/data";
import type { CharacterStatus, Entity } from "@/types/entities";

import { runAnalysis, toRequest, type Analysis } from "./engine/analyze";
import { buildGraph, type NodeDescription } from "./model/build";
import type { GraphModel } from "./model/types";

/* ============================================================
 * Sorgente dati della mappa: le stesse query del portale (già filtrate
 * per visibilità), nessuna copia. Le mutazioni del portale invalidano
 * queste query, quindi la mappa si aggiorna da sola.
 * ============================================================ */

const STATUS_OPTIONS: Partial<Record<Entity["type"], { value: string; label: string }[]>> = {
  quest: QUEST_STATUS_OPTIONS,
  creature: CREATURE_STATUS_OPTIONS,
  event: EVENT_STATUS_OPTIONS,
};

export function describeEntity(entity: Entity): NodeDescription {
  const meta = ENTITY_REGISTRY[entity.type].cardMeta?.(entity) ?? {};
  const raw = entity.fields?.status;
  let status: NodeDescription["status"];
  if (typeof raw === "string" && raw) {
    if (entity.type === "character") {
      const label = CHARACTER_STATUS_LABELS[raw as CharacterStatus];
      if (label) status = { value: raw, label };
    } else {
      const option = STATUS_OPTIONS[entity.type]?.find((item) => item.value === raw);
      if (option) status = option;
    }
  }
  return { subtitle: meta.subtitle, status };
}

export function useGraphModel(): {
  model: GraphModel | null;
  loading: boolean;
  error: Error | null;
} {
  const entities = useAllEntities();
  const relations = useAllRelations();
  const items = usePartyItems();

  const model = useMemo(() => {
    if (!entities.data || !relations.data) return null;
    return buildGraph({
      entities: entities.data,
      relations: relations.data,
      partyItems: items.data ?? [],
      describe: describeEntity,
    });
  }, [entities.data, relations.data, items.data]);

  return {
    model,
    loading: entities.isLoading || relations.isLoading,
    error: (entities.error ?? relations.error ?? null) as Error | null,
  };
}

/* ------------------------------------------------------------------ */
/* Analisi nel Web Worker, con cache per firma del grafo               */
/* ------------------------------------------------------------------ */

const cache = new Map<string, Analysis>();
let worker: Worker | null | undefined;

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL("./engine/analysis.worker.ts", import.meta.url), {
      type: "module",
    });
  } catch {
    worker = null;
  }
  return worker;
}

function remember(signature: string, analysis: Analysis): Analysis {
  cache.set(signature, analysis);
  if (cache.size > 6) cache.delete(cache.keys().next().value!);
  return analysis;
}

function analyzeOnMainThread(request: ReturnType<typeof toRequest>): Promise<Analysis> {
  return new Promise((resolve) =>
    setTimeout(() => resolve(remember(request.signature, runAnalysis(request))), 30)
  );
}

function analyzeOffThread(request: ReturnType<typeof toRequest>): Promise<Analysis> {
  const cached = cache.get(request.signature);
  if (cached) return Promise.resolve(cached);
  const target = getWorker();
  if (!target) return analyzeOnMainThread(request);
  return new Promise((resolve) => {
    const onMessage = (
      event: MessageEvent<{ ok: boolean; analysis?: Analysis; error?: string }>
    ) => {
      if (event.data.ok && event.data.analysis?.signature !== request.signature) return;
      target.removeEventListener("message", onMessage);
      target.removeEventListener("error", onError);
      if (event.data.ok && event.data.analysis) {
        resolve(remember(request.signature, event.data.analysis));
      } else {
        resolve(analyzeOnMainThread(request));
      }
    };
    // Worker non caricabile (bundler, CSP): si ripiega sul thread principale.
    const onError = () => {
      target.removeEventListener("message", onMessage);
      target.removeEventListener("error", onError);
      worker = null;
      resolve(analyzeOnMainThread(request));
    };
    target.addEventListener("message", onMessage);
    target.addEventListener("error", onError);
    target.postMessage(request);
  });
}

export function useGraphAnalysis(model: GraphModel | null): {
  analysis: Analysis | null;
  computing: boolean;
} {
  const { isMaster } = useAuth();
  const request = useMemo(
    () => (model ? toRequest(model, isMaster) : null),
    [model, isMaster]
  );
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!request) return;
    const cached = cache.get(request.signature);
    if (cached) {
      setAnalysis(cached);
      setPending(false);
      return;
    }
    let alive = true;
    setPending(true);
    void analyzeOffThread(request).then((result) => {
      if (!alive) return;
      setAnalysis(result);
      setPending(false);
    });
    return () => {
      alive = false;
    };
  }, [request]);

  return { analysis, computing: pending };
}
