import { describe, expect, test } from 'vitest';
import type { CalendarEvent, State, TimeBlock, Todo, WorkHours } from '@todo/core';
import { emptyReplica } from '@todo/core';
import { openDb } from '../src/nodeDb';
import { createHub } from '../src/hub';
import { graphClient, GraphNotFound, type BusyBody, type GraphClient } from '../src/outlook/graph';
import { reconcileBusy, wantedBusy } from '../src/outlook/busy';
import { createOutlookSync, ensureOutlookTables, saveConn } from '../src/outlook/routes';
import { sealToken } from '../src/outlook/crypto';

const Z = (s: string) => `${s}:00+09:00[Asia/Seoul]`;
const wh: WorkHours = { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', zone: 'Asia/Seoul' };
const ev = (id: string, start: string, end: string, extra: Partial<CalendarEvent> = {}): CalendarEvent =>
  ({ id, title: '치과 비밀', start: Z(start), end: Z(end), allDay: false, notes: '사적인 메모', location: '강남', alertMinutes: 10, outlookBusy: 'auto', areaId: 'work', ...extra });
/** The 업무 area: only its items are mirrored to Outlook. */
const state = (p: Partial<State>): State => ({ ...emptyReplica().state, areas: [{ id: 'work', title: '업무', order: 'a0', tagIds: [] }], ...p });
const todo = (id: string, extra: Partial<Todo> = {}): Todo => ({ id, title: '보고서', notes: '', location: { kind: 'area', areaId: 'work' }, when: { kind: 'none' }, tagIds: [], checklist: [], reminders: [], status: 'open', order: 'a0', links: [], ...extra });

/** A fake Graph that keeps events in memory and records every write. */
function fakeGraph() {
  const events = new Map<string, BusyBody>(); const calls: string[] = []; let n = 0;
  const g: GraphClient = {
    calendarView: async () => [],
    async createEvent(b) { const id = `g${++n}`; events.set(id, b); calls.push(`create ${b.start}`); return { id }; },
    async updateEvent(id, b) { calls.push(`update ${id} ${b.start}`); if (!events.has(id)) throw new GraphNotFound(id); events.set(id, b); },
    async deleteEvent(id) { calls.push(`delete ${id}`); if (!events.delete(id)) throw new GraphNotFound(id); },
  };
  return { g, events, calls };
}
const db = () => { const d = openDb(':memory:'); ensureOutlookTables(d); return d; };
const window = ['2026-12-01', '2026-12-31'] as const;

describe('busy mirroring', () => {
  test('a work-hours event is wanted; an evening one is not; on/off override', () => {
    const s = state({ events: [ev('a', '2026-12-07T10:00', '2026-12-07T11:00'), ev('b', '2026-12-07T19:00', '2026-12-07T20:00'),
      ev('c', '2026-12-07T19:00', '2026-12-07T20:00', { outlookBusy: 'on' }), ev('d', '2026-12-08T10:00', '2026-12-08T11:00', { outlookBusy: 'off' })] });
    expect(wantedBusy(s, wh, ...window).map((w) => w.key).sort()).toEqual(['event:a', 'event:c']);
  });

  test('repeating events produce one busy entry per occurrence in the window', () => {
    const s = state({ events: [ev('r', '2026-12-07T10:00', '2026-12-07T11:00', { repeat: { freq: 'weekly', interval: 1 } })] });
    expect(wantedBusy(s, wh, ...window).map((w) => w.start)).toEqual([Z('2026-12-07T10:00'), Z('2026-12-14T10:00'), Z('2026-12-21T10:00'), Z('2026-12-28T10:00')]);
  });

  test('trashed events and trashed blocks are not wanted', () => {
    const b1: TimeBlock = { id: 'b1', todoId: 't1', start: Z('2026-12-07T14:00'), end: Z('2026-12-07T15:00'), trashedAt: Z('2026-12-06T10:00') };
    const s = state({ todos: [todo('t1')], blocks: [b1], events: [ev('a', '2026-12-07T10:00', '2026-12-07T11:00', { trashedAt: Z('2026-12-06T10:00') })] });
    expect(wantedBusy(s, wh, ...window)).toEqual([]);
  });

  test('a time block during work hours is wanted unless its to-do is trashed', () => {
    const b1: TimeBlock = { id: 'b1', todoId: 't1', start: Z('2026-12-07T14:00'), end: Z('2026-12-07T15:00') };
    const b2: TimeBlock = { id: 'b2', todoId: 't2', start: Z('2026-12-07T14:00'), end: Z('2026-12-07T15:00') };
    const s = state({ todos: [todo('t1'), todo('t2', { trashedAt: Z('2026-12-06T10:00') })], blocks: [b1, b2] });
    expect(wantedBusy(s, wh, ...window).map((w) => w.key)).toEqual(['block:b1']);
  });

  test('only 업무 items are wanted: personal events and to-dos stay off Outlook unless set to always', () => {
    const blk = (id: string, todoId: string): TimeBlock => ({ id, todoId, start: Z('2026-12-07T14:00'), end: Z('2026-12-07T15:00') });
    const s = state({
      projects: [{ id: 'p', title: '보고', notes: '', areaId: 'work', when: { kind: 'none' }, tagIds: [], status: 'open', order: 'a0' }],
      events: [ev('work', '2026-12-07T10:00', '2026-12-07T11:00'), ev('personal', '2026-12-07T10:00', '2026-12-07T11:00', { areaId: undefined }),
        ev('home', '2026-12-07T10:00', '2026-12-07T11:00', { areaId: 'home' }), ev('forced', '2026-12-07T10:00', '2026-12-07T11:00', { areaId: undefined, outlookBusy: 'on' })],
      todos: [todo('inArea'), todo('inProject', { location: { kind: 'project', projectId: 'p' } }), todo('inbox', { location: { kind: 'inbox' } }),
        todo('home', { location: { kind: 'area', areaId: 'home' } })],
      blocks: [blk('b1', 'inArea'), blk('b2', 'inProject'), blk('b3', 'inbox'), blk('b4', 'home')],
    });
    s.areas.push({ id: 'home', title: '개인', order: 'a1', tagIds: [] });
    expect(wantedBusy(s, wh, ...window).map((w) => w.key).sort()).toEqual(['block:b1', 'block:b2', 'event:forced', 'event:work']);
    // Without an area titled 업무 nothing is "auto" busy.
    expect(wantedBusy({ ...s, areas: [] }, wh, ...window).map((w) => w.key)).toEqual(['event:forced']);
  });

  test('reconcile creates, moves and deletes Outlook events to match', async () => {
    const d = db(); const f = fakeGraph();
    const w1 = { key: 'event:a:1', start: Z('2026-12-07T10:00'), end: Z('2026-12-07T11:00') };
    expect(await reconcileBusy(d, f.g, [w1], '바쁨')).toEqual({ created: 1, updated: 0, deleted: 0 });
    expect([...f.events.values()][0]).toEqual({ subject: '바쁨', start: '2026-12-07T01:00:00', end: '2026-12-07T02:00:00' });
    expect(await reconcileBusy(d, f.g, [w1], '바쁨')).toEqual({ created: 0, updated: 0, deleted: 0 });
    const moved = { ...w1, start: Z('2026-12-07T13:00'), end: Z('2026-12-07T14:00') };
    expect(await reconcileBusy(d, f.g, [moved], '바쁨')).toEqual({ created: 0, updated: 1, deleted: 0 });
    expect(await reconcileBusy(d, f.g, [], '바쁨')).toEqual({ created: 0, updated: 0, deleted: 1 });
    expect(f.events.size).toBe(0);
  });

  test('an event the user deleted in Outlook is remembered and never recreated', async () => {
    const d = db(); const f = fakeGraph();
    const w1 = { key: 'event:a:1', start: Z('2026-12-07T10:00'), end: Z('2026-12-07T11:00') };
    await reconcileBusy(d, f.g, [w1], '바쁨');
    f.events.clear(); // deleted by the user in Outlook
    const moved = { ...w1, start: Z('2026-12-07T13:00') };
    await reconcileBusy(d, f.g, [moved], '바쁨');
    await reconcileBusy(d, f.g, [moved], '바쁨');
    expect(f.calls.filter((c) => c.startsWith('create'))).toHaveLength(1);
    expect(f.events.size).toBe(0);
  });

  test('the Graph request body never carries the real title, location or notes', async () => {
    const bodies: string[] = [];
    const fetchImpl = (async (_u: string | URL | Request, init?: RequestInit) => { bodies.push(String(init?.body ?? '')); return Response.json({ id: 'x' }); }) as typeof fetch;
    const g = graphClient(async () => 'token', fetchImpl);
    const s = state({ events: [ev('a', '2026-12-07T10:00', '2026-12-07T11:00')] });
    await reconcileBusy(db(), g, wantedBusy(s, wh, ...window), '바쁨');
    expect(bodies).toHaveLength(1);
    const body = JSON.parse(bodies[0]!);
    expect(body).toMatchObject({ subject: '바쁨', sensitivity: 'private', showAs: 'busy', body: { content: '' }, location: { displayName: '' } });
    expect(bodies[0]).not.toMatch(/치과|강남|사적인/);
  });

  test('level 2 and 3 never write to Graph', async () => {
    const d = openDb(':memory:'); const hub = createHub(d);
    const calls: string[] = [];
    const fetchImpl = (async (u: string | URL | Request, init?: RequestInit) => { calls.push(`${init?.method ?? 'GET'} ${u}`); return Response.json({ value: [] }); }) as typeof fetch;
    const deps = { db: d, hub, adminSecret: 'admin-secret-0123456789', fetchImpl, now: () => Date.parse('2026-12-07T00:00:00Z'), zone: 'Asia/Seoul',
      cfg: { clientId: 'c', tenant: 'organizations', redirectUri: 'https://x/cb' } };
    hub.append('pc', [{ kind: 'put', collection: 'events', id: 'a', hlc: '000001000000000-00000-pc', fields: { ...ev('a', '2026-12-07T10:00', '2026-12-07T11:00') } }]);
    saveConn(d, { level: 2, status: 'ok', sealed: sealToken(deps.adminSecret, { access: 'a', refresh: 'r', expiresAt: Date.parse('2027-01-01'), scope: 'Calendars.Read' }) });
    const sync = createOutlookSync(deps);
    expect(await sync.reconcileNow()).toBeNull();
    expect(calls.filter((c) => !c.startsWith('GET'))).toEqual([]);
  });
});
