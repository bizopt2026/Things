import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { State, Todo } from '@todo/core';
import { BATCH, inArea, loadSolbox, memoItems, normalizeSolboxUrl, outgoing, pushOnce, saveSolbox, workAreaId } from '../src/sync/solbox';

const state = (over: Partial<State> = {}): State => ({
  areas: [{ id: 'work', title: '업무', order: 'a', tagIds: [] }, { id: 'home', title: '개인', order: 'b', tagIds: [] }],
  projects: [{ id: 'p1', title: '한빛병원 제안', notes: '', areaId: 'work', when: { kind: 'none' }, tagIds: [], status: 'open', order: 'a' },
    { id: 'p2', title: '이사', notes: '', areaId: 'home', when: { kind: 'none' }, tagIds: [], status: 'open', order: 'b' }],
  headings: [], todos: [], tags: [], events: [], blocks: [], external: [], ...over,
});
const todo = (over: Partial<Todo> = {}): Todo => ({
  id: 't1', title: '견적서 보내기', notes: '', location: { kind: 'project', projectId: 'p1' }, when: { kind: 'none' }, tagIds: [],
  checklist: [], reminders: [], status: 'open', order: 'a', links: [], ...over,
});

const memStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() }; };
beforeEach(() => { vi.stubGlobal('localStorage', memStore()); });

describe('work area', () => {
  it('defaults to the area titled 업무 and follows a chosen one', () => {
    expect(workAreaId(state(), null)).toBe('work');
    expect(workAreaId(state(), { areaId: 'home' })).toBe('home');
    expect(workAreaId(state(), { areaId: 'gone' })).toBe('work');
    expect(workAreaId(state({ areas: [] }), null)).toBeUndefined();
  });
  it('covers the area and its projects only', () => {
    const s = state();
    expect(inArea(todo(), s, 'work')).toBe(true);
    expect(inArea(todo({ location: { kind: 'area', areaId: 'work' } }), s, 'work')).toBe(true);
    expect(inArea(todo({ location: { kind: 'project', projectId: 'p2' } }), s, 'work')).toBe(false);
    expect(inArea(todo({ location: { kind: 'inbox' } }), s, 'work')).toBe(false);
  });
});

describe('memoItems / outgoing', () => {
  const s = state({ todos: [
    todo({ notes: '김과장', status: 'done', completedAt: '2026-12-08T09:30:00+09:00[Asia/Seoul]', checklist: [{ id: 'c', title: '단가', done: true, order: 'a' }] }),
    todo({ id: 't2', title: '회의', location: { kind: 'area', areaId: 'work' } }),
    todo({ id: 't3', title: '장보기', location: { kind: 'area', areaId: 'home' } }),
    todo({ id: 't4', title: '지운 것', trashedAt: '2026-12-08T00:00:00+00:00[UTC]' }),
  ] });
  it('lists every live work to-do, open or done, with where it lives', () => {
    const items = memoItems(s, 'work');
    expect(items.map((i) => i.id)).toEqual(['t1', 't2']);
    expect(items[0]).toEqual({ id: 't1', title: '견적서 보내기', notes: '김과장', area: '업무', project: '한빛병원 제안', status: 'done',
      completedAt: '2026-12-08T09:30:00+09:00[Asia/Seoul]', checklist: [{ title: '단가', done: true }], links: [] });
    expect(memoItems(s, undefined)).toEqual([]);
  });
  it('sends only what changed, and removals for what left', () => {
    const items = memoItems(s, 'work'); const it0 = items[0]!;
    const first = outgoing(items, {});
    expect(first.send.map((x) => x.id)).toEqual(['t1', 't2']);
    const sent = Object.fromEntries(Object.entries(first.sigs).map(([k, v]) => [k, v!]));
    expect(outgoing(items, sent).send).toEqual([]);
    const changed = outgoing([{ ...it0, title: '견적서 보내기 (수정)' }], { ...sent, gone: 'x' });
    expect(changed.send).toEqual([{ ...it0, title: '견적서 보내기 (수정)' }, { id: 't2', removed: true }, { id: 'gone', removed: true }]);
    expect(changed.sigs.t2).toBeNull();
  });
});

describe('pushOnce', () => {
  const s = state({ todos: Array.from({ length: BATCH + 5 }, (_, i) => todo({ id: `t${i}`, title: `일 ${i}` })) });
  it('does nothing without settings', async () => {
    const f = vi.fn();
    expect(await pushOnce(s, f as never)).toBe(0);
    expect(f).not.toHaveBeenCalled();
  });
  it('sends in batches with the key, then only changes', async () => {
    saveSolbox({ url: 'https://solbox.corp:8443', key: 'tz_abc' });
    const f = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    expect(await pushOnce(s, f as never)).toBe(BATCH + 5);
    expect(f).toHaveBeenCalledTimes(2);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://solbox.corp:8443/api/thingz/memos');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tz_abc');
    expect(JSON.parse(init.body as string).items).toHaveLength(BATCH);
    f.mockClear();
    expect(await pushOnce(s, f as never)).toBe(0);
    expect(f).not.toHaveBeenCalled();
    const fewer = { ...s, todos: s.todos.slice(1) };
    expect(await pushOnce(fewer, f as never)).toBe(1);
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).items).toEqual([{ id: 't0', removed: true }]);
  });
  it('keeps unsent changes after a failure and says why', async () => {
    saveSolbox({ url: 'https://solbox.corp:8443', key: 'tz_bad' });
    const bad = vi.fn(async () => new Response(JSON.stringify({ ok: false }), { status: 401 }));
    expect(await pushOnce(s, bad as never)).toBe(0);
    const offline = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    expect(await pushOnce(s, offline as never)).toBe(0);
    const ok = vi.fn(async () => new Response('{}', { status: 200 }));
    expect(await pushOnce(s, ok as never)).toBe(BATCH + 5); // nothing was marked sent
  });
  it('new settings send everything again', async () => {
    saveSolbox({ url: 'https://a', key: 'tz_1' });
    const ok = vi.fn(async () => new Response('{}', { status: 200 }));
    await pushOnce(s, ok as never);
    saveSolbox({ url: 'https://b', key: 'tz_2' });
    expect(loadSolbox()?.url).toBe('https://b');
    expect(await pushOnce(s, ok as never)).toBe(BATCH + 5);
  });
});

describe('normalizeSolboxUrl', () => {
  it('keeps http(s) origins and adds https to a bare host', () => {
    expect(normalizeSolboxUrl(' https://10.0.0.5:8443/ ')).toBe('https://10.0.0.5:8443');
    expect(normalizeSolboxUrl('solbox.corp')).toBe('https://solbox.corp');
    expect(normalizeSolboxUrl('ftp://x')).toBeNull();
    expect(normalizeSolboxUrl('')).toBeNull();
  });
});
