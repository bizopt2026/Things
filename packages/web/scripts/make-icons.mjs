// Renders public/icon.svg to every PNG/ICO the web app, iOS, the Windows shell and the Chrome extension use
// (run once after changing the SVG; output is committed): node packages/web/scripts/make-icons.mjs
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const svg = readFileSync(new URL('../public/icon.svg', import.meta.url), 'utf8');
const at = (p) => new URL(`../../../${p}`, import.meta.url).pathname;
const web = (f) => at(`packages/web/public/${f}`);
const win = (f) => at(`apps/windows/src-tauri/icons/${f}`);
const ext = (f) => at(`apps/chrome-extension/icons/${f}`);
const square = svg.replace('rx="112"', 'rx="0"');
// Maskable: full-bleed background, mark shrunk into the 80% safe zone.
const maskable = square.replace('<g ', '<g transform="translate(56.3 56.3) scale(.78)"><g ').replace('</g>', '</g></g>');
// Notification badge: the mark alone, as an alpha mask.
const badge = svg.replace(/<rect[^>]*\/>/, '').replaceAll('#fff', '#000').replace('viewBox="0 0 512 512"', 'viewBox="56 48 412 412"');

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const page = await browser.newPage();
async function png(body, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0">${body.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  return page.screenshot({ omitBackground: true });
}
const out = async (path, body, size) => writeFileSync(path, await png(body, size));

await out(web('icon-192.png'), svg, 192);
await out(web('icon-512.png'), svg, 512);
await out(web('icon-maskable-512.png'), maskable, 512);
await out(web('apple-touch-icon.png'), square, 180);
await out(web('badge-72.png'), badge, 72);
for (const [f, n] of [['32x32.png', 32], ['128x128.png', 128], ['128x128@2x.png', 256], ['icon.png', 512]]) await out(win(f), svg, n);
for (const n of [32, 128]) await out(ext(`${n}.png`), svg, n);

// icon.ico: PNG-compressed entries (Windows Vista+).
const sizes = [16, 24, 32, 48, 64, 256];
const imgs = [];
for (const n of sizes) imgs.push(await png(svg, n));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((n, i) => {
  const e = 6 + 16 * i;
  head.writeUInt8(n % 256, e); head.writeUInt8(n % 256, e + 1);
  head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(imgs[i].length, e + 8); head.writeUInt32LE(offset, e + 12);
  offset += imgs[i].length;
});
writeFileSync(win('icon.ico'), Buffer.concat([head, ...imgs]));
await browser.close();
