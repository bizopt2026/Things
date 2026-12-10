import { Temporal } from '@js-temporal/polyfill';
import { emptyReplica } from '../src/sync/replica';
import { buildToday, itemsOn } from '../src/views';
import type { CalendarEvent, State } from '../src/model';

const zone = 'Asia/Seoul';
const at = (day: string, h: number) => Temporal.PlainDate.from(day).toZonedDateTime({ timeZone: zone, plainTime: { hour: h } }).toString();
function stateWith(n: number): State {
  const s = emptyReplica().state;
  const base = Temporal.PlainDate.from('2026-12-10');
  for (let i = 0; i < n; i++) {
    const day = base.add({ days: (i % 240) - 180 }).toString();
    const ev: CalendarEvent = { id: `e${i}`, title: `회의 ${i}`, notes: '', start: at(day, 9 + (i % 8)), end: at(day, 10 + (i % 8)), allDay: false, alertMinutes: null, outlookBusy: 'auto' };
    if (i % 50 === 0) ev.repeat = { freq: 'weekly', interval: 1 };
    s.events.push(ev);
  }
  return s;
}

test('today with 2000 events: one fresh build stays fast (each change rebuilds it)', () => {
  const s = stateWith(2000);
  const ctx = { now: Temporal.Instant.from('2026-12-10T03:00:00Z'), zone };
  buildToday(s, ctx); // parses each time once
  const t0 = performance.now();
  for (let i = 0; i < 5; i++) buildToday({ ...s, events: [...s.events] }, ctx);
  expect((performance.now() - t0) / 5).toBeLessThan(40);
});

test('itemsOn finds one-off events on the day and repeating ones on later days', () => {
  const s = stateWith(2000);
  const items = itemsOn(s, '2026-12-10', zone);
  const oneOff = s.events.filter((e) => !e.repeat && e.start.startsWith('2026-12-10'));
  expect(items.filter((i) => i.kind === 'event' && !i.event.repeat).map((i) => i.kind === 'event' && i.event.id).sort())
    .toEqual(oneOff.map((e) => e.id).sort());
  // A weekly series started weeks ago appears on its weekday.
  const weekly = s.events.find((e) => e.repeat && e.start < '2026-12-01')!;
  const wd = Temporal.ZonedDateTime.from(weekly.start).toPlainDate();
  const later = wd.add({ weeks: 4 }).toString();
  expect(itemsOn(s, later, zone).some((i) => i.kind === 'event' && i.event.id === weekly.id)).toBe(true);
  // Starts in order.
  const starts = items.map((i) => (i.kind === 'event' ? Temporal.ZonedDateTime.from(i.start).epochMilliseconds : 0));
  expect(starts).toEqual([...starts].sort((a, b) => a - b));
});
