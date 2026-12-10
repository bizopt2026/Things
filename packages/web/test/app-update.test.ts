import { describe, expect, test, vi } from 'vitest';
import { checkShellUpdate, installShellUpdate, progressText, screenVersion } from '../src/sync/appUpdate';

type Args = Record<string, unknown> | undefined;
const shell = (answers: Record<string, (args: Args) => unknown>) =>
  vi.fn(async (cmd: string, args?: Args) => {
    const a = answers[cmd];
    if (!a) throw `Command ${cmd} not allowed by ACL`;
    return a(args);
  });
const fail = (message: string) => () => { throw message; };

describe('checkShellUpdate', () => {
  test('outside the Windows app there is nothing to show', async () => {
    expect(await checkShellUpdate(null)).toEqual({ kind: 'none' });
  });
  test('a shell without the version command is an old one', async () => {
    expect(await checkShellUpdate(shell({}))).toEqual({ kind: 'old' });
  });
  test('a shell that has the command but refuses this page is not called old', async () => {
    expect(await checkShellUpdate(shell({ shell_version: fail('이 페이지는 Outlook을 쓸 수 없습니다') }))).toEqual({ kind: 'failed', current: '', error: '이 페이지는 Outlook을 쓸 수 없습니다' });
  });
  test('no newer version: latest', async () => {
    const invoke = shell({ shell_version: () => '0.2.0', update_check: () => ({ current: '0.2.0', available: null }) });
    expect(await checkShellUpdate(invoke)).toEqual({ kind: 'latest', current: '0.2.0' });
  });
  test('a newer version carries its notes and date', async () => {
    const invoke = shell({ shell_version: () => '0.2.0', update_check: () => ({ current: '0.2.0', available: { version: '0.2.1', notes: '고침', date: null } }) });
    expect(await checkShellUpdate(invoke)).toEqual({ kind: 'available', current: '0.2.0', version: '0.2.1', notes: '고침', date: null });
  });
  test('a failed check keeps the current version and says why', async () => {
    const invoke = shell({ shell_version: () => '0.2.0', update_check: fail('업데이트를 확인하지 못했습니다') });
    expect(await checkShellUpdate(invoke)).toEqual({ kind: 'failed', current: '0.2.0', error: '업데이트를 확인하지 못했습니다' });
  });
  test('an answer of the wrong shape is a failed check, not a crash', async () => {
    const invoke = shell({ shell_version: () => '0.2.0', update_check: () => null });
    expect(await checkShellUpdate(invoke)).toMatchObject({ kind: 'failed', current: '0.2.0' });
  });
});

describe('installShellUpdate', () => {
  test('returns the error text when the install fails', async () => {
    const invoke = shell({ update_install: fail('업데이트하지 못했습니다: 서명') });
    expect(await installShellUpdate(() => {}, invoke, undefined)).toBe('업데이트하지 못했습니다: 서명');
  });
  test('hands the shell a channel and reports progress from it', async () => {
    class FakeChannel { onmessage: (m: unknown) => void = () => {}; }
    const seen: unknown[] = [];
    const invoke = shell({
      update_install: (args) => {
        const ch = args!.onProgress as FakeChannel;
        expect(ch).toBeInstanceOf(FakeChannel);
        ch.onmessage({ received: 10, total: 100 });
        throw '끊김';
      },
    });
    expect(await installShellUpdate((p) => seen.push(p), invoke, FakeChannel)).toBe('끊김');
    expect(seen).toEqual([{ received: 10, total: 100 }]);
  });
});

describe('text', () => {
  test('progressText shows megabytes and percent', () => {
    expect(progressText(3_250_586, 6_501_172)).toBe('3.1 / 6.2MB (50%)');
    expect(progressText(1_048_576, null)).toBe('1.0MB');
    expect(progressText(0, 0)).toBe('0.0MB');
  });
  test('screenVersion joins version, commit and build day', () => {
    expect(screenVersion({ version: '0.1.0', commit: 'abc1234def', built: '2026-12-10T01:02:03.000Z' })).toBe('0.1.0 · abc1234 · 2026-12-10');
    expect(screenVersion({ version: '0.1.0', commit: '', built: '' })).toBe('0.1.0');
  });
});
