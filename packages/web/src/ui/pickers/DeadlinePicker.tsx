import { useState } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import { deadlineDate, findDateToken, findTimeToken, toZoned, type Deadline } from '@todo/core';
import { Calendar } from './Calendar';
import { Popover, finePointer } from './Popover';
import { deadlineLabel, hhmm, todayStr, useCtx } from '../time';

/** "오늘 15:00", "금 3pm", "12/24" → Deadline in the local zone. */
export function parseDeadline(text: string, today: string, zone: string): Deadline | null {
  const time = findTimeToken(text);
  const date = findDateToken(text, today);
  if (!time && (!date || date.kind === 'someday')) return null;
  const day = date && date.kind === 'date' ? date.date : today;
  if (!time) return { kind: 'date', date: day };
  return { kind: 'at', at: Temporal.PlainDate.from(day).toZonedDateTime({ timeZone: zone, plainTime: Temporal.PlainTime.from({ hour: time.hour, minute: time.minute }) }).toString() };
}

export function DeadlinePicker({ value, onChange, onClose }: { value?: Deadline; onChange(d?: Deadline): void; onClose(): void }) {
  const ctx = useCtx(); const today = todayStr(ctx);
  const [text, setText] = useState('');
  const parsed = text.trim() ? parseDeadline(text, today, ctx.zone) : null;
  const pick = (d?: Deadline) => { onChange(d); onClose(); };
  const curDate = value ? deadlineDate(value, ctx.zone) : undefined;
  const curTime = value?.kind === 'at' ? hhmm(toZoned(value.at).withTimeZone(ctx.zone)) : '';
  const withTime = (date: string, t: string): Deadline => t
    ? { kind: 'at', at: Temporal.PlainDate.from(date).toZonedDateTime({ timeZone: ctx.zone, plainTime: Temporal.PlainTime.from(t) }).toString() }
    : { kind: 'date', date };
  return (
    <Popover label="마감" onClose={onClose}>
      <input autoFocus={finePointer()} className="popover-input" placeholder="마감? 예: 오늘 15:00, 금 3pm" value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && parsed) { e.preventDefault(); pick(parsed); } }} />
      <div className="popover-hint" aria-live="polite">{text.trim() && (parsed ? `마감 ${deadlineLabel(parsed, ctx).text}` : '알아듣지 못했어요')}</div>
      <Calendar today={today} value={curDate} onPick={(d) => pick(withTime(d, curTime))} />
      <label className="field">시각
        <input type="time" step={900} defaultValue={curTime} aria-label="마감 시각"
          onChange={(e) => onChange(withTime(curDate ?? today, e.target.value))} />
      </label>
      <div className="popover-foot"><button onClick={() => pick(undefined)}>마감 지우기</button></div>
    </Popover>
  );
}
