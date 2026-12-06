import { describe, expect, it } from 'vitest';
import { withRo } from '../src/ui/korean';

describe('withRo picks 로 or 으로 from the last syllable', () => {
  it('no final consonant or ㄹ takes 로', () => {
    expect(withRo('내일')).toBe('내일로');
    expect(withRo('회사')).toBe('회사로');
    expect(withRo('오늘 저녁')).toBe('오늘 저녁으로');
  });
  it('other final consonants take 으로', () => {
    expect(withRo('신규 서비스 기획')).toBe('신규 서비스 기획으로');
    expect(withRo('수신함')).toBe('수신함으로');
    expect(withRo('언젠가')).toBe('언젠가로');
  });
  it('non-Hangul endings fall back to (으)로 only for letters; digits read in Korean', () => {
    expect(withRo('12월 3일')).toBe('12월 3일로');
    expect(withRo('Q3')).toBe('Q3으로');
    expect(withRo('ABC')).toBe('ABC(으)로');
  });
});
