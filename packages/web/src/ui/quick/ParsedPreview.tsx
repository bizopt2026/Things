import type { Ctx } from '@todo/core';
import { toZoned } from '@todo/core';
import { dateLabel, deadlineLabel, hhmm, todayStr } from '../time';
import { whenText } from '../pickers/WhenPicker';
import { ListIcon, CalendarIcon, ClockIcon, FlagIcon, InboxIcon, RepeatIcon } from '../icons';
import { repeatText } from '../pickers/RepeatPicker';
import type { Interpretation, Kind } from './interpret';

const EV_FREQ = { daily: '매일', weekly: '매주', monthly: '매월', yearly: '매년' } as const;

export function ParsedPreview({ it, ctx, place, list, busy, block, onKind, onDropTime }: {
  it: Interpretation; ctx: Ctx; /** Project or area it goes into. */ place: string | null; /** The list it shows up in. */ list: string | null; busy: boolean;
  block: { start: string; end: string; busy: boolean } | null; onKind(k: Kind): void; onDropTime(): void;
}) {
  const today = todayStr(ctx);
  const when = whenText(it.when, today, ctx);
  const dl = it.deadline ? deadlineLabel(it.deadline, ctx) : null;
  let ev: string | null = null;
  if (it.event) {
    const s = toZoned(it.event.start).withTimeZone(ctx.zone), e = toZoned(it.event.end).withTimeZone(ctx.zone);
    ev = it.event.allDay ? `${dateLabel(s.toPlainDate().toString(), ctx)} 종일` : `${dateLabel(s.toPlainDate().toString(), ctx)} ${hhmm(s)}–${hhmm(e)}`;
  }
  const range = (a: string, b: string) => `${hhmm(toZoned(a).withTimeZone(ctx.zone))}–${hhmm(toZoned(b).withTimeZone(ctx.zone))}`;
  return (
    <div className="qe-preview">
      <div className="qe-kind" role="radiogroup" aria-label="종류">
        {(['todo', 'event'] as const).map((k) => (
          <button key={k} role="radio" aria-checked={it.kind === k} className={it.kind === k ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => onKind(k)}>
            {k === 'todo' ? '할 일' : '일정'}
          </button>
        ))}
      </div>
      <div className="qe-chips">
        {it.kind === 'todo' && place && <span className="chip"><ListIcon />{place}</span>}
        {it.kind === 'todo' && list && <span className="chip">{list === '수신함' ? <InboxIcon /> : <CalendarIcon />}{list}</span>}
        {it.kind === 'todo' && when && when !== list && <span className="chip"><CalendarIcon />{when}</span>}
        {dl && <span className={`chip deadline ${dl.state}`}><FlagIcon />마감 {dl.text}</span>}
        {ev && <span className="chip"><ClockIcon />{ev}</span>}
        {it.kind === 'todo' && it.repeat && <span className="chip"><RepeatIcon />{repeatText(it.repeat)}</span>}
        {it.kind === 'event' && it.event?.repeat && <span className="chip"><RepeatIcon />{EV_FREQ[it.event.repeat.freq]}</span>}
        {block && (
          <button type="button" className="chip block-on" aria-pressed="true" title="누르면 시간 없이 할 일만 추가합니다"
            onMouseDown={(e) => e.preventDefault()} onClick={onDropTime}>
            <ClockIcon />{range(block.start, block.end)} 시간 잡기{block.busy && <span className="chip-note">· Outlook에 바쁨</span>}
          </button>
        )}
        {block && <button type="button" className="chip suggest" onMouseDown={(e) => e.preventDefault()} onClick={() => onKind('event')}>일정으로</button>}
        {it.kind === 'event' && busy && <span className="chip busy">Outlook에 바쁨으로 표시</span>}
      </div>
    </div>
  );
}
