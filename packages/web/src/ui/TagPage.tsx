import { useReplica, useStoreInstance } from '../store/useStore';
import { trashTag, updateTag } from '../store/actions';
import { NameInput, PageMenu } from './manage';
import { navigate } from './Router';
import { useUi } from './uiState';
import { SectionedList } from './list/ListView';
import { todoHasTag } from '@todo/core';
import { byOrder, contextLabel } from './lists';
import { PageHead } from './pages';
import { TagIcon } from './icons';

/** Open to-dos carrying a tag (reached from Type Travel). */
export function TagPage({ id }: { id: string }) {
  const s = useReplica().state; const store = useStoreInstance(); const ui = useUi();
  const tag = s.tags.find((t) => t.id === id);
  const todos = s.todos.filter((t) => t.status === 'open' && !t.trashedAt && todoHasTag(t, id, s)).sort(byOrder);
  return (
    <div className="page">
      <PageHead icon={<TagIcon />} title={tag ? <NameInput label="태그 이름" placeholder="태그" value={tag.title} onSave={(v) => { if (v) updateTag(store, id, { title: v }); }} /> : '태그를 찾을 수 없습니다'}>
        {tag && <PageMenu label="태그 메뉴" items={[
          { label: '태그 삭제', danger: true, run: () => { trashTag(store, id); navigate('/'); ui.showToast(`‘${tag.title}’ 태그를 지웠습니다`); } },
        ]} />}
      </PageHead>
      <SectionedList sections={[{ key: 'tag', todos, rowOptions: (t) => ({ context: contextLabel(t, s), showStar: true }) }]}
        empty={<div className="empty"><TagIcon /><span>이 태그가 붙은 할 일이 없습니다.</span></div>} />
    </div>
  );
}
