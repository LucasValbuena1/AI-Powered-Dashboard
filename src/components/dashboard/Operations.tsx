"use client";

import { useMemo } from "react";
import type { Incident, Models, Point } from "@/lib/types";
import SeriesChart, { C } from "./SeriesChart";
import { availability, toChartRows, worstDrop, type Filters, type VisibleIncident } from "./metrics";
import { dateOf, fmtDateTime, fmtDay, fmtDuration, fmtInt, fmtPct, fmtRange, timeOf, toMin } from "./time";
import { Empty, IndexHelp, KpiRow, Legend, Section, TableScroll, td, th } from "./ui";

const LEVEL: Record<Incident["severity"], string> = { alta: "▲▲▲", media: "▲▲", baja: "▲" };

type Props = { points: Point[]; incidents: VisibleIncident[]; filters: Filters; rule: Models["anomaly"]; onZoom: (i: Incident) => void };

export default function Operations({ points, incidents, filters, rule, onZoom }: Props) {
  const rows = useMemo(() => toChartRows(points), [points]);
  const index = useMemo(() => availability(points), [points]);
  const worst = useMemo(() => worstDrop(points, incidents), [points, incidents]);
  // Con ventanas de pocos minutos se abre un poco el eje para que los puntos no queden en el borde.
  const pad = toMin(filters.to) - toMin(filters.from) < 10 ? 5 : 0;
  const domain: [number, number] = [toMin(filters.from) - pad, toMin(filters.to) + pad];
  const minutes = incidents.reduce((s, i) => s + i.minutes, 0);
  const none = "Sin datos comparables en el filtro";

  return (
    <div className="space-y-4">
      <KpiRow
        items={[
          { label: "Índice de disponibilidad", value: index === null ? "–" : fmtPct(index), detail: index === null ? none : "Real ÷ esperado × 100, desde las 09:00" },
          { label: "Incidentes", value: fmtInt(incidents.length), detail: `Caídas de más de ${fmtInt((1 - rule.threshold) * 100)} % frente a lo esperado, por ${rule.minMinutes} min o más` },
          { label: "Tiempo en incidente", value: fmtDuration(minutes), detail: "Solo los minutos dentro del filtro" },
          { label: "Peor caída", value: worst ? `−${fmtPct(worst.pct)}` : "–", detail: worst ? `Frente a lo esperado, ${fmtDateTime(worst.t)}` : "Sin incidentes en el filtro", alert: worst !== null },
        ]}
      />
      <IndexHelp />

      <Section title="Tiendas visibles: real frente a esperado" note={`${fmtRange(filters.from, filters.to)}. Métrica sintética de monitoreo. Donde la línea se corta no hay datos; no significa cero.`}>
        {points.length === 0 ? (
          <Empty>No hay lecturas en este filtro: no se registraron datos, que no es lo mismo que cero. Cada noche faltan entre las 00:06 y las 06:11, y hay huecos inesperados listados en Ingeniería. Prueba otro rango.</Empty>
        ) : (
          <>
            <Legend
              items={[
                { label: "Real", kind: "line", color: C.accent },
                { label: "Esperado", kind: "dash", color: C.expected },
                { label: "Banda habitual", kind: "box", color: C.band },
                { label: "Incidente (número de la tabla)", kind: "box", color: "#e9b9c0" },
              ]}
            />
            <SeriesChart
              rows={rows} domain={domain}
              markers={incidents.map((i) => ({ from: toMin(i.start), to: toMin(i.end), label: String(i.n) }))}
              label="Gráfico de línea del valor real y el esperado. Los incidentes se detallan en la tabla siguiente."
            />
          </>
        )}
      </Section>

      <Section title="Incidentes" note={incidents.length ? "Elige uno para acercar el gráfico a esa ventana, con 30 minutos de margen. Los datos no indican la causa." : undefined}>
        {incidents.length === 0 ? (
          <Empty>No se detectaron incidentes en este filtro.</Empty>
        ) : (
          <TableScroll label="Tabla de incidentes">
            <thead className="border-b border-line">
              <tr>
                {["N.º", "Día", "Inicio", "Fin", "Duración", "Punto más bajo", "Déficit medio", "Severidad"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}
                <th scope="col" className={th}><span className="sr-only">Acción</span></th>
              </tr>
            </thead>
            <tbody>
              {incidents.map((i) => (
                <tr key={i.id} onClick={() => onZoom(i)} className="cursor-pointer border-b border-line last:border-0 hover:bg-incident-soft">
                  <td className={`${td} font-semibold text-incident`}>{i.n}</td>
                  <td className={`${td} whitespace-nowrap`}>{fmtDay(dateOf(i.start))}</td>
                  <td className={td}>{timeOf(i.start)}</td>
                  <td className={td}>{timeOf(i.end)}</td>
                  <td className={`${td} whitespace-nowrap`}>{fmtDuration(i.durationMin)}</td>
                  <td className={td}>{fmtPct(i.minRatio * 100)} de lo esperado</td>
                  <td className={td}>−{fmtPct(i.deficitPct)}</td>
                  <td className={`${td} whitespace-nowrap`}>
                    <span aria-hidden="true" className="mr-1 text-xs text-incident">{LEVEL[i.severity]}</span>{i.severity}
                  </td>
                  <td className={td}>
                    <button type="button" className="font-medium whitespace-nowrap text-accent-ink underline underline-offset-2" aria-label={`Acercar al incidente ${i.n}, ${fmtDateTime(i.start)}`}>
                      Acercar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableScroll>
        )}
      </Section>
    </div>
  );
}
