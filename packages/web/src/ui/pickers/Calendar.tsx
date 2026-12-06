import { ChevronLeft, ChevronRight } from '../icons';
import { Temporal } from '@js-temporal/polyfill';
import { useState } from 'react';
import './pickers.css';

const WD = ['월', '화', '수', '목', '금', '토', '일'];
/** Month grid (Monday first). Shows `months` months starting at the selected/today month. */
export function Calendar({ value, today, onPick, months = 1, min }: { value?: string; today: string; onPick(d: string): void; months?: number; min?: string }) {
  const [start, setStart] = useState(() => Temporal.PlainDate.from(value ?? today).with({ day: 1 }));
  return (
    <div className="cal">
      <div className="cal-nav">
        <button aria-label="이전 달" onClick={() => setStart(start.subtract({ months: 1 }))}><ChevronLeft /></button>
        <button aria-label="다음 달" onClick={() => setStart(start.add({ months: 1 }))}><ChevronRight /></button>
      </div>
      {Array.from({ length: months }, (_, i) => start.add({ months: i })).map((m) => {
        const lead = m.dayOfWeek - 1;
        const cells = Array.from({ length: lead + m.daysInMonth }, (_, i) => (i < lead ? null : m.with({ day: i - lead + 1 })));
        return (
          <div key={m.toString()} className="cal-month">
            <div className="cal-title">{m.year}년 {m.month}월</div>
            <div className="cal-grid" role="grid">
              {WD.map((w) => <span key={w} className="cal-wd">{w}</span>)}
              {cells.map((d, i) => d ? (
                <button key={i} className={`cal-day${d.toString() === today ? ' today' : ''}${d.toString() === value ? ' sel' : ''}${Temporal.PlainDate.compare(d, Temporal.PlainDate.from(today)) < 0 ? ' past' : ''}`}
                  disabled={!!min && d.toString() < min} aria-label={`${d.month}월 ${d.day}일`} onClick={() => onPick(d.toString())}>{d.day}</button>
              ) : <span key={i} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}
