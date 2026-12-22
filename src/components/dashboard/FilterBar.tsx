"use client";

import { useState } from "react";
import type { Filters } from "./metrics";
import { dateOf, fmtDay } from "./time";

type Props = { filters: Filters; bounds: { from: string; to: string }; days: string[]; onChange: (f: Filters) => void };

const field = "h-10 w-full min-w-0 rounded-md border border-[#8f8780] bg-white px-2 text-sm tabular-nums";
const hour = (h: number) => (h === 24 ? "23:59" : `${String(h).padStart(2, "0")}:00`);

/** Borrador local: mientras se escribe, el navegador emite fechas parciales que no deben filtrar. */
function DateField({ label, value, min, max, onCommit }: { label: string; value: string; min: string; max: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  const invalid = draft === "" || draft < min || draft > max;
  return (
    <label className="block text-xs font-medium text-muted">
      {label}
      <input
        type="datetime-local" className={`${field} mt-1 text-ink ${invalid ? "border-incident" : ""}`}
        value={draft} min={min} max={max} aria-invalid={invalid}
        onChange={(e) => {
          const v = e.target.value.slice(0, 16);
          setDraft(v);
          if (v && v >= min && v <= max) onCommit(v);
        }}
        onBlur={() => setDraft(value)}
      />
    </label>
  );
}

export default function FilterBar({ filters, bounds, days, onChange }: Props) {
  const isAll = filters.from === bounds.from && filters.to === bounds.to && filters.hourFrom === 0 && filters.hourTo === 24;
  const clamp = (v: string) => (v < bounds.from ? bounds.from : v > bounds.to ? bounds.to : v);
  const setDay = (d: string) => onChange({ ...filters, from: clamp(`${d}T00:00`), to: clamp(`${d}T23:59`) });
  const activeDay = days.find((d) => filters.from === clamp(`${d}T00:00`) && filters.to === clamp(`${d}T23:59`));

  return (
    <section aria-label="Filtros" className="@container rounded-lg border border-line bg-white p-4">
      {/* Se adapta al ancho de la tarjeta, no de la ventana: la columna del chat le quita espacio. */}
      <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_7rem_auto] @3xl:items-end">
        <div className="col-span-2 min-w-0 @md:col-span-1">
          <DateField label="Desde" value={filters.from} min={bounds.from} max={filters.to} onCommit={(from) => onChange({ ...filters, from })} />
        </div>
        <div className="col-span-2 min-w-0 @md:col-span-1">
          <DateField label="Hasta" value={filters.to} min={filters.from} max={bounds.to} onCommit={(to) => onChange({ ...filters, to })} />
        </div>
        <label className="block text-xs font-medium text-muted">
          Franja: de
          <select className={`${field} mt-1 text-ink`} value={filters.hourFrom} onChange={(e) => onChange({ ...filters, hourFrom: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => <option key={h} value={h} disabled={h >= filters.hourTo}>{hour(h)}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-muted">
          Franja: a
          <select className={`${field} mt-1 text-ink`} value={filters.hourTo} onChange={(e) => onChange({ ...filters, hourTo: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, i) => i + 1).map((h) => <option key={h} value={h} disabled={h <= filters.hourFrom}>{hour(h)}</option>)}
          </select>
        </label>
        <button
          type="button" disabled={isAll} onClick={() => onChange({ ...bounds, hourFrom: 0, hourTo: 24 })}
          className="col-span-2 h-10 rounded-md border border-line px-3 text-sm font-medium hover:bg-accent-soft disabled:text-muted disabled:hover:bg-transparent @3xl:col-span-1"
        >
          Ver todo
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Ver un solo día">
        {days.map((d) => (
          <button
            key={d} type="button" aria-pressed={d === activeDay} onClick={() => setDay(d)}
            className={`rounded-md border px-2 py-1 text-xs ${d === activeDay ? "border-accent-ink bg-accent-soft font-semibold text-accent-ink" : "border-line text-muted hover:bg-accent-soft"}`}
          >
            {fmtDay(dateOf(d))}
          </button>
        ))}
      </div>
    </section>
  );
}
