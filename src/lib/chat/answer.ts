import type { ChatRequest, ChatResponse } from "@/lib/types";
import { enforceFilters, parseMessage, resolve, unappliedFilters } from "./engine";
import { chooseWithLlm } from "./llm";
import { runTool, type ToolName } from "./tools";

export const STARTERS = ["¿Cuál fue el peor incidente?", "¿Cómo estuvo el 10 de febrero?", "¿Qué se pronostica para hoy en la noche?"];

const NEXT: Record<ToolName, string[]> = {
  get_summary: ["¿Qué incidentes hubo?", "¿A qué hora hay más tiendas visibles?", "¿Qué es el índice de disponibilidad?"],
  get_value_at: ["¿Cuál es la hora pico?", "¿Y el día anterior?", "¿Qué incidentes hubo?"],
  get_stats: ["¿Y el día anterior?", "¿A qué hora hay más tiendas visibles?", "¿Qué incidentes hubo?"],
  compare_days: ["¿Cuál fue el peor día?", "¿Qué incidentes hubo?", "¿A qué hora hay más tiendas visibles?"],
  list_incidents: ["¿Cuál fue el peor incidente?", "¿Cuál fue el incidente más largo?", "¿Cómo detectan los incidentes?"],
  explain_incident: ["¿Qué otros incidentes hubo en el periodo?", "¿Cómo detectan los incidentes?", "¿Cuál fue el peor día?"],
  get_hourly_pattern: ["¿Cuál fue el máximo de todo el periodo?", "¿Cuál fue el mejor día?", "¿Qué se pronostica para hoy en la noche?"],
  get_forecast: ["¿Qué modelo usaron para el pronóstico?", "¿Cuál es el error del modelo?", "¿A qué hora hay más tiendas visibles?"],
  get_data_quality: ["¿Por qué no hay datos en la madrugada?", "¿Cuántos archivos duplicados hay?", "¿Qué incidentes hubo?"],
  get_model_info: ["¿Cómo detectan los incidentes?", "¿Cómo se agrupan los días?", "¿Cuál es el pronóstico?"],
  explain_metric: ["¿Cuál fue el peor día por disponibilidad?", "¿Qué es el valor esperado?", "¿Qué es un incidente?"],
};

export async function answerChat(req: ChatRequest): Promise<ChatResponse> {
  const r = resolve(req);
  if (r.kind === "text") return { answer: r.answer, engine: "local", tool: null, args: {}, explanation: r.explanation, suggestions: STARTERS };

  const asked = parseMessage(req.message);
  const withNotes = (notes: string[]) => (notes.length ? `Nota: ${notes.join(" ")}` : "");
  if (r.kind === "tool") {
    // Si ya hay una nota sobre el fin de semana, no se repite el aviso.
    if (r.notes.some((n) => n.startsWith("No pu"))) asked.weekend = false;
    const missing = unappliedFilters(r.tool, r.args, asked);
    const main = runTool(r.tool, r.args);
    if (main) {
      const alt = r.altArgs ? runTool(r.tool, r.altArgs) : null;
      const body = alt ? `${alt.result.answer}\n${main.result.answer}` : r.prefix ? main.result.answer.replace(" Los datos no indican la causa.", "") : main.result.answer;
      return {
        answer: [r.prefix, body, withNotes([...r.notes, ...missing])].filter(Boolean).join("\n"),
        engine: "local",
        tool: r.tool,
        args: alt ? { ...main.args, tambien: alt.args } : main.args,
        explanation: main.result.explanation,
        range: main.result.range,
        suggestions: NEXT[r.tool],
      };
    }
  }

  const choice = r.kind === "unknown" && r.offTopic ? null : await chooseWithLlm(req);
  const enforced = choice && enforceFilters(choice.tool, choice.args, asked);
  const run = choice && enforced && runTool(enforced.tool, enforced.args);
  if (choice && enforced && run)
    return { answer: [run.result.answer, withNotes([...asked.notes, ...enforced.notes, ...unappliedFilters(enforced.tool, run.args, asked)])].filter(Boolean).join("\n"), engine: "llm", tool: enforced.tool, args: run.args, explanation: `Un LLM eligió la función; las cifras salen del cálculo. ${run.result.explanation}`, range: run.result.range, suggestions: NEXT[enforced.tool] };

  return {
    answer: "No entendí la pregunta o está fuera de lo que cubren estos datos. Puedo ayudarte con valores, promedios, incidentes, comparaciones entre días, pronóstico y calidad de datos de tiendas visibles. Prueba con una de estas:",
    engine: "fallback",
    tool: null,
    args: {},
    explanation: "Ninguna función coincidió con suficiente confianza, así que preferí no adivinar.",
    suggestions: STARTERS,
  };
}
