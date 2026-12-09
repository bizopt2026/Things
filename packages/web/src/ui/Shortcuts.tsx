import { Sheet } from './today/Sheet';

const GROUPS: [string, [string, string][]][] = [
  ['만들기', [['Alt+N', '빠른 입력 (어디서나)'], ['Space', '이 리스트에 새 할 일'], ['Enter', '선택한 할 일 열기']]],
  ['선택한 할 일', [['T / E', '오늘 / 오늘 저녁으로'], ['S', '언제'], ['D', '마감'], ['B', '시간 잡기'], ['Ctrl+Enter', '완료'], ['Ctrl+Shift+M', '이동'], ['Delete', '휴지통으로'], ['Shift+글자', '그 단축키의 태그 붙이기 / 떼기']]],
  ['이동과 찾기', [['↑ ↓', '선택 옮기기 (Shift로 여러 개)'], ['Ctrl+K 또는 글자 입력', '찾아 가기'], ['Alt+1…7', '사이드바 순서대로 열기']]],
  ['타임라인의 시간 블록', [['↑ ↓', '15분씩 옮기기'], ['Shift+↑ ↓', '길이 바꾸기'], ['Enter', '할 일 열기'], ['Delete', '시간 블록 지우기']]],
  ['되돌리기', [['Ctrl+Z', '되돌리기'], ['Ctrl+Shift+Z', '다시 실행'], ['Esc', '닫기 / 선택 해제']]],
];

/** "?" — every keyboard shortcut on one sheet. */
export function Shortcuts({ onClose }: { onClose(): void }) {
  return (
    <Sheet label="단축키" onClose={onClose} className="shortcuts" focusSelf>
      <h2 className="ee-title-static">단축키</h2>
      {GROUPS.map(([title, rows]) => (
        <section key={title} className="sc-group">
          <h3>{title}</h3>
          <dl>{rows.map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl>
        </section>
      ))}
      <div className="sheet-actions"><span style={{ flex: 1 }} /><button type="button" onClick={onClose}>닫기</button></div>
    </Sheet>
  );
}
