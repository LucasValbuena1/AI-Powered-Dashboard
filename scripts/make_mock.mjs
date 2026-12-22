// Genera datos FICTICIOS en public/data/ (se reemplazan por los reales). Uso: node scripts/make_mock.mjs
import { mkdirSync, writeFileSync } from "node:fs";

const out = "public/data";
mkdirSync(out, { recursive: true });
const write = (name, data) => writeFileSync(`${out}/${name}`, JSON.stringify(data, null, 2) + "\n");
const pad = (n) => String(n).padStart(2, "0");
const ts = (day, h, m) => `2026-02-${pad(day)}T${pad(h)}:${pad(m)}`;
const wk = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const curve = (h) => Math.round(3_000_000 + 2_500_000 * Math.sin(((h - 7) / 16) * Math.PI));

const series = [];
for (const day of [9, 10]) {
  for (let h = 9; h < 24; h += 1) {
    for (const m of [0, 30]) {
      const expected = curve(h);
      const dip = day === 10 && h === 14;
      const v = dip ? Math.round(expected * 0.55) : Math.round(expected * (0.97 + 0.06 * ((h * 7 + m) % 5) / 5));
      series.push({ t: ts(day, h, m), v, expected, lower: Math.round(expected * 0.9), upper: Math.round(expected * 1.1) });
    }
  }
}
write("series.json", series);

write("incidents.json", [
  { id: "inc-1", start: ts(10, 14, 0), end: ts(10, 14, 30), durationMin: 30, minRatio: 0.55, deficitPct: 45, severity: "alta" },
  { id: "inc-2", start: ts(9, 20, 0), end: ts(9, 20, 10), durationMin: 10, minRatio: 0.82, deficitPct: 18, severity: "baja" },
]);

write("days.json", [9, 10, 11].map((d, i) => ({
  date: `2026-02-${pad(d)}`,
  weekday: wk[new Date(Date.UTC(2026, 1, d)).getUTCDay()],
  complete: d !== 11,
  avg: 4_200_000 - i * 100_000,
  max: 5_500_000,
  maxAt: ts(d, 15, 0),
  min: 3_100_000,
  minAt: ts(d, 9, 0),
  availabilityIdx: [99.2, 96.5, 98.8][i],
  coveragePct: d === 11 ? 40 : 75,
  cluster: d === 11 ? null : i,
})));

const fc = [];
for (let h = 9; h < 24; h += 1) {
  const y = curve(h);
  fc.push({ t: ts(12, h, 0), yhat: y, lower: Math.round(y * 0.85), upper: Math.round(y * 1.15) });
}
write("forecast.json", fc);

write("quality.json", {
  dimensions: [
    { dimension: "completitud", score: 80, check: "Minutos con dato / minutos esperados", finding: "Mock: huecos nocturnos.", action: "Marcar como sin datos." },
    { dimension: "unicidad", score: 97, check: "Instantes únicos / lecturas", finding: "Mock: solapes entre archivos.", action: "Deduplicar." },
    { dimension: "consistencia", score: 100, check: "Conflictos entre solapes", finding: "Mock: 0 conflictos.", action: "Ninguna." },
    { dimension: "validez", score: 100, check: "Valores en rango", finding: "Mock: sin negativos.", action: "Ninguna." },
  ],
  files: 201, duplicateFiles: 4, rawReadings: 69128, uniqueReadings: 67141, conflicts: 0,
  gaps: [
    { start: ts(10, 0, 6), end: ts(10, 6, 11), minutes: 365, kind: "nocturno" },
    { start: ts(8, 19, 0), end: ts(8, 20, 0), minutes: 60, kind: "inesperado" },
  ],
});

write("models.json", {
  anomaly: { description: "Mock: ratio real/esperado bajo el umbral durante varios minutos.", threshold: 0.85, minMinutes: 5 },
  forecast: {
    chosen: "Polinomial", reason: "Mock.",
    candidates: [
      { name: "Polinomial", mape: 8.1, mapeNoIncident: 6.2, mae: 250000, rmse: 330000 },
      { name: "Ridge", mape: 7.4, mapeNoIncident: 5.9, mae: 230000, rmse: 310000 },
    ],
    folds: [{ date: "2026-02-10", candidate: "Polinomial", mape: 8.5 }],
  },
  anomalyCheck: { method: "DBSCAN", eps: 0.3, minSamples: 5, noisePct: 3.2, agreement: "Mock: coincide en 1 de 2 incidentes." },
  clusters: { k: 2, silhouette: 0.5, labels: ["Día normal", "Día bajo"], profiles: [{ hour: 9, values: [3e6, 2.5e6] }, { hour: 15, values: [5e6, 4e6] }] },
});
