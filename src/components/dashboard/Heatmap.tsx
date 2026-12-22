import { useMemo } from "react";
import type { Point } from "@/lib/types";
import { median } from "./metrics";
import { dateOf, fmtDay, fmtDec, fmtMillions } from "./time";

const RAMP = ["#fdf0e7", "#fbdcc8", "#f7c09c", "#f29d68", "#ea7a37", "#c9510f", "#963a08"];
const HOURS = Array.from({ length: 24 }, (_, h) => h);

export default function Heatmap({ points }: { points: Point[] }) {
  const { days, cells, max } = useMemo(() => {
    const groups = new Map<string, number[]>();
    const seen = new Set<string>();
    for (const p of points) {
      const key = p.t.slice(0, 13);
      seen.add(dateOf(p.t));
      const list = groups.get(key);
      if (list) list.push(p.v);
      else groups.set(key, [p.v]);
    }
    const medians = new Map([...groups].map(([k, v]) => [k, median(v)]));
    return { days: [...seen], cells: medians, max: Math.max(1, ...medians.values()) };
  }, [points]);

  return (
    <>
      <div className="relative overflow-x-auto" role="region" aria-label="Mapa de calor por día y hora" tabIndex={0}>
        <table className="w-full min-w-[720px] table-fixed border-separate border-spacing-0.5 text-[11px] tabular-nums">
          <thead>
            <tr>
              <th scope="col" className="w-20 text-left font-medium text-muted">Hora</th>
              {HOURS.map((h) => <th key={h} scope="col" className="font-medium text-muted">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d}>
                <th scope="row" className="text-left font-medium whitespace-nowrap text-muted">{fmtDay(d)}</th>
                {HOURS.map((h) => {
                  const v = cells.get(`${d}T${String(h).padStart(2, "0")}`);
                  if (v === undefined) return <td key={h} className="no-data h-7 rounded-sm" title={`${fmtDay(d)}, ${h}:00: sin datos en el filtro`}><span className="sr-only">sin datos</span></td>;
                  const step = Math.min(RAMP.length - 1, Math.floor((v / max) * RAMP.length));
                  return (
                    <td key={h} className="h-7 rounded-sm text-center" title={`${fmtDay(d)}, ${h}:00: mediana ${fmtMillions(v)}`} style={{ background: RAMP[step], color: step >= 5 ? "#fff" : "#1f1b18" }}>
                      {fmtDec(v / 1e6)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5">0 {RAMP.map((c) => <span key={c} className="h-3 w-4 rounded-sm" style={{ background: c }} />)} {fmtMillions(max)}</span>
        <span className="flex items-center gap-1.5"><span className="no-data h-3 w-4 rounded-sm" /> Sin datos (no es cero)</span>
      </div>
    </>
  );
}
