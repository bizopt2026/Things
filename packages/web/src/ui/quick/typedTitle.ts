import type { Ctx, Todo, ZonedStr } from '@todo/core';
import { interpret } from './interpret';

export interface TypedTitle { patch: Partial<Todo> & { title: string }; block?: { start: ZonedStr; end: ZonedStr } }

/**
 * A title typed into a new row, read the way quick entry reads it: "보고서 내일 14시~17시" → title 보고서,
 * when 내일, and a 14:00–17:00 time block. Null when nothing in it is a date, time or repeat.
 */
export function readTypedTitle(text: string, ctx: Ctx): TypedTitle | null {
  const it = interpret(text, new Set(), null, ctx);
  if (!it.spans.length) return null;
  const patch: TypedTitle['patch'] = { title: it.title || text.trim() };
  if (it.when.kind !== 'none') patch.when = it.when;
  if (it.deadline) patch.deadline = it.deadline;
  if (it.repeat) patch.repeat = it.repeat;
  return { patch, ...(it.eventHint ? { block: it.eventHint } : {}) };
}

/**
 * A title saved over `oldTitle` (a new row has none): read when the new words carry a date, time or repeat.
 * Date words already kept as plain text in the old title stay plain, so editing "3시 회의 준비" never schedules it.
 */
export function readRenamedTitle(oldTitle: string, text: string, ctx: Ctx): TypedTitle | null {
  if (oldTitle && readTypedTitle(oldTitle, ctx)) return null;
  return readTypedTitle(text, ctx);
}
