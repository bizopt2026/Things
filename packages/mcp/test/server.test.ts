import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WRITE_TOOLS } from '../src/server';
import { setup, todo } from './helpers';

const seed = {
  tags: [{ id: 'tag-co', title: '회사' }, { id: 'tag-mt', title: '회의' }],
  areas: [{ id: 'area-work', title: '업무', order: 'a0', tagIds: [] }],
  todos: [
    todo('t-plain', '보고서 쓰기', { order: 'b' }),
    todo('t-rep', '주간 회의 준비', {
      when: { kind: 'date', date: '2026-12-11', evening: false }, order: 'c',
      repeat: { mode: 'schedule', freq: 'weekly', interval: 1, weekdays: [5], deadlineOffset: { days: 0, time: '17:00' } },
      deadline: { kind: 'at', at: '2026-12-11T17:00:00+09:00[Asia/Seoul]' }, reminders: ['2026-12-11T16:00:00+09:00[Asia/Seoul]'],
      checklist: [{ id: 'c1', title: '안건', done: true, order: 'a' }],
    }),
    todo('t-dl', '계약서 검토', { deadline: { kind: 'at', at: '2026-12-14T15:00:00+09:00[Asia/Seoul]' }, reminders: ['2026-12-14T14:00:00+09:00[Asia/Seoul]', '2026-12-13T09:00:00+09:00[Asia/Seoul]'], order: 'd' }),
    todo('t-done', '끝난 일', { status: 'done', completedAt: '2026-12-10T09:00:00+09:00[Asia/Seoul]' }),
    todo('t-trash', '버린 일', { trashedAt: '2026-12-10T09:00:00+09:00[Asia/Seoul]' }),
  ],
};

const names = async (c: Awaited<ReturnType<typeof setup>>['client']) => (await c.listTools()).tools.map((t) => t.name).sort();
const writes = (reqs: { path: string; body?: unknown }[]) => reqs.filter((r) => r.path === '/api/sync');

describe('read-only by default', () => {
  it('offers only read tools without THINGS_ALLOW_WRITE', async () => {
    const t = await setup(seed);
    expect(await names(t.client)).toEqual(['get_todo', 'list_tags', 'list_todos', 'search_todos', 'today_summary']);
    expect((await t.call('add_todo', { title: 'x' })).isError).toBe(true);
  });
  it('read tools only GET /api/state and never write', async () => {
    const t = await setup(seed);
    for (const [n, a] of [['list_todos', { view: 'today' }], ['search_todos', { query: '보고서' }], ['get_todo', { id: 't-plain' }], ['list_tags', {}], ['today_summary', {}]] as const) {
      const r = await t.call(n, a);
      expect(r.isError, `${n}: ${r.text}`).toBe(false);
    }
    expect(t.requests.every((r) => r.method === 'GET' && r.path === '/api/state')).toBe(true);
    expect((await t.call('list_todos', { view: 'today' })).text).toContain('주간 회의 준비');
  });
  it('the instructions say how to turn writing on', async () => {
    const t = await setup(seed);
    expect(t.client.getInstructions()).toContain('THINGS_ALLOW_WRITE=1');
  });
});

describe('with THINGS_ALLOW_WRITE=1', () => {
  it('offers the write tools and no delete', async () => {
    const t = await setup(seed, { allowWrite: true });
    const all = await names(t.client);
    for (const w of WRITE_TOOLS) expect(all).toContain(w);
    expect(all.some((n) => /delete|trash|remove|cancel/.test(n))).toBe(false);
  });

  it('add_todo writes through /api/sync, at the top of 수신함, with existing tags', async () => {
    const t = await setup(seed, { allowWrite: true });
    const r = await t.call('add_todo', { title: '  예산안   검토 ', deadline: '2026-12-15 15:00', when: '내일', tags: ['회사', '#회의'], notes: '재무팀 자료' });
    expect(r).toEqual({ isError: false, text: '추가했습니다.\n• 예산안 검토 — 시작 12/12(토) · 마감 12/15(화) 15:00 · 수신함 · #회사 #회의 [new-1-00]' });
    const added = t.state().todos.find((x) => x.id === 'new-1-0000')!;
    expect(added).toMatchObject({
      title: '예산안 검토', notes: '재무팀 자료', status: 'open', location: { kind: 'inbox' }, tagIds: ['tag-co', 'tag-mt'],
      when: { kind: 'date', date: '2026-12-12', evening: false }, deadline: { kind: 'at', at: '2026-12-15T15:00:00+09:00[Asia/Seoul]' },
      reminders: ['2026-12-15T14:00:00+09:00[Asia/Seoul]'], checklist: [], links: [],
    });
    expect(t.state().todos.every((x) => x.id === added.id || added.order < x.order)).toBe(true);
    const sent = writes(t.requests);
    expect(sent).toHaveLength(1);
    expect((sent[0]!.body as { ops: { kind: string }[] }).ops.map((o) => o.kind)).toEqual(['put']);
  });

  it('add_todo into an area', async () => {
    const t = await setup(seed, { allowWrite: true });
    await t.call('add_todo', { title: '업무 일', area: '업무' });
    expect(t.state().todos.find((x) => x.title === '업무 일')!.location).toEqual({ kind: 'area', areaId: 'area-work' });
  });

  it('add_todo refuses unknown tags (no new tags), bad dates and empty titles, and writes nothing', async () => {
    const t = await setup(seed, { allowWrite: true });
    const before = t.state().todos.length;
    expect(await t.call('add_todo', { title: 'x', tags: ['회의실'] })).toEqual({ isError: true, text: expect.stringMatching(/"회의실" 태그이\(가\) 없습니다. 비슷한 이름: 회의/) });
    expect((await t.call('add_todo', { title: 'x', deadline: '언젠가쯤' })).isError).toBe(true);
    expect((await t.call('add_todo', { title: '   ' })).isError).toBe(true);
    expect((await t.call('add_todo', { title: 'x'.repeat(501) })).isError).toBe(true);
    expect(t.state().todos.length).toBe(before);
    expect(t.state().tags.length).toBe(2);
    expect(writes(t.requests)).toHaveLength(0);
  });

  it('complete_todo marks done', async () => {
    const t = await setup(seed, { allowWrite: true });
    expect((await t.call('complete_todo', { id: 't-plain' })).text).toBe('완료했습니다: 보고서 쓰기 [t-plain]');
    expect(t.state().todos.find((x) => x.id === 't-plain')).toMatchObject({ status: 'done', completedAt: '2026-12-11T10:00:00+09:00[Asia/Seoul]' });
  });

  it('complete_todo on a repeating to-do makes the next one, as the app does', async () => {
    const t = await setup(seed, { allowWrite: true });
    const r = await t.call('complete_todo', { id: 't-rep' });
    expect(r.text).toContain('다음 반복: • 주간 회의 준비 — 시작 12/18(금) · 마감 12/18(금) 17:00');
    const s = t.state();
    const old = s.todos.find((x) => x.id === 't-rep')!;
    expect(old.status).toBe('done');
    expect(old.repeat).toBeUndefined();
    const next = s.todos.find((x) => x.id === 'new-1-0000')!;
    expect(next).toMatchObject({
      title: '주간 회의 준비', status: 'open', when: { kind: 'date', date: '2026-12-18', evening: false },
      deadline: { kind: 'at', at: '2026-12-18T17:00:00+09:00[Asia/Seoul]' }, reminders: ['2026-12-18T16:00:00+09:00[Asia/Seoul]'],
      checklist: [{ id: 'c1', title: '안건', done: false, order: 'a' }], repeat: seed.todos[1]!.repeat,
    });
    expect(next.completedAt).toBeUndefined();
  });

  it('complete_todo refuses done and trashed to-dos', async () => {
    const t = await setup(seed, { allowWrite: true });
    expect(await t.call('complete_todo', { id: 't-done' })).toEqual({ isError: true, text: '"끝난 일"은(는) 이미 완료된 할 일입니다.' });
    expect((await t.call('complete_todo', { id: 't-trash' })).text).toMatch(/휴지통/);
    expect(writes(t.requests)).toHaveLength(0);
  });

  it('set_deadline moves the automatic reminder and keeps the others; clear removes the deadline', async () => {
    const t = await setup(seed, { allowWrite: true });
    expect((await t.call('set_deadline', { id: 't-dl', deadline: '2026-12-18 11:00' })).text).toBe('마감을 12/18(금) 11:00(으)로 바꿨습니다: 계약서 검토 [t-dl]');
    expect(t.state().todos.find((x) => x.id === 't-dl')).toMatchObject({
      deadline: { kind: 'at', at: '2026-12-18T11:00:00+09:00[Asia/Seoul]' },
      reminders: ['2026-12-13T09:00:00+09:00[Asia/Seoul]', '2026-12-18T10:00:00+09:00[Asia/Seoul]'],
    });
    await t.call('set_deadline', { id: 't-dl', clear: true });
    const cleared = t.state().todos.find((x) => x.id === 't-dl')!;
    expect(cleared.deadline).toBeUndefined();
    expect(cleared.reminders).toEqual(['2026-12-13T09:00:00+09:00[Asia/Seoul]']);
    expect((await t.call('set_deadline', { id: 't-dl' })).isError).toBe(true);
  });

  it('later edits win over the seeded ones even when the server clock is behind', async () => {
    const t = await setup(seed, { allowWrite: true });
    // The seed was stamped one minute before NOW; our client's clock reads NOW, but stamps must still order after any newer stamp.
    t.hub.append('phone', [{ kind: 'put', collection: 'todos', id: 't-plain', fields: { title: '폰에서 바꾼 제목' }, hlc: '009999999999999-00000-phone' }]);
    await t.call('complete_todo', { id: 't-plain' });
    expect(t.state().todos.find((x) => x.id === 't-plain')!.status).toBe('done');
  });
});

describe('stdio entry point', () => {
  it('starts over stdin/stdout and lists tools without touching the server', async () => {
    const bin = fileURLToPath(new URL('../bin/things-mcp.mjs', import.meta.url));
    const p = spawn(process.execPath, [bin], { env: { ...process.env, THINGS_URL: 'http://127.0.0.1:9', THINGS_TOKEN: 'x' }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    const send = (m: object) => p.stdin.write(`${JSON.stringify(m)}\n`);
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const deadline = Date.now() + 15_000;
    while (!out.includes('"id":2') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    p.kill();
    const msgs = out.trim().split('\n').map((l) => JSON.parse(l) as { id?: number; result?: { tools?: { name: string }[]; serverInfo?: { name: string } } });
    expect(msgs.find((m) => m.id === 1)?.result?.serverInfo?.name).toBe('things');
    expect(msgs.find((m) => m.id === 2)?.result?.tools?.map((x) => x.name).sort()).toEqual(['get_todo', 'list_tags', 'list_todos', 'search_todos', 'today_summary']);
  }, 20_000);

  it('exits with a message when THINGS_TOKEN is missing', async () => {
    const bin = fileURLToPath(new URL('../bin/things-mcp.mjs', import.meta.url));
    const env: NodeJS.ProcessEnv = { ...process.env, THINGS_URL: 'http://127.0.0.1:9' };
    delete env.THINGS_TOKEN;
    const p = spawn(process.execPath, [bin], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    const code = await new Promise((r) => p.on('exit', r));
    expect(code).toBe(1);
    expect(err).toContain('THINGS_TOKEN');
  }, 20_000);
});

describe('pair', () => {
  it('registers with a code and returns the device id and token; a wrong code is refused', async () => {
    const { pair } = await import('../src/client');
    const t = await setup(seed);
    const { token: phone } = (await (await t.app.request('/api/devices', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'phone', secret: 'secret-0123456789' }) })).json()) as { token: string };
    const { code } = (await (await t.app.request('/api/pair', { method: 'POST', headers: { authorization: `Bearer ${phone}` } })).json()) as { code: string };
    const fetchImpl = async (url: string, init?: RequestInit) => t.app.request(new URL(url).pathname, init);
    const got = await pair('http://things.local:8787/', code, 'Claude Code (MCP)', fetchImpl);
    expect(got.deviceId).toMatch(/^[0-9a-f]{16}$/);
    expect((await t.app.request('/api/state', { headers: { authorization: `Bearer ${got.token}` } })).status).toBe(200);
    await expect(pair('http://things.local:8787', code, 'again', fetchImpl)).rejects.toThrow(/연결 코드가 맞지 않거나/);
  });
});
