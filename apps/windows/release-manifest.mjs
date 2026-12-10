// Release helper for the Windows app (used by .github/workflows/windows-shell.yml):
//   node release-manifest.mjs check                  versions agree? newer than the published one? → GITHUB_OUTPUT
//   node release-manifest.mjs write <sig> <out.json> the version file the app's updater reads
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The app replaces this host with its saved server and refuses any other path (shell-core/src/update.rs). */
const INSTALLER_URL = 'https://download.invalid/download/ddingz-windows-setup.exe';

function parts(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v).trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Is `version` newer than `published`? Nothing (or nothing readable) published counts as older. */
export function isNewer(version, published) {
  const a = parts(version);
  if (!a) throw new Error(`버전은 숫자 세 칸이어야 합니다: ${version}`);
  const b = published == null ? null : parts(published);
  if (!b) return true;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** The lines under `## <version>` in the changelog, up to the next heading. */
export function notesFor(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const from = lines.findIndex((l) => l.trim() === `## ${version}`);
  if (from < 0) return '';
  const rest = lines.slice(from + 1);
  const to = rest.findIndex((l) => /^##\s/.test(l));
  return (to < 0 ? rest : rest.slice(0, to)).join('\n').trim();
}

export function manifest({ version, notes, signature, date }) {
  const sig = String(signature).trim();
  if (!sig) throw new Error('서명이 비어 있습니다');
  return { version, notes, pub_date: date, platforms: { 'windows-x86_64': { signature: sig, url: `${INSTALLER_URL}?v=${version}` } } };
}

/** null when tauri.conf.json, Cargo.toml and the top changelog entry name the same version; otherwise why not. */
export function versionsAgree(confVersion, cargoToml, changelog) {
  if (!parts(confVersion)) return `tauri.conf.json 버전이 숫자 세 칸이 아닙니다: ${confVersion}`;
  const cargo = /^\[package\][^[]*?^version\s*=\s*"([^"]+)"/ms.exec(cargoToml)?.[1];
  if (cargo !== confVersion) return `Cargo.toml 버전(${cargo})이 tauri.conf.json(${confVersion})과 다릅니다`;
  const top = /^##\s+(\S+)/m.exec(changelog)?.[1];
  if (top !== confVersion) return `CHANGELOG.md 맨 위 항목(${top})이 tauri.conf.json(${confVersion})과 다릅니다`;
  return null;
}

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), 'utf8');
const PUBLISHED = '../../packages/web/public/download/windows-latest.json';

function main([cmd, ...args]) {
  const version = JSON.parse(read('src-tauri/tauri.conf.json')).version;
  const changelog = read('CHANGELOG.md');
  if (cmd === 'check') {
    const why = versionsAgree(version, read('src-tauri/Cargo.toml'), changelog);
    if (why) { console.error(why); process.exit(1); }
    let published = null;
    try { if (existsSync(join(here, PUBLISHED))) published = JSON.parse(read(PUBLISHED)).version ?? null; } catch { /* unreadable: publish again */ }
    const release = isNewer(version, published);
    console.log(`version ${version}, published ${published ?? 'none'}, release ${release}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\nrelease=${release}\n`);
  } else if (cmd === 'write' && args.length === 2) {
    const m = manifest({ version, notes: notesFor(changelog, version), signature: readFileSync(args[0], 'utf8'), date: new Date().toISOString() });
    writeFileSync(args[1], JSON.stringify(m, null, 2) + '\n');
    console.log(`wrote ${args[1]} for ${version}`);
  } else {
    console.error('usage: node release-manifest.mjs check | write <sig file> <out.json>');
    process.exit(2);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
