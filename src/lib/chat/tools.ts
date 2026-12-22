import { z } from "zod";
import type { Day, ForecastPoint, Incident, Models, Point, Quality } from "@/lib/types";
import seriesJson from "../../../public/data/series.json";
import incidentsJson from "../../../public/data/incidents.json";
import daysJson from "../../../public/data/days.json";
import forecastJson from "../../../public/data/forecast.json";
import qualityJson from "../../../public/data/quality.json";
import modelsJson from "../../../public/data/models.json";
import { addMinutes, fmtDate, fmtDateTime, fmtDec, fmtInt, fmtPct, fmtRange, fmtTime, isWeekend, minutesOf } from "./format";

// Única fuente de cifras del chat: funciones puras sobre los JSON ya calculados.
export const series = seriesJson as Point[];
export const incidents = incidentsJson as Incident[];
export const days = daysJson as Day[];
export const forecast = forecastJson as ForecastPoint[];
export const quality = qualityJson as Quality;
export const models = modelsJson as Models;

export const FIRST_DAY = "2026-02-01";
export const TODAY = "2026-02-11"; // último día con datos: es el "hoy" del chat
export const FULL_RANGE = { from: `${FIRST_DAY}T00:00`, to: `${TODAY}T23:59` };
// Antes de las 09:00 la serie está en rampa de arranque; days.json y el dashboard analizan desde esta hora.
const DAY_START = "09:00";

export type ToolResult = { answer: string; explanation: string; range?: { from: string; to: string } };

const DateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).describe("Fecha y hora local YYYY-MM-DDTHH:mm");
const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Fecha YYYY-MM-DD");
const Time = z.string().regex(/^\d{2}:\d{2}$/).describe("Hora HH:mm (24 h)");
const weekend = z.boolean().optional().describe("true si la pregunta es sobre el fin de semana (finde): solo sábados y domingos del rango");
const optionalRange = { from: DateTime.optional(), to: DateTime.optional(), weekend };

export const schemas = {
  get_summary: z.object({ ...optionalRange, rankBy: z.enum(["promedio", "disponibilidad"]).optional(), order: z.enum(["mejor", "peor"]).optional() }),
  get_value_at: z.object({ at: DateTime }),
  get_stats: z.object({
    from: DateTime,
    to: DateTime,
    stat: z.enum(["promedio", "maximo", "minimo", "todos"]).default("todos"),
    dailyFrom: Time.optional(),
    dailyTo: Time.optional(),
    weekend,
  }),
  compare_days: z.object({ a: DateOnly, b: DateOnly }),
  list_incidents: z.object({ ...optionalRange, severity: z.enum(["alta", "media", "baja"]).optional() }),
  explain_incident: z.object({ id: z.string().max(40).optional(), ...optionalRange, by: z.enum(["caida", "duracion"]).default("caida") }),
  get_hourly_pattern: z.object({ ...optionalRange }),
  get_forecast: z.object({ at: DateTime.optional(), dailyFrom: Time.optional(), dailyTo: Time.optional() }),
  get_data_quality: z.object({ dimension: z.enum(["completitud", "unicidad", "consistencia", "validez"]).optional() }),
  get_model_info: z.object({ topic: z.enum(["pronostico", "anomalias", "dbscan", "grupos"]).default("pronostico") }),
  explain_metric: z.object({
    metric: z.enum(["disponibilidad", "tiendas_visibles", "valor_esperado", "incidente", "deficit", "severidad", "cobertura"]).default("disponibilidad"),
  }),
};

export type ToolName = keyof typeof schemas;
export const isToolName = (name: string): name is ToolName => Object.hasOwn(schemas, name);

export const toolDescriptions: Record<ToolName, string> = {
  get_summary: "Resumen de un rango o día. Con rankBy responde qué día fue el mejor o el peor.",
  get_value_at: "Valor de tiendas visibles en un minuto exacto.",
  get_stats: "Promedio, máximo o mínimo en un rango. dailyFrom/dailyTo limitan a una franja horaria de cada día.",
  compare_days: "Compara dos días.",
  list_incidents: "Lista o cuenta incidentes (caídas) en un rango, con filtro opcional de severidad.",
  explain_incident: "Detalle de un incidente: el peor por caída o el más largo por duración, o el de un rango.",
  get_hourly_pattern: "Patrón por hora del día: hora pico y hora más baja.",
  get_forecast: "Pronóstico futuro, completo, para una hora (at) o para una franja (dailyFrom/dailyTo).",
  get_data_quality: "Calidad de datos: completitud, unicidad, consistencia, validez, huecos y duplicados.",
  get_model_info: "Modelo de pronóstico elegido y su error, detección de anomalías, DBSCAN o grupos de días (K-Means).",
  explain_metric: "Definición de una métrica del dashboard.",
};

// ---------- utilidades ----------
type Scope = { from: string; to: string; weekend?: boolean };
const pointsBetween = (from: string, to: string, weekend?: boolean) => series.filter((p) => p.t >= from && p.t <= to && (!weekend || isWeekend(p.t)));
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const isWholeDays = (from: string, to: string) => fmtTime(from) === "00:00" && fmtTime(to) === "23:59";
const overlapping = (from: string, to: string, weekend?: boolean) => incidents.filter((i) => i.start <= to && i.end >= from && (!weekend || isWeekend(i.start)));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const orFull = (a: { from?: string; to?: string }) => ({ from: a.from ?? FULL_RANGE.from, to: a.to ?? FULL_RANGE.to });
const weekendDays = ({ from, to }: Scope) => days.map((d) => d.date).filter((d) => isWeekend(d) && d >= from.slice(0, 10) && d <= to.slice(0, 10));
/** Rango en palabras. Con weekend nombra los días exactos, para que se vea qué se incluyó. */
const describeScope = (s: Scope) => {
  if (!s.weekend) return fmtRange(s.from, s.to);
  const list = weekendDays(s).map((d) => String(Number(d.slice(8))));
  return `en fin de semana (${list.length > 1 ? `${list.slice(0, -1).join(", ")} y ${list.at(-1)}` : list[0]} de febrero)`;
};
// El gráfico solo muestra rangos continuos: con weekend incluiría días que la respuesta no cuenta.
const chartRange = ({ from, to, weekend }: Scope) => (weekend ? undefined : { from, to });

function noDataReason(from: string, to: string) {
  const first = series[0].t;
  const last = series[series.length - 1].t;
  if (to < first || from > last) return `Los datos van del ${fmtDateTime(first)} al ${fmtDateTime(last)}.`;
  const gap = quality.gaps.find((g) => g.start <= from && g.end >= to);
  if (gap) return `Está dentro de un hueco ${gap.kind} de ${fmtTime(gap.start)} a ${fmtTime(gap.end)}. "Sin datos" no significa cero tiendas visibles.`;
  return `"Sin datos" no significa cero tiendas visibles.`;
}
const noData = (from: string, to: string, weekend?: boolean): ToolResult => ({
  answer: weekend && !weekendDays({ from, to }).length ? `No hay sábados ni domingos con datos ${fmtRange(from, to)}.` : `No hay lecturas ${describeScope({ from, to, weekend })}. ${noDataReason(from, to)}`,
  explanation: "Busqué lecturas por minuto en ese rango y no existe ninguna. No relleno ni estimo valores faltantes.",
});

/** Índice de disponibilidad de un tramo: suma de real / suma de esperado × 100, igual que en el dashboard. */
export function availability(points: Point[]) {
  const usable = points.filter((p) => p.expected && fmtTime(p.t) >= DAY_START);
  if (!usable.length) return null;
  return (usable.reduce((s, p) => s + p.v, 0) / usable.reduce((s, p) => s + p.expected!, 0)) * 100;
}

const SERIES_NOTE = "La serie usa la mediana por minuto de las lecturas de cada 10 segundos.";

const INDEX_NOTE = "El índice es valor real / valor esperado × 100 desde las 09:00, una definición de este dashboard.";

const describeIncident = (i: Incident) =>
  `${fmtDate(i.start)}, ${fmtTime(i.start)} a ${fmtTime(i.end)} (${fmtInt(i.durationMin)} min): bajó hasta ${fmtPct((1 - i.minRatio) * 100, 0)} por debajo de lo esperado, severidad ${i.severity}`;

// ---------- herramientas ----------
type Args<T extends ToolName> = z.output<(typeof schemas)[T]>;

function getSummary(args: Args<"get_summary">): ToolResult {
  const { from, to } = orFull(args);
  const { weekend } = args;
  const scope = { from, to, weekend };
  const selected = days.filter((d) => d.date >= from.slice(0, 10) && d.date <= to.slice(0, 10) && (!weekend || isWeekend(d.date)));
  if (!selected.length || !pointsBetween(from, to, weekend).length) return noData(from, to, weekend);

  if (args.rankBy) {
    const key = args.rankBy === "promedio" ? "avg" : "availabilityIdx";
    const show = (d: Day) => (key === "avg" ? `${fmtInt(d.avg)} tiendas visibles en promedio` : `índice de disponibilidad de ${fmtPct(d.availabilityIdx)}`);
    const complete = selected.filter((d) => d.complete);
    const pool = complete.length ? complete : selected;
    const worst = args.order === "peor";
    const ranked = [...pool].sort((x, y) => (worst ? x[key] - y[key] : y[key] - x[key]));
    const second = ranked[1] ? ` Le sigue el ${fmtDate(ranked[1].date)} con ${show(ranked[1])}.` : "";
    return {
      answer: `El ${worst ? "peor" : "mejor"} día por ${args.rankBy}${weekend ? ` ${describeScope(scope)}` : ""} fue el ${fmtDate(ranked[0].date)}: ${show(ranked[0])}.${second}`,
      explanation: `Ordené ${plural(pool.length, "día", "días")} por ${args.rankBy}. Los días incompletos se excluyen para que la comparación sea justa.`,
      range: { from: `${ranked[0].date}T00:00`, to: `${ranked[0].date}T23:59` },
    };
  }

  const found = overlapping(from, to, weekend);
  const incidentText = found.length ? `Hubo ${plural(found.length, "incidente", "incidentes")}.` : "No se detectaron incidentes.";
  const oneDay = selected.length === 1 ? selected[0] : undefined;
  // Un día completo usa days.json; cualquier otro tramo se calcula con la serie.
  if (oneDay && from <= `${oneDay.date}T${DAY_START}` && to >= `${oneDay.date}T23:59`) {
    const d = oneDay;
    return {
      answer:
        `${fmtDate(d.date)}${d.complete ? "" : " (día incompleto)"}: promedio de ${fmtInt(d.avg)} tiendas visibles y máximo de ${fmtInt(d.max)} a las ${fmtTime(d.maxAt)}. ` +
        `Índice de disponibilidad: ${fmtPct(d.availabilityIdx)}. ${incidentText}`,
      explanation: `Tomé el resumen diario del ${d.date}, calculado desde las 09:00. ${INDEX_NOTE}`,
      range: { from, to },
    };
  }
  const s = computeStats(scope)!;
  const idx = availability(pointsBetween(from, to, weekend));
  const whole = isWholeDays(from, to) && !oneDay;
  const low = selected.reduce((m, d) => (d.availabilityIdx < m.availabilityIdx ? d : m));
  return {
    answer:
      `Resumen ${describeScope(scope)}: promedio de ${fmtInt(s.avg)} tiendas visibles y máximo de ${fmtInt(s.max.v)}, el ${fmtDateTime(s.max.t)}. ` +
      (idx === null ? "" : `Índice de disponibilidad: ${fmtPct(idx)}. `) +
      (whole ? `El día con el índice más bajo fue el ${fmtDate(low.date)} (${fmtPct(low.availabilityIdx)}). ` : "") +
      incidentText,
    explanation: `Usé ${fmtInt(s.count)} lecturas por minuto${s.trimmed ? " desde las 09:00 de cada día" : ""} y la lista de incidentes. ${INDEX_NOTE}`,
    range: chartRange(scope),
  };
}

function getValueAt({ at }: Args<"get_value_at">): ToolResult {
  const point = series.find((p) => p.t === at);
  const range = { from: addMinutes(at, -30), to: addMinutes(at, 30) };
  if (point) {
    const vs = point.expected ? ` Lo esperado era ${fmtInt(point.expected)}, así que estaba al ${fmtPct((point.v / point.expected) * 100)}.` : "";
    return {
      answer: `El ${fmtDateTime(at)} había ${fmtInt(point.v)} tiendas visibles.${vs}`,
      explanation: `Leí el minuto exacto en la serie. ${SERIES_NOTE}`,
      range,
    };
  }
  const last = series[series.length - 1].t;
  const predicted = at > last ? forecastAt(at) : undefined;
  if (predicted)
    return {
      answer: `No hay lectura para el ${fmtDateTime(at)}: los datos terminan el ${fmtDateTime(last)}. El pronóstico (no es un dato real) para las ${fmtTime(predicted.t)} es ${fmtInt(predicted.yhat)}, entre ${fmtInt(predicted.lower)} y ${fmtInt(predicted.upper)}.`,
      explanation: "El minuto es posterior a la última lectura, así que mostré el punto más cercano del pronóstico.",
    };
  if (at < series[0].t || at > last)
    return { answer: `No hay lectura para el ${fmtDateTime(at)}. ${noDataReason(at, at)}`, explanation: "El minuto está fuera del periodo con datos." };
  const nearest = series.reduce((m, p) => (Math.abs(minutesOf(p.t) - minutesOf(at)) < Math.abs(minutesOf(m.t) - minutesOf(at)) ? p : m));
  return {
    answer: `No hay lectura para el ${fmtDateTime(at)}. ${noDataReason(at, at)} La lectura más cercana es del ${fmtDateTime(nearest.t)}: ${fmtInt(nearest.v)}.`,
    explanation: "Busqué el minuto exacto y no existe. No interpolo: muestro la lectura más cercana y su hora.",
    range: { from: nearest.t < at ? nearest.t : at, to: nearest.t < at ? at : nearest.t },
  };
}

export function computeStats({ from, to, dailyFrom, dailyTo, weekend }: Scope & { dailyFrom?: string; dailyTo?: string }) {
  let points = pointsBetween(from, to, weekend);
  if (dailyFrom && dailyTo) points = points.filter((p) => fmtTime(p.t) >= dailyFrom && fmtTime(p.t) <= dailyTo);
  if (!points.length) return null;
  // Sin franja horaria explícita se analiza desde las 09:00, igual que days.json y el dashboard.
  const daytime = points.filter((p) => fmtTime(p.t) >= DAY_START);
  const trimmed = !dailyFrom && isWholeDays(from, to) && daytime.length > 0;
  const pool = trimmed ? daytime : points;
  return {
    count: pool.length,
    trimmed,
    avg: mean(pool.map((p) => p.v)),
    max: pool.reduce((m, p) => (p.v > m.v ? p : m)),
    min: pool.reduce((m, p) => (p.v < m.v ? p : m)),
  };
}

function getStats(args: Args<"get_stats">): ToolResult {
  const { from, to, stat, dailyFrom, dailyTo } = args;
  const s = computeStats(args);
  if (!s) return noData(from, to, args.weekend);
  const where = describeScope(args) + (dailyFrom ? (dailyFrom === dailyTo ? `, solo a las ${dailyFrom} de cada día` : `, solo entre ${dailyFrom} y ${dailyTo} de cada día`) : "");
  // Si el rango es de un solo día, basta con la hora.
  const when = (t: string) => (from.slice(0, 10) === to.slice(0, 10) ? `a las ${fmtTime(t)}` : `el ${fmtDateTime(t)}`);
  const parts = {
    promedio: `el promedio fue de ${fmtInt(s.avg)}`,
    maximo: `el máximo fue de ${fmtInt(s.max.v)}, ${when(s.max.t)}`,
    minimo: `el mínimo fue de ${fmtInt(s.min.v)}, ${when(s.min.t)}`,
  };
  const body = stat === "todos" ? `${parts.promedio}; ${parts.maximo}; y ${parts.minimo}` : parts[stat];
  const trim = s.trimmed ? " Se analiza desde las 09:00, igual que en el dashboard, porque antes la serie está arrancando." : "";
  const rampMin = s.trimmed && (stat === "minimo" || stat === "todos") && fmtTime(s.min.t) === DAY_START;
  const caveat = rampMin ? " Ojo: a esa hora la serie todavía está subiendo, así que ese mínimo es normal y no indica una caída." : "";
  return {
    answer: `Tiendas visibles ${where}: ${body}.${caveat}`,
    explanation: `Usé ${fmtInt(s.count)} lecturas por minuto del rango. ${SERIES_NOTE}${trim} Los huecos no se rellenan.`,
    range: chartRange(args),
  };
}

function compareDays({ a, b }: Args<"compare_days">): ToolResult {
  const dayA = days.find((d) => d.date === a);
  const dayB = days.find((d) => d.date === b);
  for (const [date, day] of [[a, dayA], [b, dayB]] as const) if (!day) return noData(`${date}T00:00`, `${date}T23:59`);
  let avgA = dayA!.avg;
  let avgB = dayB!.avg;
  let idxA = dayA!.availabilityIdx;
  let idxB = dayB!.availabilityIdx;
  let how = "Comparé los promedios diarios, calculados desde las 09:00.";
  let window = "";
  if (!dayA!.complete || !dayB!.complete) {
    // Con un día incompleto solo es justo comparar los minutos que ambos tienen.
    const byTime = new Map(pointsBetween(`${a}T${DAY_START}`, `${a}T23:59`).map((p) => [fmtTime(p.t), p]));
    const common = pointsBetween(`${b}T${DAY_START}`, `${b}T23:59`).filter((p) => byTime.has(fmtTime(p.t)));
    if (!common.length)
      return { answer: `No puedo comparar el ${fmtDate(a)} con el ${fmtDate(b)}: no tienen minutos en común con datos.`, explanation: "Uno de los días está incompleto y no hay horas coincidentes." };
    const commonA = common.map((p) => byTime.get(fmtTime(p.t))!);
    avgA = mean(commonA.map((p) => p.v));
    idxA = availability(commonA) ?? idxA;
    idxB = availability(common) ?? idxB;
    avgB = mean(common.map((p) => p.v));
    window = ` en las horas comunes (${fmtTime(common[0].t)} a ${fmtTime(common[common.length - 1].t)})`;
    how = `Uno de los días está incompleto, así que promedié solo los ${fmtInt(common.length)} minutos que ambos tienen.`;
  }
  const diff = (avgB / avgA - 1) * 100;
  const trend = Math.abs(diff) < 0.05 ? "prácticamente igual" : `${fmtPct(Math.abs(diff))} ${diff > 0 ? "más alto" : "más bajo"}`;
  return {
    answer:
      `El promedio${window} del ${fmtDate(b)} fue ${trend} que el del ${fmtDate(a)}: ${fmtInt(avgB)} frente a ${fmtInt(avgA)} tiendas visibles. ` +
      `Índice de disponibilidad: ${fmtPct(idxB)} frente a ${fmtPct(idxA)}.`,
    explanation: `${how} Diferencia = (promedio del ${b} / promedio del ${a} − 1) × 100. El índice es valor real / valor esperado × 100.`,
    range: { from: `${a < b ? a : b}T00:00`, to: `${a < b ? b : a}T23:59` },
  };
}

function listIncidents(args: Args<"list_incidents">): ToolResult {
  const { from, to } = orFull(args);
  const scope = { from, to, weekend: args.weekend };
  if (!pointsBetween(from, to, args.weekend).length) return noData(from, to, args.weekend);
  const found = overlapping(from, to, args.weekend).filter((i) => !args.severity || i.severity === args.severity).sort((x, y) => x.start.localeCompare(y.start));
  const rule = `Un incidente es valor real / esperado menor que ${fmtDec(models.anomaly.threshold, 2)} durante al menos ${models.anomaly.minMinutes} minutos.`;
  const kind = args.severity ? ` de severidad ${args.severity}` : "";
  if (!found.length) return { answer: `No se detectaron incidentes${kind} ${describeScope(scope)}.`, explanation: `${rule} Ninguno se cruza con el rango.`, range: chartRange(scope) };
  return {
    answer: `${found.length === 1 ? "Se detectó 1 incidente" : `Se detectaron ${found.length} incidentes`}${kind} ${describeScope(scope)}:\n${found.map((i) => `• ${describeIncident(i)}`).join("\n")}`,
    explanation: rule,
    range: chartRange(scope),
  };
}

export function pickIncident(args: Args<"explain_incident">) {
  if (args.id) return incidents.find((i) => i.id === args.id);
  const { from, to } = orFull(args);
  const pool = overlapping(from, to, args.weekend);
  if (!pool.length) return undefined;
  return pool.reduce((m, i) => (args.by === "duracion" ? i.durationMin > m.durationMin : i.minRatio < m.minRatio) ? i : m);
}

function explainIncident(args: Args<"explain_incident">): ToolResult {
  const { from, to } = orFull(args);
  const inc = pickIncident(args);
  if (!inc) {
    if (!args.id && !pointsBetween(from, to, args.weekend).length) return noData(from, to, args.weekend);
    return { answer: args.id ? "No encontré un incidente con ese identificador." : `No se detectaron incidentes ${describeScope({ from, to, weekend: args.weekend })}.`, explanation: "Busqué en la lista de incidentes detectados." };
  }
  const inside = pointsBetween(inc.start, inc.end);
  const low = inside.length ? inside.reduce((m, p) => (p.v < m.v ? p : m)) : undefined;
  const lowText = low ? ` El valor más bajo fue ${fmtInt(low.v)} a las ${fmtTime(low.t)}${low.expected ? `, cuando se esperaban ${fmtInt(low.expected)}` : ""}.` : "";
  return {
    answer:
      `${args.weekend && !args.id ? `El ${args.by === "duracion" ? "más largo" : "de mayor caída"} ${describeScope({ from, to, weekend: true })}: incidente` : "Incidente"} del ${fmtDate(inc.start)}, de ${fmtTime(inc.start)} a ${fmtTime(inc.end)} (${fmtInt(inc.durationMin)} min), severidad ${inc.severity}. ` +
      `En el peor momento la métrica cayó ${fmtPct((1 - inc.minRatio) * 100, 0)} frente a lo esperado, y el déficit de todo el tramo fue de ${fmtPct(inc.deficitPct)}.${lowText} Los datos no indican la causa.`,
    explanation: `${args.id ? "Busqué el incidente por identificador" : `Elegí el incidente con ${args.by === "duracion" ? "mayor duración" : "la caída más profunda"} en el rango`}. Caída = 1 − mínimo de real / esperado. Déficit = (esperado − real) / esperado, sumado en el tramo.`,
    range: { from: addMinutes(inc.start, -30), to: addMinutes(inc.end, 30) },
  };
}

export function hourlyAverages(from: string, to: string, weekend?: boolean) {
  const buckets = new Map<string, number[]>();
  for (const p of pointsBetween(from, to, weekend)) {
    const hour = p.t.slice(11, 13);
    if (hour < "09") continue;
    const values = buckets.get(hour);
    if (values) values.push(p.v);
    else buckets.set(hour, [p.v]);
  }
  return [...buckets].map(([hour, values]) => ({ hour, avg: mean(values) })).sort((x, y) => x.hour.localeCompare(y.hour));
}

function getHourlyPattern(args: Args<"get_hourly_pattern">): ToolResult {
  const { from, to } = orFull(args);
  const scope = { from, to, weekend: args.weekend };
  const hours = hourlyAverages(from, to, args.weekend);
  if (!hours.length) return noData(from, to, args.weekend);
  const peak = hours.reduce((m, h) => (h.avg > m.avg ? h : m));
  const low = hours.reduce((m, h) => (h.avg < m.avg ? h : m));
  return {
    answer: `Por hora, ${describeScope(scope)}: el pico está entre las ${peak.hour}:00 y las ${peak.hour}:59, con ${fmtInt(peak.avg)} tiendas visibles en promedio. La hora más baja es la de las ${low.hour}:00, con ${fmtInt(low.avg)}${low.hour === "09" ? ", porque la serie todavía está subiendo" : ""}.`,
    explanation: `Agrupé las lecturas por hora entre las 09:00 y las 23:59 y promedié cada grupo. Antes de las 09:00 la serie está arrancando, y de madrugada no hay datos. ${SERIES_NOTE}`,
    range: chartRange(scope),
  };
}

function forecastAt(at: string) {
  if (!forecast.length) return undefined;
  const step = forecast[1] ? minutesOf(forecast[1].t) - minutesOf(forecast[0].t) : 1;
  const nearest = forecast.reduce((m, p) => (Math.abs(minutesOf(p.t) - minutesOf(at)) < Math.abs(minutesOf(m.t) - minutesOf(at)) ? p : m));
  return Math.abs(minutesOf(nearest.t) - minutesOf(at)) <= step ? nearest : undefined;
}

function getForecast({ at, dailyFrom = "00:00", dailyTo = "23:59" }: Args<"get_forecast">): ToolResult {
  if (!forecast.length) return { answer: "No hay pronóstico disponible.", explanation: "El archivo de pronóstico está vacío." };
  const inBand = forecast.filter((p) => fmtTime(p.t) >= dailyFrom && fmtTime(p.t) <= dailyTo);
  const points = inBand.length ? inBand : forecast;
  const first = points[0];
  const last = points[points.length - 1];
  const { chosen, candidates } = models.forecast;
  const error = candidates.find((c) => c.name === chosen);
  const explanation = `Modelo elegido: ${chosen}${error ? `, con error medio (MAPE) de ${fmtPct(error.mape)} en validación temporal` : ""}. Es una estimación, no un dato real.`;
  const window = `${fmtDateTime(first.t)} al ${fmtDateTime(last.t)}`;
  if (at) {
    const p = forecastAt(at);
    if (!p) return { answer: `El pronóstico solo cubre del ${window}; no puedo estimar el ${fmtDateTime(at)}.`, explanation };
    return { answer: `Para el ${fmtDateTime(p.t)} se pronostican ${fmtInt(p.yhat)} tiendas visibles, con una banda de ${fmtInt(p.lower)} a ${fmtInt(p.upper)}.`, explanation };
  }
  const peak = points.reduce((m, p) => (p.yhat > m.yhat ? p : m));
  return {
    answer: `${inBand.length ? "" : `No hay pronóstico entre ${dailyFrom} y ${dailyTo}. `}El pronóstico va del ${window}. El valor más alto se espera a las ${fmtTime(peak.t)}, con ${fmtInt(peak.yhat)} tiendas visibles (entre ${fmtInt(peak.lower)} y ${fmtInt(peak.upper)}), y cierra a las ${fmtTime(last.t)} en ${fmtInt(last.yhat)}.`,
    explanation,
  };
}

function getDataQuality({ dimension }: Args<"get_data_quality">): ToolResult {
  const one = quality.dimensions.find((d) => d.dimension === dimension);
  if (one)
    return { answer: `${one.dimension[0].toUpperCase()}${one.dimension.slice(1)}: ${fmtDec(one.score, 2)} de 100. ${one.finding} Acción: ${one.action}`, explanation: `Cómo se midió: ${one.check}` };
  const unexpected = quality.gaps.filter((g) => g.kind === "inesperado");
  const night = quality.gaps.length - unexpected.length;
  const longest = unexpected.length ? unexpected.reduce((m, g) => (g.minutes > m.minutes ? g : m)) : undefined;
  return {
    answer:
      `Calidad de datos (sobre 100): ${quality.dimensions.map((d) => `${d.dimension} ${fmtDec(d.score, 2)}`).join(", ")}. ` +
      `Son ${fmtInt(quality.files)} archivos (${quality.duplicateFiles} duplicados), ${fmtInt(quality.rawReadings)} lecturas y ${fmtInt(quality.uniqueReadings)} instantes únicos, con ${quality.conflicts} conflictos. ` +
      `Hay ${plural(night, "hueco nocturno", "huecos nocturnos")} y ${plural(unexpected.length, "inesperado", "inesperados")}${longest ? `; el mayor es ${fmtRange(longest.start, longest.end)}` : ""}. Los huecos son "sin datos", no cero.`,
    explanation: "Se midió antes de limpiar, en 4 dimensiones: completitud, unicidad, consistencia y validez. Las fórmulas están en docs/datos.md.",
  };
}

function getModelInfo({ topic }: Args<"get_model_info">): ToolResult {
  if (topic === "anomalias")
    return {
      answer: `Los incidentes se detectan con una regla: valor real / esperado por debajo de ${fmtDec(models.anomaly.threshold, 2)} durante al menos ${models.anomaly.minMinutes} minutos.`,
      explanation: models.anomaly.description,
    };
  if (topic === "dbscan") {
    const c = models.anomalyCheck;
    return { answer: `DBSCAN se usó para contrastar la regla de incidentes: marcó como ruido el ${fmtPct(c.noisePct, 2)} de los puntos. ${c.agreement}`, explanation: `DBSCAN con eps = ${fmtDec(c.eps, 3)} y minSamples = ${c.minSamples}. Los puntos de ruido se interpretan como anomalías.` };
  }
  if (topic === "grupos") {
    const c = models.clusters;
    return { answer: `K-Means separó los días en ${c.k} grupos: ${c.labels.join(" y ")}. La silueta es ${fmtDec(c.silhouette, 2)}. Es exploratorio, porque hay pocos días.`, explanation: "K-Means sobre el perfil por hora de los días completos, eligiendo k con el coeficiente de silueta." };
  }
  const { chosen, reason, candidates } = models.forecast;
  const best = candidates.find((c) => c.name === chosen);
  const others = candidates.filter((c) => c.name !== chosen).map((c) => `${c.name} ${fmtPct(c.mape)}`);
  return {
    answer: `El modelo de pronóstico elegido es "${chosen}"${best ? `, con MAPE de ${fmtPct(best.mape)} (${fmtPct(best.mapeNoIncident)} sin el 10 de febrero, el día del incidente grande)` : ""}. ${reason}${others.length ? ` MAPE de los otros candidatos: ${others.join(", ")}.` : ""}`,
    explanation: "MAPE es el error porcentual absoluto medio. Se validó por días en orden temporal, entrenando solo con días anteriores.",
  };
}

const metricText: Record<Args<"explain_metric">["metric"], () => string> = {
  disponibilidad: () => "El índice de disponibilidad es valor real / valor esperado × 100. 100 significa que la métrica está donde se esperaba. Es una definición propia de este dashboard, no una métrica oficial. Lo esperado se ajusta al nivel de cada día, así que detecta caídas dentro del día, pero no un día completo bajo.",
  tiendas_visibles: () => "\"Tiendas visibles\" es una métrica sintética de monitoreo (synthetic_monitoring_visible_stores), leída cada 10 segundos. Su unidad no está documentada, así que no se puede afirmar que cuente tiendas únicas.",
  valor_esperado: () => "El valor esperado de un minuto es la mediana de los otros días en ese mismo minuto, ajustada por el nivel del día. Se calcula desde las 09:00 y sirve de referencia para detectar caídas.",
  incidente: () => `Un incidente es un tramo con valor real / esperado menor que ${fmtDec(models.anomaly.threshold, 2)} durante al menos ${models.anomaly.minMinutes} minutos. Es una detección estadística: los datos no indican la causa.`,
  deficit: () => "El déficit es (esperado − real) / esperado, sumado en todo el incidente. Indica qué parte de lo esperado faltó.",
  severidad: () => "La severidad (alta, media o baja) clasifica cada incidente: alta si la métrica bajó a menos del 50 % de lo esperado o duró 30 minutos o más; media si bajó a menos del 70 % o duró 10 minutos o más; baja en los demás casos.",
  cobertura: () => "La cobertura es el porcentaje de lecturas presentes frente a las esperadas en el día. Un hueco es \"sin datos\", no cero.",
};

const explainMetric = ({ metric }: Args<"explain_metric">): ToolResult => ({ answer: metricText[metric](), explanation: "Es una definición fija del dashboard; no requiere cálculo." });

const runners: { [T in ToolName]: (args: Args<T>) => ToolResult } = {
  get_summary: getSummary,
  get_value_at: getValueAt,
  get_stats: getStats,
  compare_days: compareDays,
  list_incidents: listIncidents,
  explain_incident: explainIncident,
  get_hourly_pattern: getHourlyPattern,
  get_forecast: getForecast,
  get_data_quality: getDataQuality,
  get_model_info: getModelInfo,
  explain_metric: explainMetric,
};

/** Un rango que cubre todos los datos equivale al periodo completo: así el LLM y el motor local usan el mismo corte (09:00). */
function normalizeFullRange(args: Record<string, unknown>) {
  const { from, to, dailyFrom, dailyTo, ...rest } = args;
  if (typeof from !== "string" || typeof to !== "string" || from > series[0].t || to < series[series.length - 1].t) return args;
  const allDay = dailyFrom === "00:00" && dailyTo === "23:59";
  return { ...rest, ...FULL_RANGE, ...(dailyFrom && dailyTo && !allDay ? { dailyFrom, dailyTo } : {}) };
}

/** Compara fin de semana con lunes a viernes. Solo días completos: el 11 de febrero termina a las 15:00. */
export function weekendVsWeekdays(band?: { from: string; to?: string }): string {
  const complete = days.filter((d) => d.complete).map((d) => d.date);
  const side = (want: boolean) => {
    const dates = complete.filter((d) => isWeekend(d) === want);
    const start = band?.from ?? DAY_START;
    const end = band ? (band.to ?? band.from) : "23:59";
    const values = series.filter((p) => dates.includes(p.t.slice(0, 10)) && fmtTime(p.t) >= start && fmtTime(p.t) <= end).map((p) => p.v);
    const names = dates.map((d) => String(Number(d.slice(8))));
    return { avg: values.length ? mean(values) : null, names: `${names.slice(0, -1).join(", ")} y ${names.at(-1)} de febrero` };
  };
  const [end, week] = [side(true), side(false)];
  if (end.avg === null || week.avg === null) return "No hay lecturas en esa franja para comparar el fin de semana con los días de lunes a viernes.";
  const diff = (end.avg / week.avg - 1) * 100;
  const when = band ? (band.to ? `entre ${band.from} y ${band.to}` : `a las ${band.from}`) : `desde las ${DAY_START}`;
  return (
    `En fin de semana (${end.names}) el promedio fue de ${fmtInt(end.avg)} tiendas visibles, ${fmtPct(Math.abs(diff))} ${diff < 0 ? "menos" : "más"} que de lunes a viernes (${week.names}), con ${fmtInt(week.avg)}. ` +
    `Solo cuenta días completos, ${when}. Son pocos días y los datos no indican la causa.`
  );
}

/** Índice más alto y más bajo por día completo. Nombra los empates. */
export function indexExtremes() {
  const complete = days.filter((d) => d.complete);
  const show = (value: number) => {
    const names = complete.filter((d) => d.availabilityIdx === value).map((d) => `el ${fmtDate(d.date)}`);
    return `${names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names.at(-1)}` : names[0]} (${fmtPct(value)})`;
  };
  const values = complete.map((d) => d.availabilityIdx);
  return { high: show(Math.max(...values)), low: show(Math.min(...values)) };
}

/** Valida los argumentos y ejecuta. Devuelve null si los argumentos no cumplen el esquema. */
export function runTool(tool: ToolName, rawArgs: unknown): { args: Record<string, unknown>; result: ToolResult } | null {
  const parsed = schemas[tool].safeParse(rawArgs);
  if (!parsed.success) return null;
  const args = normalizeFullRange(parsed.data as Record<string, unknown>);
  const { from, to } = args;
  if (typeof from === "string" && typeof to === "string" && from > to) return null;
  return { args, result: (runners[tool] as (a: unknown) => ToolResult)(args) };
}
