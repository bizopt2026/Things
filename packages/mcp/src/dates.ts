import { Temporal } from '@js-temporal/polyfill';
import { deadlineDate, parseQuickEntry, todayIn, toZoned, type Ctx, type DateStr, type Deadline, type When } from '@todo/core';

const DAYS = '월화수목금토일';

/** "12/12(금)", or "2027-01-03(일)" outside this year. */
export function fmtDate(date: DateStr, ctx: Ctx): string {
  const d = Temporal.PlainDate.from(date);
  const wd = DAYS[d.dayOfWeek - 1];
  const thisYear = Number(todayIn(ctx.now, ctx.zone).slice(0, 4));
  return d.year === thisYear ? `${d.month}/${d.day}(${wd})` : `${date}(${wd})`;
}

export function fmtDeadline(d: Deadline, ctx: Ctx): string {
  const day = fmtDate(deadlineDate(d, ctx.zone), ctx);
  if (d.kind === 'date') return day;
  const t = toZoned(d.at).withTimeZone(ctx.zone);
  return `${day} ${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`;
}

export function fmtWhen(w: When, ctx: Ctx): string | null {
  if (w.kind === 'date') return fmtDate(w.date, ctx) + (w.evening ? ' 저녁' : '');
  if (w.kind === 'someday') return '언젠가';
  if (w.kind === 'anytime') return '언제든지';
  return null;
}

const ISO_DAY = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const ISO_AT = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})$/;

function isoDay(m: RegExpExecArray): DateStr {
  // `reject` makes 2026-02-30 an error instead of silently becoming 02-28.
  return Temporal.PlainDate.from({ year: +m[1]!, month: +m[2]!, day: +m[3]! }, { overflow: 'reject' }).toString();
}

export class InputError extends Error {}

/**
 * A deadline typed as "2026-12-15", "2026-12-15 15:00", "내일", "금요일", "다음주 월 15시"…
 * Words go through the app's own quick-entry parser (the same one behind Alt+N), read as "…까지".
 */
export function parseDeadline(text: string, ctx: Ctx): Deadline {
  const s = text.trim();
  try {
    const at = ISO_AT.exec(s);
    if (at) {
      const day = isoDay(at);
      return { kind: 'at', at: Temporal.PlainDate.from(day).toZonedDateTime({ timeZone: ctx.zone, plainTime: Temporal.PlainTime.from({ hour: +at[4]!, minute: +at[5]! }, { overflow: 'reject' }) }).toString() };
    }
    const day = ISO_DAY.exec(s);
    if (day) return { kind: 'date', date: isoDay(day) };
  } catch { throw new InputError(`날짜를 읽지 못했습니다: "${text}"`); }
  const r = parseQuickEntry(/까지$/.test(s) ? s : `${s}까지`, ctx);
  if (!r.deadline || r.title || r.repeat) throw new InputError(`마감일을 읽지 못했습니다: "${text}". 예: 2026-12-15, 2026-12-15 15:00, 내일, 금요일, 다음주 월 15시`);
  return r.deadline;
}

/** A start date ("언제 할지"): "2026-12-15", "오늘", "내일 저녁", "금요일", "언젠가". No times: a time makes a calendar event in the app. */
export function parseWhen(text: string, ctx: Ctx): When {
  const s = text.trim();
  const day = ISO_DAY.exec(s);
  if (day) {
    try { return { kind: 'date', date: isoDay(day), evening: false }; } catch { throw new InputError(`날짜를 읽지 못했습니다: "${text}"`); }
  }
  const r = parseQuickEntry(s, ctx);
  if (r.title || r.repeat || r.kind !== 'todo' || r.deadline || (r.when.kind !== 'date' && r.when.kind !== 'someday'))
    throw new InputError(`시작 날짜를 읽지 못했습니다: "${text}". 예: 2026-12-15, 오늘, 내일 저녁, 금요일, 언젠가 (시각은 넣지 않습니다)`);
  return r.when;
}
