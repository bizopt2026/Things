import { Temporal } from '@js-temporal/polyfill';
import { isInbox, isToday, isAnytime, isSomeday, logbook, isTrashed, trash } from '../src/lists';
import { buildUpcoming } from '../src/views';
import { dueAlerts } from '../src/alerts';
import { ctx, todo, state, day } from './fixtures';

const T = '2026-12-06T10:00:00+09:00[Asia/Seoul]';

test('a trashed to-do leaves every list and the logbook, and shows in Trash', () => {
  const a = todo({ location: { kind: 'inbox' }, trashedAt: T });
  const b = todo({ when: day('2026-12-06'), trashedAt: T });
  const c = todo({ when: { kind: 'someday' }, trashedAt: T });
  const d = todo({ status: 'done', completedAt: T, trashedAt: T });
  const s = state({ todos: [a, b, c, d] });
  expect(isInbox(a, s, ctx)).toBe(false);
  expect(isToday(b, s, ctx)).toBe(false);
  expect(isAnytime(b, s, ctx)).toBe(false);
  expect(isSomeday(c, s, ctx)).toBe(false);
  expect(logbook(s)).toEqual([]);
  expect(isTrashed(a)).toBe(true);
  expect(trash(s).map((t) => t.id).sort()).toEqual([a.id, b.id, c.id, d.id].sort());
});

test('upcoming and alerts skip trashed to-dos', () => {
  const t = todo({ when: day('2026-12-08'), deadline: { kind: 'at', at: '2026-12-08T15:00:00+09:00[Asia/Seoul]' },
    reminders: ['2026-12-08T14:00:00+09:00[Asia/Seoul]'], trashedAt: T });
  const s = state({ todos: [t] });
  expect(buildUpcoming(s, ctx, 7)).toEqual([]);
  const I = (x: string) => Temporal.ZonedDateTime.from(`${x}+09:00[Asia/Seoul]`).toInstant();
  expect(dueAlerts(s, I('2026-12-08T13:59:00'), I('2026-12-08T14:00:00'))).toEqual([]);
});
