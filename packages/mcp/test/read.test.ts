import { emptyReplica, type State } from '@todo/core';
import { listNames, listTodos, searchTodos, similar, todaySummary, todoDetail, findTodo } from '../src/read';
import { ctxAt, todo } from './helpers';

const c = ctxAt(); // Friday 2026-12-11 10:00 Seoul; this week ends Sunday 12/13

function state(): State {
  const s = emptyReplica().state;
  s.areas = [{ id: 'area-work', title: '업무', order: 'a0', tagIds: ['tag-co'] }];
  s.projects = [{ id: 'proj-rep', title: '연말 보고', notes: '', areaId: 'area-work', when: { kind: 'none' }, tagIds: [], status: 'open', order: 'a0' }];
  s.tags = [
    { id: 'tag-co', title: '회사' }, { id: 'tag-mt', title: '회의', parentId: 'tag-co' }, { id: 'tag-home', title: '집' },
    { id: 'tag-old', title: '예전', trashedAt: '2026-12-01T00:00:00+09:00[Asia/Seoul]' },
  ];
  s.todos = [
    todo('t-today', '오늘 할 일', { when: { kind: 'date', date: '2026-12-11', evening: false }, tagIds: ['tag-home'] }),
    todo('t-evening', '저녁 할 일', { when: { kind: 'date', date: '2026-12-11', evening: true }, order: 'a0' }),
    todo('t-over', '지난 마감', { deadline: { kind: 'date', date: '2026-12-09' }, location: { kind: 'project', projectId: 'proj-rep' } }),
    todo('t-dtoday', '오늘 마감', { deadline: { kind: 'at', at: '2026-12-11T18:00:00+09:00[Asia/Seoul]' } }),
    todo('t-sun', '일요일 마감', { deadline: { kind: 'date', date: '2026-12-13' }, tagIds: ['tag-mt'], notes: '분기 실적 정리' }),
    todo('t-next', '다음주 마감', { deadline: { kind: 'date', date: '2026-12-16' } }),
    todo('t-far', '먼 마감', { deadline: { kind: 'date', date: '2027-01-30' } }),
    todo('t-done', '끝난 일', { status: 'done', completedAt: '2026-12-10T09:00:00+09:00[Asia/Seoul]' }),
    todo('t-trash', '버린 일', { trashedAt: '2026-12-10T09:00:00+09:00[Asia/Seoul]', when: { kind: 'date', date: '2026-12-11', evening: false } }),
    todo('t-area', '업무 영역 일', { location: { kind: 'area', areaId: 'area-work' }, checklist: [{ id: 'c1', title: '실적 표', done: true, order: 'a' }] }),
  ];
  return s;
}

describe('list_todos views', () => {
  it('today: the app Today rules (date or deadline today or earlier), evening last, trash excluded', () => {
    const out = listTodos(state(), c, { view: 'today' });
    expect(out).toMatch(/^오늘: 4건/);
    const order = ['오늘 할 일', '지난 마감', '오늘 마감', '저녁 할 일'].map((t) => out.indexOf(`• ${t}`));
    expect(order.every((i) => i > 0)).toBe(true);
    expect(order[3]).toBe(Math.max(...order));
    expect(out).not.toContain('버린 일');
  });
  it('due_soon: deadlines from today through N days, soonest first, overdue excluded', () => {
    const out = listTodos(state(), c, { view: 'due_soon' });
    expect(out).toMatch(/^마감 임박 \(7일 이내\): 3건/);
    expect(out.indexOf('오늘 마감')).toBeLessThan(out.indexOf('일요일 마감'));
    expect(out.indexOf('일요일 마감')).toBeLessThan(out.indexOf('다음주 마감'));
    expect(out).not.toContain('지난 마감 —');
    expect(listTodos(state(), c, { view: 'due_soon', days: 60 })).toContain('먼 마감 — 마감 2027-01-30(토)');
  });
  it('overdue and done', () => {
    expect(listTodos(state(), c, { view: 'overdue' })).toBe('지난 마감: 1건\n• 지난 마감 — 마감 12/9(수) (지남) · 업무 › 연말 보고 [t-over]');
    expect(listTodos(state(), c, { view: 'done' })).toBe('완료 기록: 1건\n• 끝난 일 — 완료 12/10(목) · 수신함 [t-done]');
  });
  it('tag filter includes child tags and tags inherited from the area', () => {
    const out = listTodos(state(), c, { view: 'due_soon', days: 60, tag: '회사' });
    expect(out).toContain('일요일 마감'); // #회의 is a child of #회사
    expect(out).not.toContain('다음주 마감');
    expect(listTodos(state(), c, { view: 'overdue', tag: '회사' })).toContain('지난 마감'); // project in 업무, area tagged #회사
  });
  it('area and project filters', () => {
    expect(listTodos(state(), c, { view: 'overdue', area: '업무' })).toMatch(/^지난 마감 · 영역 업무: 1건\n• 지난 마감/);
    expect(listTodos(state(), c, { view: 'today', area: '업무' })).not.toContain('오늘 할 일 —');
    expect(listTodos(state(), c, { view: 'today', project: '연말 보고' })).toMatch(/^오늘 · 프로젝트 연말 보고: 1건/);
  });
  it('unknown tag: error with similar names; trashed tags are not offered', () => {
    expect(() => listTodos(state(), c, { view: 'today', tag: '회이' })).toThrow(/"회이" 태그이\(가\) 없습니다. 비슷한 이름: .*회의/);
    expect(() => listTodos(state(), c, { view: 'today', tag: '예전' })).toThrow(/없습니다/);
  });
  it('limits to 20 by default and says how many more', () => {
    const s = state();
    s.todos = Array.from({ length: 25 }, (_, i) => todo(`bulk-${String(i).padStart(2, '0')}`, `할 일 ${i}`, { when: { kind: 'date', date: '2026-12-11', evening: false } }));
    const out = listTodos(s, c, { view: 'today' });
    expect(out.split('\n').filter((l) => l.startsWith('• '))).toHaveLength(20);
    expect(out).toContain('… 외 5건');
    expect(listTodos(s, c, { view: 'today', limit: 3 }).split('\n').filter((l) => l.startsWith('• '))).toHaveLength(3);
    expect(listTodos(s, c, { view: 'today', limit: 1000 })).not.toContain('외');
  });
});

describe('search_todos', () => {
  it('searches title, notes and checklist; open only unless include_done; never trash', () => {
    const hit = searchTodos(state(), c, '실적');
    expect(hit).toMatch(/^"실적" 검색: 2건/);
    expect(hit).toContain('• 일요일 마감'); // notes
    expect(hit).toContain('• 업무 영역 일'); // checklist
    expect(searchTodos(state(), c, '일')).not.toContain('끝난 일');
    expect(searchTodos(state(), c, '끝난', { includeDone: true })).toContain('끝난 일');
    expect(searchTodos(state(), c, '버린', { includeDone: true })).toContain('0건');
    expect(searchTodos(state(), c, '분기 정리')).toContain('1건');
    expect(() => searchTodos(state(), c, '  ')).toThrow();
  });
});

describe('get_todo', () => {
  it('finds by id prefix and shows the details', () => {
    const s = state();
    const out = todoDetail(findTodo(s, 't-sun'), s, c);
    expect(out).toContain('일요일 마감 [t-sun]');
    expect(out).toContain('마감: 12/13(일)');
    expect(out).toContain('태그: #회의');
    expect(out).toContain('메모:\n분기 실적 정리');
    expect(todoDetail(findTodo(s, 't-are'), s, c)).toMatch(/태그: #회사\(상속\)[\s\S]*체크리스트 \(1\/1\):\n  ☑ 실적 표/);
  });
  it('rejects short, unknown and ambiguous ids', () => {
    expect(() => findTodo(state(), 't-')).toThrow(/8자리/);
    expect(() => findTodo(state(), 'zzzz')).toThrow(/없습니다/);
    const s = state();
    s.todos.push(todo('abcd-1', '하나'), todo('abcd-2', '둘'));
    expect(() => findTodo(s, 'abcd')).toThrow(/여러 개/);
    expect(findTodo(s, '[abcd-2]').title).toBe('둘');
  });
});

describe('today_summary', () => {
  it('today, overdue and this week, each once', () => {
    const out = todaySummary(state(), c);
    expect(out).toContain('12/11(금) 요약');
    expect(out).toMatch(/■ 오늘 할 일 3건\n• 저녁 할 일|■ 오늘 할 일 3건/);
    const [today, over, week] = out.split('■ ').slice(1);
    expect(today).toContain('오늘 할 일'); expect(today).toContain('오늘 마감'); expect(today).not.toContain('지난 마감 —');
    expect(over).toMatch(/^지난 마감 1건/);
    expect(week).toMatch(/^이번 주 마감 \(~12\/13\(일\)\) 1건\n• 일요일 마감/);
    expect(out).not.toContain('다음주 마감');
  });
});

describe('list_tags and names', () => {
  it('shows the tag tree, areas and open projects', () => {
    expect(listNames(state())).toBe('태그 (3):\n  #집\n  #회사\n    #회의\n영역 (1):\n  업무\n진행 중인 프로젝트 (1):\n  연말 보고 (업무)');
  });
  it('similar() finds near names', () => {
    expect(similar('회이', ['회의', '집', '회사'])).toEqual(['회의', '회사']);
    expect(similar('보고', ['연말 보고', '집'])).toEqual(['연말 보고']);
  });
});
