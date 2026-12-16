/// <reference lib="webworker" />
/**
 * Web Worker dell'analisi della mappa: tiene metriche, comunità e
 * insight fuori dal thread del rendering (vedi use-analysis.ts).
 */
import { runAnalysis, type AnalysisRequest } from "./analyze";

self.onmessage = (event: MessageEvent<AnalysisRequest>) => {
  try {
    self.postMessage({ ok: true, analysis: runAnalysis(event.data) });
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
