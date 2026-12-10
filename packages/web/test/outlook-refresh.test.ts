import { outlookStatus, refreshOutlook } from '../src/sync/outlook';

const conn = { server: 'https://x.test', token: 't', deviceId: 'd' };

test('status reads made while one is in flight share it; a later one asks again', async () => {
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  vi.stubGlobal('fetch', vi.fn(async () => { calls++; await gate; return new Response(JSON.stringify({ connected: false, n: calls }), { status: 200 }); }));
  // Every row on a screen used to ask on mount: 200 rows, 200 requests.
  const reads = Array.from({ length: 50 }, () => refreshOutlook(conn));
  release();
  const got = await Promise.all(reads);
  expect(calls).toBe(1);
  expect(new Set(got).size).toBe(1);
  expect(outlookStatus()).toBe(got[0]);
  await refreshOutlook(conn);
  expect(calls).toBe(2);
  vi.unstubAllGlobals();
});

test('a failed read is not kept: the next one asks again', async () => {
  let calls = 0;
  vi.stubGlobal('fetch', vi.fn(async () => { calls++; return calls === 1 ? new Response('{"error":"down"}', { status: 500 }) : new Response('{"connected":true}', { status: 200 }); }));
  await expect(refreshOutlook(conn)).rejects.toThrow('down');
  await expect(refreshOutlook(conn)).resolves.toMatchObject({ connected: true });
  expect(calls).toBe(2);
  vi.unstubAllGlobals();
});
