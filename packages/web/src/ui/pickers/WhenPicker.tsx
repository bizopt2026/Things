import { useState } from 'react';
import { findDateToken, type When } from '@todo/core';
import { Calendar } from './Calendar';
import { Popover } from './Popover';
import { dateLabel, todayStr, useCtx } from '../time';
import { ClockIcon } from '../icons';
import { SOMEDAY, whenChoices } from './whenChoices';
import { finePointer } from './Popover';

export function whenText(w: When, today: string, ctx: ReturnType<typeof useCtx>): string {
  if (w.kind === 'someday') return '언젠가';
  if (w.kind === 'none' || w.kind === 'anytime') return '';
  if (w.date <= today) return w.evening ? '오늘 저녁' : '오늘';
  return dateLabel(w.date, ctx);
}

export function WhenPicker({ value, onChange, onClose, onTimeBlock }: { value: When; onChange(w: When): void; onClose(): void; onTimeBlock?: () => void }) {
  const ctx = useCtx(); const today = todayStr(ctx);
  const [text, setText] = useState('');
  const parsed = text.trim() ? findDateToken(text, today) : null;
  const pick = (w: When) => { onChange(w); onClose(); };
  return (
    <Popover label="언제" onClose={onClose}>
      <input autoFocus={finePointer()} className="popover-input" placeholder="언제? 예: 내일, 금, 다음주 월" value={text} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing || !parsed) return;
          e.preventDefault();
          pick(parsed.kind === 'someday' ? { kind: 'someday' } : { kind: 'date', date: parsed.date, evening: parsed.evening });
        }} />
      {text.trim() && <div className="popover-hint" aria-live="polite">
        {parsed ? (parsed.kind === 'someday' ? '언젠가' : `${dateLabel(parsed.date, ctx)}${parsed.evening ? ' 저녁' : ''} (${parsed.date})`) : '알아듣지 못했어요. 예: 내일, 금, 12/24, 다음주 월'}
      </div>}
      <div className="popover-list">
        {whenChoices(today).map((c) => <button key={c.label} className="popover-item" onClick={() => pick(c.when)}>{c.icon}{c.label}</button>)}
      </div>
      <Calendar today={today} min={today} value={value.kind === 'date' ? value.date : undefined} onPick={(d) => pick({ kind: 'date', date: d, evening: false })} />
      <div className="popover-list">
        <button className="popover-item" onClick={() => pick(SOMEDAY.when)}>{SOMEDAY.icon}{SOMEDAY.label}</button>
        {onTimeBlock && <button className="popover-item" onClick={() => { onClose(); onTimeBlock(); }}><ClockIcon />시간 잡기</button>}
      </div>
      <div className="popover-foot">
        <button onClick={() => pick({ kind: 'none' })}>날짜 지우기</button>
      </div>
    </Popover>
  );
}
