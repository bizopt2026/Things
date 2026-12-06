import { Temporal } from '@js-temporal/polyfill';
import { createHash } from 'node:crypto';
import type { ExternalEvent } from '@todo/core';

/** Windows time zone names Outlook writes into published calendars → IANA. */
const WINDOWS_TZ: Record<string, string> = {
  'Korea Standard Time': 'Asia/Seoul', 'Tokyo Standard Time': 'Asia/Tokyo', 'China Standard Time': 'Asia/Shanghai',
  'Taipei Standard Time': 'Asia/Taipei', 'Singapore Standard Time': 'Asia/Singapore', 'India Standard Time': 'Asia/Kolkata',
  'SE Asia Standard Time': 'Asia/Bangkok', 'AUS Eastern Standard Time': 'Australia/Sydney', 'UTC': 'UTC', 'Coordinated Universal Time': 'UTC',
  'GMT Standard Time': 'Europe/London', 'W. Europe Standard Time': 'Europe/Berlin', 'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest', 'Central European Standard Time': 'Europe/Warsaw',
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago', 'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles', 'Hawaiian Standard Time': 'Pacific/Honolulu',
};
const ianaOf = (tzid: string | undefined, fallback: string) => {
  if (!tzid) return fallback;
  const t = tzid.replace(/^"|"$/g, '');
  if (WINDOWS_TZ[t]) return WINDOWS_TZ[t]!;
  try { Temporal.Now.zonedDateTimeISO(t); return t; } catch { return fallback; }
};

interface Prop { name: string; params: Record<string, string>; value: string }
type VEvent = Map<string, Prop[]>;

function unfold(text: string): string[] { return text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n').filter(Boolean); }
function parseLine(line: string): Prop {
  // NAME;P=V;P2="V":value — the first ':' outside quotes ends the parameters.
  let i = 0, q = false;
  for (; i < line.length; i++) { const c = line[i]; if (c === '"') q = !q; else if (c === ':' && !q) break; }
  const [name, ...ps] = line.slice(0, i).split(';');
  const params: Record<string, string> = {};
  for (const p of ps) { const j = p.indexOf('='); if (j > 0) params[p.slice(0, j).toUpperCase()] = p.slice(j + 1); }
  return { name: name!.toUpperCase(), params, value: line.slice(i + 1) };
}
const unescape = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');

/** A DTSTART/DTEND/EXDATE value → zoned date-time (all-day values become local midnight). */
function toZdt(p: Prop, zone: string): { z: Temporal.ZonedDateTime; allDay: boolean } {
  const v = p.value.trim();
  if (p.params.VALUE === 'DATE' || /^\d{8}$/.test(v)) {
    return { z: Temporal.PlainDate.from(`${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`).toZonedDateTime({ timeZone: zone }), allDay: true };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if (!m) throw new Error(`bad date ${v}`);
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  const z = m[7] ? Temporal.Instant.from(`${iso}Z`).toZonedDateTimeISO(zone) : Temporal.PlainDateTime.from(iso).toZonedDateTime(ianaOf(p.params.TZID, zone)).withTimeZone(zone);
  return { z, allDay: false };
}
const first = (e: VEvent, k: string) => e.get(k)?.[0];
const DAYS: Record<string, number> = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };

const SUPPORTED = new Set(['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYSETPOS', 'BYMONTHDAY', 'BYMONTH', 'WKST']);

/** Dates in one month matching BYMONTHDAY, or BYDAY (with ordinals like 2TU, -1FR), narrowed by BYSETPOS. */
function monthDates(year: number, month: number, r: Record<string, string>, startDay: number): Temporal.PlainDate[] {
  const first = Temporal.PlainDate.from({ year, month, day: 1 });
  const n = first.daysInMonth;
  let days: number[];
  if (r.BYMONTHDAY) {
    days = r.BYMONTHDAY.split(',').map(Number).map((d) => (d < 0 ? n + d + 1 : d)).filter((d) => d >= 1 && d <= n);
  } else if (r.BYDAY) {
    days = [];
    for (const spec of r.BYDAY.split(',')) {
      const wd = DAYS[spec.slice(-2)]; if (!wd) continue;
      const all = Array.from({ length: n }, (_, i) => i + 1).filter((d) => first.with({ day: d }).dayOfWeek === wd);
      const ord = spec.length > 2 ? Number(spec.slice(0, -2)) : 0;
      if (!ord) days.push(...all); else { const pick = ord > 0 ? all[ord - 1] : all[all.length + ord]; if (pick) days.push(pick); }
    }
  } else days = startDay <= n ? [startDay] : []; // a 31st in a shorter month is skipped (RFC 5545)
  days = [...new Set(days)].sort((x, y) => x - y);
  if (r.BYSETPOS) {
    const set = days;
    days = r.BYSETPOS.split(',').map(Number).map((p) => (p > 0 ? set[p - 1] : set[set.length + p])).filter((d): d is number => d !== undefined);
  }
  return days.map((d) => first.with({ day: d }));
}

/**
 * Occurrence starts of a recurring event up to `until`, from its RRULE: FREQ/INTERVAL/COUNT/UNTIL, BYDAY (weekly,
 * and monthly/yearly with ordinals), BYSETPOS, BYMONTHDAY, BYMONTH. A rule with any other part yields only DTSTART
 * rather than wrong dates. Without COUNT, iteration starts near `from` so old series still reach the window.
 */
function expand(start: Temporal.ZonedDateTime, rrule: string, from: Temporal.ZonedDateTime, until: Temporal.ZonedDateTime): Temporal.ZonedDateTime[] {
  const r = Object.fromEntries(rrule.split(';').filter(Boolean).map((kv) => kv.split('=') as [string, string]));
  if (Object.keys(r).some((k) => !SUPPORTED.has(k))) return [start];
  const freq = r.FREQ, interval = Math.max(1, Number(r.INTERVAL ?? 1)), count = r.COUNT ? Number(r.COUNT) : Infinity;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq ?? '')) return [start];
  let end = until;
  if (r.UNTIL) { const u = toZdt({ name: 'UNTIL', params: {}, value: r.UNTIL }, start.timeZoneId).z; if (Temporal.ZonedDateTime.compare(u, end) < 0) end = u; }
  const unit = freq === 'DAILY' ? 'days' : freq === 'WEEKLY' ? 'weeks' : freq === 'MONTHLY' ? 'months' : 'years';
  const byDay = r.BYDAY ? r.BYDAY.split(',').map((d) => DAYS[d.slice(-2)]).filter((x): x is number => !!x) : null;
  const time = start.toPlainTime(), zone = start.timeZoneId, sd = start.toPlainDate();
  const at = (d: Temporal.PlainDate) => d.toZonedDateTime({ timeZone: zone, plainTime: time });

  // Skip whole periods before the window when nothing is counted from DTSTART.
  let i0 = 0;
  if (count === Infinity && Temporal.ZonedDateTime.compare(from, start) > 0) {
    const gap = sd.until(from.toPlainDate(), { largestUnit: unit as 'days' })[unit as 'days'];
    i0 = Math.max(0, Math.floor(gap / interval) - 1);
  }
  const out: Temporal.ZonedDateTime[] = [];
  for (let i = i0; i < i0 + 5000 && out.length < count; i++) {
    const p = sd.add({ [unit]: i * interval });
    let dates: Temporal.PlainDate[];
    if (freq === 'DAILY') dates = byDay && !byDay.includes(p.dayOfWeek) ? [] : [p];
    else if (freq === 'WEEKLY') { const mon = p.subtract({ days: p.dayOfWeek - 1 }); dates = byDay ? [...byDay].sort().map((d) => mon.add({ days: d - 1 })) : [p]; }
    else if (freq === 'MONTHLY') dates = monthDates(p.year, p.month, r, sd.day);
    else {
      const months = r.BYMONTH ? r.BYMONTH.split(',').map(Number) : [sd.month];
      dates = months.flatMap((m) => (r.BYDAY || r.BYMONTHDAY ? monthDates(p.year, m, r, sd.day) : m === sd.month && sd.day <= Temporal.PlainDate.from({ year: p.year, month: m, day: 1 }).daysInMonth ? [Temporal.PlainDate.from({ year: p.year, month: m, day: sd.day })] : []));
    }
    if (Temporal.PlainDate.compare(p.subtract({ days: 7 }), end.toPlainDate()) > 0) break;
    for (const d of dates) {
      const z = at(d);
      if (Temporal.ZonedDateTime.compare(z, start) < 0 || Temporal.ZonedDateTime.compare(z, end) > 0) continue;
      if (out.length < count) out.push(z);
    }
  }
  return out;
}

/** Events of a published (ICS) calendar that overlap [from, to] (dates, inclusive), in `zone`. */
export function parseIcs(text: string, from: string, to: string, zone: string): ExternalEvent[] {
  const events: VEvent[] = [];
  let cur: VEvent | null = null;
  for (const line of unfold(text)) {
    const p = parseLine(line);
    if (p.name === 'BEGIN' && p.value === 'VEVENT') cur = new Map();
    else if (p.name === 'END' && p.value === 'VEVENT') { if (cur) events.push(cur); cur = null; }
    else if (cur) cur.set(p.name, [...(cur.get(p.name) ?? []), p]);
  }
  const winStart = Temporal.PlainDate.from(from).toZonedDateTime({ timeZone: zone });
  const winEnd = Temporal.PlainDate.from(to).add({ days: 1 }).toZonedDateTime({ timeZone: zone });
  const overrides = new Map<string, VEvent>();
  for (const e of events) { const rid = first(e, 'RECURRENCE-ID'); if (rid) overrides.set(`${first(e, 'UID')?.value}|${toZdt(rid, zone).z.epochMilliseconds}`, e); }

  const out: ExternalEvent[] = [];
  const emit = (uid: string, e: VEvent, s: Temporal.ZonedDateTime, en: Temporal.ZonedDateTime, allDay: boolean) => {
    if (first(e, 'STATUS')?.value.toUpperCase() === 'CANCELLED') return;
    if (Temporal.ZonedDateTime.compare(en, winStart) <= 0 || Temporal.ZonedDateTime.compare(s, winEnd) >= 0) return;
    const loc = first(e, 'LOCATION')?.value;
    out.push({
      id: 'i:' + createHash('sha1').update(`${uid}|${s.epochMilliseconds}`).digest('hex').slice(0, 20),
      title: unescape(first(e, 'SUMMARY')?.value ?? '(제목 없음)'), start: s.toString(), end: en.toString(), allDay,
      ...(loc ? { location: unescape(loc) } : {}),
    });
  };
  for (const e of events) {
    const uid = first(e, 'UID')?.value ?? Math.random().toString(36);
    const ds = first(e, 'DTSTART'); if (!ds) continue;
    let start, end;
    try {
      start = toZdt(ds, zone);
      const de = first(e, 'DTEND');
      end = de ? toZdt(de, zone).z : start.allDay ? start.z.add({ days: 1 }) : start.z;
    } catch { continue; }
    const dur = start.z.until(end);
    if (first(e, 'RECURRENCE-ID')) { emit(uid, e, start.z, end, start.allDay); continue; }
    const rrule = first(e, 'RRULE')?.value;
    if (!rrule) { emit(uid, e, start.z, end, start.allDay); continue; }
    const ex = new Set((e.get('EXDATE') ?? []).flatMap((p) => p.value.split(',').map((v) => { try { return toZdt({ ...p, value: v }, zone).z.epochMilliseconds; } catch { return NaN; } })));
    for (const occ of expand(start.z, rrule, winStart.subtract({ days: 2 }), winEnd)) {
      if (ex.has(occ.epochMilliseconds) || overrides.has(`${uid}|${occ.epochMilliseconds}`)) continue;
      emit(uid, e, occ, occ.add(dur), start.allDay);
    }
  }
  return out;
}
