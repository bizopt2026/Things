import { ConfirmSheet } from '../manage';
import { Block, Row } from './Row';
import { useState } from 'react';
import type { Conn } from '../../sync/connection';
import { connectKakaoIcs, disconnectKakao, importKakaoNow, useKakao, type KakaoStatus } from '../../sync/kakao';

const when = (ms: number) => new Date(ms).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function statusLine(k: KakaoStatus): string {
  if (!k.connected) return '연결 안 됨';
  if (k.status === 'reauth') return 'iCal 주소로 다시 연결 필요';
  const via = 'iCal 주소로 연결됨';
  if (k.status === 'error') return `${via} · 가져오기 실패`;
  return k.lastImport ? `${via} · 마지막 가져오기 ${when(k.lastImport)}` : via;
}

/** Kakao Talk Calendar: the private iCal address the server imports events from. */
export function KakaoSection({ conn }: { conn: Conn }) {
  const k = useKakao();
  const [err, setErr] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ics, setIcs] = useState('');
  const [icsErr, setIcsErr] = useState('');

  const run = async (fn: () => Promise<unknown>) => {
    setErr(''); setBusy(true);
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (!k) return <Row title="카카오 톡캘린더" status="불러오는 중…" />;
  const tone = !k.connected ? 'local' as const : k.status === 'error' || k.status === 'reauth' ? 'error' as const : 'idle' as const;
  return (
    <Row title="카카오 톡캘린더" collapsible openWhen={!k.connected || k.status === 'error' || k.status === 'reauth'}
      tone={tone} status={statusLine(k)} statusLabel="카카오 상태">
      {k.status === 'reauth' && k.lastError && <p className="set-error" role="alert">{k.lastError}</p>}
      <Block title={k.connected && k.status !== 'reauth' ? 'iCal 주소 바꾸기' : '연결'}>
        <form className="set-field-row" onSubmit={(e) => {
          e.preventDefault(); setIcsErr(''); setBusy(true);
          void connectKakaoIcs(conn, ics.trim()).then(() => setIcs(''), (x: Error) => setIcsErr(x.message || 'iCal 주소로 연결하지 못했습니다.')).finally(() => setBusy(false));
        }}>
          <label>iCal 주소<input value={ics} onChange={(e) => { setIcs(e.target.value); setIcsErr(''); }} inputMode="url" autoComplete="off" placeholder="webcal://…  또는  https://…"
            aria-invalid={!!icsErr} aria-describedby={icsErr ? 'kakao-ics-err' : 'kakao-ics-help'} /></label>
          <button className="set-btn" type="submit" disabled={busy || !ics.trim()}>iCal 주소로 연결</button>
        </form>
        {icsErr && <p className="set-error" id="kakao-ics-err" role="alert">{icsErr}</p>}
        <p className="set-help" id="kakao-ics-help">카카오톡 → 캘린더 → 설정 → 캘린더 관리에서 iCal 주소를 복사해 붙여 넣으세요. 일정 제목까지 15분마다 가져옵니다. 이 주소는 일정을 볼 수 있는 비밀 링크입니다.</p>
      </Block>
      {err && <p className="set-error" role="alert">{err}</p>}
      {k.connected && (
        <div className="set-actions set-footer">
          <button className="set-btn" disabled={busy} onClick={() => void run(() => importKakaoNow(conn))}>지금 가져오기</button>
          <button className="set-btn quiet danger" disabled={busy} onClick={() => setAsking(true)}>연결 끊기</button>
          {asking && <ConfirmSheet label="카카오 연결 끊기" action="연결 끊기" onClose={() => setAsking(false)} onConfirm={() => void run(() => disconnectKakao(conn))}>
            카카오 일정을 이 앱에서 지웁니다. 카카오톡의 일정은 그대로입니다.
          </ConfirmSheet>}
        </div>
      )}
    </Row>
  );
}
