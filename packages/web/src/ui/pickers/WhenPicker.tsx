import { useState } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import { findDateToken, type When } from '@todo/core';
import { Calendar } from './Calendar';
import { Popover } from './Popover';
import { dateLabel, todayStr, useCtx } from '../time';
import { BoxIcon, MoonIcon, StarIcon } from '../icons';

export function whenText(w: When, today: string, ctx: ReturnType<typeof useCtx>): string {
  if (w.kind === 'someday') return 'Someday';
  if (w.kind === 'none') return '';
  if (w.date <= today) return w.evening ? 'This Evening' : 'Today';
  return dateLabel(w.date, ctx);
}

export function WhenPicker({ value, onChange, onClose }: { value: When; onChange(w: When): void; onClose(): void }) {
  const ctx = useCtx(); const today = todayStr(ctx);
  const [text, setText] = useState('');
  const parsed = text.trim() ? findDateToken(text, today) : null;
  const pick = (w: When) => { onChange(w); onClose(); };
  const tomorrow = Temporal.PlainDate.from(today).add({ days: 1 }).toString();
  return (
    <Popover label="When" onClose={onClose}>
      <input autoFocus className="popover-input" placeholder="언제? 예: 내일, 금, 다음주 월" value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || !parsed) return;
          e.preventDefault();
          pick(parsed.kind === 'someday' ? { kind: 'someday' } : { kind: 'date', date: parsed.date, evening: parsed.evening });
        }} />
      <div className="popover-hint" aria-live="polite">
        {text.trim() && (parsed ? (parsed.kind === 'someday' ? 'Someday' : `${dateLabel(parsed.date, ctx)}${parsed.evening ? ' 저녁' : ''} (${parsed.date})`) : '알아듣지 못했어요')}
      </div>
      <div className="popover-list">
        <button className="popover-item" onClick={() => pick({ kind: 'date', date: today, evening: false })}><StarIcon style={{ color: 'var(--star)' }} />Today</button>
        <button className="popover-item" onClick={() => pick({ kind: 'date', date: today, evening: true })}><MoonIcon style={{ color: 'var(--evening)' }} />This Evening</button>
        <button className="popover-item" onClick={() => pick({ kind: 'date', date: tomorrow, evening: false })}>내일</button>
      </div>
      <Calendar today={today} value={value.kind === 'date' ? value.date : undefined} onPick={(d) => pick({ kind: 'date', date: d, evening: false })} />
      <div className="popover-list">
        <button className="popover-item" onClick={() => pick({ kind: 'someday' })}><BoxIcon style={{ color: '#c9a56a' }} />Someday</button>
      </div>
      <div className="popover-foot">
        <button onClick={() => pick({ kind: 'none' })}>지우기</button>
      </div>
    </Popover>
  );
}
