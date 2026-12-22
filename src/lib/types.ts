export type Point = { t: string; v: number; expected: number | null; lower: number | null; upper: number | null }; // mediana por minuto
export type Incident = { id: string; start: string; end: string; durationMin: number; minRatio: number; deficitPct: number; severity: "alta" | "media" | "baja" };
export type Day = { date: string; weekday: string; complete: boolean; avg: number; max: number; maxAt: string; min: number; minAt: string; availabilityIdx: number; coveragePct: number; cluster: number | null }; // min y maximo solo entre 09:00 y 23:59
export type ForecastPoint = { t: string; yhat: number; lower: number; upper: number };
export type QualityDim = { dimension: "completitud" | "unicidad" | "consistencia" | "validez"; score: number; check: string; finding: string; action: string }; // score 0-100, con formula en docs/datos.md
export type Quality = { dimensions: QualityDim[]; files: number; duplicateFiles: number; rawReadings: number; uniqueReadings: number; conflicts: number; gaps: { start: string; end: string; minutes: number; kind: "nocturno" | "inesperado" }[] };
export type Models = { anomaly: { description: string; threshold: number; minMinutes: number }; forecast: { chosen: string; reason: string; candidates: { name: string; mape: number; mapeNoIncident: number; mae: number; rmse: number }[]; folds: { date: string; candidate: string; mape: number }[] }; anomalyCheck: { method: "DBSCAN"; eps: number; minSamples: number; noisePct: number; agreement: string }; clusters: { k: number; silhouette: number; labels: string[]; profiles: { hour: number; values: number[] }[] } };

export type ChatRequest = { message: string; context?: { from: string; to: string; tab: string }; previous?: { tool: string; args: Record<string, unknown> } };
export type ChatResponse = { answer: string; engine: "local" | "llm" | "fallback"; tool: string | null; args: Record<string, unknown>; explanation: string; range?: { from: string; to: string }; suggestions: string[] };
