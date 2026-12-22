import type { ReactNode } from "react";

export function Section({ title, note, badge, children }: { title: string; note?: ReactNode; badge?: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-line bg-white p-4 sm:p-5">
      <h2 className="flex flex-wrap items-center gap-2 text-base font-semibold">
        {title}
        {badge && <span className="rounded border border-line px-1.5 py-0.5 text-xs font-medium text-muted">{badge}</span>}
      </h2>
      {note && <p className="mt-1 max-w-[75ch] text-sm leading-relaxed text-muted">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export type Kpi = { label: string; value: string; detail: string; alert?: boolean };

export function KpiRow({ items }: { items: Kpi[] }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line xl:grid-cols-4">
      {items.map((k) => (
        <div key={k.label} className="flex flex-col bg-white p-4">
          <dt className="text-sm text-muted">{k.label}</dt>
          <dd className={`mt-1 text-2xl font-semibold tracking-tight sm:text-3xl ${k.alert ? "text-incident" : ""}`}>{k.value}</dd>
          <dd className="mt-1 text-xs leading-relaxed text-muted">{k.detail}</dd>
        </div>
      ))}
    </dl>
  );
}

export function IndexHelp() {
  return (
    <details className="text-sm text-muted">
      <summary className="w-fit cursor-pointer font-medium text-accent-ink">¿Qué es el índice de disponibilidad?</summary>
      <p className="mt-2 max-w-[75ch] leading-relaxed">
        Es una definición propia de este análisis: <strong className="text-ink">valor real ÷ valor esperado × 100</strong>.
        Lo esperado para cada minuto sale de lo que hicieron los otros días a esa misma hora, ajustado al nivel del día.
        100 % significa “como se esperaba”; 80 %, un quinto por debajo. Se calcula desde las 09:00, porque antes la rampa
        de arranque hace inestable la comparación. No mide tiendas individuales ni explica causas.
      </p>
      <p className="mt-2 max-w-[75ch] leading-relaxed">
        <strong className="text-ink">Limitación:</strong> como lo esperado se ajusta al nivel de cada día, el índice de un día tiende a 100 %.
        Sirve para detectar caídas dentro del día, pero no un día completo bajo. Para eso, compara el promedio por día en Gerencia.
      </p>
    </details>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md border border-dashed border-line px-4 py-10 text-center text-sm text-muted">{children}</p>
  );
}

export type LegendItem = { label: string; kind: "line" | "dash" | "dot" | "box" | "none"; color: string };

export function Legend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-2">
          {i.kind === "box" && <span className="h-3 w-4 rounded-sm" style={{ background: i.color }} />}
          {i.kind === "none" && <span className="no-data h-3 w-4 rounded-sm" />}
          {(i.kind === "line" || i.kind === "dash" || i.kind === "dot") && (
            <svg width="22" height="4" aria-hidden="true">
              <line x1="0" x2="22" y1="2" y2="2" stroke={i.color} strokeWidth="2"
                strokeDasharray={i.kind === "dash" ? "6 3" : i.kind === "dot" ? "2 3" : undefined} />
            </svg>
          )}
          {i.label}
        </li>
      ))}
    </ul>
  );
}

export const th = "whitespace-nowrap px-3 py-2 text-left text-xs font-medium text-muted";
export const td = "px-3 py-2.5 align-top tabular-nums";

export function TableScroll({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="relative -mx-1 overflow-x-auto px-1" role="region" aria-label={label} tabIndex={0}>
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  );
}
