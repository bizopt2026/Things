import type { Location, State } from '@todo/core';
import type { Range } from './interpret';

/** Where `#이름` files a new item: an area, or an open project. */
export interface Place { location: Location; title: string; /** The area it belongs to (the area itself, or the project's area). */ areaId?: string }
export interface PlaceMatch extends Place { span: Range }

/** Live areas and open projects, as `#` targets. */
export function placesOf(s: State): Place[] {
  return [
    ...s.areas.filter((a) => !a.trashedAt).map((a) => ({ location: { kind: 'area', areaId: a.id } as Location, title: a.title.trim(), areaId: a.id })),
    ...s.projects.filter((p) => p.status === 'open' && !p.trashedAt)
      .map((p) => ({ location: { kind: 'project', projectId: p.id } as Location, title: p.title.trim(), ...(p.areaId ? { areaId: p.areaId } : {}) })),
  ].filter((p) => p.title);
}

const fold = (s: string) => s.toLocaleLowerCase('ko-KR');
const boundary = (text: string, i: number) => i === 0 || /\s/.test(text[i - 1]!);
const ends = (text: string, i: number) => i === text.length || /\s/.test(text[i]!);

/**
 * The first `#이름` in `text` that names a place (case-insensitive, the whole title, so "#업무 지원" picks the project
 * "업무 지원" over the area "업무"). `#` must start a word, and the name must end one. Areas win a tie with projects.
 */
export function findPlace(text: string, places: Place[]): PlaceMatch | null {
  const byLength = [...places].sort((a, b) => b.title.length - a.title.length);
  const low = fold(text);
  for (let i = text.indexOf('#'); i >= 0; i = text.indexOf('#', i + 1)) {
    if (!boundary(text, i)) continue;
    for (const p of byLength) {
      const end = i + 1 + p.title.length;
      if (low.startsWith(fold(p.title), i + 1) && ends(text, end)) return { ...p, span: { start: i, end } };
    }
  }
  return null;
}

/** While a `#word` is being typed at the end of `text`: the places it could still become (for suggestions). */
export function placeSuggestions(text: string, places: Place[], limit = 5): { from: number; places: Place[] } | null {
  const m = /(^|\s)#([^#]*)$/.exec(text);
  if (!m) return null;
  const from = m.index + m[1]!.length, typed = fold(m[2]!);
  if (/\s$/.test(m[2]!)) return null;
  const hits = places.filter((p) => fold(p.title).startsWith(typed));
  // Fully typed and nothing longer to offer: no list.
  if (!hits.length || (hits.length === 1 && fold(hits[0]!.title) === typed)) return null;
  return { from, places: hits.slice(0, limit) };
}
