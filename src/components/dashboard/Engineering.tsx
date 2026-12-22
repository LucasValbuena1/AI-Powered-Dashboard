"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Day, Models, Point, Quality } from "@/lib/types";
import Heatmap from "./Heatmap";
import { C } from "./SeriesChart";
import { fmtDay, fmtDec, fmtDec2, fmtDuration, fmtInt, fmtMillions, fmtPct, fmtRange } from "./time";
import { Empty, Legend, Section, TableScroll, td, th } from "./ui";

const GROUPS = [
  { color: C.accent, dash: undefined, kind: "line" },
  { color: C.ink, dash: "6 3", kind: "dash" },
  { color: "#8a817a", dash: "2 3", kind: "dot" },
  { color: "#b9b0a8", dash: undefined, kind: "line" },
] as const;

type Props = { points: Point[]; quality: Quality; models: Models; days: Day[] };

function QualitySection({ quality }: { quality: Quality }) {
  const facts = [
    ["Archivos", fmtInt(quality.files)], ["Archivos duplicados", fmtInt(quality.duplicateFiles)],
    ["Lecturas crudas", fmtInt(quality.rawReadings)], ["Instantes únicos", fmtInt(quality.uniqueReadings)],
    ["Conflictos entre solapes", fmtInt(quality.conflicts)],
  ];
  return (
    <Section title="1. Calidad de datos" note="Medida antes de limpiar y sobre todos los archivos; no depende de los filtros. Puntaje de 0 a 100.">
      <dl className="mb-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
        {facts.map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="font-semibold tabular-nums">{v}</dd></div>)}
      </dl>
      <TableScroll label="Tabla de calidad de datos">
        <thead className="border-b border-line">
          <tr>{["Dimensión", "Puntaje", "Qué se revisó", "Hallazgo", "Acción"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {quality.dimensions.map((d) => (
            <tr key={d.dimension} className="border-b border-line last:border-0">
              <th scope="row" className={`${td} text-left font-medium first-letter:uppercase`}>{d.dimension}</th>
              <td className={td}>
                <span className="font-semibold">{fmtDec(d.score)}</span>
                <span className="mt-1 block h-1.5 w-20 rounded-full bg-line" aria-hidden="true"><span className="block h-full rounded-full bg-accent" style={{ width: `${d.score}%` }} /></span>
              </td>
              <td className={`${td} min-w-44 text-muted`}>{d.check}</td>
              <td className={`${td} min-w-52`}>{d.finding}</td>
              <td className={`${td} min-w-44`}>{d.action}</td>
            </tr>
          ))}
        </tbody>
      </TableScroll>
    </Section>
  );
}

function GapsTable({ gaps, label }: { gaps: Quality["gaps"]; label: string }) {
  return (
    <TableScroll label={label}>
      <thead className="border-b border-line"><tr>{["Periodo sin datos", "Duración"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}</tr></thead>
      <tbody>
        {gaps.map((g) => (
          <tr key={g.start} className="border-b border-line last:border-0">
            <td className={td}>{fmtRange(g.start, g.end)}</td>
            <td className={`${td} whitespace-nowrap`}>{fmtDuration(g.minutes)}</td>
          </tr>
        ))}
      </tbody>
    </TableScroll>
  );
}

function GapsSection({ quality, points }: { quality: Quality; points: Point[] }) {
  const unexpected = quality.gaps.filter((g) => g.kind === "inesperado").sort((a, b) => b.minutes - a.minutes);
  const nightly = quality.gaps.filter((g) => g.kind === "nocturno");
  return (
    <Section title="2. Huecos y mapa de calor" note={`${fmtInt(nightly.length)} huecos nocturnos, que se repiten cada día, y ${fmtInt(unexpected.length)} ${unexpected.length === 1 ? "inesperado" : "inesperados"}. No se rellenan ni se cuentan como disponibilidad cero.`}>
      <h3 className="mb-2 text-sm font-medium">Huecos inesperados, del más largo al más corto</h3>
      {unexpected.length ? <GapsTable gaps={unexpected} label="Tabla de huecos inesperados" /> : <Empty>No hay huecos inesperados.</Empty>}
      <details className="mt-3">
        <summary className="w-fit cursor-pointer text-sm font-medium text-accent-ink">Ver los huecos nocturnos</summary>
        <div className="mt-2"><GapsTable gaps={nightly} label="Tabla de huecos nocturnos" /></div>
      </details>
      <h3 className="mt-6 mb-2 text-sm font-medium">Mediana por hora, en millones (responde a los filtros)</h3>
      {points.length ? <Heatmap points={points} /> : <Empty>No hay lecturas en este filtro.</Empty>}
    </Section>
  );
}

function ForecastModels({ forecast }: { forecast: Models["forecast"] }) {
  const dates = [...new Set(forecast.folds.map((f) => f.date))].sort();
  return (
    <div>
      <h3 className="font-medium">Pronóstico: comparación de candidatos</h3>
      <p className="mt-1 max-w-[75ch] text-sm leading-relaxed text-muted">
        Cada candidato se probó día por día, entrenando solo con días anteriores para no usar información del futuro.
        MAPE es el error medio en porcentaje; MAE y RMSE están en unidades de la métrica. Menos es mejor.
      </p>
      <div className="mt-3">
        <TableScroll label="Comparación de modelos de pronóstico">
          <thead className="border-b border-line"><tr>{["Modelo", "MAPE", "MAPE sin el 10 feb", "MAE", "RMSE"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}</tr></thead>
          <tbody>
            {forecast.candidates.map((c) => {
              const chosen = c.name === forecast.chosen;
              return (
                <tr key={c.name} className={`border-b border-line last:border-0 ${chosen ? "bg-accent-soft" : ""}`}>
                  <th scope="row" className={`${td} text-left ${chosen ? "font-semibold" : "font-normal"}`}>{c.name}{chosen && <span className="ml-2 rounded border border-accent-ink px-1.5 py-0.5 text-xs whitespace-nowrap text-accent-ink">Elegido</span>}</th>
                  <td className={`${td} whitespace-nowrap`}>{fmtPct(c.mape)}</td>
                  <td className={`${td} whitespace-nowrap`}>{fmtPct(c.mapeNoIncident)}</td>
                  <td className={td}>{fmtInt(c.mae)}</td>
                  <td className={td}>{fmtInt(c.rmse)}</td>
                </tr>
              );
            })}
          </tbody>
        </TableScroll>
      </div>
      <p className="mt-3 max-w-[75ch] text-sm leading-relaxed"><strong>Por qué se eligió:</strong> {forecast.reason}</p>
      {dates.length > 0 && (
        <details className="mt-3">
          <summary className="w-fit cursor-pointer text-sm font-medium text-accent-ink">Ver el MAPE de cada día de prueba</summary>
          <div className="mt-2">
            <TableScroll label="MAPE por día de prueba">
              <thead className="border-b border-line"><tr><th scope="col" className={th}>Modelo</th>{dates.map((d) => <th key={d} scope="col" className={th}>{fmtDay(d)}</th>)}</tr></thead>
              <tbody>
                {forecast.candidates.map((c) => (
                  <tr key={c.name} className="border-b border-line last:border-0">
                    <th scope="row" className={`${td} text-left font-normal`}>{c.name}</th>
                    {dates.map((d) => {
                      const f = forecast.folds.find((x) => x.date === d && x.candidate === c.name);
                      return <td key={d} className={`${td} whitespace-nowrap`}>{f ? fmtPct(f.mape) : "–"}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </TableScroll>
          </div>
        </details>
      )}
    </div>
  );
}

function AnomalyModels({ models }: { models: Models }) {
  const { anomaly, anomalyCheck: check } = models;
  return (
    <div className="border-t border-line pt-5">
      <h3 className="font-medium">Incidentes: regla y contraste con DBSCAN</h3>
      <div className="mt-2 grid gap-5 text-sm leading-relaxed md:grid-cols-2">
        <div>
          <p className="font-medium">Regla (la que usa el dashboard)</p>
          <p className="mt-1 text-muted">{anomaly.description}</p>
          <p className="mt-1 text-muted">Umbral: {fmtPct(anomaly.threshold * 100)} de lo esperado. Duración mínima: {anomaly.minMinutes} min.</p>
        </div>
        <div>
          <p className="font-medium">DBSCAN (segunda opinión)</p>
          <p className="mt-1 text-muted">Agrupa los minutos que se parecen entre sí; los que quedan aislados son “ruido” y se leen como posibles anomalías. No usa la regla.</p>
          <p className="mt-1 text-muted">eps {fmtDec2(check.eps)}, mínimo {check.minSamples} vecinos, {fmtDec2(check.noisePct)} % de ruido.</p>
          <p className="mt-1">{check.agreement}</p>
        </div>
      </div>
    </div>
  );
}

function ClusterModels({ clusters, days }: { clusters: Models["clusters"]; days: Day[] }) {
  const name = (i: number) => clusters.labels[i] ?? `Grupo ${i + 1}`;
  const groups = Array.from({ length: clusters.k }, (_, i) => i);
  const rows = clusters.profiles.map((p) => ({ hour: p.hour, ...Object.fromEntries(p.values.map((v, i) => [`g${i}`, v])) }));
  return (
    <div className="border-t border-line pt-5">
      <h3 className="flex items-center gap-2 font-medium">Grupos de días con K-Means <span className="rounded border border-line px-1.5 py-0.5 text-xs text-muted">Exploratorio</span></h3>
      <p className="mt-1 max-w-[75ch] text-sm leading-relaxed text-muted">
        Junta días con un perfil por hora parecido. Con {fmtInt(days.filter((d) => d.cluster !== null).length)} días es una pista, no una conclusión.
        Silueta: {fmtDec2(clusters.silhouette)} (cerca de 1, grupos bien separados; cerca de 0, mezclados).
      </p>
      <div className="mt-3">
        <Legend items={groups.map((i) => ({ label: name(i), kind: GROUPS[i % GROUPS.length].kind, color: GROUPS[i % GROUPS.length].color }))} />
        <div className="h-60" role="group" aria-label="Perfil promedio por hora de cada grupo de días">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={C.line} />
              <XAxis dataKey="hour" tickFormatter={(h: number) => `${h}:00`} tick={{ fontSize: 12, fill: C.muted }} stroke={C.line} tickLine={false} minTickGap={12} />
              <YAxis width={58} domain={[0, "auto"]} tickFormatter={fmtMillions} tick={{ fontSize: 12, fill: C.muted }} axisLine={false} tickLine={false} />
              <Tooltip isAnimationActive={false} labelFormatter={(h) => `${h}:00`} formatter={(v) => fmtMillions(Number(v))} contentStyle={{ fontSize: 12, borderColor: C.line, borderRadius: 6 }} itemStyle={{ color: C.ink }} />
              {groups.map((i) => <Line key={i} dataKey={`g${i}`} name={name(i)} stroke={GROUPS[i % GROUPS.length].color} strokeDasharray={GROUPS[i % GROUPS.length].dash} strokeWidth={2} dot={false} isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
      <ul className="mt-3 space-y-1 text-sm">
        {groups.map((i) => <li key={i}><strong>{name(i)}:</strong> {days.filter((d) => d.cluster === i).map((d) => fmtDay(d.date)).join(", ") || "sin días"}</li>)}
      </ul>
    </div>
  );
}

export default function Engineering({ points, quality, models, days }: Props) {
  return (
    <div className="space-y-4">
      <QualitySection quality={quality} />
      <GapsSection quality={quality} points={points} />
      <Section title="3. Modelos" note="Calculados una sola vez sobre toda la serie; no dependen de los filtros.">
        <div className="space-y-5">
          <ForecastModels forecast={models.forecast} />
          <AnomalyModels models={models} />
          <ClusterModels clusters={models.clusters} days={days} />
        </div>
      </Section>
    </div>
  );
}
