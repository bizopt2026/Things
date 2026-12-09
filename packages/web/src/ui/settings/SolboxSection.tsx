import { useState } from 'react';
import { useReplica } from '../../store/useStore';
import { DEFAULT_AREA_TITLE, loadSolbox, normalizeSolboxUrl, saveSolbox, workAreaId } from '../../sync/solbox';
import { RECENT_DONE_DAYS, pingSolbox, pushSolbox, pushTarget, restartSolboxPush, useSolboxPush } from '../../sync/solboxPush';
import { useUi } from '../uiState';
import { Row } from './Row';

const when = (ms: number) => new Date(ms).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const KEY_PREFIX = 'tz_';

/** 솔박스 주소, 연결 열쇠와 업무 영역 (이 기기에만 저장: 솔박스는 회사 PC에서만 열린다). */
export function SolboxSection() {
  const ui = useUi();
  const state = useReplica().state;
  const push = useSolboxPush();
  const [saved, setSaved] = useState(loadSolbox);
  const [url, setUrl] = useState(saved?.url ?? '');
  const [key, setKey] = useState(saved?.key ?? '');
  const [areaId, setAreaId] = useState(saved?.areaId ?? '');
  const [err, setErr] = useState('');
  const [checking, setChecking] = useState(false);
  const [who, setWho] = useState<string | null>(null);
  const areas = state.areas.filter((a) => !a.trashedAt);
  const effective = workAreaId(state, saved ?? (url ? { url, areaId: areaId || undefined } : null));
  const effectiveTitle = areas.find((a) => a.id === effective)?.title;
  const sending = !!pushTarget(saved);

  const check = async (s = saved) => {
    if (!s) return;
    setChecking(true); setWho(null);
    try { const name = await pingSolbox(s); setWho(name); setErr(''); return true; }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); return false; }
    finally { setChecking(false); }
  };

  const save = async () => {
    if (!url.trim()) { saveSolbox(null); setSaved(null); setErr(''); setWho(null); ui.showToast('솔박스 연결을 껐습니다'); return; }
    const base = normalizeSolboxUrl(url);
    if (!base) { setErr('http:// 또는 https:// 로 시작하는 솔박스 주소를 넣어 주세요.'); return; }
    const k = key.trim();
    if (k && !k.startsWith(KEY_PREFIX)) { setErr(`연결 열쇠는 ${KEY_PREFIX} 로 시작합니다. 솔박스 내 정보 › 띵즈 연결에서 복사해 넣어 주세요.`); return; }
    const next = { url: base, ...(areaId ? { areaId } : {}), ...(k ? { key: k } : {}) };
    const changed = !!k && (k !== saved?.key || base !== saved?.url);
    saveSolbox(next); setSaved(next); setUrl(base); setKey(k); setErr('');
    ui.showToast('저장했습니다');
    if (k && (await check(next))) void (changed ? restartSolboxPush() : pushSolbox());
  };

  const status = !saved ? '꺼짐'
    : `켜짐 · ${saved.url.replace(/^https?:\/\//, '')}${sending ? (push.error ? ' · 메모함 보내기 오류' : ' · 메모함 연결됨') : ''}`;
  const pushLine = push.running ? '메모함으로 보내는 중…'
    : push.lastRun ? `마지막으로 보낸 때 ${when(push.lastRun)}${push.lastCount ? ` · 최근 ${push.lastCount}개 반영` : ''} · 보낸 할 일 ${Object.keys(push.sent).length}개` : null;

  return (
    <Row title="솔박스" collapsible openWhen={!!push.error && sending} tone={saved ? (sending && push.error ? 'error' : 'idle') : 'local'} status={status}>
      <p className="set-help">연결 열쇠를 넣으면 업무 영역의 할 일(진행 중·완료)이 솔박스 <b>메모함</b>에 저절로 모입니다. 띵즈에서 고치면 메모도 바뀌고, 지우거나 업무 영역 밖으로 옮기면 메모함에서 숨겨집니다. 이 기기(회사 PC)에서 띵즈가 켜져 있을 때 보냅니다. 할 일을 끝내면 “솔박스에 기록”으로 활동 기록 쓰기 화면을 바로 열 수도 있습니다.</p>
      <form className="set-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <label>솔박스 주소<input value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" placeholder="https://솔박스-PC:8443" aria-describedby="solbox-help" /></label>
        <label>연결 열쇠<input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="tz_… (솔박스 내 정보 › 띵즈 연결)" autoComplete="off" spellCheck={false} aria-describedby="solbox-key-help" /></label>
        <p id="solbox-key-help" className="set-help">솔박스 <b>내 정보 › 띵즈 연결</b>에서 “연결 열쇠 만들기”를 누르면 나오는 열쇠입니다. 비워 두면 메모함으로 보내지 않습니다.</p>
        <label>업무 영역
          <select value={areaId} onChange={(e) => setAreaId(e.target.value)}>
            <option value="">{`“${DEFAULT_AREA_TITLE}” 영역 (기본)`}</option>
            {areas.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </select>
        </label>
        <p id="solbox-help" className="set-help">
          {effectiveTitle ? `“${effectiveTitle}” 영역과 그 안 프로젝트의 할 일이 대상입니다.` : `“${DEFAULT_AREA_TITLE}” 영역이 없습니다. 영역을 만들거나 위에서 골라 주세요.`}
          {' '}처음 보낼 때 {RECENT_DONE_DAYS}일보다 오래전에 끝낸 할 일은 빼고 보냅니다. 주소를 비우고 저장하면 끕니다.
        </p>
        {who !== null && !err && <p className="set-help" role="status">연결됐습니다{who ? ` · ${who}님의 메모함` : ''}</p>}
        {sending && pushLine && !push.error && <p className="set-help" role="status">{pushLine}</p>}
        {(err || (sending && push.error)) && <p className="set-error" role="alert">{err || push.error}</p>}
        <div className="set-actions">
          <button className="set-btn" type="submit" disabled={checking}>저장</button>
          {sending && <button className="set-btn quiet" type="button" disabled={checking} onClick={() => void check()}>{checking ? '확인하는 중…' : '연결 확인'}</button>}
          {sending && <button className="set-btn quiet" type="button" disabled={push.running} onClick={() => void pushSolbox()}>지금 보내기</button>}
        </div>
      </form>
    </Row>
  );
}
