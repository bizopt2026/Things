import { randomUUID } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { Ctx } from '@todo/core';
import { ServerError, type ThingsClient } from './client';
import { fmtDeadline, InputError, parseDeadline, parseWhen } from './dates';
import { DEFAULT_LIMIT, DEFAULT_SOON_DAYS, findTodo, listNames, listTodos, MAX_LIMIT, searchTodos, todaySummary, todoDetail, todoLine, type View } from './read';
import { addTodo, completeTodo, setDeadline } from './write';

export const VERSION = '0.1.0';
export const WRITE_TOOLS = ['add_todo', 'complete_todo', 'set_deadline'];

export interface Deps { client: ThingsClient; zone: string; allowWrite: boolean; now?: () => number; newId?: () => string }

const text = (s: string): CallToolResult => ({ content: [{ type: 'text', text: s }] });
const fail = (s: string): CallToolResult => ({ content: [{ type: 'text', text: s }], isError: true });

/** Runs a tool body; input and server problems come back as short error text instead of protocol errors. */
async function run(f: () => Promise<string>): Promise<CallToolResult> {
  try { return text(await f()); } catch (e) {
    if (e instanceof InputError || e instanceof ServerError) return fail(e.message);
    return fail(`처리하지 못했습니다: ${(e as Error)?.message ?? String(e)}`);
  }
}

const limit = z.number().int().min(1).max(MAX_LIMIT).optional().describe(`최대 건수 (기본 ${DEFAULT_LIMIT}, 최대 ${MAX_LIMIT})`);

export function createServer(deps: Deps): McpServer {
  const { client, zone, allowWrite } = deps;
  const now = deps.now ?? Date.now;
  const newId = deps.newId ?? (() => randomUUID());
  const ctx = (): Ctx => ({ now: Temporal.Instant.fromEpochMilliseconds(now()), zone });
  const read = async () => (await client.load()).state;

  const server = new McpServer({ name: 'things', version: VERSION }, {
    instructions: [
      '띵즈(개인 할 일 앱)의 할 일을 조회합니다. 할 일 id는 목록 끝 [ ] 안의 8자리입니다.',
      allowWrite ? '쓰기 켜짐: add_todo, complete_todo, set_deadline을 쓸 수 있습니다. 삭제 기능은 없습니다.'
        : '조회 전용입니다. 추가·완료·마감 변경은 서버 등록 때 THINGS_ALLOW_WRITE=1을 넣어야 켜집니다.',
    ].join(' '),
  });
  const ro = { readOnlyHint: true, openWorldHint: false } as const;

  server.registerTool('list_todos', {
    title: '할 일 목록',
    description: '할 일 목록. view: today(오늘, 저녁 포함), due_soon(마감 임박: 오늘부터 days일 이내 마감, 지난 마감 제외), overdue(지난 마감), done(완료 기록, 최근 순). tag·project·area로 거를 수 있습니다(태그는 하위 태그와 프로젝트·영역에서 물려받은 태그 포함).',
    inputSchema: {
      view: z.enum(['today', 'due_soon', 'overdue', 'done']).describe('목록 종류'),
      tag: z.string().optional().describe('태그 이름'),
      project: z.string().optional().describe('프로젝트 이름'),
      area: z.string().optional().describe('영역 이름 (예: 업무)'),
      days: z.number().int().min(1).max(365).optional().describe(`due_soon의 기간(일, 기본 ${DEFAULT_SOON_DAYS})`),
      limit,
    },
    annotations: ro,
  }, (a) => run(async () => listTodos(await read(), ctx(), { ...a, view: a.view as View })));

  server.registerTool('search_todos', {
    title: '할 일 검색',
    description: '제목·메모·체크리스트에서 키워드로 찾습니다(띄어 쓴 단어는 모두 들어 있어야 함). 기본은 열린 할 일만, include_done이면 완료·취소도 포함. 휴지통은 제외.',
    inputSchema: { query: z.string().min(1).describe('검색어'), include_done: z.boolean().optional().describe('완료·취소한 할 일도 찾기'), limit },
    annotations: ro,
  }, (a) => run(async () => searchTodos(await read(), ctx(), a.query, { includeDone: a.include_done, limit: a.limit })));

  server.registerTool('get_todo', {
    title: '할 일 상세',
    description: '할 일 하나의 상세(상태, 시작·마감, 위치, 태그, 반복, 체크리스트, 링크, 메모). id는 목록의 [ ] 안 8자리 또는 전체 id.',
    inputSchema: { id: z.string().min(1).describe('할 일 id') },
    annotations: ro,
  }, (a) => run(async () => {
    const s = await read();
    return todoDetail(findTodo(s, a.id), s, ctx());
  }));

  server.registerTool('list_tags', {
    title: '태그·영역·프로젝트 이름',
    description: '거르거나 추가할 때 쓸 수 있는 태그(계층), 영역, 진행 중인 프로젝트 이름.',
    inputSchema: {},
    annotations: ro,
  }, () => run(async () => listNames(await read())));

  server.registerTool('today_summary', {
    title: '오늘 요약',
    description: '오늘 할 일, 지난 마감, 이번 주(일요일까지) 마감, 마감이 된 프로젝트를 한 번에. 일정(캘린더)은 넣지 않습니다. 각 묶음은 limit건까지.',
    inputSchema: { limit },
    annotations: ro,
  }, (a) => run(async () => todaySummary(await read(), ctx(), a.limit)));

  if (!allowWrite) return server;

  server.registerTool('add_todo', {
    title: '할 일 추가',
    description: '할 일을 하나 추가합니다(목록 맨 위). 위치는 수신함, project나 area를 주면 그곳. 태그는 이미 있는 이름만 받습니다(list_tags 참고). 날짜는 2026-12-15, 2026-12-15 15:00, 오늘, 내일, 금요일, 다음주 월 같은 말로.',
    inputSchema: {
      title: z.string().min(1).describe('제목'),
      deadline: z.string().optional().describe('마감 (예: 2026-12-15, 2026-12-15 15:00, 금요일, 내일 오후 3시)'),
      when: z.string().optional().describe('언제 할지 = 시작 날짜 (예: 오늘, 내일 저녁, 2026-12-15, 언젠가). 시각은 넣지 않음'),
      tags: z.array(z.string()).optional().describe('태그 이름들 (이미 있는 태그만)'),
      notes: z.string().optional().describe('메모'),
      project: z.string().optional().describe('넣을 프로젝트 이름'),
      area: z.string().optional().describe('넣을 영역 이름 (예: 업무)'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (a) => run(async () => {
    const c = ctx();
    const deadline = a.deadline?.trim() ? parseDeadline(a.deadline, c) : undefined;
    const when = a.when?.trim() ? parseWhen(a.when, c) : undefined;
    const out = await client.write((s) => ({ ...addTodo(s, c, { ...a, deadline, when }, newId), state: s }));
    return `추가했습니다.\n${todoLine(out.todo, out.state, c)}`;
  }));

  server.registerTool('complete_todo', {
    title: '할 일 완료',
    description: '할 일을 완료로 표시합니다. 반복 할 일이면 앱과 똑같이 다음 할 일이 만들어집니다.',
    inputSchema: { id: z.string().min(1).describe('할 일 id') },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, (a) => run(async () => {
    const c = ctx();
    const out = await client.write((s) => ({ ...completeTodo(s, c, a.id, newId), state: s }));
    return `완료했습니다: ${out.todo.title} [${out.todo.id.slice(0, 8)}]` + (out.next ? `\n다음 반복: ${todoLine(out.next, out.state, c)}` : '');
  }));

  server.registerTool('set_deadline', {
    title: '마감일 변경',
    description: '열린 할 일의 마감을 바꿉니다. clear: true면 마감을 없앱니다. 시각이 있는 마감의 자동 알림도 앱처럼 함께 옮겨집니다.',
    inputSchema: {
      id: z.string().min(1).describe('할 일 id'),
      deadline: z.string().optional().describe('새 마감 (예: 2026-12-15, 2026-12-15 15:00, 금요일)'),
      clear: z.boolean().optional().describe('마감 없애기'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, (a) => run(async () => {
    const c = ctx();
    if (!a.clear && !a.deadline?.trim()) throw new InputError('deadline을 넣거나, 마감을 없애려면 clear: true를 넣어 주세요.');
    if (a.clear && a.deadline?.trim()) throw new InputError('deadline과 clear 중 하나만 넣어 주세요.');
    const d = a.clear ? undefined : parseDeadline(a.deadline!, c);
    const out = await client.write((s) => setDeadline(s, a.id, d));
    return d ? `마감을 ${fmtDeadline(d, c)}(으)로 바꿨습니다: ${out.todo.title} [${out.todo.id.slice(0, 8)}]` : `마감을 없앴습니다: ${out.todo.title} [${out.todo.id.slice(0, 8)}]`;
  }));

  return server;
}
