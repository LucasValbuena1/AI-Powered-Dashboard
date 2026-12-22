"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUp, LineChart } from "lucide-react";
import type { ChatRequest, ChatResponse } from "@/lib/types";

export type ChatPanelProps = {
  context: { from: string; to: string; tab: string };
  onRange?: (r: { from: string; to: string }) => void;
};

type Message = { id: number; role: "user"; text: string } | { id: number; role: "assistant"; reply: ChatResponse } | { id: number; role: "error"; text: string; retry: string };

const MAX_CHARS = 500;
const STARTERS = ["¿Cuál fue el peor incidente?", "¿Cómo estuvo el 10 de febrero?", "¿A qué hora hay más tiendas visibles?", "¿Qué se pronostica para hoy en la noche?"];
const ENGINE_LABEL: Record<ChatResponse["engine"], string> = { local: "Motor local", llm: "LLM", fallback: "Sin respuesta exacta" };

function Suggestions({ items, disabled, onPick }: { items: string[]; disabled: boolean; onPick: (q: string) => void }) {
  return (
    <ul className="flex flex-col items-start gap-1.5">
      {items.map((q) => (
        <li key={q}>
          <button type="button" disabled={disabled} onClick={() => onPick(q)} className="rounded-md border border-line bg-white px-3 py-2 text-left text-sm hover:bg-accent-soft disabled:opacity-60">
            {q}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Reply({ reply, onRange }: { reply: ChatResponse; onRange?: ChatPanelProps["onRange"] }) {
  return (
    <article className="rounded-lg border border-line bg-white p-3">
      <p className="text-sm leading-relaxed whitespace-pre-line">{reply.answer}</p>
      {reply.range && onRange && (
        <button type="button" onClick={() => onRange(reply.range!)} className="mt-3 flex h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-medium text-accent-ink hover:bg-accent-soft">
          <LineChart size={16} aria-hidden="true" /> Ver en el gráfico
        </button>
      )}
      <div className="mt-3 border-t border-line pt-2 text-xs text-muted">
        <span className="font-medium">{ENGINE_LABEL[reply.engine]}</span>
        <details className="mt-1">
          <summary className="w-fit cursor-pointer py-1 font-medium text-accent-ink">Cómo lo calculé</summary>
          <p className="mt-1 leading-relaxed">{reply.explanation}</p>
          {reply.tool && (
            <dl className="mt-2 space-y-1">
              <div>
                <dt className="inline font-medium">Función: </dt>
                <dd className="inline font-mono">{reply.tool}</dd>
              </div>
              <div>
                <dt className="font-medium">Argumentos:</dt>
                <dd>
                  <pre className="mt-1 overflow-x-auto rounded bg-paper p-2 font-mono">{JSON.stringify(reply.args, null, 2)}</pre>
                </dd>
              </div>
            </dl>
          )}
        </details>
      </div>
    </article>
  );
}

export default function ChatPanel({ context, onRange }: ChatPanelProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const nextId = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  // Última consulta resuelta: permite seguimientos como "¿y el día anterior?".
  const previous = useRef<ChatRequest["previous"]>(undefined);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages, loading]);

  async function ask(text: string) {
    const message = text.trim();
    if (!message || loading) return;
    const push = (m: Message) => setMessages((all) => [...all, m]);
    push({ id: nextId.current++, role: "user", text: message });
    setDraft("");
    setLoading(true);
    try {
      const body: ChatRequest = { message, context, previous: previous.current };
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const reply = json as ChatResponse;
      if (reply.tool) previous.current = { tool: reply.tool, args: reply.args };
      push({ id: nextId.current++, role: "assistant", reply });
    } catch {
      push({ id: nextId.current++, role: "error", text: "No pude obtener la respuesta. Revisa la conexión y vuelve a intentarlo.", retry: message });
    } finally {
      setLoading(false);
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(draft);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    void ask(draft);
  };

  const last = messages[messages.length - 1];
  return (
    <section aria-label="Chat sobre los datos" className="flex h-full min-h-0 flex-col">
      <h2 className="text-base font-semibold">Pregunta a los datos</h2>
      <p className="mt-1 text-xs leading-relaxed text-muted">Las cifras se calculan sobre los datos; ningún modelo de lenguaje las redacta.</p>

      <div ref={list} role="log" aria-live="polite" aria-busy={loading} tabIndex={0} aria-label="Conversación" className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto">
        {messages.length === 0 && <Suggestions items={STARTERS} disabled={loading} onPick={ask} />}
        {messages.map((m) =>
          m.role === "user" ? (
            <p key={m.id} className="ml-auto w-fit max-w-[85%] rounded-lg bg-accent-soft px-3 py-2 text-sm break-words">
              <span className="sr-only">Tú: </span>
              {m.text}
            </p>
          ) : m.role === "assistant" ? (
            <Reply key={m.id} reply={m.reply} onRange={onRange} />
          ) : (
            <div key={m.id} role="alert" className="rounded-lg border border-line bg-white p-3 text-sm">
              <p>{m.text}</p>
              <button type="button" disabled={loading} onClick={() => ask(m.retry)} className="mt-2 font-medium text-accent-ink underline">
                Reintentar
              </button>
            </div>
          ),
        )}
        {loading && <p className="text-sm text-muted">Calculando…</p>}
        {!loading && last?.role === "assistant" && last.reply.suggestions.length > 0 && <Suggestions items={last.reply.suggestions} disabled={loading} onPick={ask} />}
      </div>

      <form onSubmit={onSubmit} className="mt-3 flex items-end gap-2 border-t border-line pt-3">
        <label htmlFor="chat-input" className="sr-only">
          Escribe tu pregunta
        </label>
        <textarea
          id="chat-input" rows={2} maxLength={MAX_CHARS} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown}
          placeholder="Ej.: máximo del 6 de febrero"
          className="min-h-11 flex-1 resize-none rounded-md border border-[#8f8780] bg-white px-3 py-2 text-sm"
        />
        <button type="submit" disabled={loading || !draft.trim()} aria-label="Enviar pregunta" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-accent-ink text-white disabled:opacity-50">
          <ArrowUp size={18} aria-hidden="true" />
        </button>
      </form>
      {draft.length > MAX_CHARS - 50 && <p className="mt-1 text-xs text-muted">{MAX_CHARS - draft.length} caracteres disponibles</p>}
    </section>
  );
}
