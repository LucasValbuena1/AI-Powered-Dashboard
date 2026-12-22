"use client";

import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { timeTicks, type ChartRow } from "./metrics";
import { DAY, fmtDateTime, fmtDay, fmtMillions, fmtPct, fromMin, timeOf } from "./time";

export const C = { accent: "#e8590c", ink: "#1f1b18", muted: "#665f59", line: "#e7e2dd", expected: "#6f6862", band: "#e4dfda", incident: "#b4152b", forecastBand: "#fad9c3" };

export type Marker = { from: number; to: number; label: string };

type Props = {
  rows: ChartRow[];
  domain: [number, number];
  markers?: Marker[];
  label: string;
  /** En modo pronóstico, "expected" y "band" son el pronóstico y su banda. */
  mode?: "history" | "forecast";
  nowAt?: number;
};

function ChartTooltip({ row, mode }: { row: ChartRow; mode: "history" | "forecast" }) {
  const isForecast = mode === "forecast";
  return (
    <div className="rounded-md border border-line bg-white px-3 py-2 text-xs shadow-sm">
      <p className="mb-1 text-muted">{fmtDateTime(fromMin(row.x))}</p>
      {row.v !== null && <p>Real: <strong>{fmtMillions(row.v)}</strong></p>}
      {row.expected !== null && <p>{isForecast ? "Pronóstico" : "Esperado"}: <strong>{fmtMillions(row.expected)}</strong></p>}
      {row.band && <p className="text-muted">Banda: {fmtMillions(row.band[0])} a {fmtMillions(row.band[1])}</p>}
      {!isForecast && row.v !== null && row.expected !== null && row.expected > 0 && (
        <p>Real ÷ esperado: <strong>{fmtPct((row.v / row.expected) * 100)}</strong></p>
      )}
    </div>
  );
}

export default function SeriesChart({ rows, domain, markers = [], label, mode = "history", nowAt }: Props) {
  const span = domain[1] - domain[0];
  const minWidth = span * 0.004; // un incidente de 3 min debe verse incluso en la vista de 11 días
  const byDay = span > DAY * 2;
  const sparse = rows.filter((r) => r.v !== null).length <= 3;
  const isForecast = mode === "forecast";
  return (
    <div role="group" aria-label={label} className="h-72 w-full sm:h-80">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 20, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={C.line} />
          <XAxis
            dataKey="x" type="number" domain={domain} allowDataOverflow
            ticks={timeTicks(domain[0], domain[1], byDay ? 11 : 8)}
            tickFormatter={(x: number) => (byDay && x % DAY === 0 ? fmtDay(fromMin(x)) : timeOf(fromMin(x)))}
            tick={{ fontSize: 12, fill: C.muted }} stroke={C.line} tickLine={false} minTickGap={12}
          />
          <YAxis
            width={58} domain={[0, "auto"]} tickFormatter={fmtMillions}
            tick={{ fontSize: 12, fill: C.muted }} axisLine={false} tickLine={false}
          />
          {markers.map((m) => {
            const extra = Math.max(0, minWidth - (m.to - m.from)) / 2;
            return (
              <ReferenceArea
                key={m.label} x1={Math.max(domain[0], m.from - extra)} x2={Math.min(domain[1], m.to + extra)}
                fill={C.incident} fillOpacity={0.16} stroke={C.incident} strokeOpacity={0.5} ifOverflow="hidden"
                label={{ value: m.label, position: "top", fill: C.incident, fontSize: 12, fontWeight: 600 }}
              />
            );
          })}
          <Area dataKey="band" fill={isForecast ? C.forecastBand : C.band} fillOpacity={0.75} stroke="none" connectNulls={false} isAnimationActive={false} activeDot={false} />
          <Line dataKey="expected" stroke={isForecast ? C.accent : C.expected} strokeWidth={isForecast ? 2 : 1.5} strokeDasharray="6 3" dot={false} connectNulls={false} isAnimationActive={false} />
          <Line dataKey="v" stroke={isForecast ? C.ink : C.accent} strokeWidth={2} dot={sparse} connectNulls={false} isAnimationActive={false} />
          {nowAt !== undefined && (
            <ReferenceLine x={nowAt} stroke={C.muted} label={{ value: "último dato", position: "top", fill: C.muted, fontSize: 12 }} />
          )}
          <Tooltip
            isAnimationActive={false}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as ChartRow | undefined;
              return active && row ? <ChartTooltip row={row} mode={mode} /> : null;
            }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
