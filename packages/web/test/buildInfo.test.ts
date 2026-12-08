import { describe, expect, it } from 'vitest';
import { formatBuild } from '../src/buildInfo';

describe('formatBuild names the running build in Korean', () => {
  it('shows version, short commit and build time in Seoul', () => {
    expect(formatBuild({ version: '0.1.0', commit: '33df00b', builtAt: '2026-12-08T05:30:00.000Z', dev: false }, 'Asia/Seoul'))
      .toEqual({ version: '0.1.0 (33df00b)', builtAt: '2026년 12월 8일 14:30' });
  });
  it('leaves the commit out when the build had none', () => {
    expect(formatBuild({ version: '0.1.0', commit: '', builtAt: '2026-12-08T05:30:00.000Z', dev: false }, 'Asia/Seoul').version).toBe('0.1.0');
  });
  it('marks the dev server', () => {
    expect(formatBuild({ version: '0.1.0', commit: '33df00b', builtAt: '2026-12-08T05:30:00.000Z', dev: true }, 'Asia/Seoul').version).toBe('0.1.0 (33df00b) · 개발 모드');
  });
  it('survives a missing build time', () => {
    expect(formatBuild({ version: '0.1.0', commit: '', builtAt: '', dev: false }, 'Asia/Seoul').builtAt).toBe('알 수 없음');
  });
});
