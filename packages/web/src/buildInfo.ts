/** Which build is running: filled in at build time by vite.config.ts (`define`). */
declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;
declare const __APP_BUILT_AT__: string;

export interface BuildInfo { version: string; commit: string; builtAt: string; dev: boolean }

export const BUILD: BuildInfo = {
  version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0',
  commit: typeof __APP_COMMIT__ === 'string' ? __APP_COMMIT__ : '',
  builtAt: typeof __APP_BUILT_AT__ === 'string' ? __APP_BUILT_AT__ : '',
  dev: import.meta.env.DEV,
};

export function formatBuild(b: BuildInfo, timeZone?: string): { version: string; builtAt: string } {
  let version = b.commit ? `${b.version} (${b.commit})` : b.version;
  if (b.dev) version += ' · 개발 모드';
  const d = new Date(b.builtAt);
  const builtAt = !b.builtAt || Number.isNaN(d.getTime()) ? '알 수 없음' : (() => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d).map((x) => [x.type, x.value]));
    return `${p.year}년 ${p.month}월 ${p.day}일 ${p.hour}:${p.minute}`;
  })();
  return { version, builtAt };
}
