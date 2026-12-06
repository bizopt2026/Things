import { useState } from 'react';
import type { Freq, TodoRepeat } from '@todo/core';
import { Popover } from './Popover';

const WD = ['월', '화', '수', '목', '금', '토', '일'];
const FREQ: Record<Freq, string> = { daily: '매일', weekly: '매주', monthly: '매월', yearly: '매년' };

export function repeatText(r: TodoRepeat): string {
  if (r.mode === 'afterCompletion') return `완료 후 ${r.amount}${{ day: '일', week: '주', month: '개월' }[r.unit]}`;
  const every = r.interval > 1 ? `${r.interval}${{ daily: '일', weekly: '주', monthly: '개월', yearly: '년' }[r.freq]}마다` : FREQ[r.freq];
  return r.freq === 'weekly' && r.weekdays?.length ? `${every} ${r.weekdays.map((d) => WD[d - 1]).join('·')}` : every;
}

export function RepeatPicker({ value, anchor, onChange, onClose }: { value?: TodoRepeat; anchor: string; onChange(r?: TodoRepeat): void; onClose(): void }) {
  const [mode, setMode] = useState<TodoRepeat['mode']>(value?.mode ?? 'schedule');
  const [freq, setFreq] = useState<Freq>(value?.mode === 'schedule' ? value.freq : 'weekly');
  const [interval, setInterval] = useState(value?.mode === 'schedule' ? value.interval : value?.amount ?? 1);
  const [unit, setUnit] = useState<'day' | 'week' | 'month'>(value?.mode === 'afterCompletion' ? value.unit : 'day');
  const [weekdays, setWeekdays] = useState<number[]>(value?.mode === 'schedule' ? value.weekdays ?? [] : []);
  const save = () => {
    const n = Math.max(1, interval || 1);
    onChange(mode === 'schedule'
      ? { mode, freq, interval: n, anchorDate: value?.mode === 'schedule' ? value.anchorDate ?? anchor : anchor, ...(freq === 'weekly' && weekdays.length ? { weekdays } : {}) }
      : { mode, unit, amount: n });
    onClose();
  };
  return (
    <Popover label="반복" onClose={onClose}>
      <div className="seg" role="group" aria-label="반복 방식">
        <button aria-pressed={mode === 'schedule'} onClick={() => setMode('schedule')}>정해진 일정</button>
        <button aria-pressed={mode === 'afterCompletion'} onClick={() => setMode('afterCompletion')}>완료 후</button>
      </div>
      {mode === 'schedule' ? (
        <>
          <label className="field">주기
            <select aria-label="반복 주기" value={freq} onChange={(e) => setFreq(e.target.value as Freq)}>
              {(Object.keys(FREQ) as Freq[]).map((f) => <option key={f} value={f}>{FREQ[f]}</option>)}
            </select>
            간격 <input type="number" min={1} max={99} value={interval} aria-label="반복 간격" style={{ width: 52 }} onChange={(e) => setInterval(+e.target.value)} />
          </label>
          {freq === 'weekly' && (
            <div className="seg" role="group" aria-label="요일">
              {WD.map((w, i) => <button key={w} aria-pressed={weekdays.includes(i + 1)}
                onClick={() => setWeekdays((d) => (d.includes(i + 1) ? d.filter((x) => x !== i + 1) : [...d, i + 1].sort()))}>{w}</button>)}
            </div>
          )}
        </>
      ) : (
        <label className="field">완료 후
          <input type="number" min={1} max={99} value={interval} aria-label="간격" style={{ width: 52 }} onChange={(e) => setInterval(+e.target.value)} />
          <select aria-label="단위" value={unit} onChange={(e) => setUnit(e.target.value as 'day' | 'week' | 'month')}>
            <option value="day">일</option><option value="week">주</option><option value="month">개월</option>
          </select> 뒤
        </label>
      )}
      <div className="popover-foot">
        <button onClick={() => { onChange(undefined); onClose(); }}>반복 없음</button>
        <button className="primary" aria-label="반복 저장" onClick={save}>저장</button>
      </div>
    </Popover>
  );
}
