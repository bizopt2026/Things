import { expect, test } from 'vitest';
// @ts-expect-error plain JS module loaded by the extension as-is
import { addUrl, fromContext } from '../addUrl.js';

test('addUrl builds /add with close=1 and encoded title/url', () => {
  expect(addUrl('https://todo.example.com/', { title: '보고서 & 회의', url: 'https://a.b/c?d=1&e=2' }))
    .toBe('https://todo.example.com/add?close=1&title=%EB%B3%B4%EA%B3%A0%EC%84%9C%20%26%20%ED%9A%8C%EC%9D%98&url=https%3A%2F%2Fa.b%2Fc%3Fd%3D1%26e%3D2');
  expect(addUrl('https://t.example', { title: ' ', url: 'chrome://extensions' })).toBe('https://t.example/add?close=1');
});

test('selection text becomes title and page url the link', () => {
  const tab = { title: '문서 제목', url: 'https://docs.example/a' };
  expect(fromContext({ selectionText: '  계약서 3조 확인  ', pageUrl: 'https://docs.example/a' }, tab)).toEqual({ title: '계약서 3조 확인', url: 'https://docs.example/a' });
  expect(fromContext({ linkUrl: 'https://x.y/z', pageUrl: 'https://docs.example/a' }, tab)).toEqual({ title: 'https://x.y/z', url: 'https://x.y/z' });
  expect(fromContext({ pageUrl: 'https://docs.example/a' }, tab)).toEqual({ title: '문서 제목', url: 'https://docs.example/a' });
});
