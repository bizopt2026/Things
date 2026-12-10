import { useEffect, useState } from 'react';
import { useStoreInstance } from '../../store/useStore';
import { loadConn, registerWithCode, registerWithSecret, requestPairCode, saveConn, type Conn } from '../../sync/connection';
import { desktopInvoke } from '../../sync/desktopOutlook';
import { platformOf } from '../../sync/desktopAlerts';
import { startSync } from '../../sync/start';
import { getSyncClient, SYNC_TEXT, useSyncStatus } from '../syncStatus';
import { Shortcuts } from '../Shortcuts';
import { ConfirmSheet } from '../manage';
import { finePointer } from '../pickers/Popover';
import { PageHead } from '../pages';
import { GearIcon } from '../icons';
import { useUi } from '../uiState';
import { OutlookSection } from './OutlookSection';
import { KakaoSection } from './KakaoSection';
import { SolboxSection } from './SolboxSection';
import { QuickKeySection } from './QuickKeySection';
import { VersionSection } from './VersionSection';
import { Group, Row } from './Row';
import './settings.css';

const STATUS = SYNC_TEXT;
const guessName = () => (/iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Windows/.test(navigator.userAgent) ? 'Windows PC' : '이 기기');
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });

export function SettingsPage() {
  const [conn, setConn] = useState<Conn | null>(loadConn);
  return (
    <div className="page settings">
      <PageHead icon={<GearIcon />} title="설정" />
      <Group title="기기">
        <SyncSection conn={conn} setConn={setConn} />
        {conn ? <NotifySection conn={conn} /> : <NeedsSync title="알림" what="마감·일정 알림은 서버가 보냅니다." />}
        {isIos() && !isStandalone() && (
          <Row title="iPhone에 설치하기" status={<>Safari의 <strong>공유</strong> → <strong>홈 화면에 추가</strong>를 누르면 앱처럼 열리고 알림도 받습니다.</>} />
        )}
      </Group>
      <Group title="캘린더와 업무 도구">
        {conn ? <OutlookSection conn={conn} /> : <NeedsSync title="Outlook" what="회사 일정은 서버가 가져옵니다." />}
        {conn ? <KakaoSection conn={conn} /> : <NeedsSync title="카카오 톡캘린더" what="카카오 일정은 서버가 가져옵니다." />}
        <SolboxSection />
        {conn ? <QuickKeySection conn={conn} /> : <NeedsSync title="단축어 입력" what="단축어 입력은 서버가 받습니다." />}
      </Group>
      <Group title="일반">
        {finePointer() && <KeysSection />}
        <DataSection />
        <VersionSection />
      </Group>
    </div>
  );
}

function SyncSection({ conn, setConn }: { conn: Conn | null; setConn(c: Conn | null): void }) {
  const store = useStoreInstance();
  const status = useSyncStatus();
  const last = getSyncClient()?.lastSynced ?? null;
  const shown = status === 'idle' && !last ? '연결 중…' : STATUS[status];
  const [mode, setMode] = useState<'secret' | 'code'>('secret');
  const [server, setServer] = useState(conn?.server ?? location.origin);
  const [secret, setSecret] = useState('');
  const [name, setName] = useState(guessName);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<{ code: string; until: number } | null>(null);
  const [asking, setAsking] = useState(false);

  const connect = async () => {
    setErr(''); setBusy(true);
    try {
      const c = mode === 'secret' ? await registerWithSecret(server, secret, name) : await registerWithCode(server, secret.replace(/\D/g, ''), name);
      saveConn(c); setConn(c); setSecret('');
      startSync(store);
    } catch (e) { setErr((e as Error).message || '연결하지 못했습니다.'); }
    finally { setBusy(false); }
  };
  const makeCode = async () => {
    setErr('');
    try { setCode({ code: await requestPairCode(conn!), until: Date.now() + 10 * 60_000 }); } catch (e) { setErr((e as Error).message); }
  };
  const host = conn ? conn.server.replace(/^https?:\/\//, '') : '';
  const pairing = !!code && code.until > Date.now();

  return (
    <Row title="동기화" tone={conn ? status : 'local'} statusLabel="동기화 상태"
      status={conn ? <>{shown}{last && <span className="set-meta"> · 마지막 동기화 {hhmm(last)} · {host}</span>}</> : STATUS.local}
      action={conn && <>
        {!pairing && <button className="set-btn" onClick={() => void makeCode()}>기기 연결 코드 만들기</button>}
        <button className="set-btn quiet" onClick={() => setAsking(true)}>연결 끊기</button>
        {asking && <ConfirmSheet label="동기화 연결 끊기" action="연결 끊기" onClose={() => setAsking(false)} onConfirm={() => { saveConn(null); setConn(null); startSync(store); }}>
          이 기기는 더 이상 다른 기기와 맞추지 않습니다. 이 기기의 데이터는 그대로 남습니다.
        </ConfirmSheet>}
      </>}>
      {!conn ? (
        <form className="set-form" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
          <div className="tabs" role="tablist" aria-label="연결 방법">
            <button type="button" role="tab" aria-selected={mode === 'secret'} onClick={() => { setMode('secret'); setSecret(''); }}>비밀번호로 연결</button>
            <button type="button" role="tab" aria-selected={mode === 'code'} onClick={() => { setMode('code'); setSecret(''); }}>코드로 연결</button>
          </div>
          <p className="set-help">{mode === 'secret' ? '처음 연결하는 기기는 서버의 관리자 비밀번호로 연결합니다.' : '이미 연결된 기기의 설정에서 “기기 연결 코드”를 만들어 입력하세요.'}</p>
          <label>서버 주소<input value={server} onChange={(e) => setServer(e.target.value)} inputMode="url" autoComplete="url" /></label>
          {mode === 'secret'
            ? <label>관리자 비밀번호<input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="current-password" /></label>
            : <label>연결 코드<input value={secret} onChange={(e) => setSecret(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="000000" /></label>}
          <label>기기 이름<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          {err && <p className="set-error" role="alert">{err}</p>}
          <button className="set-primary" type="submit" disabled={busy || !secret.trim() || !server.trim()}>{busy ? '연결 중…' : '연결'}</button>
        </form>
      ) : (pairing || err) ? (
        <>
          {pairing && (
            <div className="pair">
              <span data-testid="pair-code" className="pair-code">{code!.code.slice(0, 3)} {code!.code.slice(3)}</span>
              <span className="set-help">다른 기기의 설정 → “코드로 연결”에 10분 안에 입력하세요. 한 번만 쓸 수 있습니다.</span>
            </div>
          )}
          {err && <p className="set-error" role="alert">{err}</p>}
        </>
      ) : null}
    </Row>
  );
}

function NotifySection({ conn }: { conn: Conn }) {
  if (desktopInvoke()) return <Row title="알림" status="Windows 알림으로 받습니다(이 PC의 Chrome에는 Windows 앱이 꺼져 있을 때만 갑니다)." tone="idle" />;
  return <WebPushSection conn={conn} />;
}

function WebPushSection({ conn }: { conn: Conn }) {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const [state, setState] = useState<'off' | 'on' | 'denied' | 'busy' | 'error'>(() => (supported && Notification.permission === 'denied' ? 'denied' : 'off'));
  useEffect(() => {
    if (!supported) return;
    void navigator.serviceWorker.getRegistration().then(async (r) => { if (r && (await r.pushManager.getSubscription())) setState('on'); });
  }, [supported]);
  const enable = async () => {
    setState('busy');
    try {
      if ((await Notification.requestPermission()) !== 'granted') { setState('denied'); return; }
      const { publicKey } = await (await fetch(`${conn.server}/api/push/key`)).json() as { publicKey: string };
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
      const res = await fetch(`${conn.server}/api/push/subscribe`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.token}` }, body: JSON.stringify({ subscription: sub.toJSON(), platform: platformOf(navigator.userAgent) }) });
      setState(res.ok ? 'on' : 'error');
    } catch { setState('error'); }
  };
  const status = !supported ? (isIos() ? '홈 화면에 추가한 앱에서 켤 수 있습니다.' : '이 브라우저는 알림을 지원하지 않습니다.')
    : state === 'on' ? '마감·일정 알림을 이 기기로 받습니다.'
    : state === 'denied' ? '차단됨 · 브라우저(또는 iPhone 설정 → 알림)에서 허용해 주세요.'
    : '앱을 닫아 두어도 마감 1시간 전, 일정 시작 전에 알려 줍니다.';
  const tone = !supported ? undefined : state === 'on' ? 'idle' : state === 'denied' || state === 'error' ? 'error' : undefined;
  return (
    <Row title="알림" status={status} tone={tone}
      action={supported && (state === 'off' || state === 'busy' || state === 'error') && (
        <button className="set-btn" disabled={state === 'busy'} onClick={() => void enable()}>{state === 'busy' ? '켜는 중…' : '알림 켜기'}</button>
      )}>
      {state === 'error' && <p className="set-error" role="alert">알림을 켜지 못했습니다. 잠시 뒤 다시 해 주세요.</p>}
    </Row>
  );
}

/** A row that only works once sync is set up: say what it is for and what to do first. */
function NeedsSync({ title, what }: { title: string; what: string }) {
  return <Row title={title} muted status={`${what} 동기화를 먼저 연결하세요.`} />;
}

function KeysSection() {
  const [open, setOpen] = useState(false);
  return (
    <Row title="키보드 단축키" status={<>어느 화면에서든 <kbd>?</kbd>를 누르면 봅니다.</>}
      action={<button className="set-btn" onClick={() => setOpen(true)}>단축키 보기</button>}>
      {open && <Shortcuts onClose={() => setOpen(false)} />}
    </Row>
  );
}

function DataSection() {
  const store = useStoreInstance(); const ui = useUi();
  const exportAll = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), ...store.replica.state }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date();
    a.href = URL.createObjectURL(blob);
    a.download = `todo-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    ui.showToast('내보냈습니다');
  };
  return (
    <Row title="데이터 내보내기" status="모든 할 일·프로젝트·일정을 JSON 파일 하나로 받습니다."
      action={<button className="set-btn" onClick={exportAll}>전체 내보내기</button>} />
  );
}
