import { describe, expect, it } from 'vitest';
import type { State, Todo } from '@todo/core';
import { inArea, normalizeSolboxUrl, solboxLink, solboxText, TEXT_LIMIT, workAreaId } from '../src/sync/solbox';

const ZONE = 'Asia/Seoul';
const state = (over: Partial<State> = {}): State => ({
  areas: [{ id: 'work', title: '업무', order: 'a', tagIds: [] }, { id: 'home', title: '개인', order: 'b', tagIds: [] }],
  projects: [{ id: 'p1', title: '한빛병원 제안', notes: '', areaId: 'work', when: { kind: 'none' }, tagIds: [], status: 'open', order: 'a' },
    { id: 'p2', title: '이사', notes: '', areaId: 'home', when: { kind: 'none' }, tagIds: [], status: 'open', order: 'b' }],
  headings: [], todos: [], tags: [], events: [], blocks: [], external: [], ...over,
});
const todo = (over: Partial<Todo> = {}): Todo => ({
  id: 't1', title: '견적서 보내기', notes: '', location: { kind: 'project', projectId: 'p1' }, when: { kind: 'none' }, tagIds: [],
  checklist: [], reminders: [], status: 'done', completedAt: '2026-12-08T00:30:00+00:00[UTC]', order: 'a', links: [], ...over,
});
const SET = { url: 'https://solbox.local:8443/' };

describe('work area', () => {
  it('defaults to the area titled 업무 and follows a chosen one', () => {
    expect(workAreaId(state(), SET)).toBe('work');
    expect(workAreaId(state(), { ...SET, areaId: 'home' })).toBe('home');
    expect(workAreaId(state(), { ...SET, areaId: 'gone' })).toBe('work');
    expect(workAreaId(state({ areas: [] }), SET)).toBeUndefined();
  });
  it('covers the area and its projects only', () => {
    const s = state();
    expect(inArea(todo(), s, 'work')).toBe(true);
    expect(inArea(todo({ location: { kind: 'area', areaId: 'work' } }), s, 'work')).toBe(true);
    expect(inArea(todo({ location: { kind: 'project', projectId: 'p2' } }), s, 'work')).toBe(false);
    expect(inArea(todo({ location: { kind: 'inbox' } }), s, 'work')).toBe(false);
  });
});

describe('solboxLink', () => {
  it('opens the memo page with the text for a finished work to-do', () => {
    const url = new URL(solboxLink(todo({ notes: '김과장 메일로', checklist: [{ id: 'c', title: '단가 확인', done: true, order: 'a' }] }), state(), SET, ZONE)!);
    expect(url.origin + url.pathname).toBe('https://solbox.local:8443/activities/new');
    expect(url.searchParams.get('text')).toBe('견적서 보내기\n프로젝트: 한빛병원 제안\n완료: 2026-12-08\n\n김과장 메일로\n\n[x] 단가 확인');
  });
  it('is null for open, personal, unconfigured or trashed to-dos', () => {
    expect(solboxLink(todo({ status: 'open' }), state(), SET, ZONE)).toBeNull();
    expect(solboxLink(todo({ location: { kind: 'project', projectId: 'p2' } }), state(), SET, ZONE)).toBeNull();
    expect(solboxLink(todo(), state(), null, ZONE)).toBeNull();
    expect(solboxLink(todo({ trashedAt: '2026-12-08T01:00:00+00:00[UTC]' }), state(), SET, ZONE)).toBeNull();
    expect(solboxLink(todo(), state(), { url: 'javascript:alert(1)' }, ZONE)).toBeNull();
  });
  it('caps the text at the length SolBox reads', () => {
    expect(solboxText(todo({ notes: '가'.repeat(10_000) }), state(), ZONE)).toHaveLength(TEXT_LIMIT);
  });
});

describe('normalizeSolboxUrl', () => {
  it('keeps http(s) origins and adds https to a bare host', () => {
    expect(normalizeSolboxUrl(' https://10.0.0.5:8443/ ')).toBe('https://10.0.0.5:8443');
    expect(normalizeSolboxUrl('solbox.corp')).toBe('https://solbox.corp');
    expect(normalizeSolboxUrl('http://pc-01:8000/solbox/')).toBe('http://pc-01:8000/solbox');
    expect(normalizeSolboxUrl('ftp://x')).toBeNull();
    expect(normalizeSolboxUrl('')).toBeNull();
  });
});
