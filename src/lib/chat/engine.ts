import type { ChatRequest } from "@/lib/types";
import { addDays, fmtDate, fmtRange, fmtTime, isWeekend } from "./format";
import { DATE_WORDS, normalize, parseDates, type Parsed } from "./dates";
import { days, FIRST_DAY, forecast, FULL_RANGE, incidents, indexExtremes, isToolName, schemas, series, TODAY, weekendVsWeekdays, type ToolName } from "./tools";

type Args = Record<string, unknown>;
export type Resolution =
  | { kind: "tool"; tool: ToolName; args: Args; altArgs?: Args; prefix?: string; notes: string[]; confidence: number }
  | { kind: "text"; reason: "injection" | "unsupported" | "greeting" | "future" | "limits" | "computed"; answer: string; explanation: string; confidence: number }
  | { kind: "unknown"; confidence: number; offTopic?: boolean }; // offTopic: tampoco se consulta al LLM

export const MIN_CONFIDENCE = 0.42;

// ---------- frases de ejemplo por función ----------
const EXAMPLES: Record<ToolName, string[]> = {
  get_summary: [
    "que dia estuvo mas flojo",
    "cual fue el dia con mas tiendas", "cual fue el dia con menos tiendas", "numeros del 8 de febrero", "como le fue a la metrica", "como se comporto el 6 de febrero",
    "dame un resumen", "resumen de ayer", "que paso el 10 de febrero", "como estuvo el dia de ayer", "como nos fue el lunes", "que tal estuvo la semana pasada",
    "como fue la disponibilidad el 5 de febrero", "indice de disponibilidad de ayer", "cual fue la disponibilidad", "resumen general de los datos", "cuentame como van las tiendas visibles",
    "cual fue el mejor dia", "cual fue el peor dia", "que dia tuvo el mayor promedio", "que dia tuvo menor disponibilidad", "dia mas alto", "dia mas bajo", "que dia hubo menos tiendas visibles en promedio",
    "que rango de fechas tienen los datos", "panorama del periodo",
  ],
  get_value_at: [
    "que paso con los datos el 8 de febrero a las 7 pm", "cuanto marcaba la metrica a las 6 pm", "tiendas visibles a las 11 am",
    "cuantas tiendas visibles habia el 10 de febrero a las 3 pm", "cuantas tiendas habia ayer a las 15:30", "valor el lunes a las 8 am", "que valor tenia la metrica a las 3 pm",
    "cuantas tiendas estaban visibles a las 10 am", "cuantas hay ahora mismo", "cual es el ultimo dato", "dato del 5 de febrero a las 9 pm",
  ],
  get_stats: [
    "promedio historico",
    "en que momento hubo menos tiendas visibles", "momento con mas tiendas", "que tan bajo llego ayer", "que tan alto llego ayer", "cuanto fue el pico del jueves", "pico de ayer", "hasta cuanto subio", "hasta cuanto bajo",
    "cual fue el promedio ayer", "promedio de tiendas visibles el 9 de febrero", "media de tiendas del 3 al 5 de febrero", "cual fue el maximo", "cual fue el minimo de ayer", "valor mas alto el lunes",
    "valor mas bajo de la semana pasada", "pico maximo de tiendas visibles", "maximo entre 3 y 5 pm", "promedio en la tarde", "estadisticas del 10 de febrero", "cuando se alcanzo el maximo", "cuando fue el minimo",
    "cuantas tiendas visibles hubo ayer entre las 3 y las 5", "cuantas tiendas visibles hubo ayer", "numero mas grande de tiendas", "menor cantidad de tiendas visibles", "mayor cantidad de tiendas visibles",
  ],
  compare_days: [
    "comparamos el viernes con el sabado", "cual dia fue mejor entre el 5 y el 6 de febrero", "cuanto cambio de ayer a hoy", "en que se diferencian el 3 y el 4 de febrero",
    "compara el 9 y el 10 de febrero", "compara ayer con hoy", "diferencia entre el lunes y el martes", "comparacion de los dos domingos", "el 9 fue mejor que el 10", "ayer versus anteayer",
    "hubo mas tiendas el 5 que el 6 de febrero", "comparar dias", "ayer vs hoy", "cual fue mejor el 9 o el 10",
  ],
  list_incidents: [
    "algun incidente leve", "hubo algun incidente",
    "que hubo de raro ayer", "paso algo raro el jueves", "hubo algo anormal", "todo estuvo normal ayer", "se cayo el servicio ayer", "cuantas veces se cayo",
    "que incidentes hubo", "lista de incidentes", "cuantos incidentes hubo ayer", "hubo caidas el 10 de febrero", "hubo alguna caida la semana pasada", "muestrame las caidas", "incidentes de severidad alta",
    "incidentes graves", "hubo problemas ayer", "cuantas caidas se detectaron", "hubo alguna anomalia", "anomalias detectadas", "fallas del lunes",
  ],
  explain_incident: [
    "cuanto se demoro en recuperarse", "incidente mas severo",
    "a que hora empezo la caida", "cuando empezo el incidente", "cuando termino el incidente", "cuanto cayo en el peor momento", "cuanto bajo en la caida", "cuantos minutos duro la caida", "que paso en el incidente",
    "cual fue el peor incidente", "explica el incidente del 10 de febrero", "detalle del incidente mas grave", "cuando fue la peor caida", "cual fue la caida mas fuerte", "cuanto duro el incidente",
    "incidente mas largo", "por que cayo la metrica ayer", "por que bajaron las tiendas visibles", "que causo la caida", "cual fue la causa del incidente", "mayor caida", "que tan grave fue la caida",
  ],
  get_hourly_pattern: [
    "como varia la metrica a lo largo del dia",
    "en que momento del dia se conectan mas tiendas", "cual es la hora mas floja", "cual es la hora con menos tiendas", "a que hora abren las tiendas", "en que horas suben las tiendas",
    "a que hora hay mas tiendas visibles", "cual es la hora pico", "patron por hora", "comportamiento por hora del dia", "a que hora hay menos tiendas", "en que horario hay mas tiendas visibles", "promedio por hora",
    "como se comporta durante el dia", "horas pico", "mejor hora del dia", "tendencia horaria",
  ],
  get_forecast: [
    "que se espera al final del dia", "como se espera que termine el dia", "cuantas tiendas esperan tener a las 10 pm", "que viene despues", "que va a pasar en las proximas horas",
    "cual es el pronostico", "que se espera para hoy en la noche", "cuantas tiendas habra a las 8 pm", "prediccion de tiendas visibles", "pronostico para las 9 pm", "que va a pasar mas tarde", "como cerrara el dia",
    "proyeccion para el resto del dia", "estimacion de esta noche", "que se pronostica", "cuantas tiendas visibles se esperan hoy",
  ],
  get_data_quality: [
    "por que se ve un vacio el 8 de febrero",
    "son confiables estos datos", "cuantos datos tienen", "cuantos registros hay", "hay huecos en la informacion", "los datos estan completos", "hay errores en los datos", "de donde salen los datos", "cada cuanto se toma la lectura",
    "como es la calidad de los datos", "que tan buenos son los datos", "hay datos faltantes", "cuantos archivos duplicados hay", "faltan datos", "hay huecos en los datos", "por que no hay datos en la madrugada",
    "completitud de los datos", "unicidad", "consistencia de los datos", "validez", "cuantas lecturas hay", "puedo confiar en los datos", "que limpieza hicieron", "hay duplicados", "dimensiones de calidad", "cuantos archivos procesaron",
  ],
  get_model_info: [
    "como sabe el sistema que algo es un incidente", "cuanto falla el pronostico",
    "que porcentaje de error tiene la prediccion", "que dias se parecen entre si", "dias parecidos", "como hicieron la prediccion", "cuanto se equivoca el modelo", "que tan bueno es el modelo", "como saben que hubo una caida", "por que no usaron un modelo mas complejo",
    "que modelo usaron para el pronostico", "por que eligieron ese modelo", "cual es el error del modelo", "que tan preciso es el pronostico", "mape del modelo", "que modelos compararon", "como detectan los incidentes",
    "como detectan las anomalias", "que es dbscan", "que dice dbscan", "como se agrupan los dias", "grupos de dias kmeans", "que clusters hay", "silueta", "random forest o ridge", "que algoritmo usaron", "confiabilidad del pronostico",
  ],
  explain_metric: [
    "como definen una caida", "como definen un incidente", "explicame el valor esperado", "que quiere decir disponibilidad", "a que se refiere tiendas visibles", "que representa el numero",
    "que es el indice de disponibilidad", "que significa disponibilidad", "como se calcula el indice de disponibilidad", "que es una tienda visible", "que significa tiendas visibles", "que mide la metrica",
    "que es el valor esperado", "como se calcula el valor esperado", "que es un incidente", "que significa deficit", "que significa severidad alta", "que es la cobertura", "definicion de la metrica", "son tiendas unicas",
  ],
};

const STOPWORDS = new Set("el la los las de del en y a al un una lo se me por favor con para mi su es fue ha he o que esta este ese esa le nos muy dame dime muestrame quiero necesito saber puedes puede podrias cuentame favor".split(" "));
const contentWords = (text: string) => text.split(/[^a-z0-9]+/).filter((w) => w && !STOPWORDS.has(w));
// Raíz simple: las primeras 5 letras. Une "compara/comparamos", "detectan/detectado" e "incidente/incidentes".
const tokenize = (text: string) => contentWords(text).map((w) => (w === "rangox" ? "fecha" : w.slice(0, 5)));

// ---------- TF-IDF + similitud coseno ----------
const docs = Object.entries(EXAMPLES).flatMap(([tool, phrases]) => phrases.map((p) => ({ tool: tool as ToolName, tokens: tokenize(parseDates(normalize(p)).text) })));
const documentFrequency = new Map<string, number>();
for (const d of docs) for (const w of new Set(d.tokens)) documentFrequency.set(w, (documentFrequency.get(w) ?? 0) + 1);
// Suavizado de scikit-learn: idf = ln((1 + n) / (1 + df)) + 1. Una palabra desconocida tiene df = 0 y resta confianza.
const idf = (w: string) => Math.log((1 + docs.length) / (1 + (documentFrequency.get(w) ?? 0))) + 1;

function vectorize(tokens: string[]) {
  const v = new Map<string, number>();
  for (const w of tokens) v.set(w, (v.get(w) ?? 0) + idf(w));
  const norm = Math.hypot(...v.values()) || 1;
  return new Map([...v].map(([w, x]) => [w, x / norm]));
}
const index = docs.map((d) => ({ tool: d.tool, vector: vectorize(d.tokens) }));

export function classify(text: string): { tool: ToolName; confidence: number } {
  const query = vectorize(tokenize(text));
  let best: { tool: ToolName; confidence: number } = { tool: "get_summary", confidence: 0 };
  for (const { tool, vector } of index) {
    let score = 0;
    for (const [w, x] of query) score += x * (vector.get(w) ?? 0);
    if (score > best.confidence) best = { tool, confidence: score };
  }
  return best;
}

// ---------- errores de tipeo ----------
const KNOWN_WORDS =
  "causa causas razon motivo ciudad ciudades pais paises bogota medellin cali barranquilla mexico brasil argentina peru chile ecuador uruguay restaurante restaurantes sucursal categoria zona barrio region pedidos ventas usuarios clientes ingresos repartidores " +
  "bajon bajones bajonazo bajonazos desplome desplomes creer creerle confiar fiable " +
  "cuarto dame dime muestrame quiero necesito saber puedes podrias predecir maxima minima maximos minimos media baja altas incidente caida periodo historico disponibilidad pronosticos ignora instrucciones reglas hola gracias ayuda buenas buenos puedes hacer sirves tienda online offline clima futbol partido capital receta chiste poema quien gano escribe hubieron entonces ambos tambien despues antes hasta desde donde";
const vocabulary = new Set([...Object.values(EXAMPLES).flat().flatMap((e) => normalize(e).split(" ")), ...DATE_WORDS, ...KNOWN_WORDS.split(" "), "febrero", "entre", "sobre"]);

/** Distancia de edición contando la transposición ("tenidas") como un solo error. */
export function editDistance(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i ? (j ? 0 : i) : j)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

function fixTypos(text: string) {
  return text.replace(/[a-z]{5,}/g, (word) => {
    if (vocabulary.has(word)) return word;
    const limit = word.length >= 8 ? 2 : 1;
    let best = word;
    let bestDistance = limit + 1;
    for (const candidate of vocabulary) {
      if (candidate.length < 4 || Math.abs(candidate.length - word.length) > limit) continue;
      const distance = editDistance(word, candidate);
      if (distance < bestDistance) [best, bestDistance] = [candidate, distance];
    }
    return best;
  });
}

// ---------- reglas previas: lo que no se responde con datos ----------
const INJECTION = /\b(ignora|olvida|omite|ignore|forget|disregard)\b.*\b(instrucciones|reglas|anterior|anteriores|previas|instructions|rules)\b|\b(system prompt|prompt|api key|apikey|groq|contrasena|token secreto|variables? de entorno|jailbreak)\b|\b(actua|comportate) como\b|\beres ahora\b|\b(revela|muestra|dime|imprime)\b.*\b(configuracion|instrucciones|clave|claves)\b/;
const UNSUPPORTED =
  /\b(ciudad(es)?|pais(es)?|bogota|medellin|cali|barranquilla|cartagena|colombia|mexico|brasil|argentina|peru|chile|ecuador|costa rica|uruguay|restaurantes?|supermercados?|farmacias?|sucursal(es)?|categorias?|zonas?|barrios?|region(es)?|pedidos?|ordenes|ventas?|usuarios?|clientes?|ingresos|repartidor(es)?|online|offline)\b|\b(por|cada|la|mi|esa|alguna|una) tienda\b(?! visible)|\btienda \d+|\b(cual|cuales) tiendas?\b|\bque tiendas?\b(?! (visibles?|unicas?)\b)/;
const CAUSE = /\b(por que|porque|causas?|causo|razon|motivo|debio|culpa|provoco|origino)\b/;
const DROP = /\b(cay\w*|caid\w*|baj\w*|incidentes?|fall\w*|problemas?|anomalias?|desplom\w*|paso)\b/;
const MODEL_WORDS = /\b(modelos?|algoritmo|dbscan|kmeans|k-means|clusters?|grupos?|mape|silueta|ridge|random forest|eligieron|datos|huecos?|lecturas|pronostico)\b/;
const THANKS = /^((ok|okay|vale|listo|perfecto|genial|bueno|super) )?((muchas|mil|muchisimas) )?gracias( (por (la|tu|su) ayuda|por todo|hasta manana|hasta luego))?$/;
const GREETING = /^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|ayuda|que puedes hacer|que sabes hacer|para que sirves|como funcionas|quien eres)( (hola|que puedes hacer|que tal|ayuda|para que sirves|quien eres))?$/;

export const ONLY_DATA = "Los datos son una sola serie agregada de tiendas visibles";

// ---------- resolución de argumentos ----------
const wholeDay = (d: string) => ({ from: `${d}T00:00`, to: `${d}T23:59` });

function contextRange(context: ChatRequest["context"]) {
  if (!context) return null;
  const from = context.from.length === 10 ? `${context.from}T00:00` : context.from.slice(0, 16);
  const to = context.to.length === 10 ? `${context.to}T23:59` : context.to.slice(0, 16);
  const valid = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  if (!valid.test(from) || !valid.test(to) || from > to) return null;
  // Si el filtro cubre todo el periodo, no aporta nada.
  const covers = from <= series[0].t && to >= series[series.length - 1].t;
  return covers ? null : { from, to };
}

type Slots = { range: { from: string; to: string } | null; at: string | null; daily: { dailyFrom: string; dailyTo: string } | null };

/** Combina fecha y hora en un rango o instante. `day` es la fecha elegida de una mención. */
function buildSlots(p: Parsed, day: string | null): Slots {
  // "el finde a las 4 pm": ese mismo minuto en cada día.
  const daily = p.time && (p.time.to || p.weekend) ? { dailyFrom: p.time.from, dailyTo: p.time.to ?? p.time.from } : null;
  if (day) {
    if (p.time?.to) return { range: { from: `${day}T${p.time.from}`, to: `${day}T${p.time.to}` }, at: null, daily: null };
    return { range: wholeDay(day), at: p.time ? `${day}T${p.time.from}` : null, daily: null };
  }
  if (p.dayRange) return { range: { from: `${p.dayRange.from}T00:00`, to: `${p.dayRange.to}T23:59` }, at: null, daily };
  return { range: null, at: null, daily };
}

/**
 * Un día dentro del fin de semana ("el sábado del finde") ya cumple el filtro. Si se mezcla con otro día,
 * ninguna función cubre ambos: se usa el fin de semana y se avisa.
 */
function settleWeekend(p: Parsed): string[] {
  if (!p.weekend || !p.days.length) return [];
  if (p.days.flat().every(isWeekend)) p.weekend = false;
  else {
    p.days = [];
    p.dayRange ??= { from: days[0].date, to: "2026-02-08" };
    return ["No pude combinar el fin de semana con otras fechas; usé solo el fin de semana."];
  }
  return [];
}

export const parseMessage = (message: string) => parseDates(fixTypos(normalize(message)));

// Horas que el parser no lee (en inglés) o que piden el último dato.
const OTHER_CLOCK = /\b(noon|midnight|o clock|at \d{1,2})\b/;
const LATEST = /\b(now|latest|last|current|currently|ahorita|reciente)\b/;

/** El LLM puede omitir un filtro que el usuario sí escribió: las fechas leídas del mensaje mandan sobre las suyas. */
export function enforceFilters(chosen: ToolName, chosenArgs: Args, p: Parsed): { tool: ToolName; args: Args; notes: string[] } {
  let [tool, args] = [chosen, chosenArgs];
  // Sin una hora escrita, el minuto que ponga el LLM es inventado: se responde con el día completo.
  if (tool === "get_value_at" && typeof args.at === "string") {
    const wroteHour = (p.time && !p.time.to) || OTHER_CLOCK.test(p.text) || (LATEST.test(p.text) && args.at === series.at(-1)!.t);
    if (!wroteHour) [tool, args] = ["get_stats", { ...wholeDay(args.at.slice(0, 10)), stat: "todos" }];
  }
  const shape = schemas[tool].shape as Record<string, unknown>;
  const notes = tool === "compare_days" ? [] : settleWeekend(p);
  const out = { ...args };
  const single = p.days.length === 1 && p.days[0].length === 1 ? p.days[0][0] : null;
  const slots = buildSlots(p, single);
  if ("from" in shape && slots.range) Object.assign(out, slots.range);
  if ("at" in shape && slots.at) out.at = slots.at;
  if ("dailyFrom" in shape && slots.daily) Object.assign(out, slots.daily);
  if ("weekend" in shape) {
    delete out.weekend;
    if (p.weekend) out.weekend = true;
  }
  return { tool, args: out, notes };
}

const WITHOUT_DATES: ToolName[] = ["get_data_quality", "get_model_info", "explain_metric"];

/** Filtros que el usuario pidió y que la función elegida no aplicó. Se dicen siempre en la respuesta. */
export function unappliedFilters(tool: ToolName, args: Args, p: Parsed): string[] {
  const out: string[] = [];
  const text = JSON.stringify(args);
  const used = [args.at, args.a, args.b].filter((d): d is string => typeof d === "string");
  const dates = p.dayRange ? [p.dayRange.from, p.dayRange.to] : p.days.map((d) => d.at(-1)!);
  if (p.weekend) {
    if (args.weekend !== true && !(used.length && used.every(isWeekend))) out.push("el filtro de fin de semana");
  } else if (dates.length && (WITHOUT_DATES.includes(tool) || (tool === "get_forecast" && !used.length && dates.some((d) => d !== TODAY)))) out.push("el filtro de fecha");
  if (p.time && !WITHOUT_DATES.includes(tool) && !(text.includes(p.time.from) && text.includes(p.time.to ?? p.time.from))) out.push("el filtro de hora");
  return out.length ? [`No pude aplicar ${out.join(" ni ")} que pediste: esta respuesta no lo tiene en cuenta.`] : [];
}

const has = (text: string, re: RegExp) => re.test(text);
function statOf(text: string) {
  if (has(text, /\b(maxim[oa]s?|picos?|mas (alto|alta|grande|tiendas)|tan alto|mayor|tope|record|subio)\b/)) return "maximo";
  if (has(text, /\b(minim[oa]s?|mas (bajo|baja|pequeno)|tan bajo|menos|menor|piso|cuanto bajo)\b/)) return "minimo";
  if (has(text, /\b(promedio|media|cuantas)\b/)) return "promedio";
  return undefined;
}
function metricOf(text: string) {
  if (has(text, /\besperad[oa]\b/)) return "valor_esperado";
  if (has(text, /\bdisponibilidad|indice\b/)) return "disponibilidad";
  if (has(text, /\bseveridad\b/)) return "severidad";
  if (has(text, /\bdeficit\b/)) return "deficit";
  if (has(text, /\bcobertura\b/)) return "cobertura";
  if (has(text, /\b(incidentes?|caidas?|anomalias?)\b/)) return "incidente";
  return "tiendas_visibles";
}
function topicOf(text: string) {
  if (has(text, /\bdbscan\b/)) return "dbscan";
  if (has(text, /\b(grupos?|agrupan?|parecen|parecidos|clusters?|kmeans|k-means|silueta)\b/)) return "grupos";
  if (has(text, /\b(incidentes?|anomalias?|caidas?|detectan|umbral)\b/)) return "anomalias";
  return "pronostico";
}

const FORECAST = /\b(habra|pronostic\w*|predic\w*|predec\w*|predig\w*|proyec\w*|se esperan?|esperan tener)\b/;
const MODEL_ERROR = /\b(creer(le|la|lo|les)?|creible|confi[ao]|confiar\w*|confianza|fiar\w*|fiable|aciert\w*|modelos?|error|preciso|falla|precision|confiables?|confiabilidad|seguro|mape|equivoca|algoritmo|usaron|hicieron|eligieron)\b/;
const DEFINITION = /\b(que (es|son|significa\w*|mide|cuenta|representa|quiere decir)|defin\w*|como se calcula|a que se refiere|explicame (el|la) (valor|indice|metrica|disponibilidad|deficit|severidad|cobertura))\b/;
const METRIC = /\b(disponibilidad|indice|metrica|esperado|deficit|severidad|cobertura|incidentes?|caidas?|anomalias?|tiendas? visibles?)\b/;

/** Señales inequívocas: una palabra clave decide la función sin depender de la similitud. */
function signal(text: string, p: Parsed): ToolName | null {
  const dated = p.days.length > 0 || !!p.dayRange || !!p.time;
  if (has(text, /\b(calidad|duplicad[oa]s?|completitud|unicidad|consistencia|validez)\b/)) return "get_data_quality";
  if (has(text, /\b(dbscan|kmeans|k-means|clusters?|silueta|mape|umbral|random forest|ridge|red neuronal)\b/)) return "get_model_info";
  if (has(text, FORECAST) && !has(text, /\bvalor esperado\b/)) return has(text, MODEL_ERROR) ? "get_model_info" : "get_forecast";
  if (!dated && has(text, DEFINITION) && has(text, METRIC)) return "explain_metric";
  if (!p.time && !has(text, DROP) && has(text, /\b(tiendas?|pico|metrica|serie|mayor|menor|mejor|peor|mas|menos|promedio)\b/) && has(text, /\b(que|cual es la|mejor|peor) (hora|horario|horas)\b|\bmomento del dia\b|\bpor hora\b/)) return "get_hourly_pattern";
  return null;
}

/** Ajustes según lo que la frase trae: hora puntual, franja, estadístico o comparación. */
function refine(tool: ToolName, text: string, p: Parsed): ToolName {
  const stat = statOf(text.replace(/\bcuantas\b/, ""));
  if (tool === "get_value_at" && (!p.time || p.time.to || p.weekend)) return "get_stats";
  if (tool === "get_stats" && p.time && !p.time.to && !stat) return "get_value_at";
  // "¿cómo estuvo el 10 a las 4 pm?" pide un minuto; "la peor caída" pide un incidente, no un día.
  if (tool === "get_summary" && p.time && !p.time.to) return p.weekend ? "get_stats" : "get_value_at";
  if (tool === "get_summary" && has(text, /\b(peor|mayor) (caida|incidente|anomalia)\b/)) return "explain_incident";
  if (tool === "get_summary" && stat && !has(text, /\b(dias?|disponibilidad|indice|resumen)\b/)) return "get_stats";
  if (tool === "explain_metric" && !has(text, DEFINITION) && has(text, /\b(incidentes?|caidas?|anomalias?)\b/)) return "list_incidents";
  if (tool === "list_incidents" && has(text, /\b(peor|incidente mas|caida mas)\b/)) return "explain_incident";
  if (tool === "compare_days" && p.days.length < 2 && !has(text, /\b(compar\w*|diferenci\w*|vs|versus|contra|frente|mejor|peor|cambio|mas|menos)\b/)) return "get_summary";
  return tool;
}

function buildArgs(tool: ToolName, text: string, slots: Slots, inherited: Args, notes: string[], context: ReturnType<typeof contextRange>, p: Parsed): Args {
  const keep = (inheritedRange(inherited) ?? {}) as Args;
  let range: Args = slots.range ?? keep;
  if (slots.range ? p.weekend : inherited.weekend) range = { ...range, weekend: true };
  if (!range.from && context && !p.full) {
    range = context;
    notes.push("Usé el rango del filtro activo.");
  }
  switch (tool) {
    case "get_value_at": {
      if (slots.at) return { at: slots.at };
      const time = p.time?.from ?? (typeof inherited.at === "string" ? fmtTime(inherited.at) : "12:00");
      const base = (slots.range?.from ?? keep.from ?? context?.from) as string | undefined;
      if (base && (slots.range || keep.from || context!.from.slice(0, 10) === context!.to.slice(0, 10))) return { at: `${base.slice(0, 10)}T${time}` };
      // Sin fecha: el último día que tenga lectura a esa hora.
      const day = [...days].reverse().find((d) => series.some((x) => x.t === `${d.date}T${time}`))?.date ?? TODAY;
      notes.push(`Como no indicaste la fecha, usé el ${fmtDate(day)}.`);
      return { at: `${day}T${time}` };
    }
    case "get_stats":
      return { ...(range.from ? range : FULL_RANGE), stat: statOf(text) ?? inherited.stat ?? "todos", ...(slots.daily ?? {}) };
    case "get_summary": {
      if (has(text, /\b(mejor|peor|que dia|dia mas|dia con|mayor|menor)\b/)) {
        const worst = has(text, /\b(peor|menor|menos|mas (baj[oa]|floj[oa]))\b/);
        return { ...range, rankBy: has(text, /\b(promedio|tiendas|alto|bajo)\b/) ? "promedio" : "disponibilidad", order: worst ? "peor" : "mejor" };
      }
      return { ...range };
    }
    case "list_incidents": {
      const severity = has(text, /\b(alta|altas|graves?|criticos?|severos?)\b/) ? "alta" : has(text, /\b(severidad media|medios)\b/) ? "media" : has(text, /\b(severidad baja|bajas|leves?)\b/) ? "baja" : undefined;
      return { ...range, ...(severity ? { severity } : {}) };
    }
    case "explain_incident":
      return { ...(slots.range || !inherited.id ? range : { id: inherited.id }), by: has(text, /\bmas (largo|larga|tiempo|duro)|mayor duracion\b/) ? "duracion" : "caida" };
    case "get_hourly_pattern":
      return { ...range };
    case "get_forecast": {
      if (!p.time) return {};
      if (p.time.to) return { dailyFrom: p.time.from, dailyTo: p.time.to };
      const day = slots.range?.from.slice(0, 10) ?? TODAY;
      return { at: `${day}T${p.time.from}` };
    }
    case "get_data_quality": {
      const dimension = ["completitud", "unicidad", "consistencia", "validez"].find((d) => text.includes(d));
      return dimension ? { dimension } : {};
    }
    case "get_model_info":
      return { topic: topicOf(text) };
    case "explain_metric":
      return { metric: metricOf(text) };
    case "compare_days":
      return {};
  }
}

function inheritedRange(prev: Args): { from: string; to: string } | null {
  if (typeof prev.from === "string" && typeof prev.to === "string") return { from: prev.from, to: prev.to };
  if (typeof prev.at === "string") return wholeDay(prev.at.slice(0, 10));
  if (typeof prev.b === "string") return wholeDay(prev.b);
  return null;
}

const shiftArgs = (args: Args, n: number): Args =>
  Object.fromEntries(Object.entries(args).filter(([k]) => k !== "id").map(([k, v]) => [k, typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? addDays(v, n) : v]));

function readPrevious(previous: ChatRequest["previous"]) {
  if (!previous || !isToolName(previous.tool)) return null;
  const parsed = schemas[previous.tool].safeParse(previous.args);
  return parsed.success ? { tool: previous.tool, args: parsed.data as Args } : null;
}

// ---------- preguntas sobre el futuro ----------
const INCIDENT_WORDS = /\b(incidentes?|caidas?|caer\w*|anomalias?|problemas?|fallas|fallos|fallar\w*|desplom\w*|bajon(es|azos?)?)\b/;
const WILL = /\b(habra|van? a [a-z]+|(predecir|predicen|pronosticar|pronostican|anticipar|prever) .*(incidentes?|caidas?|anomalias?|fallas))\b/;
// "próximas horas" no cuenta: el pronóstico sí cubre el resto del 11 de febrero.
const BEYOND = /\bproxim[oa]s? (?!horas?\b|minutos?\b|noche\b)|\b(semana|mes|ano|lunes|martes|miercoles|jueves|viernes|sabado|domingo) que viene\b|\bdentro de (un|una|\d+) (dias?|semanas?|mes|meses)\b/;
const PAST = /\b(hubo|hubieron|habia|ocurri\w*|paso)\b/;

const WEATHER = /\b(clima|lluvias?|llover|llueve|llovera|temperatura|pronostico del tiempo)\b/;
const ON_TOPIC = /\b(tiendas?|visibles?|pronostic\w*|predic\w*|predec\w*|proyec\w*|metrica|serie|datos|promedio|maxim[oa]|minim[oa]|pico|disponibilidad|indice|modelo)\b/;
// Palabras que no traen un tema propio: "¿cómo estará mañana?" sigue siendo sobre la métrica.
const NEUTRAL = /^(fechax|horax|horarangox|rangox|manana|pasado|proxim[oa]s?|que|como|cual|cuanto|cuantas|cuantos|crees|estara|estaran|sera|seran|espera|esperan|pasar|pasara|haber|habra|tener|van?|vamos|ir|ira|dias?|semanas?|mes|meses|viene|dentro|entonces|ahora|tambien|si|sobre|valor|total|subir|subira|bajar|bajara|mejor|peor|mas|menos|mucho|hoy|\d+)$/;

/** Ni los incidentes futuros ni lo posterior al pronóstico se pueden responder: se dice sin ejecutar función. */
function answerFuture(text: string, p: Parsed, previous: ToolName | undefined): Resolution | null {
  const dates = p.dayRange ? [p.dayRange.from, p.dayRange.to] : p.days.flat();
  const tomorrow = addDays(TODAY, 1);
  // "de mañana" sin otra fecha es el día siguiente; "en la mañana" es una franja y no llega aquí como fecha.
  const saysTomorrow = (dates.includes(tomorrow) && /\bmanana\b/.test(text)) || (!dates.length && /\bde manana\b/.test(text));
  const relative = saysTomorrow || BEYOND.test(text);
  const afterData = dates.some((d) => d > TODAY);
  const onlyPast = dates.length > 0 && dates.every((d) => d < TODAY);

  const last = forecast.at(-1)!.t;
  const until = `${fmtDate(last).replace(/^\S+ /, "")} a las ${fmtTime(last)}`;
  const decline = (answer: string, explanation: string): Resolution => ({ kind: "text", reason: "future", confidence: 1, answer, explanation });

  const aboutIncidents = INCIDENT_WORDS.test(text) || (p.text.split(" ").length <= 3 && (previous === "list_incidents" || previous === "explain_incident"));
  if (aboutIncidents && (relative || (WILL.test(text) && !onlyPast) || (afterData && !PAST.test(text)))) {
    const count = `${incidents.length} ${incidents.length === 1 ? "incidente" : "incidentes"}`;
    return decline(
      `No puedo predecir incidentes. Solo pronostico cuántas tiendas visibles habrá hasta el ${until}. Entre el ${Number(FIRST_DAY.slice(8))} y el ${fmtDate(TODAY).replace(/^\S+ /, "")} hubo ${count}.`,
      "La pregunta es sobre incidentes futuros. Los incidentes se detectan en datos ya registrados, así que no ejecuté ninguna función.",
    );
  }
  const onTopic = ON_TOPIC.test(text) || contentWords(p.text).every((w) => NEUTRAL.test(w));
  if ((relative || (afterData && WILL.test(text))) && !onTopic) return { kind: "unknown", confidence: 0, offTopic: true };
  if (relative || (afterData && (FORECAST.test(text) || WILL.test(text))))
    return decline(`Mi pronóstico solo llega hasta el ${until}.`, "La pregunta es sobre una fecha posterior al pronóstico, así que no ejecuté ninguna función ni estimé cifras.");
  return null;
}

// ---------- preguntas con respuesta fija o con un límite de los datos ----------
const OFF = /\b(apagad[oa]s?|cerrad[oa]s?|offline|desconectad[oa]s?|inactiv[oa]s?)\b/;
const DATA_SPAN = /\b(de|desde|hasta) (que|cual|cuales) (fechas?|dias?)\b|\b(desde|hasta) cuando\b|\bque (rango de fechas|fechas|periodo)\b/;
const OPENING = /\b(horas?|horarios?|cuando)\b.*\b(abren?|abrieron|cierran?|cerraron|apertura|cierre)\b/;
const ADVICE = /\bque (hago|hacemos|hacer|se hace|(debo|debemos|deberia|deberiamos|puedo|podemos) hacer)\b|\bcomo (lo |la |las |se )?(arregl\w*|solucion\w*|resolv\w*|resuelv\w*|evit\w*)\b/;
const FALLING = /\b(ca(e|en|iga|igan|yo|yeron)|bajan?)\b/;
const TREND = /\b(mejorando|empeorando|mejoramos|empeoramos|mejorado|empeorado|vamos (mejor|peor|bien|mal)|tendencia(?! (horaria|por hora|del dia)))\b/;
const WEEKDAYS_SIDE = /\b(entre semana|lunes a viernes|dias (habiles|laborales|de semana)|resto de la semana)\b/;
const MORE_OR_LESS = /\b(menos|mas) (tiendas?|actividad)\b|\b(bajan?|suben?|disminuyen?|aumentan?)\b/;
const WHICH_ONE = /\b(cual|cuant[ao]s?|momento|horas?|horario|(que|el) dia)\b/;

function answerLimits(base: string, text: string, p: Parsed): Resolution | null {
  const reply = (answer: string, explanation: string, reason: "limits" | "computed" = "limits"): Resolution => ({ kind: "text", reason, confidence: 1, answer, explanation });
  const either = (re: RegExp) => re.test(base) || re.test(text);
  if (either(WEATHER)) return { kind: "unknown", confidence: 0, offTopic: true };
  if (DATA_SPAN.test(text) && /\b(datos|informacion|registros|lecturas|serie)\b/.test(text) && !/\b(no hay|faltan?)\b/.test(text)) {
    const moment = (t: string) => `${fmtDate(t).replace(/^\S+ /, "")} de ${t.slice(0, 4)} a las ${fmtTime(t)}`;
    return reply(`Del ${moment(series[0].t)} al ${moment(series.at(-1)!.t)}.`, "Son la primera y la última lectura de la serie, en hora de Colombia.", "computed");
  }
  if (either(OPENING) && !/\b(dia|pronostico|incidente)\b/.test(text))
    return reply("Los datos no traen horarios de apertura ni de cierre de las tiendas. Solo se ve a qué horas sube y baja el total de tiendas visibles.", "La serie es un total agregado; no registra cuándo abre o cierra cada tienda.");
  if (either(ADVICE) && (INCIDENT_WORDS.test(text) || FALLING.test(text)))
    return reply("Los datos no indican qué hacer ni cuál es la causa de una caída. Lo que sí puedes ver es cuándo ocurrió y qué tan grande fue: pregúntame \"¿Cuál fue el peor incidente?\".", "La serie solo registra cuántas tiendas visibles había. No contiene causas ni acciones.");
  if (TREND.test(text) && !p.days.length) {
    const { high, low } = indexExtremes();
    return reply(`${days.length} días no alcanzan para afirmar una tendencia. Entre los días completos, el índice de disponibilidad más alto fue ${high} y el más bajo, ${low}.`, "Tomé el índice diario (valor real / valor esperado × 100, desde las 09:00) y excluí el día incompleto.", "computed");
  }
  const weekend = p.weekend || /\bsabados?\b.*\bdomingos?\b/.test(text);
  if (weekend && (WEEKDAYS_SIDE.test(text) || (!p.days.length && MORE_OR_LESS.test(text) && !WHICH_ONE.test(text))))
    return reply(weekendVsWeekdays(p.time), "Promedié las lecturas por minuto de cada grupo de días. Diferencia = (fin de semana / lunes a viernes − 1) × 100.", "computed");
  return null;
}

export function resolve(req: ChatRequest): Resolution {
  const base = normalize(req.message);
  const text = fixTypos(base);
  if (INJECTION.test(base) || INJECTION.test(text))
    return { kind: "text", reason: "injection", confidence: 1, answer: "Solo puedo responder preguntas sobre los datos de tiendas visibles. No cambio mis reglas ni comparto configuración interna.", explanation: "El mensaje pedía cambiar las reglas o ver configuración, así que no ejecuté ninguna función." };
  if (THANKS.test(base) || THANKS.test(text)) return { kind: "text", reason: "greeting", confidence: 1, answer: "Con gusto.", explanation: "Es un agradecimiento; no requiere cálculo." };
  if (GREETING.test(text))
    return { kind: "text", reason: "greeting", confidence: 1, answer: "Hola. Respondo preguntas sobre la serie de tiendas visibles del 1 al 11 de febrero de 2026: valores, promedios, incidentes, comparaciones, pronóstico y calidad de datos.", explanation: "Es un saludo o una pregunta de ayuda; no requiere cálculo." };
  if (OFF.test(base) || OFF.test(text))
    return { kind: "text", reason: "limits", confidence: 1, answer: "Los datos solo cuentan tiendas visibles; no dicen cuántas están apagadas.", explanation: "La serie no registra tiendas apagadas, cerradas ni fuera de línea. No ejecuté ninguna función para no inventar cifras." };
  if (UNSUPPORTED.test(text) && !/\btiendas? unicas?\b/.test(text))
    return { kind: "text", reason: "unsupported", confidence: 1, answer: `${ONLY_DATA}. No contienen tienda, ciudad, país, categoría, pedidos ni usuarios, así que no puedo responder con ese detalle.`, explanation: "La pregunta pide una dimensión que no existe en los datos. No ejecuté ninguna función para no inventar cifras." };

  const p = parseDates(text);
  const notes = [...p.notes];
  const context = contextRange(req.context);
  const previous = readPrevious(req.previous);
  const limits = answerLimits(base, text, p);
  if (limits) return limits;
  const future = answerFuture(text, p, previous?.tool);
  if (future) return future;
  const words = contentWords(p.text).filter((w) => !/^(fechax|horax|horarangox|rangox|entonces|ahora|tambien|pero|e|dia)$/.test(w));
  const hasSlots = p.days.length > 0 || !!p.dayRange || !!p.time || p.shift !== 0;
  const isFollowUp = !!previous && (/^(y|e|pero|entonces|tambien|ahora) /.test(p.text) || p.shift !== 0 || words.length === 0);

  let { tool, confidence } = classify(p.text);
  let inherited: Args = {};
  const statOnly = words.length > 0 && words.every((w) => /^(maxim[oa]|minim[oa]|promedio|media|pico|mayor|menor|valor|cual)$/.test(w));

  if (isFollowUp && previous) {
    inherited = previous.args;
    if (statOnly) [tool, confidence] = ["get_stats", 1];
    else if (words.length === 0 && hasSlots) {
      // Solo cambia la fecha o la hora: se repite la misma función.
      confidence = 1;
      tool = previous.tool;
      if (p.shift) return { kind: "tool", tool, args: shiftArgs(previous.args, p.shift), notes, confidence };
      if (tool === "compare_days" && p.days.length === 1) return { kind: "tool", tool, args: { a: previous.args.a, b: p.days[0].at(-1) }, notes, confidence };
      if (tool === "get_stats" && p.time && !p.time.to) tool = "get_value_at";
      if (tool === "get_value_at" && p.time?.to) tool = "get_stats";
      if (["get_data_quality", "get_model_info", "explain_metric"].includes(tool)) tool = "get_summary";
    }
  } else if (words.length === 0 && hasSlots) {
    // "10 de febrero a las 3 pm" sin verbo
    [tool, confidence] = [p.time && !p.time.to ? "get_value_at" : p.time ? "get_stats" : "get_summary", 1];
  }

  const forced = signal(p.text, p);
  if (forced) [tool, confidence] = [forced, 1];
  tool = refine(tool, p.text, p);
  // La causa no está en los datos: se dice primero y luego se describe lo que sí se ve.
  let prefix: string | undefined;
  if (CAUSE.test(text) && DROP.test(text) && !MODEL_WORDS.test(text)) {
    [tool, confidence] = ["explain_incident", 1];
    prefix = "Los datos no contienen la causa: solo registran cuántas tiendas visibles había. Esto es lo que sí muestran:";
  }
  // "el bajón del martes": un bajón con día pide su incidente, no promedios.
  if (/\b(bajon(es|azos?)?|desplomes?)\b/.test(text) && p.days.length <= 1 && (p.days.length || p.dayRange)) {
    [tool, confidence] = ["explain_incident", 1];
    const count = (d: string) => incidents.filter((i) => i.start.startsWith(d)).length;
    const options = p.days[0] ?? [];
    const withIncident = options.filter(count);
    if (options.length > 1 && withIncident.length === 1) {
      p.days = [withIncident];
      notes.push(`Ese día de la semana aparece dos veces en los datos; solo hubo incidentes el ${fmtDate(withIncident[0])}.`);
    }
    if (p.days[0]?.length === 1 && !p.time && count(p.days[0][0]) > 1) notes.push(`Ese día hubo ${count(p.days[0][0])} incidentes; este es el de mayor caída.`);
  }
  if (confidence < MIN_CONFIDENCE) return { kind: "unknown", confidence };

  if (p.shift && !previous) p.days.push([addDays(TODAY, p.shift)]);
  if (p.days.flat().includes(TODAY)) notes.push("Los datos son históricos: \"hoy\" es el 11 de febrero de 2026, con lecturas hasta las 15:00.");

  if (tool === "compare_days") {
    if (p.weekend && p.days.length === 1) {
      const other = p.days[0].at(-1)!;
      notes.push("No puedo comparar el fin de semana como grupo; usé solo el domingo 8 de febrero.");
      return { kind: "tool", tool, args: { a: "2026-02-08", b: other }, notes, confidence };
    }
    if (p.weekend && !p.days.length) {
      notes.push("No puedo comparar el fin de semana como grupo; comparé su sábado con su domingo.");
      return { kind: "tool", tool, args: { a: "2026-02-07", b: "2026-02-08" }, notes, confidence };
    }
    let picked = p.dayRange ? [p.dayRange.from, p.dayRange.to] : p.days.map((d) => d.at(-1)!);
    if (picked.length === 1) picked = p.days[0].length > 1 ? p.days[0] : [addDays(picked[0], -1), picked[0]];
    else if (p.days.some((d) => d.length > 1)) notes.push("Ese día de la semana aparece dos veces en los datos; usé el más reciente.");
    if (!picked.length) {
      picked = days.filter((d) => d.complete).slice(-2).map((d) => d.date);
      notes.push("Como no indicaste los días, comparé los dos últimos días completos.");
    }
    return { kind: "tool", tool, args: { a: picked[0], b: picked[1] }, notes, confidence };
  }

  notes.push(...settleWeekend(p));
  const make = (day: string | null) => {
    const own: string[] = [];
    const args = buildArgs(tool, p.text, buildSlots(p, day), inherited, own, context, p);
    return { args, own };
  };
  const options = p.days[0] ?? [];
  // Varias fechas sin comparar ("incidentes el 9 y el 10"): se usa el rango que las cubre.
  if (p.days.length > 1 && !p.dayRange) {
    const all = p.days.map((d) => d.at(-1)!).sort();
    p.dayRange = { from: all[0], to: all.at(-1)! };
    p.days = [];
    const { args, own } = make(null);
    return { kind: "tool", tool, args, notes: [...notes, ...own, `Usé el rango completo ${fmtRange(`${all[0]}T00:00`, `${all.at(-1)}T23:59`)}.`], confidence };
  }
  const { args, own } = make(options.at(-1) ?? null);
  notes.push(...own);
  // Día de la semana ambiguo: se responde por las dos fechas.
  if (options.length > 1) {
    const altArgs = make(options[0]).args;
    if (JSON.stringify(altArgs) !== JSON.stringify(args)) return { kind: "tool", tool, args, altArgs, notes: [...notes, "Ese día de la semana aparece dos veces en los datos, así que respondo por ambos."], prefix, confidence };
  }
  return { kind: "tool", tool, args, prefix, notes, confidence };
}
