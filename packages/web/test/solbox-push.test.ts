import { describe, expect, it } from 'vitest';
import { Temporal } from '@js-temporal/polyfill';
import { emptyReplica, type State, type Todo } from '@todo/core';
import { outgoing, pushTarget, solboxItem } from '../src/sync/solboxPush';
import { isMeetingTitle } from '../src/sync/solbox';

const now = Temporal.Instant.from('2026-12-09T01:00:00Z');
const Z = (d: string) => `${d}T09:00:00+09:00[Asia/Seoul]`;
const todo = (id: string, extra: Partial<Todo> = {}): Todo => ({ id, title: id, notes: '', location: { kind: 'area', areaId: 'work' }, when: { kind: 'none' },
  tagIds: [], checklist: [], reminders: [], status: 'open', order: 'a0', links: [], ...extra });
const base = (todos: Todo[]): State => ({
  ...emptyReplica().state,
  areas: [{ id: 'work', title: '업무', order: 'a0', tagIds: [] }, { id: 'home', title: '개인', order: 'a1', tagIds: [] }],
  projects: [{ id: 'p', title: '견적', notes: '', areaId: 'work', when: { kind: 'none' }, tagIds: [], status: 'open', order: 'a0' }],
  todos,
});
const settings = { url: 'https://solbox:8443', key: 'tz_abc' };
const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();

describe('SolBox memo push', () => {
  it('sends work-area to-dos (area or its projects) in the shape SolBox reads', () => {
    const s = base([
      todo('a', { notes: '메모', checklist: [{ id: 'c', title: '항목', done: true, order: 'a0' }], links: [{ url: 'https://x.y', title: 'X' }] }),
      todo('b', { location: { kind: 'project', projectId: 'p' }, status: 'done', completedAt: Z('2026-12-08') }),
      todo('home', { location: { kind: 'area', areaId: 'home' } }), todo('inbox', { location: { kind: 'inbox' } }),
      todo('trashed', { trashedAt: Z('2026-12-08') }),
    ]);
    const { items } = outgoing(s, settings, {}, now);
    expect(ids(items)).toEqual(['a', 'b']);
    expect(items.find((x) => x.id === 'a')).toEqual({ id: 'a', title: 'a', notes: '메모', checklist: [{ title: '항목', done: true }], links: [{ url: 'https://x.y', title: 'X' }],
      area: '업무', project: '', status: 'open' });
    expect(items.find((x) => x.id === 'b')).toMatchObject({ area: '업무', project: '견적', status: 'done', completedAt: Z('2026-12-08') });
  });

  it('sends only what changed, and marks sent ones that left the work area as removed', () => {
    const s = base([todo('same'), todo('edited', { title: '새 제목' }), todo('moved', { location: { kind: 'inbox' } })]);
    const sent = { same: JSON.stringify(solboxItem(s.todos[0]!, s)), edited: '{"old":1}', moved: '{}', gone: '{}' };
    const { items, prints } = outgoing(s, settings, sent, now);
    expect(ids(items)).toEqual(['edited', 'gone', 'moved']);
    expect(items.find((x) => x.id === 'gone')).toEqual({ id: 'gone', removed: true });
    expect(prints).toMatchObject({ gone: null, moved: null });
    expect(prints.edited).toContain('새 제목');
  });

  it('leaves long-finished to-dos out the first time, but keeps updating ones already sent', () => {
    const s = base([todo('old', { status: 'done', completedAt: Z('2026-10-01') }), todo('oldSent', { status: 'done', completedAt: Z('2026-10-01'), title: '고침' }),
      todo('canceled', { status: 'canceled' }), todo('recent', { status: 'done', completedAt: Z('2026-12-01') })]);
    const { items } = outgoing(s, settings, { oldSent: '{}' }, now);
    expect(ids(items)).toEqual(['oldSent', 'recent']);
  });

  it('honours the work area chosen in settings, and sends nothing without one', () => {
    const s = base([todo('w'), todo('h', { location: { kind: 'area', areaId: 'home' } })]);
    expect(ids(outgoing(s, { ...settings, areaId: 'home' }, {}, now).items)).toEqual(['h']);
    expect(outgoing({ ...s, areas: [] }, settings, {}, now).items).toEqual([]);
  });

  it('is on only with both an address and a key', () => {
    expect(pushTarget(null)).toBeNull();
    expect(pushTarget({ url: 'https://solbox:8443' })).toBeNull();
    expect(pushTarget({ url: 'https://solbox:8443/', key: 'tz_abc' })).toMatchObject({ base: 'https://solbox:8443', key: 'tz_abc' });
  });
});

describe('meeting transcripts ([회의])', () => {
  it('isMeetingTitle reads the [회의] prefix only at the start', () => {
    expect(isMeetingTitle('[회의] 2026-12-09 14:30')).toBe(true);
    expect(isMeetingTitle('  [회의]x')).toBe(true);
    expect(isMeetingTitle('회의')).toBe(false);
    expect(isMeetingTitle('x [회의]')).toBe(false);
  });
  it('a never-sent [회의] to-do finished 30 days ago is still sent; other old finished to-dos stay out', () => {
    const s = base([
      todo('m', { title: '[회의] 2026-11-09 14:30', notes: '전사', status: 'done', completedAt: Z('2026-11-09') }),
      todo('old', { status: 'done', completedAt: Z('2026-11-09') }),
    ]);
    expect(ids(outgoing(s, settings, {}, now).items)).toEqual(['m']);
  });
});
