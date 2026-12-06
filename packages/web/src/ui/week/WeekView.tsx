import { NAV } from '../nav';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import { buildToday, effectiveWhen, itemsOn, type Todo } from '@todo/core';
import { useReplica } from '../../store/useStore';
import { todayStr, useCtx } from '../time';
import { PageHead } from '../pages';
import { CalendarIcon, ChevronLeft, ChevronRight } from '../icons';
import { SectionedList } from '../list/ListView';
import { AllDayRow, HOUR_PX, Timeline } from '../today/Timeline';
import { minutesOf } from '../today/zoned';
import './week.css';

const DOW = ['월', '화', '수', '목', '금', '토', '일'];
const isAllDay = (i: ReturnType<typeof itemsOn>[number]) => i.kind !== 'block' && i.event.allDay;

/** Monday–Sunday side by side: personal events, Outlook events and time blocks; drop a to-do on an hour to book it. */
export function WeekPage() {
  const s = useReplica().state; const ctx = useCtx();
  const today = todayStr(ctx);
  const [offset, setOffset] = useState(0);
  const monday = useMemo(() => {
    const t = Temporal.PlainDate.from(today);
    return t.subtract({ days: t.dayOfWeek - 1 }).add({ weeks: offset });
  }, [today, offset]);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => monday.add({ days: i }).toString()), [monday]);
  const items = useMemo(() => days.map((d) => itemsOn(s, d, ctx.zone)), [s, days, ctx.zone]);

  // One shared hour range so the columns line up: 07–22, stretched to fit anything earlier or later.
  let from = 7, to = 22;
  items.forEach((list, i) => list.filter((x) => !isAllDay(x)).forEach((x) => {
    const [a, b] = x.kind === 'block' ? [x.block.start, x.block.end] : x.kind === 'event' ? [x.start, x.end] : [x.event.start, x.event.end];
    from = Math.min(from, Math.max(0, Math.floor(minutesOf(a, days[i]!, ctx.zone) / 60)));
    to = Math.max(to, Math.min(24, Math.ceil(minutesOf(b, days[i]!, ctx.zone) / 60)));
  }));

  // To-dos to book: today's list plus anything scheduled on a day of this week.
  const todos = useMemo(() => {
    const inWeek = (t: Todo) => { const w = effectiveWhen(t, s); return w.kind === 'date' && w.date >= days[0]! && w.date <= days[6]!; };
    const todayIds = new Set(buildToday(s, ctx).todos.map((t) => t.id));
    return s.todos.filter((t) => t.status === 'open' && !t.trashedAt && (todayIds.has(t.id) || inWeek(t)))
      .sort((a, b) => { const wa = effectiveWhen(a, s), wb = effectiveWhen(b, s); const da = wa.kind === 'date' ? wa.date : today, db = wb.kind === 'date' ? wb.date : today; return da < db ? -1 : da > db ? 1 : a.order < b.order ? -1 : 1; });
  }, [s, ctx, days, today]);

  // Phones show three days at a time: start the strip at today (or at Monday on another week).
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const head = el.querySelector<HTMLElement>('.week-head.today') ?? el.querySelector<HTMLElement>('.week-head');
    const gutter = el.querySelector<HTMLElement>('.week-corner')?.offsetWidth ?? 0;
    el.scrollLeft = head ? head.offsetLeft - gutter : 0;
  }, [monday]);
  const first = Temporal.PlainDate.from(days[0]!), last = Temporal.PlainDate.from(days[6]!);
  const rangeLabel = `${first.month}월 ${first.day}일 – ${last.month !== first.month ? `${last.month}월 ` : ''}${last.day}일`;
  return (
    <div className="page week-page">
      <PageHead icon={<CalendarIcon style={{ color: '#8e6cd8' }} />} title={NAV[6]!.label}>
        <div className="week-nav" role="group" aria-label="주 이동">
          <button onClick={() => setOffset((o) => o - 1)} aria-label="지난주"><ChevronLeft /></button>
          <button onClick={() => setOffset(0)} disabled={offset === 0}>이번 주</button>
          <button onClick={() => setOffset((o) => o + 1)} aria-label="다음 주"><ChevronRight /></button>
          <span className="week-range">{rangeLabel}</span>
        </div>
      </PageHead>
      <div className="week-layout">
      <div className="week-scroll" ref={scroller}><div className="week-grid" style={{ ['--hours' as string]: to - from }}>
        <div className="week-corner" aria-hidden />
        {days.map((d, i) => {
          const pd = Temporal.PlainDate.from(d);
          return (
            <div key={d} className={`week-head${d === today ? ' today' : ''}`}>
              <span className="week-dow">{DOW[i]}</span><span className="week-date">{pd.day}</span>
              <AllDayRow items={items[i]!.filter(isAllDay)} />
            </div>
          );
        })}
        <div className="week-gutter" aria-hidden>
          {Array.from({ length: to - from }, (_, h) => <span key={h} style={{ top: h * HOUR_PX }}>{String(from + h).padStart(2, '0')}:00</span>)}
        </div>
        {days.map((d, i) => {
          const pd = Temporal.PlainDate.from(d);
          return (
            <div key={d} className={`week-col${d === today ? ' today' : ''}`}>
              <Timeline compact hours={[from, to]} items={items[i]!.filter((x) => !isAllDay(x))} date={d} ctx={ctx}
                label={`${pd.month}월 ${pd.day}일 ${DOW[i]}요일`} />
            </div>
          );
        })}
      </div></div>
      <aside className="week-tray" aria-label="이번 주 할 일">
        <h2 className="week-todos-title">이번 주 할 일 <span>시간 칸으로 끌어 놓으면 시간을 잡습니다</span></h2>
        <SectionedList sections={[{ key: 'week', todos }]} empty={<p className="week-empty">이번 주에 잡힌 할 일이 없습니다.</p>} />
      </aside>
      </div>
    </div>
  );
}
