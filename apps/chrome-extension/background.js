import { addUrl, fromContext } from './addUrl.js';

const W = 560, H = 260;

/** Opens the app's quick entry in a small popup window, centred on the current browser window. */
async function openAdd(item) {
  const { server } = await chrome.storage.sync.get('server');
  if (!server) { await chrome.runtime.openOptionsPage(); return; }
  const pos = {};
  try {
    const w = await chrome.windows.getLastFocused();
    if (w.left !== undefined && w.width) Object.assign(pos, { left: Math.round(w.left + (w.width - W) / 2), top: Math.round((w.top ?? 0) + 120) });
  } catch { /* no browser window: let Chrome place it */ }
  await chrome.windows.create({ url: addUrl(server, item), type: 'popup', width: W, height: H, focused: true, ...pos });
}
// Exposed for the end-to-end test, which drives the service worker directly.
self.openAdd = openAdd;

const activeTab = async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];

chrome.action.onClicked.addListener((tab) => openAdd({ title: tab.title, url: tab.url }));
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'quick-add') return;
  const t = tab ?? await activeTab();
  await openAdd({ title: t?.title, url: t?.url });
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  chrome.contextMenus.create({ id: 'todo-add', title: '할 일에 추가', contexts: ['page', 'link', 'selection'] });
  if (reason === 'install' && !(await chrome.storage.sync.get('server')).server) await chrome.runtime.openOptionsPage();
});
chrome.contextMenus.onClicked.addListener((info, tab) => { if (info.menuItemId === 'todo-add') void openAdd(fromContext(info, tab)); });
