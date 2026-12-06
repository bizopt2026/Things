import { Temporal } from '@js-temporal/polyfill';
import { toZoned, type ZonedStr } from '@todo/core';

export const QUARTER = 15;
export const snap = (min: number, step = QUARTER) => Math.round(min / step) * step;
/** Minutes since local midnight of `date` (may be <0 or >1440 for items crossing midnight). */
export function minutesOf(z: ZonedStr, date: string, zone: string): number {
  const mid = Temporal.PlainDate.from(date).toZonedDateTime(zone);
  return Math.round((toZoned(z).epochMilliseconds - mid.epochMilliseconds) / 60_000);
}
export function atMinutes(date: string, min: number, zone: string): ZonedStr {
  return Temporal.PlainDate.from(date).toZonedDateTime(zone).add({ minutes: min }).toString();
}
export const fmtMin = (min: number) => `${String(Math.floor(((min % 1440) + 1440) % 1440 / 60)).padStart(2, '0')}:${String(((min % 60) + 60) % 60).padStart(2, '0')}`;
export const parseHm = (hm: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hm); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
