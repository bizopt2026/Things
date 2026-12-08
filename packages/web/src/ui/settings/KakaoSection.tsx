import { ConfirmSheet } from '../manage';
import { useEffect, useState } from 'react';
import type { Conn } from '../../sync/connection';
import { connectKakao, connectKakaoIcs, disconnectKakao, importKakaoNow, refreshKakao, useKakao, type KakaoStatus } from '../../sync/kakao';

const when = (ms: number) => new Date(ms).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

function statusLine(k: KakaoStatus): string {
  if (!k.connected) return '연결 안 됨';
  const via = k.source === 'ics' ? 'iCal 주소로 연결됨' : '카카오 계정으로 연결됨';
  if (k.status === 'error') return `${via} · 가져오기 실패`;
  if (k.status === 'reauth') return `${via} · 다시 연결 필요`;
  return k.lastImport ? `${via} · 마지막 가져오기 ${when(k.lastImport)}` : via;
}

/** Kakao Talk Calendar: connect the account the server imports events from. */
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
  // Open the sign-in window inside the click (Safari blocks popups opened after an await), then point it at Kakao.
  const connect = () => {
    const w = window.open('', 'kakao-connect', 'width=520,height=680');
    void run(async () => {
      try {
        const url = await connectKakao(conn);
        if (w) w.location.href = url; else window.location.href = url;
      } catch (e) { w?.close(); throw e; }
      const timer = setInterval(() => { if (!w || w.closed) { clearInterval(timer); void refreshKakao(conn).catch(() => {}); } }, 700);
    });
  };
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible') void refreshKakao(conn).catch(() => {}); };
    window.addEventListener('focus', on); document.addEventListener('visibilitychange', on);
    return () => { window.removeEventListener('focus', on); document.removeEventListener('visibilitychange', on); };
  }, [conn]);

  if (!k) return <section className="set-card" aria-label="카카오 톡캘린더"><h2>카카오 톡캘린더</h2><p className="set-sub">불러오는 중…</p></section>;
  const tone = !k.connected ? 'local' : k.status === 'error' || k.status === 'reauth' ? 'error' : 'idle';
  return (
    <section className="set-card" aria-label="카카오 톡캘린더">
      <h2>카카오 톡캘린더</h2>
      <p className={`set-status ${tone}`} role="status" aria-label="카카오 상태"><span className={`sync-dot ${tone}`} aria-hidden />{statusLine(k)}</p>
      <form className="set-inline" onSubmit={(e) => {
        e.preventDefault(); setIcsErr(''); setBusy(true);
        void connectKakaoIcs(conn, ics.trim()).then(() => setIcs(''), (x: Error) => setIcsErr(x.message || 'iCal 주소로 연결하지 못했습니다.')).finally(() => setBusy(false));
      }}>
        <div className="set-field-row">
          <label>iCal 주소<input value={ics} onChange={(e) => { setIcs(e.target.value); setIcsErr(''); }} inputMode="url" autoComplete="off" placeholder="webcal://…  또는  https://…"
            aria-invalid={!!icsErr} aria-describedby={icsErr ? 'kakao-ics-err' : 'kakao-ics-help'} /></label>
          <button className="set-btn" type="submit" disabled={busy || !ics.trim()}>iCal 주소로 연결</button>
        </div>
        {icsErr && <p className="set-error" id="kakao-ics-err" role="alert">{icsErr}</p>}
        <p className="set-sub" id="kakao-ics-help">카카오톡 → 캘린더 → 설정 → 캘린더 관리에서 iCal 주소를 복사해 붙여 넣으세요. 일정 제목까지 15분마다 가져옵니다. 이 주소는 일정을 볼 수 있는 비밀 링크입니다.</p>
      </form>
      <div className="set-actions">
        <button className="set-btn" disabled={busy || !k.configured} onClick={connect}>카카오 계정 연결</button>
        {!k.configured && <span className="set-sub">서버에 KAKAO_CLIENT_ID를 설정하면 연결할 수 있습니다</span>}
      </div>
      {err && <p className="set-error" role="alert">{err}</p>}
      {k.connected && (
        <div className="set-actions set-footer">
          <button className="set-btn" disabled={busy} onClick={() => void run(() => importKakaoNow(conn))}>지금 가져오기</button>
          <button className="set-btn quiet" disabled={busy} onClick={() => setAsking(true)}>연결 끊기</button>
          {asking && <ConfirmSheet label="카카오 연결 끊기" action="연결 끊기" onClose={() => setAsking(false)} onConfirm={() => void run(() => disconnectKakao(conn))}>
            카카오 일정을 이 앱에서 지웁니다. 카카오톡의 일정은 그대로입니다.
          </ConfirmSheet>}
        </div>
      )}
    </section>
  );
}
