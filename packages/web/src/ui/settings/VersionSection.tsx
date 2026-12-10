import { useEffect, useState } from 'react';
import { hasShellUpdate, progressText, refreshShellUpdate, runShellUpdate, screenVersion, useShellUpdate, type ShellUpdate } from '../../sync/appUpdate';
import { Block, Row, type Tone } from './Row';

export const INSTALLER = '/download/ddingz-windows-setup.exe';

function statusOf(s: ShellUpdate): { text: string; tone?: Tone } {
  switch (s.kind) {
    case 'none': return { text: `화면 ${screenVersion()}` };
    case 'old': return { text: 'Windows 앱을 한 번 다시 설치해야 합니다', tone: 'offline' };
    case 'checking': return { text: `Windows 앱 ${s.current} · 확인하는 중…`, tone: 'syncing' };
    case 'latest': return { text: `Windows 앱 ${s.current} · 최신 버전입니다`, tone: 'idle' };
    case 'failed': return { text: `Windows 앱${s.current ? ` ${s.current}` : ''} · 확인하지 못했습니다`, tone: 'error' };
    case 'available': case 'installing': return { text: `Windows 앱 ${s.current} → ${s.version} 새 버전이 있습니다`, tone: 'offline' };
  }
}

/** Fetches the newest screen (service worker) and reloads. */
async function reloadScreen() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
  } catch { /* offline: the reload below still shows what is cached */ }
  location.reload();
}

/** 버전과 업데이트: the screen's version, and inside the Windows app its version and the update button. */
export function VersionSection() {
  const s = useShellUpdate();
  const [reloading, setReloading] = useState(false);
  // Opening settings asks again, so a version released today shows without waiting for the daily check.
  useEffect(() => { void refreshShellUpdate(); }, []);
  const { text, tone } = statusOf(s);
  const installing = s.kind === 'installing' && !s.error;
  return (
    <Row title="버전과 업데이트" collapsible openWhen={hasShellUpdate(s) || s.kind === 'old' || s.kind === 'failed'} status={text} tone={tone} statusLabel="버전 상태">
      <Block title="화면">
        <p className="set-help">버전 {screenVersion() || '알 수 없음'}. 화면은 새 버전이 나오면 저절로 바뀝니다.</p>
        <div className="set-actions">
          <button className="set-btn quiet" type="button" disabled={reloading} onClick={() => { setReloading(true); void reloadScreen(); }}>화면 새로 고침</button>
        </div>
      </Block>
      {s.kind !== 'none' && (
        <Block title="Windows 앱">
          {s.kind === 'old' && <>
            <p className="set-help">이 Windows 앱은 업데이트 버튼이 없는 옛 버전입니다. 새 설치 파일을 한 번만 받아 설치하세요. 그다음부터는 여기서 버튼으로 업데이트합니다.</p>
            <div className="set-actions"><a className="set-btn" href={INSTALLER} download>설치 파일 받기</a></div>
          </>}
          {(s.kind === 'latest' || s.kind === 'checking') && <p className="set-help">버전 {s.current}. 새 버전은 하루에 한 번, 그리고 설정을 열 때 확인합니다.</p>}
          {s.kind === 'failed' && <p className="set-error" role="alert">{s.error}</p>}
          {(s.kind === 'available' || s.kind === 'installing') && <>
            <p className="set-help">버전 {s.current} → <strong>{s.version}</strong>{s.date ? ` (${s.date})` : ''}</p>
            {s.notes.trim() && <pre className="set-notes" aria-label="바뀐 내용">{s.notes.trim()}</pre>}
            {installing && <p className="set-help" role="status" aria-label="업데이트 진행">{s.received ? `받는 중 ${progressText(s.received, s.total)}` : '받는 중…'} 다 받으면 설치하고 앱이 다시 켜집니다.</p>}
            {s.kind === 'installing' && s.error && <p className="set-error" role="alert">{s.error}</p>}
          </>}
          {s.kind !== 'old' && (
            <div className="set-actions">
              {(s.kind === 'available' || s.kind === 'installing') && <button className="set-btn" type="button" disabled={installing} onClick={() => void runShellUpdate()}>{installing ? '업데이트하는 중…' : '업데이트'}</button>}
              <button className="set-btn quiet" type="button" disabled={installing || s.kind === 'checking'} onClick={() => void refreshShellUpdate()}>다시 확인</button>
            </div>
          )}
        </Block>
      )}
    </Row>
  );
}
