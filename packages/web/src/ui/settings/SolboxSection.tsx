import { useState } from 'react';
import { useReplica } from '../../store/useStore';
import { checkSolbox, DEFAULT_AREA_TITLE, loadSolbox, normalizeSolboxUrl, saveSolbox, sendSolboxNow, useSolboxStatus, workAreaId } from '../../sync/solbox';
import { useUi } from '../uiState';

const hhmm = (ms: number) => new Date(ms).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** 솔박스 메모함 연결 (이 기기에만 저장: 솔박스는 회사 PC 에서만 닿는다). */
export function SolboxSection() {
  const ui = useUi();
  const state = useReplica().state;
  const status = useSolboxStatus();
  const [saved, setSaved] = useState(loadSolbox);
  const [url, setUrl] = useState(saved?.url ?? '');
  const [key, setKey] = useState(saved?.key ?? '');
  const [areaId, setAreaId] = useState(saved?.areaId ?? '');
  const [err, setErr] = useState('');
  const [who, setWho] = useState('');
  const [busy, setBusy] = useState(false);
  const areas = state.areas.filter((a) => !a.trashedAt);
  const effectiveTitle = areas.find((a) => a.id === workAreaId(state, { areaId: areaId || undefined }))?.title;

  const save = async () => {
    const base = normalizeSolboxUrl(url);
    if (!base) { setErr('http:// 또는 https:// 로 시작하는 솔박스 주소를 넣어 주세요.'); return; }
    if (!key.trim()) { setErr('솔박스 내 정보 › 띵즈 연결에서 만든 연결 열쇠를 넣어 주세요.'); return; }
    const next = { url: base, key: key.trim(), ...(areaId ? { areaId } : {}) };
    setBusy(true); setErr('');
    const r = await checkSolbox(next);
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    saveSolbox(next); setSaved(next); setUrl(base); setWho(r.name);
    ui.showToast('솔박스에 연결했습니다');
  };
  const disconnect = () => { saveSolbox(null); setSaved(null); setKey(''); setWho(''); ui.showToast('솔박스 연결을 껐습니다'); };

  return (
    <section className="set-card" aria-label="솔박스">
      <h2>솔박스</h2>
      <p className="set-sub">업무 영역의 할 일(진행 중·완료)이 저절로 솔박스 <strong>메모함</strong>에 들어갑니다. 고치거나 지우면 메모함에도 반영됩니다. 솔박스가 열리는 이 기기(회사 PC)에서 띵즈가 켜져 있을 때 보냅니다.</p>
      {saved && (
        <p className={`set-status ${status.error ? 'error' : 'synced'}`} role="status" aria-label="솔박스 상태">
          <span className={`sync-dot ${status.error ? 'error' : status.running ? 'syncing' : 'synced'}`} aria-hidden />
          {status.error ? status.error : status.running ? '보내는 중…' : status.lastOk ? `마지막으로 보낸 때 ${hhmm(status.lastOk)}` : `연결됨${who ? ` · ${who}님의 메모함` : ''}`}
        </p>
      )}
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label>솔박스 주소<input value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" placeholder="https://솔박스-PC:8443" /></label>
        <label>연결 열쇠<input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" placeholder="tz_…" aria-describedby="solbox-key-help" /></label>
        <p id="solbox-key-help" className="set-sub">솔박스 → 내 정보 → 띵즈 연결에서 “연결 열쇠 만들기”를 누르면 주소와 열쇠가 보입니다.</p>
        <label>업무 영역
          <select value={areaId} onChange={(e) => setAreaId(e.target.value)}>
            <option value="">{`“${DEFAULT_AREA_TITLE}” 영역 (기본)`}</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </select>
        </label>
        <p className="set-sub">{effectiveTitle ? `“${effectiveTitle}” 영역과 그 안 프로젝트의 할 일을 보냅니다.` : `“${DEFAULT_AREA_TITLE}” 영역이 없습니다. 영역을 만들거나 위에서 골라 주세요.`}</p>
        {err && <p className="set-error" role="alert">{err}</p>}
        <button className="set-btn" type="submit" disabled={busy}>{busy ? '확인 중…' : '확인하고 저장'}</button>
      </form>
      {saved && (
        <div className="set-actions set-inline">
          <button className="set-btn" disabled={status.running} onClick={() => sendSolboxNow()}>지금 보내기</button>
          <button className="set-btn quiet" onClick={disconnect}>연결 끊기</button>
        </div>
      )}
    </section>
  );
}
