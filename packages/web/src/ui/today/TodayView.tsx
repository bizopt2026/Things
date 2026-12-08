import { useMemo } from 'react';
import { buildToday, type Ctx, type TimelineItem } from '@todo/core';
import { useReplica } from '../../store/useStore';
import { todayStr, useCtx } from '../time';
import { AllDayRow, Timeline } from './Timeline';
import { fmtMin, minutesOf } from './zoned';

const span = (i: TimelineItem): [string, string] => (i.kind === 'event' ? [i.start, i.end] : i.kind === 'external' ? [i.event.start, i.event.end] : [i.block.start, i.block.end]);
const name = (i: TimelineItem) => (i.kind === 'block' ? i.todo.title || '할 일' : i.event.title);
const inMinutes = (m: number) => (m < 60 ? `${m}분` : m % 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m / 60}시간`);

/** "지금 09:30 · 다음 10:00 주간 회의 (30분 후)": the question Today is opened to answer, in one line. */
export function nowNext(items: TimelineItem[], date: string, ctx: Ctx): string {
  const now = minutesOf(ctx.now.toZonedDateTimeISO(ctx.zone).toString(), date, ctx.zone);
  const timed = items.map((i) => { const [a, b] = span(i); return { i, s: minutesOf(a, date, ctx.zone), e: minutesOf(b, date, ctx.zone) }; })
    .filter((x) => x.i.kind !== 'block' || x.i.todo.status === 'open').sort((a, b) => a.s - b.s);
  const parts = [`지금 ${fmtMin(now)}`];
  const current = timed.find((x) => x.s <= now && now < x.e);
  if (current) parts.push(`${name(current.i)} ${fmtMin(current.e)}까지`);
  const next = timed.find((x) => x.s > now);
  parts.push(next ? `다음 ${fmtMin(next.s)} ${name(next.i)} (${inMinutes(next.s - now)} 후)` : '오늘 남은 일정 없음');
  return parts.join(' · ');
}

/** Today's calendar part: all-day pills, a now/next line, then the timeline (only hours that hold something, scrolling inside a bounded height). */
export function TodayCalendar() {
  const s = useReplica().state; const ctx = useCtx();
  const v = useMemo(() => buildToday(s, ctx), [s, ctx]);
  const date = todayStr(ctx);
  return (
    <div className="today-cal">
      <AllDayRow items={v.allDay} />
      {v.timeline.length > 0 && <p className="tl-nownext">{nowNext(v.timeline, date, ctx).split(' · ').map((part, i) => (
        // The clock is already on the phone's status bar: the first part steps aside there.
        <span key={i} className={i === 0 ? 'tl-nn-now' : undefined}>{i > 0 && <span className="tl-nn-sep"> · </span>}{part}</span>
      ))}</p>}
      <Timeline items={v.timeline} date={date} ctx={ctx} label="오늘 일정" capped />
    </div>
  );
}
