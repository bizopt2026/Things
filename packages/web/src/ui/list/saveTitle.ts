import { toZoned, type Ctx, type Todo } from '@todo/core';
import type { Store } from '../../store/store';
import { fillTodo, updateTodo } from '../../store/actions';
import { readRenamedTitle } from '../quick/typedTitle';
import { hhmm } from '../time';

/** Saves a typed title, reading any newly typed date, time or repeat as quick entry does. Returns the title as saved. */
export function saveTypedTitle(store: Store, showToast: (text: string) => void, todo: Todo, raw: string, ctx: Ctx): string {
  const title = raw.trim();
  if (title === todo.title) return title;
  const typed = title ? readRenamedTitle(todo.title, title, ctx) : null;
  if (!typed) { updateTodo(store, todo.id, { title }, '제목 변경'); return title; }
  fillTodo(store, todo.id, typed.patch, typed.block, ctx.zone, todo.title ? '제목 변경' : '할 일 추가');
  const at = (z: string) => hhmm(toZoned(z).withTimeZone(ctx.zone));
  showToast(typed.block ? `${at(typed.block.start)}–${at(typed.block.end)}에 시간을 잡았습니다` : '날짜를 읽어 넣었습니다');
  return typed.patch.title;
}
