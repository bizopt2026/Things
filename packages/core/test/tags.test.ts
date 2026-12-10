import { canParent, inArea, effectiveTagIds, tagAndDescendants, tagForShortcut, todoHasTag } from '../src/tags';
import type { Area, Tag } from '../src/model';
import { project, state, todo } from './fixtures';

const tag = (id: string, p: Partial<Tag> = {}): Tag => ({ id, title: id, ...p });
const area = (id: string, tagIds: string[] = []): Area => ({ id, title: id, order: 'a', tagIds });

test('descendants include grandchildren', () => {
  const s = state({ tags: [tag('a'), tag('b', { parentId: 'a' }), tag('c', { parentId: 'b' }), tag('x')] });
  expect(tagAndDescendants(s, 'a')).toEqual(new Set(['a', 'b', 'c']));
});
test('trashed descendants are excluded', () => {
  const s = state({ tags: [tag('a'), tag('b', { parentId: 'a', trashedAt: '2026-12-07T00:00:00+09:00[Asia/Seoul]' })] });
  expect(tagAndDescendants(s, 'a')).toEqual(new Set(['a']));
});
test('a parent cycle terminates', () => {
  const s = state({ tags: [tag('a', { parentId: 'b' }), tag('b', { parentId: 'a' })] });
  expect(tagAndDescendants(s, 'a')).toEqual(new Set(['a', 'b']));
});
test("todo matches through its project's and area's tags", () => {
  const s = state({ areas: [area('a1', ['ta']), area('a2', ['tp'])], projects: [project({ id: 'p1', areaId: 'a2', tagIds: ['tj'] })] });
  const own = todo({ tagIds: ['to'] });
  const inProject = todo({ location: { kind: 'project', projectId: 'p1' } });
  const inArea = todo({ location: { kind: 'area', areaId: 'a1' } });
  expect(effectiveTagIds(own, s)).toEqual(new Set(['to', 'ta']));
  expect(effectiveTagIds(inProject, s)).toEqual(new Set(['tj', 'tp']));
  expect(todoHasTag(inProject, 'tp', s)).toBe(true);
  expect(todoHasTag(inArea, 'ta', s)).toBe(true);
  expect(todoHasTag(inArea, 'tp', s)).toBe(false);
  expect(effectiveTagIds(todo({ location: { kind: 'inbox' } }), s)).toEqual(new Set());
});
test('todo matches a parent tag through a child tag', () => {
  const s = state({ tags: [tag('par'), tag('kid', { parentId: 'par' })] });
  expect(todoHasTag(todo({ tagIds: ['kid'] }), 'par', s)).toBe(true);
  expect(todoHasTag(todo({ tagIds: ['par'] }), 'kid', s)).toBe(false);
});
test('canParent rejects self and descendants', () => {
  const s = state({ tags: [tag('a'), tag('b', { parentId: 'a' }), tag('c', { parentId: 'b' }), tag('x')] });
  expect(canParent(s, 'a', 'a')).toBe(false);
  expect(canParent(s, 'a', 'c')).toBe(false);
  expect(canParent(s, 'c', 'a')).toBe(true);
  expect(canParent(s, 'a', 'x')).toBe(true);
});
test('tagForShortcut ignores trashed tags', () => {
  const s = state({ tags: [tag('a', { shortcut: 'w', trashedAt: '2026-12-07T00:00:00+09:00[Asia/Seoul]' }), tag('b', { shortcut: 'w' }), tag('c', { shortcut: '1' })] });
  expect(tagForShortcut(s, 'w')?.id).toBe('b');
  expect(tagForShortcut(s, '1')?.id).toBe('c');
  expect(tagForShortcut(s, 'W')).toBeUndefined();
  expect(tagForShortcut(s, 'ww')).toBeUndefined();
  expect(tagForShortcut(s, 'z')).toBeUndefined();
});

test('a to-do tagged with the area name is listed in that area', () => {
  const s = state({
    areas: [{ id: 'w', title: '업무', order: 'a', tagIds: [] }, area('home')],
    tags: [tag('t1', { title: ' 업무 ' }), tag('t2', { title: '회의', parentId: 't1' }), tag('t3', { title: '개인' })],
    projects: [project({ id: 'pw', areaId: 'w' }), project({ id: 'px' })],
  });
  expect(inArea(todo({ tagIds: ['t1'] }), 'w', s)).toBe(true);
  expect(inArea(todo({ tagIds: ['t2'] }), 'w', s)).toBe(true);
  expect(inArea(todo({ tagIds: ['t3'] }), 'w', s)).toBe(false);
  expect(inArea(todo({ location: { kind: 'area', areaId: 'w' } }), 'w', s)).toBe(true);
  expect(inArea(todo({ location: { kind: 'area', areaId: 'home' }, tagIds: ['t1'] }), 'w', s)).toBe(true);
  expect(inArea(todo({ location: { kind: 'project', projectId: 'px' }, tagIds: ['t1'] }), 'w', s)).toBe(true);
  // Already shown under the area's own project.
  expect(inArea(todo({ location: { kind: 'project', projectId: 'pw' }, tagIds: ['t1'] }), 'w', s)).toBe(false);
  expect(inArea(todo({ tagIds: ['t1'] }), 'home', s)).toBe(false);
});
