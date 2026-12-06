// Renders public/icon.svg to the PNG sizes the manifest and iOS need (run once; output is committed).
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const svg = readFileSync(new URL('../public/icon.svg', import.meta.url), 'utf8');
const out = (f) => new URL(`../public/${f}`, import.meta.url).pathname;
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
const page = await browser.newPage();
async function shot(file, size, { pad = 0, bg = 'transparent', square = false } = {}) {
  const body = square ? svg.replace('rx="112"', 'rx="0"') : svg;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:${bg};display:grid;place-items:center;width:${size}px;height:${size}px">
    <div style="width:${size - pad * 2}px;height:${size - pad * 2}px">${body.replace('<svg ', '<svg width="100%" height="100%" ')}</div></body></html>`);
  await page.screenshot({ path: out(file), omitBackground: bg === 'transparent' });
}
await shot('icon-192.png', 192);
await shot('icon-512.png', 512);
await shot('icon-maskable-512.png', 512, { square: true });
await shot('apple-touch-icon.png', 180, { square: true });
await page.setViewportSize({ width: 72, height: 72 });
await page.setContent(`<html><body style="margin:0"><svg width="72" height="72" viewBox="0 0 512 512"><circle cx="256" cy="256" r="190" fill="none" stroke="#000" stroke-width="44"/><path d="M170 262l60 60 116-128" fill="none" stroke="#000" stroke-width="48" stroke-linecap="round" stroke-linejoin="round"/></svg></body></html>`);
await page.screenshot({ path: out('badge-72.png'), omitBackground: true });
await browser.close();
