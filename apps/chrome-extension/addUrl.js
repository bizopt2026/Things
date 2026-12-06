// Builds the app's quick-entry address. Plain ES module: loaded as-is by the extension and by the tests.

const WEB = /^https?:\/\//i;
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** `<server>/add?close=1&title=…&url=…`; blank titles and non-web pages (chrome://, file://) are left out. */
export function addUrl(server, { title, url } = {}) {
  let q = 'close=1';
  const t = (title ?? '').trim();
  if (t) q += `&title=${enc(t)}`;
  if (url && WEB.test(url)) q += `&url=${enc(url)}`;
  return `${server.replace(/\/+$/, '')}/add?${q}`;
}

/** What a right-click adds: selected text as the title (page as the link), a link, or the page itself. */
export function fromContext(info, tab = {}) {
  const sel = (info.selectionText ?? '').trim();
  if (sel) return { title: sel, url: info.pageUrl ?? tab.url };
  if (info.linkUrl) return { title: (info.linkText ?? '').trim() || info.linkUrl, url: info.linkUrl };
  return { title: tab.title ?? '', url: info.pageUrl ?? tab.url };
}

/** Normalizes a typed server address: http(s) only, no trailing slash. Returns null when it is not one. */
export function normalizeServer(input) {
  const s = (input ?? '').trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s/]+/i.test(s) ? s : null;
}
