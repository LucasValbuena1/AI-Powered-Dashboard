"use client";

import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Day, ForecastPoint, Models, Point } from "@/lib/types";
import SeriesChart, { C } from "./SeriesChart";
import { availability, summarizeDays, toChartRows, type ChartRow, type DaySummary, type Filters, type VisibleIncident } from "./metrics";
import { dateOf, fmtDay, fmtDuration, fmtInt, fmtMillions, fmtPct, timeOf, toMin } from "./time";
import { Empty, IndexHelp, KpiRow, Legend, Section, TableScroll, td, th } from "./ui";

type Props = { points: Point[]; series: Point[]; days: Day[]; incidents: VisibleIncident[]; forecast: ForecastPoint[]; models: Models; filters: Filters };

const peakOf = (forecast: ForecastPoint[]) => forecast.reduce((a, b) => (b.yhat > a.yhat ? b : a));

/** Tres frases armadas con reglas a partir de los datos filtrados. */
function summarize(index: number | null, incidents: VisibleIncident[], full: DaySummary[], forecast: ForecastPoint[], models: Models): string[] {
  const out: string[] = [];
  if (index === null) {
    out.push("El filtro no tiene datos comparables desde las 09:00, así que no se calcula el índice de disponibilidad.");
  } else {
    const severe = incidents.filter((i) => i.severity === "alta");
    const state = index >= 99 ? "en línea con lo esperado" : index >= 95 ? "ligeramente por debajo de lo esperado" : "claramente por debajo de lo esperado";
    const minutes = incidents.reduce((s, i) => s + i.minutes, 0);
    const longest = incidents.length ? incidents.reduce((a, b) => (b.minutes > a.minutes ? b : a)) : null;
    const tail = !longest
      ? "sin incidentes detectados"
      : incidents.length === 1
        ? `con un incidente de ${fmtDuration(minutes)} el ${fmtDay(longest.start)}`
        : `con ${incidents.length} incidentes que suman ${fmtDuration(minutes)}; el más largo fue el ${fmtDay(longest.start)} (${fmtDuration(longest.minutes)})`;
    if (severe.length) {
      // Un incidente grave va primero: el promedio del periodo lo diluye y lo haría parecer menor.
      const worst = severe.reduce((a, b) => (b.minRatio < a.minRatio ? b : a));
      const others = incidents.length - 1;
      out.push(
        `El ${fmtDay(worst.start)} hubo un incidente de severidad alta: duró ${fmtDuration(worst.durationMin)} (${timeOf(worst.start)} a ${timeOf(worst.end)}) y la métrica llegó a caer ${fmtPct((1 - worst.minRatio) * 100)} frente a lo esperado. ` +
        `${others ? `Hubo ${others === 1 ? "otro incidente" : `otros ${others} incidentes`} en el periodo. ` : ""}El índice del periodo es ${fmtPct(index)}, pero es un promedio y diluye las caídas cortas.`,
      );
    } else {
      out.push(`El periodo estuvo ${state}: índice de ${fmtPct(index)}, ${tail}.`);
    }
  }
  if (full.length >= 2) {
    const hi = full.reduce((a, b) => (b.avg > a.avg ? b : a));
    const lo = full.reduce((a, b) => (b.avg < a.avg ? b : a));
    out.push(`Entre los días completos, el de mayor nivel fue el ${fmtDay(hi.date)} (${fmtMillions(hi.avg)} en promedio) y el de menor, el ${fmtDay(lo.date)} (${fmtMillions(lo.avg)}), ${fmtPct((1 - lo.avg / hi.avg) * 100)} por debajo.`);
  } else {
    out.push("El filtro no incluye dos días completos, así que no hay comparación entre días.");
  }
  if (forecast.length) {
    const peak = peakOf(forecast);
    const model = models.forecast.candidates.find((c) => c.name === models.forecast.chosen);
    out.push(`Para el ${fmtDay(peak.t)}, después del último dato, se espera un máximo de ${fmtMillions(peak.yhat)} hacia las ${timeOf(peak.t)} (entre ${fmtMillions(peak.lower)} y ${fmtMillions(peak.upper)})${model ? `; el modelo se equivocó en promedio ${fmtPct(model.mape)} al probarlo con días anteriores (${fmtPct(model.mapeNoIncident)} sin contar el 10 feb)` : ""}.`);
  } else {
    out.push("No hay pronóstico disponible.");
  }
  return out;
}

export default function Management({ points, series, days, incidents, forecast, models, filters }: Props) {
  const index = useMemo(() => availability(points), [points]);
  const summaries = useMemo(() => summarizeDays(points, incidents, filters), [points, incidents, filters]);
  // Un día es comparable si terminó y el filtro no lo recorta.
  const isFull = (d: string) => (days.find((x) => x.date === d)?.complete ?? false) && filters.from <= `${d}T09:00` && filters.to >= `${d}T23:59`;
  const full = summaries.filter((d) => isFull(d.date));
  const worstDay = summaries.reduce<DaySummary | null>((a, b) => (b.index !== null && (a?.index == null || b.index < a.index) ? b : a), null);
  const topDay = full.length ? full.reduce((a, b) => (b.avg > a.avg ? b : a)) : null;
  const minutes = incidents.reduce((s, i) => s + i.minutes, 0);

  const fcDate = forecast.length ? dateOf(forecast[0].t) : null;
  const fcRows = useMemo<ChartRow[]>(() => {
    if (!fcDate) return [];
    const actual = toChartRows(series.filter((p) => dateOf(p.t) === fcDate), 500).map((r) => ({ ...r, expected: null, band: null }));
    return [...actual, ...forecast.map((p): ChartRow => ({ x: toMin(p.t), v: null, expected: p.yhat, band: [p.lower, p.upper] }))];
  }, [series, forecast, fcDate]);
  const lastActual = fcRows.filter((r) => r.v !== null).at(-1)?.x;

  return (
    <div className="space-y-4">
      <Section title="Resumen" note="Frases generadas con reglas a partir de los datos. Las dos primeras responden a los filtros.">
        <ol className="max-w-[75ch] list-decimal space-y-2 pl-5 leading-relaxed marker:text-muted">
          {summarize(index, incidents, full, forecast, models).map((s) => <li key={s}>{s}</li>)}
        </ol>
      </Section>

      <KpiRow
        items={[
          { label: "Índice de disponibilidad", value: index === null ? "–" : fmtPct(index), detail: "Real ÷ esperado × 100, desde las 09:00" },
          { label: "Tiempo en incidente", value: fmtDuration(minutes), detail: `${fmtInt(incidents.length)} ${incidents.length === 1 ? "incidente" : "incidentes"} en el filtro` },
          { label: "Día con menor índice", value: worstDay ? fmtDay(worstDay.date) : "–", detail: worstDay?.index != null ? `Índice de ${fmtPct(worstDay.index)}` : "Sin datos comparables" },
          { label: "Día de mayor nivel", value: topDay ? fmtDay(topDay.date) : "–", detail: topDay ? `${fmtMillions(topDay.avg)} en promedio` : "El filtro no incluye días completos" },
        ]}
      />
      <IndexHelp />

      <Section title="Comparación por día" note="Promedio de tiendas visibles (métrica sintética) desde las 09:00, dentro del filtro. Las barras claras son días parciales: les faltan horas y no son comparables con el resto. La cobertura indica cuántas de las lecturas esperadas llegaron ese día.">
        {summaries.length === 0 ? <Empty>No hay lecturas desde las 09:00 en este filtro.</Empty> : (
          <>
            <Legend items={[{ label: "Día completo", kind: "box", color: C.accent }, { label: "Día parcial", kind: "box", color: C.forecastBand }]} />
            <div className="h-60" role="group" aria-label="Barras con el promedio por día. Los valores están en la tabla siguiente.">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summaries} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} stroke={C.line} />
                  <XAxis dataKey="date" tickFormatter={fmtDay} tick={{ fontSize: 12, fill: C.muted }} stroke={C.line} tickLine={false} />
                  <YAxis width={58} tickFormatter={fmtMillions} tick={{ fontSize: 12, fill: C.muted }} axisLine={false} tickLine={false} />
                  <Tooltip
                    cursor={{ fill: "#f6f2ee" }} isAnimationActive={false}
                    content={({ active, payload }) => {
                      const d = payload?.[0]?.payload as DaySummary | undefined;
                      return active && d ? (
                        <div className="rounded-md border border-line bg-white px-3 py-2 text-xs shadow-sm">
                          <p className="text-muted">{fmtDay(d.date)}{isFull(d.date) ? "" : " (parcial)"}</p>
                          <p>Promedio: <strong>{fmtMillions(d.avg)}</strong></p>
                          <p>Índice: <strong>{d.index === null ? "–" : fmtPct(d.index)}</strong></p>
                        </div>
                      ) : null;
                    }}
                  />
                  <Bar dataKey="avg" maxBarSize={40} radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    {summaries.map((d) => <Cell key={d.date} fill={isFull(d.date) ? C.accent : C.forecastBand} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-4">
              <TableScroll label="Tabla de comparación por día">
                <thead className="border-b border-line">
                  <tr>{["Día", "Promedio", "Máximo", "Mínimo", "Índice", "En incidente", "Cobertura del día"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {summaries.map((d) => (
                    <tr key={d.date} className="border-b border-line last:border-0">
                      <th scope="row" className={`${td} text-left font-medium whitespace-nowrap`}>{fmtDay(d.date)}{!isFull(d.date) && <span className="font-normal text-muted"> (parcial)</span>}</th>
                      <td className={`${td} whitespace-nowrap`}>{fmtMillions(d.avg)}</td>
                      <td className={`${td} whitespace-nowrap`}>{fmtMillions(d.max)} <span className="text-muted">{timeOf(d.maxAt)}</span></td>
                      <td className={`${td} whitespace-nowrap`}>{fmtMillions(d.min)} <span className="text-muted">{timeOf(d.minAt)}</span></td>
                      <td className={`${td} whitespace-nowrap`}>{d.index === null ? "–" : fmtPct(d.index)}</td>
                      <td className={`${td} whitespace-nowrap ${d.incidentMin ? "text-incident" : ""}`}>{d.incidentMin ? fmtDuration(d.incidentMin) : "ninguno"}</td>
                      <td className={td}>{fmtPct(days.find((x) => x.date === d.date)?.coveragePct ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </TableScroll>
            </div>
          </>
        )}
      </Section>

      <Section
        title={fcDate ? `Pronóstico para el resto del ${fmtDay(fcDate)}` : "Pronóstico"}
        note={`Modelo elegido: ${models.forecast.chosen}. La banda sale de los errores que tuvo al probarlo con días anteriores. Esta sección no depende de los filtros.`}
      >
        {!fcDate ? <Empty>No hay pronóstico disponible.</Empty> : (
          <>
            <Legend items={[{ label: "Real", kind: "line", color: C.ink }, { label: "Pronóstico", kind: "dash", color: C.accent }, { label: "Banda del pronóstico", kind: "box", color: C.forecastBand }]} />
            <SeriesChart rows={fcRows} domain={[toMin(`${fcDate}T06:00`), toMin(`${fcDate}T23:59`)]} mode="forecast" nowAt={lastActual} label="Valor real hasta el último dato y pronóstico con banda hasta el final del día." />
          </>
        )}
      </Section>
    </div>
  );
}
