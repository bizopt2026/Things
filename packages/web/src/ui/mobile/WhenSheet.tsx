import { useState } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import type { When } from '@todo/core';
import { useStoreInstance } from '../../store/useStore';
import { setWhen } from '../../store/actions';
import { Sheet } from '../today/Sheet';
import { useCalendar } from '../today/EventEditor';
import { todayStr, useCtx } from '../time';
import { useUi } from '../uiState';
import { BoxIcon, CalendarIcon, ClockIcon, MoonIcon, StarIcon } from '../icons';

/** Touch When sheet: the common choices as big targets, plus a date and "시간 잡기". */
export function WhenSheet({ ids, onClose }: { ids: string[]; onClose(): void }) {
  const store = useStoreInstance(); const ui = useUi(); const cal = useCalendar();
  const ctx = useCtx(); const today = Temporal.PlainDate.from(todayStr(ctx));
  const [date, setDate] = useState(today.add({ days: 1 }).toString());
  const sat = today.add({ days: (6 - today.dayOfWeek + 7) % 7 || 7 });
  const mon = today.add({ days: 8 - today.dayOfWeek });
  const d = (p: Temporal.PlainDate, evening = false): When => ({ kind: 'date', date: p.toString(), evening });
  const apply = (w: When, label: string) => { ids.forEach((id) => setWhen(store, id, w)); ui.showToast(label); onClose(); ui.setSelecting(false); ui.select(null); };
  const opts: [string, React.ReactNode, When][] = [
    ['오늘', <StarIcon style={{ color: 'var(--star)' }} />, d(today)],
    ['오늘 저녁', <MoonIcon style={{ color: 'var(--evening)' }} />, d(today, true)],
    ['내일', <CalendarIcon />, d(today.add({ days: 1 }))],
    ['이번 주말', <CalendarIcon />, d(sat)],
    ['다음 주', <CalendarIcon />, d(mon)],
    ['언젠가', <BoxIcon style={{ color: '#c9a56a' }} />, { kind: 'someday' }],
  ];
  return (
    <Sheet label="언제" onClose={onClose} className="when-sheet">
      <div className="ws-grid">
        {opts.map(([label, icon, w]) => <button key={label} className="ws-opt" onClick={() => apply(w, `${label}(으)로 옮겼습니다`)}>{icon}<span>{label}</span></button>)}
      </div>
      <div className="ws-row">
        <input type="date" aria-label="날짜" value={date} onChange={(e) => setDate(e.target.value)} />
        <button className="ws-apply" onClick={() => date && apply({ kind: 'date', date, evening: false }, '날짜를 정했습니다')}>이 날짜로</button>
      </div>
      <div className="ws-row">
        {ids.length === 1 && <button className="ws-link" onClick={() => { onClose(); cal.openTimeSheet(ids[0]!); }}><ClockIcon />시간 잡기</button>}
        <span style={{ flex: 1 }} />
        <button className="ws-link muted" onClick={() => apply({ kind: 'none' }, '날짜를 지웠습니다')}>날짜 지우기</button>
      </div>
    </Sheet>
  );
}
