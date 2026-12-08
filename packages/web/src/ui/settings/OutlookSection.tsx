import { ConfirmSheet } from '../manage';
import { Block, Row } from './Row';
import { useEffect, useState } from 'react';
import type { Conn } from '../../sync/connection';
import { desktopInvoke, serverWrites, setDesktopOutlook, setDesktopRead, syncDesktopOutlook, useDesktopOutlook } from '../../sync/desktopOutlook';
import { connectGraph, connectIcs, disconnectOutlook, importOutlookNow, refreshOutlook, saveOutlookSettings, useOutlook, type OutlookStatus } from '../../sync/outlook';

const DAYS = ['월', '화', '수', '목', '금', '토', '일'];
const LEVEL: Record<1 | 2 | 3, string> = {
  1: '회사 계정 · 일정 읽기와 바쁨 쓰기',
  2: '회사 계정 · 일정 읽기만',
  3: 'ICS 구독 · 일정 읽기만 (몇 시간 늦을 수 있음)',
};
const when = (ms: number) => new Date(ms).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

const tone = (o: OutlookStatus) => (o.level === null ? 'local' as const : o.status === 'ok' || !o.status ? 'idle' as const : 'error' as const);

function statusLine(o: OutlookStatus): string {
  if (o.level === null) return '연결 안 됨';
  const base = o.level === 3 && o.desktopRead ? 'Windows 앱이 이 PC의 Outlook에서 직접 읽는 중 (ICS 쓰지 않음)' : LEVEL[o.level];
  if (o.status === 'reauth') return `${base} · 다시 연결 필요`;
  if (o.status === 'error') return `${base} · 가져오기 실패`;
  return o.lastImport ? `${base} · 마지막 가져오기 ${when(o.lastImport)}` : base;
}

/** Company calendar: how it is connected, and the work hours that decide what is mirrored as busy. */
export function OutlookSection({ conn }: { conn: Conn }) {
  const o = useOutlook();
  const [ics, setIcs] = useState('');
  const [err, setErr] = useState('');
  const [icsErr, setIcsErr] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('18:00');
  const [subject, setSubject] = useState('바쁨');
  const loaded = o?.settings;
  useEffect(() => {
    if (!loaded) return;
    setDays(loaded.workHours.days); setStart(loaded.workHours.start); setEnd(loaded.workHours.end); setSubject(loaded.busySubject);
  }, [loaded?.workHours.days.join(), loaded?.workHours.start, loaded?.workHours.end, loaded?.busySubject]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn: () => Promise<unknown>) => {
    setErr(''); setBusy(true);
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  // Open the sign-in window inside the click (Safari blocks popups opened after an await), then point it at Microsoft.
  const graph = (access: 'write' | 'read') => {
    const w = window.open('', 'outlook-connect', 'width=520,height=680');
    void run(async () => {
      try {
        const url = await connectGraph(conn, access);
        if (w) w.location.href = url; else window.location.href = url;
      } catch (e) { w?.close(); throw e; }
      // When the sign-in window closes, show the new connection level.
      const timer = setInterval(() => { if (!w || w.closed) { clearInterval(timer); void refreshOutlook(conn).catch(() => {}); } }, 700);
    });
  };
  // Coming back to this tab (e.g. after signing in elsewhere) also refreshes the status.
  useEffect(() => {
    const on = () => { if (document.visibilityState === 'visible') void refreshOutlook(conn).catch(() => {}); };
    window.addEventListener('focus', on); document.addEventListener('visibilitychange', on);
    return () => { window.removeEventListener('focus', on); document.removeEventListener('visibilitychange', on); };
  }, [conn]);

  const desk = useDesktopOutlook();
  const inShell = !!desktopInvoke();
  if (!o) return <Row title="Outlook" status="불러오는 중…" />;
  const connected = o.level !== null;
  return (
    <Row title="Outlook" collapsible openWhen={!connected || o.status === 'error' || o.status === 'reauth'}
      tone={tone(o)} status={statusLine(o)} statusLabel="Outlook 상태">
      {o.lastError && o.status !== 'ok' && <p className="set-error" role="alert">{o.lastError}</p>}

      <Block title={connected ? '연결 방법 바꾸기' : '연결'}>
        {o.graphConfigured ? (
          <div className="set-actions">
            <button className="set-btn" disabled={busy} onClick={() => graph('write')}>회사 계정 연결(읽기·쓰기)</button>
            <button className="set-btn" disabled={busy} onClick={() => graph('read')}>읽기만 연결</button>
          </div>
        ) : <p className="set-help">이 서버에는 회사 계정 연결이 설정되어 있지 않아 ICS 주소로 연결합니다. (설정 방법: 배포 안내의 “Azure 앱 등록”)</p>}
        <form className="set-field-row" onSubmit={(e) => {
          e.preventDefault(); setIcsErr(''); setBusy(true);
          void connectIcs(conn, ics.trim()).then(() => setIcs(''), (x: Error) => setIcsErr(x.message || 'ICS 주소로 연결하지 못했습니다.')).finally(() => setBusy(false));
        }}>
          <label>ICS 주소<input value={ics} onChange={(e) => { setIcs(e.target.value); setIcsErr(''); }} inputMode="url" placeholder="https://outlook.office365.com/…/calendar.ics"
            aria-invalid={!!icsErr} aria-describedby={icsErr ? 'ics-err' : undefined} /></label>
          <button className="set-btn" type="submit" disabled={busy || !ics.trim()}>ICS 주소로 연결</button>
        </form>
        {icsErr && <p className="set-error" id="ics-err" role="alert">{icsErr}</p>}
      </Block>

      {(inShell && !serverWrites(o)) || (connected && !o.canWrite) ? (
        <Block title="바쁨 쓰기">
          {connected && !o.canWrite && !(inShell && desk.on) && (
            <p className="set-note">이 단계에서는 서버가 Outlook에 바쁨을 쓰지 않습니다. 업무 시간의 개인 일정은 직접 막아 두거나, Windows 앱에서 “이 PC의 Outlook에 바쁨 쓰기”를 켜세요.</p>
          )}
          {inShell && !serverWrites(o) && <DesktopWriter />}
        </Block>
      ) : null}

      <Block title="업무 시간과 바쁨 표시">
        <form className="set-form" onSubmit={(e) => { e.preventDefault(); setSaved(false); void run(async () => { await saveOutlookSettings(conn, { workHours: { days, start, end }, busySubject: subject }); setSaved(true); }); }}>
          <fieldset className="set-hours">
            <legend className="visually-hidden">업무 시간</legend>
            <div className="day-toggles" role="group" aria-label="요일">
              {DAYS.map((d, i) => (
                <label key={d} className="day-toggle">
                  <input type="checkbox" aria-label={d} checked={days.includes(i + 1)}
                    onChange={(e) => setDays((xs) => (e.target.checked ? [...xs, i + 1].sort() : xs.filter((x) => x !== i + 1)))} />
                  <span aria-hidden>{d}</span>
                </label>
              ))}
            </div>
            <div className="set-pair">
              <label>시작<input type="time" value={start} onChange={(e) => setStart(e.target.value)} step={900} /></label>
              <label>끝<input type="time" value={end} onChange={(e) => setEnd(e.target.value)} step={900} /></label>
            </div>
          </fieldset>
          <label>바쁨 문구<input value={subject} maxLength={40} onChange={(e) => { setSubject(e.target.value); setSaved(false); }} aria-describedby="busy-help" /></label>
          <p className="set-help" id="busy-help">Outlook에는 이 문구만 씁니다. 개인 일정의 제목·장소·메모는 보내지 않습니다.</p>
          <div className="set-actions">
            <button className="set-btn" type="submit" disabled={busy || !days.length || start >= end}>업무 시간 저장</button>
            {saved && <span className="set-saved" role="status">저장했습니다</span>}
          </div>
        </form>
      </Block>

      {err && <p className="set-error" role="alert">{err}</p>}
      {connected && (
        <div className="set-actions set-footer">
          <button className="set-btn" disabled={busy} onClick={() => void run(() => importOutlookNow(conn))}>지금 가져오기</button>
          <button className="set-btn quiet danger" disabled={busy} onClick={() => setAsking(true)}>Outlook 연결 끊기</button>
          {asking && <ConfirmSheet label="Outlook 연결 끊기" action="연결 끊기" onClose={() => setAsking(false)} onConfirm={() => void run(() => disconnectOutlook(conn))}>
            가져온 회사 일정이 앱에서 사라집니다. 다시 연결하면 다시 가져옵니다.
          </ConfirmSheet>}
        </div>
      )}
    </Row>
  );
}

/** Windows app only: write busy time straight into desktop (classic) Outlook on this PC. */
function DesktopWriter() {
  const d = useDesktopOutlook();
  const status = d.running ? 'Outlook에 반영하는 중…'
    : d.error ? null
    : d.on && d.lastRun ? `마지막 반영 ${when(d.lastRun)}` : null;
  return (
    <div className="set-desktop">
      <label className="set-check">
        <input type="checkbox" checked={d.on} disabled={d.running} onChange={(e) => void setDesktopOutlook(e.target.checked)} />
        이 PC의 Outlook에 바쁨 쓰기
      </label>
      <p className="set-help">이 PC의 클래식 Outlook에 직접 씁니다(회사 계정 동의 필요 없음). 앱이 켜져 있을 때 반영되며, 끄면 앞으로의 바쁨 일정을 지웁니다.</p>
      {status && <p className="set-help" role="status">{status}</p>}
      {d.error && <p className="set-error" role="alert">{d.error}</p>}
      <label className="set-check">
        <input type="checkbox" checked={d.read} disabled={d.running} onChange={(e) => void setDesktopRead(e.target.checked)} />
        이 PC의 Outlook에서 회사 일정 읽기
      </label>
      <p className="set-help">Teams·Outlook에 잡힌 회의를 2분 안에 가져옵니다(ICS는 몇 시간 늦을 수 있음). 켜 두면 ICS는 쓰지 않아 바쁨 일정이 “비공개 약속”으로 중복되지 않습니다. 이 PC가 3일 넘게 꺼져 있으면 ICS로 돌아갑니다.</p>
      {d.read && d.lastRead && !d.readError && <p className="set-help" role="status">마지막 읽기 {when(d.lastRead)}</p>}
      {d.readError && <p className="set-error" role="alert">{d.readError}</p>}
      {(d.on || d.read) && <div className="set-actions"><button className="set-btn" disabled={d.running} onClick={() => void syncDesktopOutlook()}>지금 반영</button></div>}
    </div>
  );
}
