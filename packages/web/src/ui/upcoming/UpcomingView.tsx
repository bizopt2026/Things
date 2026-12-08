import { Link, navigate } from '../Router';
import { NAV } from '../nav';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import { buildUpcoming, deadlineDate, itemStart, toZoned, type TimelineItem, type UpcomingDay } from '@todo/core';
import { useReplica } from '../../store/useStore';
import { PageHead } from '../pages';
import { TodoList } from '../list/ListView';
import { contextLabel, projectProgress } from '../lists';
import { todayStr, useCtx, hhmm } from '../time';
import { useCalendar } from '../today/EventEditor';
import { CalendarIcon, FlagIcon, PieIcon, PlusIcon, RepeatIcon } from '../icons';
import './upcoming.css';

const PAGE_DAYS = 30;
const WEEKDAY = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'];
const WD = ['월', '화', '수', '목', '금', '토', '일'];

function heading(date: string, today: string) {
  const d = Temporal.PlainDate.from(date), t = Temporal.PlainDate.from(today);
  const diff = t.until(d).days;
  if (diff === 1) return { num: d.day, label: '내일', sub: WEEKDAY[d.dayOfWeek - 1] };
  if (diff <= 7) return { num: d.day, label: WEEKDAY[d.dayOfWeek - 1]!, sub: '' };
  return { num: d.day, label: `${d.month}월 ${d.day}일 ${WD[d.dayOfWeek - 1]}`, sub: d.year !== t.year ? `${d.year}년` : '' };
}

export function UpcomingPage() {
  const s = useReplica().state; const ctx = useCtx(); const cal = useCalendar();
  const today = todayStr(ctx);
  const [days, setDays] = useState(PAGE_DAYS);
  const list = useMemo(() => {
    const got = buildUpcoming(s, ctx, days);
    // The coming week always shows, even on empty days, so the week has a shape.
    const byDate = new Map(got.map((d) => [d.date, d]));
    const t = Temporal.PlainDate.from(today);
    for (let i = 1; i <= 7; i++) { const date = t.add({ days: i }).toString(); if (!byDate.has(date)) byDate.set(date, { date, timeline: [], todos: [], deadlines: [], repeats: [], projects: [] }); }
    return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
  }, [s, ctx, days, today]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current; if (!el) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setDays((d) => d + PAGE_DAYS); }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const opts = (t: Parameters<typeof contextLabel>[0]) => ({ context: contextLabel(t, s), showStar: false });
  return (
    <div className="page upcoming">
      <PageHead icon={<CalendarIcon style={{ color: 'var(--due)' }} />} title={NAV[2]!.label}>
        <button className="ghost-btn head-action" aria-label="새 일정" onClick={() => cal.openEvent(undefined, Temporal.PlainDate.from(today).add({ days: 1 }).toZonedDateTime({ timeZone: ctx.zone, plainTime: '09:00' }).toString())}>
          <PlusIcon />일정
        </button>
      </PageHead>
      {list.map((d) => <Day key={d.date} d={d} today={today} opts={opts} />)}
      <div ref={end} className="up-more" aria-hidden />
    </div>
  );
}

function Day({ d, today, opts }: { d: UpcomingDay; today: string; opts: (t: UpcomingDay['todos'][number]) => { context?: string; showStar: boolean } }) {
  const cal = useCalendar(); const ctx = useCtx(); const s = useReplica().state;
  const h = heading(d.date, today);
  const timed = d.timeline.filter((i) => i.kind === 'block' || !i.event.allDay);
  const allDay = d.timeline.filter((i) => i.kind !== 'block' && i.event.allDay);
  const empty = !d.timeline.length && !d.todos.length && !d.deadlines.length && !d.repeats.length && !d.projects.length;
  const item = (i: TimelineItem) => {
    const time = i.kind !== 'block' && i.event.allDay ? '종일' : hhmm(toZoned(itemStart(i)).withTimeZone(ctx.zone));
    const label = i.kind === 'block' ? i.todo.title || '할 일' : i.event.title;
    const k = i.kind === 'block' ? i.block.id : i.kind === 'event' ? `${i.event.id}${i.start}` : i.event.id;
    return (
      <li key={k}>
        <button className={`up-item ${i.kind}`} onClick={() => (i.kind === 'event' ? cal.openEvent(i.event.id) : i.kind === 'external' ? cal.showOutlook() : navigate(`/todo/${i.todo.id}`))}>
          <span className="up-time">{time}</span><span className="up-bar" aria-hidden /><span className="up-title">{label}</span>
          {i.kind === 'external' && <span className="tl-tag">Outlook</span>}
        </button>
      </li>
    );
  };
  return (
    <section className={`up-day${empty ? ' is-empty' : ''}`} data-date={d.date} aria-label={`${h.label} ${h.sub}`.trim()}>
      <h2 className="up-head"><span className="up-num">{h.num}</span><span className="up-label">{h.label}</span>{h.sub && <span className="up-sub">{h.sub}</span>}</h2>
      {(allDay.length > 0 || timed.length > 0) && <ul className="up-items">{allDay.map(item)}{timed.map(item)}</ul>}
      {/* Projects due this day: a link to the project, flagged like a to-do's deadline. */}
      {d.projects.length > 0 && (
        <nav className="side-group area-projects up-projects" aria-label="이날 마감인 프로젝트">
          {d.projects.map((p) => (
            <Link key={p.id} to={`/project/${p.id}`} className="side-item"><PieIcon value={projectProgress(s, p.id)} /><span>{p.title || '새 프로젝트'}</span>
              <span className="deadline" aria-label="마감 이날"><FlagIcon aria-hidden />이날</span>
            </Link>
          ))}
        </nav>
      )}
      {/* A deadline on this same day says 이날 rather than repeating the day. */}
      {d.todos.length > 0 && <TodoList todos={d.todos} rowOptions={(t) => ({ ...opts(t), ...(t.deadline && deadlineDate(t.deadline, ctx.zone) === d.date ? { deadlineText: '이날' } : {}) })} />}
      {d.deadlines.length > 0 && <TodoList todos={d.deadlines} rowOptions={(t) => ({ ...opts(t), deadlineText: '이날' })} />}
      {d.repeats.length > 0 && (
        <ul className="up-items">
          {d.repeats.map((t) => <li key={t.id} className="up-repeat"><RepeatIcon aria-hidden /><span>{t.title}</span></li>)}
        </ul>
      )}
    </section>
  );
}
