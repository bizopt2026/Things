import { useEffect, useState } from 'react';
import type { Conn } from '../../sync/connection';
import { createQuickKey, dropQuickKey, quickKeyStatus, quickUrl, type QuickKeyStatus } from '../../sync/quickKey';
import { ConfirmSheet } from '../manage';
import { useUi } from '../uiState';
import { Block, Row } from './Row';

const when = (ms: number) => new Date(ms).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function statusLine(s: QuickKeyStatus): string {
  if (!s.exists) return '열쇠 없음';
  return s.lastUsedAt ? `열쇠 있음 · 마지막 사용 ${when(s.lastUsedAt)}` : '열쇠 있음 · 아직 쓰지 않음';
}

/** 단축어 입력: the key the iPhone shortcut uses to send a to-do (a meeting transcript) to the server. */
export function QuickKeySection({ conn }: { conn: Conn }) {
  const ui = useUi();
  const [status, setStatus] = useState<QuickKeyStatus | null>(null);
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<'new' | 'drop' | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setErr(''); setBusy(true);
    try { await fn(); setStatus(await quickKeyStatus(conn)); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => { void run(async () => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const make = () => run(async () => { setKey(await createQuickKey(conn)); });
  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); ui.showToast(`${what} 복사했습니다`); } catch { ui.showToast('복사하지 못했습니다. 직접 선택해 복사하세요'); }
  };

  if (!status) return <Row title="단축어 입력" tone={err ? 'error' : undefined} status={err || '불러오는 중…'} />;
  return (
    <Row title="단축어 입력" collapsible openWhen={false} tone={status.exists ? 'idle' : 'local'} status={statusLine(status)} statusLabel="단축어 입력 상태">
      <p className="set-help">iPhone 단축어가 이 열쇠로 할 일을 보냅니다. 회의 녹음 전사본을 솔박스로 보낼 때 씁니다.</p>
      {key && (
        <Block title="새 열쇠">
          <div className="set-field-row">
            <label>입력 열쇠<input readOnly value={key} onFocus={(e) => e.target.select()} /></label>
            <button className="set-btn" type="button" onClick={() => void copy(key, '열쇠를')}>복사</button>
          </div>
          <div className="set-field-row">
            <label>보낼 주소<input readOnly value={quickUrl(conn)} onFocus={(e) => e.target.select()} /></label>
            <button className="set-btn quiet" type="button" onClick={() => void copy(quickUrl(conn), '주소를')}>복사</button>
          </div>
          <p className="set-help">이 화면을 떠나면 다시 볼 수 없습니다. 단축어의 “URL 콘텐츠 가져오기”에 주소와 열쇠를 넣으세요.</p>
        </Block>
      )}
      {err && <p className="set-error" role="alert">{err}</p>}
      <div className="set-actions set-footer">
        {status.exists
          ? <>
            <button className="set-btn quiet" disabled={busy} onClick={() => setAsking('new')}>새 열쇠 만들기</button>
            <button className="set-btn quiet danger" disabled={busy} onClick={() => setAsking('drop')}>끊기</button>
          </>
          : <button className="set-btn" disabled={busy} onClick={() => void make()}>열쇠 만들기</button>}
      </div>
      {asking === 'new' && <ConfirmSheet label="새 열쇠 만들기" action="새로 만들기" onClose={() => setAsking(null)} onConfirm={() => void make()}>
        지금 쓰는 열쇠는 바로 못 쓰게 됩니다. 단축어에 새 열쇠를 다시 넣어야 합니다.
      </ConfirmSheet>}
      {asking === 'drop' && <ConfirmSheet label="단축어 입력 끊기" action="끊기" onClose={() => setAsking(null)} onConfirm={() => void run(async () => { await dropQuickKey(conn); setKey(''); })}>
        열쇠를 지웁니다. 단축어가 보내는 할 일을 더 받지 않습니다.
      </ConfirmSheet>}
    </Row>
  );
}
