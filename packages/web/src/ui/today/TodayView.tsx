import { useMemo } from 'react';
import { buildToday } from '@todo/core';
import { useReplica } from '../../store/useStore';
import { todayStr, useCtx } from '../time';
import { AllDayRow, Timeline } from './Timeline';

/** Today's calendar part: all-day pills, then the compact timeline (only hours that hold something). */
export function TodayCalendar() {
  const s = useReplica().state; const ctx = useCtx();
  const v = useMemo(() => buildToday(s, ctx), [s, ctx]);
  return (
    <div className="today-cal">
      <AllDayRow items={v.allDay} />
      <Timeline items={v.timeline} date={todayStr(ctx)} ctx={ctx} label="오늘 일정" />
    </div>
  );
}
