import { describe, expect, it } from 'vitest';
import { Temporal } from '@js-temporal/polyfill';
import { emptyReplica, type State } from '@todo/core';
import { interpret, rangeKey } from '../src/ui/quick/interpret';
import { findPlace, placeSuggestions, placesOf } from '../src/ui/quick/place';

const ctx = { now: Temporal.Instant.from('2026-12-07T01:00:00Z'), zone: 'Asia/Seoul' }; // Mon 10:00 KST
const s: State = {
  ...emptyReplica().state,
  areas: [{ id: 'work', title: '업무', order: 'a0', tagIds: [] }, { id: 'old', title: '옛 영역', order: 'a1', tagIds: [], trashedAt: '2026-12-01T00:00:00+09:00[Asia/Seoul]' }],
  projects: [
    { id: 'p', title: '업무 지원', notes: '', areaId: 'work', when: { kind: 'none' }, tagIds: [], status: 'open', order: 'a0' },
    { id: 'q', title: 'Launch', notes: '', when: { kind: 'none' }, tagIds: [], status: 'open', order: 'a1' },
    { id: 'done', title: '끝난 일', notes: '', when: { kind: 'none' }, tagIds: [], status: 'done', order: 'a2' },
  ],
};
const places = placesOf(s);

describe('#place in quick entry', () => {
  it('files the item in the named area and drops #업무 from the title', () => {
    const it_ = interpret('보고서 작성 #업무', new Set(), null, ctx, places);
    expect(it_.title).toBe('보고서 작성');
    expect(it_.place?.location).toEqual({ kind: 'area', areaId: 'work' });
    expect(it_.spans).toEqual([{ start: 7, end: 10 }]);
    expect(it_.dated).toBe(false);
  });
  it('works anywhere in the line, next to a date', () => {
    const it_ = interpret('#업무 내일 보고서', new Set(), null, ctx, places);
    expect(it_.title).toBe('보고서');
    expect(it_.place?.areaId).toBe('work');
    expect(it_.when).toEqual({ kind: 'date', date: '2026-12-08', evening: false });
  });
  it('prefers the longest title, and a project carries its area', () => {
    const m = findPlace('메일 #업무 지원', places)!;
    expect(m.location).toEqual({ kind: 'project', projectId: 'p' });
    expect(m.areaId).toBe('work');
  });
  it('ignores case, needs whole words, and skips trashed areas and finished projects', () => {
    expect(findPlace('#launch 준비', places)?.location).toEqual({ kind: 'project', projectId: 'q' });
    expect(findPlace('#업무용 노트북', places)).toBeNull();
    expect(findPlace('a#업무', places)).toBeNull();
    expect(findPlace('#옛 영역', places)).toBeNull();
    expect(findPlace('#끝난 일', places)).toBeNull();
  });
  it('an unknown #word stays in the title', () => {
    const it_ = interpret('#회의 준비', new Set(), null, ctx, places);
    expect(it_.place).toBeUndefined();
    expect(it_.title).toBe('#회의 준비');
  });
  it('clicking the mark keeps #업무 as plain text', () => {
    const text = '보고서 #업무';
    const it_ = interpret(text, new Set([rangeKey(text, { start: 4, end: 7 })]), null, ctx, places);
    expect(it_.place).toBeUndefined();
    expect(it_.title).toBe('보고서 #업무');
  });
  it('suggests places while a # word is being typed', () => {
    expect(placeSuggestions('보고서 #업', places)?.places.map((p) => p.title)).toEqual(['업무', '업무 지원']);
    expect(placeSuggestions('보고서 #업', places)?.from).toBe(4);
    expect(placeSuggestions('보고서 #업무', places)?.places.map((p) => p.title)).toEqual(['업무', '업무 지원']);
    expect(placeSuggestions('보고서 #업무 지원', places)).toBeNull();
    expect(placeSuggestions('보고서 #업무 ', places)).toBeNull();
    expect(placeSuggestions('보고서 #없는', places)).toBeNull();
    expect(placeSuggestions('보고서', places)).toBeNull();
  });
});
