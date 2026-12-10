import { Temporal } from '@js-temporal/polyfill';
import { useEffect, useState, useMemo } from 'react';
import { deadlineDate, deadlineState, toZoned, todayIn, type Ctx, type Deadline } from '@todo/core';
import { localZone } from '../store/actions';

/** Current ctx, refreshed every 30s so "today" and deadline colours roll over by themselves. */
export function useCtx(): Ctx {
  const [now, setNow] = useState(() => Temporal.Now.instant());
  useEffect(() => { const t = setInterval(() => setNow(Temporal.Now.instant()), 30_000); return () => clearInterval(t); }, []);
  // The same object until the clock ticks: screens memoize on it (a new one per render recomputed them every render).
  const zone = localZone();
  return useMemo(() => ({ now, zone }), [now, zone]);
}
export const todayStr = (ctx: Ctx) => todayIn(ctx.now, ctx.zone);
const WD = ['월', '화', '수', '목', '금', '토', '일'];

/** "12월 16일 수요일" */
export function longDate(date: string): string {
  const d = Temporal.PlainDate.from(date);
  return `${d.month}월 ${d.day}일 ${WD[d.dayOfWeek - 1]}요일`;
}
export const hhmm = (z: Temporal.ZonedDateTime) => `${String(z.hour).padStart(2, '0')}:${String(z.minute).padStart(2, '0')}`;

/** Short relative label for a date: 오늘, 내일, 금, 12월 24일, 2027년 1월 3일. */
export function dateLabel(date: string, ctx: Ctx): string {
  const d = Temporal.PlainDate.from(date), t = Temporal.PlainDate.from(todayStr(ctx));
  const diff = t.until(d, { largestUnit: 'days' }).days;
  if (diff === 0) return '오늘';
  if (diff === 1) return '내일';
  if (diff === -1) return '어제';
  if (diff > 1 && diff < 7) return WD[d.dayOfWeek - 1]!;
  return d.year === t.year ? `${d.month}월 ${d.day}일` : `${d.year}년 ${d.month}월 ${d.day}일`;
}
export function deadlineLabel(d: Deadline, ctx: Ctx): { text: string; state: ReturnType<typeof deadlineState> } {
  const state = deadlineState(d, ctx.now, ctx.zone);
  const day = dateLabel(deadlineDate(d, ctx.zone), ctx);
  const text = d.kind === 'at' ? `${day} ${hhmm(toZoned(d.at).withTimeZone(ctx.zone))}` : day;
  return { text: state === 'overdue' ? `${text} 지남` : text, state };
}
