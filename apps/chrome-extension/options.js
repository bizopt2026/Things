import { normalizeServer } from './addUrl.js';

const f = document.getElementById('f'), input = document.getElementById('server'), msg = document.getElementById('msg'), save = document.getElementById('save');
const say = (text, err = false) => { msg.textContent = text; msg.className = err ? 'err' : ''; };

chrome.storage.sync.get('server').then(({ server }) => { if (server) { input.value = server; say('저장됨'); } });

f.addEventListener('submit', async (e) => {
  e.preventDefault();
  const server = normalizeServer(input.value);
  if (!server) { say('https:// 로 시작하는 주소를 넣어 주세요', true); return; }
  save.disabled = true; say('확인 중…');
  try {
    // Ask for access to this one server so the health check can reach it.
    await chrome.permissions.request({ origins: [`${server}/*`] }).catch(() => false);
    const res = await fetch(`${server}/api/health`, { cache: 'no-store' });
    const ok = res.ok && (await res.json().catch(() => ({}))).ok === true;
    if (!ok) throw new Error();
    await chrome.storage.sync.set({ server });
    input.value = server; say('저장했습니다');
  } catch { say('이 주소에서 할 일 서버를 찾지 못했습니다', true); }
  finally { save.disabled = false; }
});
