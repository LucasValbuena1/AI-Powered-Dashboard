// Las fechas son strings locales "YYYY-MM-DDTHH:mm" sin zona. Para operar con ellas se
// pasan a "minutos" como si fueran UTC; nunca se usa la zona horaria del equipo.
const WEEKDAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const pad = (n: number) => String(n).padStart(2, "0");

export const DAY = 1440;

export function toMin(t: string): number {
  const [date, time = "00:00"] = t.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  return Date.UTC(y, m - 1, d, h, mi) / 60000;
}

export function fromMin(min: number): string {
  return new Date(Math.round(min) * 60000).toISOString().slice(0, 16);
}

export const dateOf = (t: string) => t.slice(0, 10);
export const timeOf = (t: string) => t.slice(11, 16);
export const minuteOfDay = (t: string) => Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16));

export function fmtDay(t: string): string {
  const weekday = WEEKDAYS[new Date(toMin(dateOf(t)) * 60000).getUTCDay()];
  return `${weekday} ${Number(t.slice(8, 10))} ${MONTHS[Number(t.slice(5, 7)) - 1]}`;
}

export const fmtDateTime = (t: string) => `${fmtDay(t)}, ${timeOf(t)}`;

export function fmtRange(from: string, to: string): string {
  return dateOf(from) === dateOf(to)
    ? `${fmtDay(from)}, ${timeOf(from)} a ${timeOf(to)}`
    : `${fmtDateTime(from)} a ${fmtDateTime(to)}`;
}

export function fmtDuration(minutes: number): string {
  const min = Math.round(minutes);
  if (min < 60) return `${fmtInt(min)} min`;
  const rest = min % 60;
  return `${fmtInt(Math.floor(min / 60))} h${rest ? ` ${pad(rest)} min` : ""}`;
}

const int = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 });
const dec1 = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dec2 = new Intl.NumberFormat("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtInt = (n: number) => int.format(n);
export const fmtDec = (n: number) => dec1.format(n);
export const fmtDec2 = (n: number) => dec2.format(n);
export const fmtPct = (n: number) => `${dec1.format(n)} %`;
export const fmtMillions = (n: number) => (Math.abs(n) >= 1e5 ? `${dec2.format(n / 1e6)} M` : int.format(n));
