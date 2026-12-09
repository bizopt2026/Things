import { describe, expect, test } from 'vitest';
import { emptyReplica, type CalendarEvent, type State } from '@todo/core';
import { desktopWanted } from '../src/sync/desktopOutlook';

const Z = (s: string) => `${s}:00+09:00[Asia/Seoul]`;
const ev = (id: string, start: string, end: string, extra: Partial<CalendarEvent> = {}): CalendarEvent =>
  ({ id, title: '치과', start: Z(start), end: Z(end), allDay: false, notes: '사적인 메모', location: '강남', alertMinutes: null, outlookBusy: 'auto', areaId: 'work', ...extra });
/** The 업무 area: only its items are mirrored to Outlook. */
const state = (p: Partial<State>): State => ({ ...emptyReplica().state, areas: [{ id: 'work', title: '업무', order: 'a0', tagIds: [] }], ...p });
const settings = { workHours: { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }, busySubject: '바쁨' };

describe('desktop Outlook busy list', () => {
  test('work-hours events become UTC slots with stable keys; evenings and private details are left out', () => {
    const s = state({ events: [ev('a', '2026-12-08T10:00', '2026-12-08T11:30'), ev('b', '2026-12-08T20:00', '2026-12-08T21:00')] });
    const out = desktopWanted(s, settings, 'Asia/Seoul', '2026-12-08');
    expect(out).toEqual([{ key: 'event:a', start: '2026-12-08T01:00:00Z', end: '2026-12-08T02:30:00Z', endMs: Date.parse('2026-12-08T02:30:00Z') }]);
    expect(JSON.stringify(out)).not.toMatch(/치과|강남|메모/);
  });

  test('looks 60 days ahead and no further', () => {
    const s = state({ events: [ev('in', '2027-02-05T10:00', '2027-02-05T11:00'), ev('out', '2027-02-08T10:00', '2027-02-08T11:00')] });
    expect(desktopWanted(s, settings, 'Asia/Seoul', '2026-12-08').map((w) => w.key)).toEqual(['event:in']);
  });
});
