import { Temporal } from '@js-temporal/polyfill';
import type { State } from './model';
import { DEFAULT_DEADLINE_REMINDER_MINUTES } from './calendar';
import { expandEventOccurrences } from './recurrence';
import { toZoned, type ZonedStr } from './time';

export interface Alert { key: string; at: ZonedStr; title: string; body: string; url: string }

const hhmm = (z: Temporal.ZonedDateTime) => `${String(z.hour).padStart(2, '0')}:${String(z.minute).padStart(2, '0')}`;

/** Morning alert for a project due on a date with no time. */
export const PROJECT_DUE_ALERT_HOUR = 9;

/** Alerts whose time falls in (from, to]. `zone` places date-only project deadlines; without it they send nothing. */
export function dueAlerts(state: State, from: Temporal.Instant, to: Temporal.Instant, zone?: string): Alert[] {
  const f = from.epochMilliseconds, t = to.epochMilliseconds;
  const inWindow = (ms: number) => ms > f && ms <= t;
  const out: Alert[] = [];
  for (const todo of state.todos) {
    if (todo.status !== 'open' || todo.trashedAt || !Array.isArray(todo.reminders)) continue;
    for (const r of todo.reminders) {
      if (typeof r !== 'string') continue;
      let atMs: number;
      try { atMs = toZoned(r).epochMilliseconds; } catch { continue; }
      if (!inWindow(atMs)) continue;
      const body = todo.deadline?.kind === 'at' ? `마감 ${hhmm(toZoned(todo.deadline.at))}` : '리마인더';
      out.push({ key: `r:${todo.id}:${r}`, at: r, title: todo.title, body, url: `/todo/${todo.id}` });
    }
  }
  // Projects have no reminder list: a timed deadline alerts like a to-do's default reminder, a date-only one that morning.
  for (const p of state.projects) {
    if (p.status !== 'open' || p.trashedAt || !p.deadline) continue;
    try {
      const url = `/project/${p.id}`;
      if (p.deadline.kind === 'at') {
        const due = toZoned(p.deadline.at), at = due.subtract({ minutes: DEFAULT_DEADLINE_REMINDER_MINUTES });
        if (inWindow(at.epochMilliseconds)) out.push({ key: `p:${p.id}:${at.toString()}`, at: at.toString(), title: p.title || '새 프로젝트', body: `프로젝트 마감 ${hhmm(due)}`, url });
      } else if (zone) {
        const at = Temporal.PlainDate.from(p.deadline.date).toZonedDateTime({ timeZone: zone, plainTime: Temporal.PlainTime.from({ hour: PROJECT_DUE_ALERT_HOUR }) });
        if (inWindow(at.epochMilliseconds)) out.push({ key: `p:${p.id}:${p.deadline.date}`, at: at.toString(), title: p.title || '새 프로젝트', body: '프로젝트 오늘 마감', url });
      }
    } catch { /* malformed deadline: skip it */ }
  }
  for (const ev of state.events) {
    if (ev.trashedAt || typeof ev.alertMinutes !== 'number' || typeof ev.start !== 'string' || typeof ev.end !== 'string') continue;
    try {
    const zone = toZoned(ev.start).timeZoneId;
    const lead = ev.alertMinutes;
    const fromDay = Temporal.Instant.fromEpochMilliseconds(f).toZonedDateTimeISO(zone).toPlainDate().toString();
    const toDay = Temporal.Instant.fromEpochMilliseconds(t + lead * 60_000).toZonedDateTimeISO(zone).toPlainDate().toString();
    for (const o of expandEventOccurrences(ev, fromDay, toDay, zone)) {
      const start = toZoned(o.start);
      const at = start.subtract({ minutes: lead });
      if (!inWindow(at.epochMilliseconds)) continue;
      out.push({ key: `e:${ev.id}:${o.start}`, at: at.toString(), title: ev.title, body: `${hhmm(start)} 시작`, url: '/today' });
    }
    } catch { /* malformed event: skip it, keep the rest */ }
  }
  return out.sort((a, b) => toZoned(a.at).epochMilliseconds - toZoned(b.at).epochMilliseconds);
}
