import { useState } from 'react';
import { useReplica } from '../../store/useStore';
import { DEFAULT_AREA_TITLE, loadSolbox, normalizeSolboxUrl, saveSolbox, workAreaId } from '../../sync/solbox';
import { useUi } from '../uiState';
import { Row } from './Row';

/** 솔박스 주소와 업무 영역 (이 기기에만 저장: 솔박스는 회사 PC에서만 열린다). */
export function SolboxSection() {
  const ui = useUi();
  const state = useReplica().state;
  const saved = loadSolbox();
  const [url, setUrl] = useState(saved?.url ?? '');
  const [areaId, setAreaId] = useState(saved?.areaId ?? '');
  const [err, setErr] = useState('');
  const areas = state.areas.filter((a) => !a.trashedAt);
  const effective = workAreaId(state, saved ?? (url ? { url, areaId: areaId || undefined } : null));
  const effectiveTitle = areas.find((a) => a.id === effective)?.title;

  const save = () => {
    if (!url.trim()) { saveSolbox(null); setErr(''); ui.showToast('솔박스 연결을 껐습니다'); return; }
    const base = normalizeSolboxUrl(url);
    if (!base) { setErr('http:// 또는 https:// 로 시작하는 솔박스 주소를 넣어 주세요.'); return; }
    saveSolbox({ url: base, ...(areaId ? { areaId } : {}) });
    setUrl(base); setErr('');
    ui.showToast('저장했습니다');
  };

  return (
    <Row title="솔박스" collapsible openWhen={false} tone={saved ? 'idle' : 'local'}
      status={saved ? `켜짐 · ${saved.url.replace(/^https?:\/\//, '')}` : '꺼짐'}>
      <p className="set-help">업무 영역의 할 일을 끝내면 “솔박스에 기록”이 떠서 솔박스의 활동 기록 쓰기 화면을 내용이 채워진 채로 엽니다. 저장은 솔박스에서 확인하고 누릅니다. 솔박스가 열리는 이 기기(회사 PC)에만 저장됩니다.</p>
      <form className="set-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label>솔박스 주소<input value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" placeholder="https://솔박스-PC:8443" aria-describedby="solbox-help" /></label>
        <label>업무 영역
          <select value={areaId} onChange={(e) => setAreaId(e.target.value)}>
            <option value="">{`“${DEFAULT_AREA_TITLE}” 영역 (기본)`}</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </select>
        </label>
        <p id="solbox-help" className="set-help">
          {effectiveTitle ? `“${effectiveTitle}” 영역과 그 안 프로젝트의 할 일이 대상입니다.` : `“${DEFAULT_AREA_TITLE}” 영역이 없습니다. 영역을 만들거나 위에서 골라 주세요.`}
          {' '}주소를 비우고 저장하면 끕니다.
        </p>
        {err && <p className="set-error" role="alert">{err}</p>}
        <div className="set-actions"><button className="set-btn" type="submit">저장</button></div>
      </form>
    </Row>
  );
}
