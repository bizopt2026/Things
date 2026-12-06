// Korean particles that depend on the final sound of the word before them.

const DIGIT_HAS_FINAL = [true, false, false, true, false, false, true, false, false, false]; // 영 일 이 삼 사 오 육 칠 팔 구
const DIGIT_FINAL_L = [false, true, false, false, false, false, false, true, true, false];

/** "내일로", "기획으로", "회사로": 로 after a vowel or ㄹ, 으로 after any other final consonant. */
export function withRo(word: string): string {
  const last = word.trimEnd().slice(-1);
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const final = (code - 0xac00) % 28;
    return word + (final === 0 || final === 8 ? '로' : '으로');
  }
  if (/[0-9]/.test(last)) { const d = +last; return word + (DIGIT_HAS_FINAL[d] && !DIGIT_FINAL_L[d] ? '으로' : '로'); }
  return word + '(으)로';
}
