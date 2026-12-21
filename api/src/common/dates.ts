import { config } from '../config';

/** 'YYYY-MM-DD' -> Date at UTC midnight (Prisma @db.Date convention). */
export function d(s: string | Date): Date {
  if (s instanceof Date) return new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate()));
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) throw new Error(`Invalid date: ${s}`);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
}
export function ymd(x: Date): string {
  return x.toISOString().slice(0, 10);
}
export function addDays(x: Date, n: number): Date {
  return new Date(x.getTime() + n * 86400000);
}
export function addMonths(x: Date, n: number): Date {
  return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + n, x.getUTCDate()));
}
export function daysBetweenInclusive(a: Date, b: Date): number {
  return Math.round((d(b).getTime() - d(a).getTime()) / 86400000) + 1;
}
/** ISO weekday 1 (Mon) .. 7 (Sun) of a UTC date. */
export function isoWeekday(x: Date): number {
  const w = x.getUTCDay();
  return w === 0 ? 7 : w;
}

/** Offset in minutes of a timezone at a given instant (e.g. Africa/Djibouti = +180). */
export function tzOffsetMinutes(at: Date, tz = config.timezone): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at);
  const g = (t: string) => +(parts.find((p) => p.type === t)?.value || 0);
  const asUtc = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** Local wall-clock (date + 'HH:MM') in the app timezone -> UTC instant. */
export function localToUtc(date: Date | string, hhmm: string, tz = config.timezone): Date {
  const day = d(date);
  const [h, m] = hhmm.split(':').map(Number);
  const naive = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), h, m);
  const off = tzOffsetMinutes(new Date(naive), tz);
  return new Date(naive - off * 60000);
}

/** Local 'HH:MM' of an instant in the app timezone. */
export function utcToLocalHm(x: Date, tz = config.timezone): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(x);
}
/** Local calendar date (YYYY-MM-DD) of an instant. */
export function localDate(x: Date, tz = config.timezone): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(x);
}
export function minutesBetween(a: Date, b: Date): number {
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));
}
