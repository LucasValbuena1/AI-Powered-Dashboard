// Fechas como strings locales "YYYY-MM-DDTHH:mm". Date.UTC solo se usa para aritmética de calendario,
// así el resultado no depende de la zona horaria del servidor.
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

const utcDay = (date: string) => {
  const [y, m, d] = date.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

export const addDays = (date: string, n: number) => {
  const day = utcDay(date);
  day.setUTCDate(day.getUTCDate() + n);
  return day.toISOString().slice(0, 10) + date.slice(10);
};

export const weekdayOf = (date: string) => utcDay(date).getUTCDay();
export const isWeekend = (date: string) => weekdayOf(date) % 6 === 0;

export const minutesOf = (t: string) => utcDay(t).getTime() / 60000 + Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16));

export const addMinutes = (t: string, n: number) => new Date((minutesOf(t) + n) * 60000).toISOString().slice(0, 16);

export const fmtInt = (n: number) => Math.round(n).toLocaleString("es-CO", { useGrouping: true });
export const fmtDec = (n: number, digits = 1) => n.toLocaleString("es-CO", { maximumFractionDigits: digits });
// Decimales fijos ("4,0 %"), igual que en el dashboard.
export const fmtPct = (n: number, digits = 1) => `${n.toLocaleString("es-CO", { minimumFractionDigits: digits, maximumFractionDigits: digits })} %`;

export const fmtDate = (t: string) => {
  const [y, m, d] = t.slice(0, 10).split("-").map(Number);
  const year = y === 2026 ? "" : ` de ${y}`;
  return `${WEEKDAYS[weekdayOf(t)]} ${d} de ${MONTHS[m - 1]}${year}`;
};
export const fmtTime = (t: string) => t.slice(-5);
export const fmtDateTime = (t: string) => `${fmtDate(t)} a las ${fmtTime(t)}`;

export const fmtRange = (from: string, to: string) => {
  const sameDay = from.slice(0, 10) === to.slice(0, 10);
  const wholeDays = fmtTime(from) === "00:00" && fmtTime(to) === "23:59";
  if (sameDay) return wholeDays ? `el ${fmtDate(from)}` : `el ${fmtDate(from)} entre ${fmtTime(from)} y ${fmtTime(to)}`;
  return wholeDays ? `del ${fmtDate(from)} al ${fmtDate(to)}` : `del ${fmtDateTime(from)} al ${fmtDateTime(to)}`;
};
