import { addDays, isWeekend, WEEKDAYS, weekdayOf } from "./format";
import { FIRST_DAY, series, TODAY } from "./tools";

/**
 * Extrae fechas y horas en español. Cada mención se reemplaza por un marcador
 * (fechax, rangox, horax) que el clasificador usa como una palabra más.
 */
export type Parsed = {
  text: string; // texto normalizado con marcadores
  days: string[][]; // cada mención con sus fechas posibles ("martes" → [3 feb, 10 feb])
  dayRange?: { from: string; to: string };
  time?: { from: string; to?: string }; // hora puntual, o franja si trae "to"
  shift: number; // "el día anterior" = -1, "el día siguiente" = 1
  full: boolean; // "todo el periodo"
  weekend: boolean; // "finde", "fin de semana": solo sábados y domingos
  notes: string[];
};

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DOW = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const NUMBERS = ["cero", "un", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince"];
export const DATE_WORDS = [...MONTHS, ...DOW, "domingos", "sabados", "finde", "findes", "fines", "anteayer", "antier", "semana", "anterior", "siguiente", "pasado", "pasada", "previo", "horas", "dias", "ultimo", "primer", "manana", "tarde", "noche", "madrugada", "mediodia", "medianoche"];

export function normalize(raw: string) {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b([ap])\s?\.\s?m\b\.?/g, "$1m")
    .replace(/(\d)([ap]m)\b/g, "$1 $2")
    .replace(/(\d)[.](\d{2})(?= ?[ap]m)/g, "$1:$2")
    .replace(/[^a-z0-9:/\- ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const pad = (n: number | string) => String(n).padStart(2, "0");
const datesFor = (dow: number) => {
  const out: string[] = [];
  for (let d = FIRST_DAY; d <= TODAY; d = addDays(d, 1)) if (weekdayOf(d) === dow) out.push(d);
  return out;
};

const MERIDIEM = "(?: ?(am|pm|de la manana|de la tarde|de la noche|de la madrugada|horas|hrs|h)\\b)?";
const HOUR = `(\\d{1,2})(?::(\\d{2})| (y media|y cuarto))?${MERIDIEM}`;

type Clock = { h: number; m: number; mer: "am" | "pm" | "24" | null };
function readClock(h: string, min?: string, half?: string, mer?: string): Clock | null {
  const hour = Number(h);
  const m = half ? (half === "y media" ? 30 : 15) : Number(min ?? 0);
  if (hour > 23 || m > 59) return null;
  const kind = !mer ? null : /^(am|de la manana|de la madrugada)$/.test(mer) ? "am" : /^(pm|de la tarde|de la noche)$/.test(mer) ? "pm" : "24";
  // "12 de la noche" es medianoche
  // "04:00" con cero inicial es formato de 24 horas
  return { h: hour, m, mer: mer === "de la noche" && hour === 12 ? "am" : (kind ?? (h.startsWith("0") ? "24" : null)) };
}
const inMinutes = (c: Clock, mer: Clock["mer"]) => ((mer === "pm" && c.h < 12 ? c.h + 12 : mer === "am" && c.h === 12 ? 0 : c.h) * 60) + c.m;
const toTime = (total: number) => `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
const isVague = (c: Clock) => c.mer === null && c.h >= 1 && c.h <= 11;
// Sin a. m./p. m.: de 1 a 6 se asume la tarde, porque de madrugada no hay datos; de 7 a 11, la mañana.
const guess = (c: Clock): Clock["mer"] => c.mer ?? (c.h >= 1 && c.h <= 6 ? "pm" : "24");

export function parseDates(normalized: string): Parsed {
  const notes: string[] = [];
  const tokens: string[][] = [];
  const token = (options: string[]) => ` @${tokens.push(options) - 1} `;
  const out: Parsed = { text: "", days: [], shift: 0, full: false, weekend: false, notes };
  let s = ` ${normalized} `;
  const sub = (re: RegExp, fn: (...g: string[]) => string) => {
    s = s.replace(re, (m, ...g) => fn(m, ...(g as string[])));
  };

  // números en palabras
  sub(/\bprimero de (?=febrero)/g, () => "1 de ");
  sub(/\ba la una\b/g, () => "a la 1");
  sub(new RegExp(`\\b(${NUMBERS.slice(2).join("|")})\\b`, "g"), (_, w) => String(NUMBERS.indexOf(w)));

  // ---- fechas ----
  sub(/\b(\d{4})-(\d{2})-(\d{2})(?:t(?=\d)|\b)/g, (_, y, m, d) => token([`${y}-${m}-${d}`]));
  sub(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](?:20)?(\d{2}))?\b/g, (m, d, mo, y) => (Number(mo) >= 1 && Number(mo) <= 12 && Number(d) <= 31 ? token([`20${y ?? "26"}-${pad(mo)}-${pad(d)}`]) : m));
  const month = `(${MONTHS.join("|")})`;
  // "3 y 5 de febrero" → "3 de febrero y 5 de febrero"
  sub(new RegExp(`\\b(\\d{1,2}) (y|al|a|con|vs|contra|hasta)( el| del)? (\\d{1,2}) de ${month}\\b`, "g"), (_, a, link, art, b, mo) => `${a} de ${mo} ${link}${art ?? ""} ${b} de ${mo}`);
  const dow = `(?:(${DOW.join("|")}) )?`;
  sub(new RegExp(`\\b${dow}(\\d{1,2}) de ${month}(?: (?:de|del) (\\d{4}))?\\b`, "g"), (_, wd, d, mo, y) => {
    const date = `${y ?? "2026"}-${pad(MONTHS.indexOf(mo) + 1)}-${pad(d)}`;
    if (wd && DOW[weekdayOf(date)] !== wd) notes.push(`El ${d} de ${mo} fue ${WEEKDAYS[weekdayOf(date)]}, no ${WEEKDAYS[DOW.indexOf(wd)]}; usé la fecha.`);
    return token([date]);
  });
  sub(new RegExp(`\\b(?:${DOW.join("|")}) (\\d{1,2})\\b(?!:| ?[ap]m)`, "g"), (_, d) => token([`2026-02-${pad(d)}`]));
  sub(/\bde[l]? (\d{1,2}) al (\d{1,2})\b(?!:| ?[ap]m)/g, (_, a, b) => `del ${token([`2026-02-${pad(a)}`])} al ${token([`2026-02-${pad(b)}`])}`);
  sub(/\b(el|del|al|dia|dias) (\d{1,2})\b(?!:| ?[ap]m)(?: y (?:el )?(\d{1,2})\b(?!:| ?[ap]m))?/g, (_, art, a, b) => `${art} ${token([`2026-02-${pad(a)}`])}${b ? ` y ${token([`2026-02-${pad(b)}`])}` : ""}`);

  sub(/\b(antes de ayer|anteayer|antier)\b/g, () => token([addDays(TODAY, -2)]));
  sub(/\banoche\b/g, () => `${token([addDays(TODAY, -1)])} en la noche`);
  sub(/\bayer\b/g, () => token([addDays(TODAY, -1)]));
  sub(/\b(ahora mismo|en este momento|actualmente|actual|(?:el |la )?ultim[ao] (?:dato|lectura|valor|registro))\b/g, () => {
    const last = series[series.length - 1].t;
    out.time = { from: last.slice(11) };
    return `${token([last.slice(0, 10)])} horax`;
  });
  sub(/\bhoy\b/g, () => token([TODAY]));
  sub(/(?<!\b(?:la|esta|de) )\bmanana\b/g, () => token([addDays(TODAY, 1)]));

  const range = (from: string, to: string) => {
    out.dayRange = { from, to };
    return " rangox ";
  };
  sub(/\b(la )?semana (pasada|anterior)\b/g, () => range(addDays(TODAY, -9), addDays(TODAY, -3)));
  sub(/\besta semana\b/g, () => range(addDays(TODAY, -2), TODAY));
  sub(/\bprimera semana\b/g, () => range(FIRST_DAY, addDays(FIRST_DAY, 6)));
  // Sin más detalle son todos los fines de semana del periodo; "este", "último" o "pasado" es el más reciente.
  sub(/\b(?:(el|este|del|los) )?(ultimo )?(?:fin(?:es)? de semana|findes?)( pasado)?\b/g, (_, art, last, past) => {
    out.weekend = true;
    if (last || past || art === "este") return range("2026-02-07", "2026-02-08");
    return " rangox ";
  });
  sub(/\bultimos (\d{1,2}) dias\b/g, (_, n) => range(addDays(TODAY, 1 - Number(n)), TODAY));
  sub(/\bprimeros (\d{1,2}) dias\b/g, (_, n) => range(FIRST_DAY, addDays(FIRST_DAY, Number(n) - 1)));

  sub(/\b(el |al |del )?dia (anterior|previo|antes)\b/g, () => ((out.shift = -1), " fechax "));
  sub(/\b(el |al |del )?(dia siguiente|siguiente dia|dia despues)\b/g, () => ((out.shift = 1), " fechax "));

  // días de la semana: dos ocurrencias posibles, salvo que el texto diga cuál
  sub(new RegExp(`\\b(primer |ultimo |este |los (?:2 )?|ambos |2 )?(${DOW.join("|")})(?:s)?( pasado| anterior| (?:de )?esta semana)?\\b`, "g"), (_, before, wd, after) => {
    const options = datesFor(DOW.indexOf(wd));
    if (/^(los|ambos|2)/.test(before ?? "")) return options.map((d) => token([d])).join(" y ");
    if (/^primer/.test(before ?? "")) return token([options[0]]);
    if (before || after) return token([options[options.length - 1]]);
    return token(options);
  });

  // meses sueltos: febrero es todo el periodo; otro mes no tiene datos
  sub(new RegExp(`\\b(?:en |de |del mes de )?${month}(?: (?:de|del) 2026)?\\b`, "g"), (_, mo) => {
    if (mo === "febrero") return (out.full = true), " ";
    const first = `2026-${pad(MONTHS.indexOf(mo) + 1)}-01`;
    return range(first, addDays(first, 27));
  });
  sub(/\b(?:(?:en |de |durante )?(?:todo el|el|del) (?:periodo|historico)(?: completo)?|en total|todos los dias|en general)\b/g, () => ((out.full = true), " "));

  // "del @0 al @1" es un rango de días
  sub(/\b(?:del|de|desde|entre)(?: el)?(?: dia)?\s+@(\d+)\s+(?:al|a|hasta|y)(?: el)?(?: dia)?\s+@(\d+)/g, (_, a, b) => {
    const to = tokens[Number(b)].at(-1)!;
    const from = tokens[Number(a)].filter((d) => d <= to).at(-1) ?? tokens[Number(a)][0];
    return range(from, to);
  });
  sub(/\bdesde(?: el)?\s+@(\d+)/g, (_, a) => range(tokens[Number(a)].at(-1)!, TODAY));
  sub(/@(\d+)/g, (_, i) => (out.days.push(tokens[Number(i)]), " fechax "));
  // "el sábado del finde" ya es un día del fin de semana: basta con la fecha.
  if (out.weekend && /fechax\s+rangox/.test(s) && out.days.flat().every(isWeekend)) out.weekend = false;
  if (out.weekend && !out.dayRange && !out.days.length) out.dayRange = { from: FIRST_DAY, to: "2026-02-08" };
  s = s.replace(/\s+/g, " ");

  // ---- horas ----
  const assumed = (c: Clock) => {
    if (isVague(c)) notes.push(`Asumí ${guess(c) === "pm" ? "p. m." : "a. m."} porque no lo indicaste.`);
  };
  sub(/(\d) (?:en|por) la (manana|madrugada|tarde|noche)\b/g, (_, d, part) => `${d} de la ${part}`);
  sub(new RegExp(`\\b(?:entre|de|desde)(?: las| la)? ${HOUR} (?:y|a|hasta)(?: las| la)? ${HOUR}(?! (?:incidentes|caidas|dias))`, "g"), (m, h1, m1, x1, p1, h2, m2, x2, p2) => {
    const a = readClock(h1, m1, x1, p1);
    const b = readClock(h2, m2, x2, p2);
    if (!a || !b) return m;
    let end = inMinutes(b, guess(b));
    let start = inMinutes(a, guess(a));
    if (!a.mer && b.mer) start = inMinutes(a, b.mer) < end ? inMinutes(a, b.mer) : inMinutes(a, "am");
    if (!b.mer && end <= start && b.h < 12) end = inMinutes(b, "pm");
    // "de 6 a 12": solo cabe si empieza en la mañana.
    if (end <= start && isVague(a)) start = inMinutes(a, "am");
    if (end <= start) return m;
    if (!b.mer && isVague(a)) notes.push(`Asumí ${start >= 720 ? "p. m." : "a. m."} porque no lo indicaste.`);
    out.time = { from: toTime(start), to: toTime(end) };
    return " horarangox ";
  });
  const edge = (mk: (t: string) => { from: string; to: string }) => (m: string, ...g: string[]) => {
    const c = readClock(g[0], g[1], g[2], g[3]);
    if (!c) return m;
    assumed(c);
    out.time = mk(toTime(inMinutes(c, guess(c))));
    return " horarangox ";
  };
  sub(new RegExp(`\\b(?:despues de|a partir de|desde) (?:las|la) ${HOUR}`, "g"), edge((t) => ({ from: t, to: "23:59" })));
  sub(new RegExp(`\\b(?:antes de|hasta) (?:las|la) ${HOUR}`, "g"), edge((t) => ({ from: "00:00", to: t })));
  const point = (m: string, ...g: string[]) => {
    const c = readClock(g[0], g[1], g[2], g[3]);
    if (!c) return m;
    assumed(c);
    out.time = { from: toTime(inMinutes(c, guess(c))) };
    return " horax ";
  };
  sub(new RegExp(`(?:\\b(?:a|para|sobre|hacia|como a) )?\\b(?:las|la) ${HOUR}`, "g"), point);
  sub(new RegExp(`\\b(\\d{1,2}):(\\d{2})()${MERIDIEM}`, "g"), point);
  sub(/\b(\d{1,2})()() ?(am|pm|de la manana|de la tarde|de la noche|horas|hrs|h)\b/g, point);
  sub(/\b(?:al |a )?(mediodia|medio dia|medianoche)\b/g, (_, w) => ((out.time = { from: w === "medianoche" ? "00:00" : "12:00" }), " horax "));

  if (!out.time) {
    const parts: Record<string, [string, string]> = { madrugada: ["00:00", "05:59"], manana: ["06:00", "11:59"], tarde: ["12:00", "17:59"], noche: ["18:00", "23:59"] };
    sub(/\b(?:(?:en|por|de|durante) )?(?:la|las|esta) (madrugada|manana|tarde|noche)s?\b/g, (_, w) => {
      out.time = { from: parts[w][0], to: parts[w][1] };
      return " horarangox ";
    });
  }
  out.text = s.replace(/\s+/g, " ").trim();
  return out;
}

