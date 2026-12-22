"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { MessageSquare, X } from "lucide-react";
import ChatPanel from "@/components/chat/ChatPanel";
import type { Incident } from "@/lib/types";
import Engineering from "./Engineering";
import FilterBar from "./FilterBar";
import Management from "./Management";
import Operations from "./Operations";
import { filterPoints, incidentWindow, visibleIncidents, type Filters } from "./metrics";
import { dateOf, fmtDateTime } from "./time";
import { useData, type DashboardData } from "./useData";

const TABS = [
  { id: "operaciones", label: "Operaciones" },
  { id: "gerencia", label: "Gerencia" },
  { id: "ingenieria", label: "Ingeniería" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const pad = (n: number) => String(n).padStart(2, "0");

function Header({ range }: { range?: string }) {
  return (
    <header>
      <h1 className="text-2xl font-semibold tracking-tight">Tiendas visibles</h1>
      <p className="mt-1 text-sm text-muted">
        Métrica sintética de monitoreo{range ? `, con datos del ${range} (hora Colombia)` : ""}
      </p>
    </header>
  );
}

function Ready({ data }: { data: DashboardData }) {
  const { series, incidents, days, forecast, quality, models } = data;
  const bounds = useMemo(() => ({ from: series[0].t, to: series[series.length - 1].t }), [series]);
  // La medianoche pertenece operativamente al día anterior, pero aquí se usa el día calendario.
  const dayList = useMemo(() => [...new Set(series.map((p) => dateOf(p.t)))], [series]);
  const [filters, setFilters] = useState<Filters>({ ...bounds, hourFrom: 0, hourTo: 24 });
  const [tab, setTab] = useState<TabId>("operaciones");
  const [chatOpen, setChatOpen] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const chatButton = useRef<HTMLButtonElement>(null);

  const points = useMemo(() => filterPoints(series, filters), [series, filters]);
  const visible = useMemo(() => visibleIncidents(incidents, filters), [incidents, filters]);

  // El contrato del chat no tiene franja horaria: solo se puede recortar cuando el rango es de un día.
  const context = useMemo(() => {
    let { from, to } = filters;
    if (dateOf(from) === dateOf(to)) {
      const start = `${dateOf(from)}T${pad(filters.hourFrom)}:00`;
      const end = `${dateOf(from)}T${pad(filters.hourTo - 1)}:59`;
      if (start > from && start <= to) from = start;
      if (end < to && end >= from) to = end;
    }
    return { from, to, tab };
  }, [filters, tab]);
  const bandIgnored = (filters.hourFrom > 0 || filters.hourTo < 24) && dateOf(filters.from) !== dateOf(filters.to);

  const onRange = useCallback((r: { from: string; to: string }) => {
    const full = (t: string, end: string) => (t.length === 10 ? `${t}T${end}` : t.slice(0, 16));
    const clamp = (t: string) => (t < bounds.from ? bounds.from : t > bounds.to ? bounds.to : t);
    const from = clamp(full(r.from, "00:00"));
    const to = clamp(full(r.to, "23:59"));
    if (from <= to) setFilters({ from, to, hourFrom: 0, hourTo: 24 });
  }, [bounds]);

  const onZoom = (inc: Incident) => {
    setFilters(incidentWindow(inc, bounds));
    top.current?.scrollIntoView({ block: "start" });
  };

  useEffect(() => {
    if (!chatOpen) return;
    const close = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setChatOpen(false);
      chatButton.current?.focus();
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [chatOpen]);

  const onTabKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = TABS[(TABS.findIndex((t) => t.id === tab) + step + TABS.length) % TABS.length].id;
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  return (
    <div className="mx-auto max-w-[1600px] lg:grid lg:grid-cols-[minmax(0,1fr)_380px]">
      <main className="min-w-0 space-y-4 px-4 pt-6 pb-24 sm:px-6 lg:pb-10">
        <Header range={`${fmtDateTime(bounds.from)} al ${fmtDateTime(bounds.to)}`} />
        <div ref={top} className="scroll-mt-4">
          <FilterBar filters={filters} bounds={bounds} days={dayList} onChange={setFilters} />
        </div>
        <div role="tablist" aria-label="Vistas" className="flex gap-6 border-b border-line" onKeyDown={onTabKey}>
          {TABS.map((t) => (
            <button
              key={t.id} id={`tab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls="tab-panel"
              tabIndex={tab === t.id ? 0 : -1} onClick={() => setTab(t.id)}
              className={`-mb-px border-b-2 py-2.5 text-sm font-medium ${tab === t.id ? "border-accent text-ink" : "border-transparent text-muted hover:text-ink"}`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {tab === "operaciones" && <Operations points={points} incidents={visible} filters={filters} rule={models.anomaly} onZoom={onZoom} />}
          {tab === "gerencia" && <Management points={points} series={series} days={days} incidents={visible} forecast={forecast} models={models} filters={filters} />}
          {tab === "ingenieria" && <Engineering points={points} quality={quality} models={models} days={days} />}
        </div>
      </main>

      {/* Una sola instancia del chat: columna fija en escritorio, panel desplegable en móvil. */}
      <div
        id="chat"
        className={`${chatOpen ? "flex" : "hidden"} fixed inset-x-0 bottom-0 z-20 h-[85dvh] flex-col rounded-t-xl border-t border-line bg-paper p-4 shadow-[0_-8px_30px_rgb(0_0_0/0.12)] lg:sticky lg:inset-auto lg:top-0 lg:z-auto lg:flex lg:h-dvh lg:rounded-none lg:border-t-0 lg:border-l lg:shadow-none`}
      >
        <button type="button" onClick={() => { setChatOpen(false); chatButton.current?.focus(); }} className="mb-2 flex h-10 items-center gap-1 self-end px-2 text-sm font-medium lg:hidden">
          <X size={16} aria-hidden="true" /> Cerrar
        </button>
        {bandIgnored && <p className="mb-2 text-xs leading-relaxed text-muted">El chat usa el rango de fechas completo, sin la franja horaria.</p>}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ChatPanel context={context} onRange={onRange} />
        </div>
      </div>
      <button
        ref={chatButton} type="button" aria-expanded={chatOpen} aria-controls="chat" onClick={() => setChatOpen(true)}
        className="fixed right-4 bottom-4 z-10 flex h-12 items-center gap-2 rounded-full bg-accent-ink px-5 text-sm font-semibold text-white shadow-lg lg:hidden"
      >
        <MessageSquare size={18} aria-hidden="true" /> Preguntar a los datos
      </button>
    </div>
  );
}

export default function Dashboard() {
  const { state, retry } = useData();
  if (state.status === "ready" && state.data.series.length > 0) return <Ready data={state.data} />;
  return (
    <main className="mx-auto max-w-[1600px] space-y-4 px-4 pt-6 sm:px-6">
      <Header />
      {state.status === "loading" && (
        <div role="status">
          <span className="sr-only">Cargando datos…</span>
          <div className="h-24 animate-pulse rounded-lg bg-line" />
          <div className="mt-4 h-28 animate-pulse rounded-lg bg-line" />
          <div className="mt-4 h-80 animate-pulse rounded-lg bg-line" />
        </div>
      )}
      {state.status === "error" && (
        <div role="alert" className="rounded-lg border border-line bg-white p-6">
          <p className="font-semibold">No se pudieron cargar los datos</p>
          <p className="mt-1 text-sm text-muted">{state.message} Revisa la conexión y vuelve a intentarlo.</p>
          <button type="button" onClick={retry} className="mt-4 h-10 rounded-md bg-accent-ink px-4 text-sm font-semibold text-white">Reintentar</button>
        </div>
      )}
      {state.status === "ready" && <p className="rounded-lg border border-line bg-white p-6 text-sm">La serie está vacía: no hay lecturas para mostrar.</p>}
    </main>
  );
}
