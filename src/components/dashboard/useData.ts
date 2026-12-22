"use client";

import { useCallback, useEffect, useState } from "react";
import type { Day, ForecastPoint, Incident, Models, Point, Quality } from "@/lib/types";

export type DashboardData = {
  series: Point[]; incidents: Incident[]; days: Day[]; forecast: ForecastPoint[]; quality: Quality; models: Models;
};
export type DataState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: DashboardData };

async function load<T>(name: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(`/data/${name}.json`, { signal });
  if (!res.ok) throw new Error(`No se pudo leer ${name}.json (código ${res.status}).`);
  return res.json() as Promise<T>;
}

export function useData(): { state: DataState; retry: () => void } {
  const [state, setState] = useState<DataState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    const s = ctrl.signal;
    Promise.all([
      load<Point[]>("series", s), load<Incident[]>("incidents", s), load<Day[]>("days", s),
      load<ForecastPoint[]>("forecast", s), load<Quality>("quality", s), load<Models>("models", s),
    ])
      .then(([series, incidents, days, forecast, quality, models]) =>
        setState({ status: "ready", data: { series, incidents, days, forecast, quality, models } }))
      .catch((e: unknown) => {
        if (!s.aborted) setState({ status: "error", message: e instanceof Error ? e.message : "Error desconocido." });
      });
    return () => ctrl.abort();
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  return { state, retry };
}
