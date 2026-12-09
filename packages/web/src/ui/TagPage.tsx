import { useEffect, useRef, useState } from 'react';
import { useReplica, useStoreInstance } from '../store/useStore';
import { trashTag, updateTag } from '../store/actions';
import { NameInput, PageMenu } from './manage';
import { navigate } from './Router';
import { useUi } from './uiState';
import { SectionedList } from './list/ListView';
import { canParent, tagForShortcut, todoHasTag } from '@todo/core';
import { byOrder, contextLabel } from './lists';
import { PageHead } from './pages';
import { TagIcon } from './icons';
import { Sheet } from './today/Sheet';

/** Open to-dos carrying a tag (reached from Type Travel). */
export function TagPage({ id }: { id: string }) {
  const s = useReplica().state; const store = useStoreInstance(); const ui = useUi();
  const [sheet, setSheet] = useState<'parent' | 'shortcut' | null>(null);
  const tag = s.tags.find((t) => t.id === id);
  const todos = s.todos.filter((t) => t.status === 'open' && !t.trashedAt && todoHasTag(t, id, s)).sort(byOrder);
  return (
    <div className="page">
      <PageHead icon={<TagIcon />} title={tag ? <NameInput label="태그 이름" placeholder="태그" value={tag.title} onSave={(v) => { if (v) updateTag(store, id, { title: v }); }} /> : '태그를 찾을 수 없습니다'}>
        {tag && <PageMenu label="태그 메뉴" items={[
          { label: '상위 태그 정하기', run: () => setSheet('parent') },
          { label: '단축키 정하기', run: () => setSheet('shortcut') },
          { label: '태그 삭제', danger: true, run: () => { trashTag(store, id); navigate('/'); ui.showToast(`‘${tag.title}’ 태그를 지웠습니다`); } },
        ]} />}
      </PageHead>
      <SectionedList sections={[{ key: 'tag', todos, rowOptions: (t) => ({ context: contextLabel(t, s), showStar: true }) }]}
        empty={<div className="empty"><TagIcon /><span>이 태그가 붙은 할 일이 없습니다.</span></div>} />
      {tag && sheet === 'parent' && (
        <Sheet label="상위 태그 정하기" onClose={() => setSheet(null)}>
          <h2 className="sheet-title">상위 태그 정하기</h2>
          <div className="popover-list">
            <button className={`popover-item ${tag.parentId ? '' : 'selected'}`} onClick={() => { updateTag(store, id, { parentId: undefined }); setSheet(null); }}>상위 없음</button>
            {s.tags.filter((t) => !t.trashedAt && t.id !== id && canParent(s, id, t.id)).sort((a, b) => a.title.localeCompare(b.title, 'ko')).map((t) => (
              <button key={t.id} className={`popover-item ${tag.parentId === t.id ? 'selected' : ''}`} onClick={() => { updateTag(store, id, { parentId: t.id }); setSheet(null); }}>{t.title}</button>
            ))}
          </div>
        </Sheet>
      )}
      {tag && sheet === 'shortcut' && <ShortcutSheet id={id} onClose={() => setSheet(null)} />}
    </div>
  );
}

/** Captures one key for a tag's shortcut; the capture element holds focus, so clicking inside the sheet keeps it working. */
function ShortcutSheet({ id, onClose }: { id: string; onClose(): void }) {
  const s = useReplica().state; const store = useStoreInstance();
  const tag = s.tags.find((t) => t.id === id)!;
  const [notice, setNotice] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const h = setTimeout(() => ref.current?.focus(), 0); return () => clearTimeout(h); }, []);
  return (
    <Sheet label="단축키 정하기" onClose={onClose}>
      <div ref={ref} tabIndex={-1} className="shortcut-capture" style={{ outline: 'none' }} onKeyDown={(e) => {
        const m = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code);
        if (!m || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault(); e.stopPropagation();
        const key = (m[1] ?? m[2]!).toLowerCase();
        const other = tagForShortcut(s, key);
        if (other && other.id !== id) { setNotice(`‘${other.title}’ 태그가 쓰고 있습니다`); return; }
        updateTag(store, id, { shortcut: key }); onClose();
      }}>
        <h2 className="sheet-title">단축키 정하기</h2>
        <p className="confirm-text">{tag.shortcut ? `지금은 Shift+${tag.shortcut.toUpperCase()}입니다. ` : ''}영문자나 숫자 키 하나를 누르세요. 선택한 할 일에서 Shift와 함께 누르면 이 태그를 붙이거나 뗍니다.</p>
        {notice && <p className="confirm-text" role="alert">{notice}</p>}
        <div className="sheet-actions">
          <button onClick={onClose}>취소</button>
          <button onClick={() => { updateTag(store, id, { shortcut: undefined }); onClose(); }}>지우기</button>
        </div>
      </div>
    </Sheet>
  );
}
