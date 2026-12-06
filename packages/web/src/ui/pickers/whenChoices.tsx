import type { ReactNode } from 'react';
import { Temporal } from '@js-temporal/polyfill';
import type { When } from '@todo/core';
import { BoxIcon, CalendarIcon, MoonIcon, StarIcon } from '../icons';

export interface WhenChoice { label: string; icon: ReactNode; when: When }

/** The When shortcuts, in one order for the desktop picker and the phone sheet. */
export function whenChoices(todayIso: string): WhenChoice[] {
  const today = Temporal.PlainDate.from(todayIso);
  const d = (p: Temporal.PlainDate, evening = false): When => ({ kind: 'date', date: p.toString(), evening });
  const sat = today.add({ days: (6 - today.dayOfWeek + 7) % 7 || 7 });
  const mon = today.add({ days: 8 - today.dayOfWeek });
  return [
    { label: '오늘', icon: <StarIcon style={{ color: 'var(--star)' }} />, when: d(today) },
    { label: '오늘 저녁', icon: <MoonIcon style={{ color: 'var(--evening)' }} />, when: d(today, true) },
    { label: '내일', icon: <CalendarIcon style={{ color: 'var(--due)' }} />, when: d(today.add({ days: 1 })) },
    { label: '이번 주말', icon: <CalendarIcon />, when: d(sat) },
    { label: '다음 주', icon: <CalendarIcon />, when: d(mon) },
  ];
}
export const SOMEDAY: WhenChoice = { label: '언젠가', icon: <BoxIcon style={{ color: 'var(--someday)' }} />, when: { kind: 'someday' } };
