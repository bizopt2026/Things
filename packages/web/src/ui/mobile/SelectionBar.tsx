import { useStoreInstance } from '../../store/useStore';
import { trashTodo } from '../../store/actions';
import { useUi } from '../uiState';
import { CalendarIcon, CheckIcon, MoveIcon, TrashIcon } from '../icons';

export const selectedIds = (ui: ReturnType<typeof useUi>) => (ui.selected ? [ui.selected, ...[...ui.multi].filter((x) => x !== ui.selected)] : [...ui.multi]);

/** Bottom bar of actions for the rows picked in touch multi-select mode. */
export function SelectionBar() {
  const ui = useUi(); const store = useStoreInstance();
  if (!ui.selecting) return null;
  const ids = selectedIds(ui);
  const done = () => { ui.setSelecting(false); ui.select(null); };
  return (
    <div className="sel-bar" role="toolbar" aria-label="선택 동작">
      <span className="sel-count">{ids.length}개 선택</span>
      <button disabled={!ids.length} onClick={() => ui.setWhenSheet(ids)}><CalendarIcon />When</button>
      <button disabled={!ids.length} onClick={() => window.dispatchEvent(new CustomEvent('todo:move', { detail: ids }))}><MoveIcon />이동</button>
      <button disabled={!ids.length} onClick={() => { ids.forEach((id) => ui.toggleComplete(id)); done(); }}><CheckIcon />완료</button>
      <button disabled={!ids.length} onClick={() => { trashTodo(store, ids); ui.showToast(`${ids.length}개를 휴지통으로 옮겼습니다`); done(); }}><TrashIcon />삭제</button>
      <button className="sel-cancel" onClick={done}>취소</button>
    </div>
  );
}
