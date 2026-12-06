import { withRo } from '../korean';
import { useState } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import type { When } from '@todo/core';
import { useStoreInstance } from '../../store/useStore';
import { setWhen } from '../../store/actions';
import { Sheet } from '../today/Sheet';
import { useCalendar } from '../today/EventEditor';
import { todayStr, useCtx } from '../time';
import { useUi } from '../uiState';
import { ClockIcon } from '../icons';
import { SOMEDAY, whenChoices } from '../pickers/whenChoices';

/** Touch When sheet: the common choices as big targets, plus a date and "시간 잡기". */
export function WhenSheet({ ids, onClose }: { ids: string[]; onClose(): void }) {
  const store = useStoreInstance(); const ui = useUi(); const cal = useCalendar();
  const ctx = useCtx(); const today = Temporal.PlainDate.from(todayStr(ctx));
  const [date, setDate] = useState(today.add({ days: 1 }).toString());
  const apply = (w: When, label: string) => { ids.forEach((id) => setWhen(store, id, w)); ui.showToast(label); onClose(); ui.setSelecting(false); ui.select(null); };
  const opts = [...whenChoices(today.toString()), SOMEDAY];
  return (
    <Sheet label="언제" onClose={onClose} className="when-sheet">
      <div className="ws-grid">
        {opts.map((c) => <button key={c.label} className="ws-opt" onClick={() => apply(c.when, `${withRo(c.label)} 옮겼습니다`)}>{c.icon}<span>{c.label}</span></button>)}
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
