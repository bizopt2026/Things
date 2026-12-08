import type { Ctx } from '@todo/core';
import { toZoned } from '@todo/core';
import { dateLabel, deadlineLabel, hhmm, todayStr } from '../time';
import { whenText } from '../pickers/WhenPicker';
import { CalendarIcon, ClockIcon, FlagIcon, InboxIcon, RepeatIcon } from '../icons';
import { repeatText } from '../pickers/RepeatPicker';
import type { Interpretation, Kind } from './interpret';

const EV_FREQ = { daily: '매일', weekly: '매주', monthly: '매월', yearly: '매년' } as const;

export function ParsedPreview({ it, ctx, place, busy, onKind }: { it: Interpretation; ctx: Ctx; place: string; busy: boolean; onKind(k: Kind): void }) {
  const today = todayStr(ctx);
  const when = whenText(it.when, today, ctx);
  const dl = it.deadline ? deadlineLabel(it.deadline, ctx) : null;
  let ev: string | null = null;
  if (it.event) {
    const s = toZoned(it.event.start).withTimeZone(ctx.zone), e = toZoned(it.event.end).withTimeZone(ctx.zone);
    ev = it.event.allDay ? `${dateLabel(s.toPlainDate().toString(), ctx)} 종일` : `${dateLabel(s.toPlainDate().toString(), ctx)} ${hhmm(s)}–${hhmm(e)}`;
  }
  const hint = it.kind === 'todo' && it.eventHint ? `${hhmm(toZoned(it.eventHint.start).withTimeZone(ctx.zone))}–${hhmm(toZoned(it.eventHint.end).withTimeZone(ctx.zone))}` : null;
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
        {it.kind === 'todo' && <span className="chip"><InboxIcon />{place}</span>}
        {it.kind === 'todo' && when && <span className="chip"><CalendarIcon />{when}</span>}
        {dl && <span className={`chip deadline ${dl.state}`}><FlagIcon />마감 {dl.text}</span>}
        {ev && <span className="chip"><ClockIcon />{ev}</span>}
        {it.kind === 'todo' && it.repeat && <span className="chip"><RepeatIcon />{repeatText(it.repeat)}</span>}
        {it.kind === 'event' && it.event?.repeat && <span className="chip"><RepeatIcon />{EV_FREQ[it.event.repeat.freq]}</span>}
        {hint && (
          <button type="button" className="chip suggest" onMouseDown={(e) => e.preventDefault()} onClick={() => onKind('event')}>
            <ClockIcon />{hint} 일정으로
          </button>
        )}
        {it.kind === 'event' && busy && <span className="chip busy">Outlook에 바쁨으로 표시</span>}
      </div>
    </div>
  );
}
