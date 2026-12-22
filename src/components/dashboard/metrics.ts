import type { Incident, Point } from "@/lib/types";
import { DAY, dateOf, fromMin, minuteOfDay, toMin } from "./time";

export type Filters = { from: string; to: string; hourFrom: number; hourTo: number }; // hourTo es exclusiva (24 = fin del día)

// Antes de las 09:00 la rampa de arranque hace inestable la comparación con lo esperado.
export const ANALYSIS_START = 9 * 60;
const MAX_STEP = 5; // minutos sin lectura a partir de los cuales se corta la línea
const MAX_POINTS = 800;

const inBand = (t: string, f: Filters) => {
  const m = minuteOfDay(t);
  return m >= f.hourFrom * 60 && m < f.hourTo * 60;
};

export const filterPoints = (series: Point[], f: Filters) =>
  series.filter((p) => p.t >= f.from && p.t <= f.to && inBand(p.t, f));

const comparable = (p: Point): p is Point & { expected: number } =>
  p.expected !== null && p.expected > 0 && minuteOfDay(p.t) >= ANALYSIS_START;

/** Índice de disponibilidad = suma(real) / suma(esperado) * 100. null si no hay nada comparable. */
export function availability(points: Point[]): number | null {
  let real = 0;
  let expected = 0;
  for (const p of points) {
    if (!comparable(p)) continue;
    real += p.v;
    expected += p.expected;
  }
  return expected > 0 ? (real / expected) * 100 : null;
}

/** Minutos del incidente que caen dentro de los filtros (fecha y franja horaria). */
export function minutesInside(inc: Incident, f: Filters): number {
  const start = Math.max(toMin(inc.start), toMin(f.from));
  const end = Math.min(toMin(inc.start) + inc.durationMin, toMin(f.to) + 1);
  let total = 0;
  for (let day = toMin(dateOf(inc.start)); day < end; day += DAY) {
    total += Math.max(0, Math.min(end, day + f.hourTo * 60) - Math.max(start, day + f.hourFrom * 60));
  }
  return total;
}

export type VisibleIncident = Incident & { n: number; minutes: number };

/** Numera los incidentes en orden cronológico; el número no cambia al filtrar. */
export function visibleIncidents(incidents: Incident[], f: Filters): VisibleIncident[] {
  return [...incidents]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((inc, i) => ({ ...inc, n: i + 1, minutes: minutesInside(inc, f) }))
    .filter((inc) => inc.minutes > 0);
}

/** Peor caída dentro de los incidentes visibles, contando solo los minutos filtrados. */
export function worstDrop(points: Point[], incidents: VisibleIncident[]): { pct: number; t: string } | null {
  let worst: { pct: number; t: string } | null = null;
  for (const p of points) {
    if (!comparable(p)) continue;
    if (!incidents.some((i) => p.t >= i.start && p.t <= i.end)) continue;
    const pct = (1 - p.v / p.expected) * 100;
    if (!worst || pct > worst.pct) worst = { pct, t: p.t };
  }
  return worst;
}

export type DaySummary = {
  date: string; avg: number; max: number; maxAt: string; min: number; minAt: string;
  index: number | null; incidentMin: number;
};

/** Resumen por día desde las 09:00, para que la rampa de arranque no distorsione la comparación. */
export function summarizeDays(points: Point[], incidents: Incident[], f: Filters): DaySummary[] {
  const byDay = new Map<string, Point[]>();
  for (const p of points) {
    if (minuteOfDay(p.t) < ANALYSIS_START) continue;
    const list = byDay.get(dateOf(p.t));
    if (list) list.push(p);
    else byDay.set(dateOf(p.t), [p]);
  }
  return [...byDay].map(([date, pts]) => {
    const max = pts.reduce((a, b) => (b.v > a.v ? b : a));
    const min = pts.reduce((a, b) => (b.v < a.v ? b : a));
    return {
      date,
      avg: pts.reduce((s, p) => s + p.v, 0) / pts.length,
      max: max.v, maxAt: max.t, min: min.v, minAt: min.t,
      index: availability(pts),
      incidentMin: incidents.filter((i) => dateOf(i.start) === date).reduce((s, i) => s + minutesInside(i, f), 0),
    };
  });
}

export type ChartRow = { x: number; v: number | null; expected: number | null; band: [number, number] | null };

const toRow = (p: Point): ChartRow => ({
  x: toMin(p.t),
  v: p.v,
  expected: p.expected,
  band: p.lower !== null && p.upper !== null ? [p.lower, p.upper] : null,
});

/**
 * Prepara la serie para el gráfico: corta en cada hueco con una fila null y reduce puntos
 * dejando el mínimo y el máximo de cada bloque, así ninguna caída desaparece al reducir.
 */
export function toChartRows(points: Point[], maxPoints = MAX_POINTS): ChartRow[] {
  const segments: Point[][] = [];
  let last = -Infinity;
  for (const p of points) {
    const x = toMin(p.t);
    if (x - last > MAX_STEP) segments.push([]);
    segments[segments.length - 1].push(p);
    last = x;
  }
  // Cada segmento gasta además una fila null y hasta un bloque incompleto (2 puntos).
  const budget = Math.max(100, maxPoints - segments.length * 3);
  const size = points.length <= maxPoints ? 1 : Math.ceil((points.length * 2) / budget);
  const rows: ChartRow[] = [];
  for (const seg of segments) {
    if (rows.length) rows.push({ x: rows[rows.length - 1].x + 1, v: null, expected: null, band: null });
    for (let i = 0; i < seg.length; i += size) {
      const block = seg.slice(i, i + size);
      const min = block.reduce((a, b) => (b.v < a.v ? b : a));
      const max = block.reduce((a, b) => (b.v > a.v ? b : a));
      const picked = min === max ? [min] : min.t < max.t ? [min, max] : [max, min];
      rows.push(...picked.map(toRow));
    }
  }
  return rows;
}

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440, 2880];

/** Marcas del eje en horas "redondas" (los minutos están contados desde medianoche). */
export function timeTicks(from: number, to: number, target = 8): number[] {
  const step = STEPS.find((s) => (to - from) / s <= target) ?? 1440 * Math.ceil((to - from) / DAY / target);
  const ticks: number[] = [];
  for (let x = Math.ceil(from / step) * step; x <= to; x += step) ticks.push(x);
  return ticks.length ? ticks : [from];
}

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Ventana de un incidente con margen, dentro de los datos disponibles. */
export function incidentWindow(inc: Incident, bounds: { from: string; to: string }, margin = 30): Filters {
  const from = fromMin(toMin(inc.start) - margin);
  const to = fromMin(toMin(inc.end) + margin);
  return { from: from < bounds.from ? bounds.from : from, to: to > bounds.to ? bounds.to : to, hourFrom: 0, hourTo: 24 };
}
