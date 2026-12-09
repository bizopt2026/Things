import { Temporal } from '@js-temporal/polyfill';
import type { State, Todo } from '@todo/core';

/**
 * "솔박스에 기록": a finished to-do of the work area opens SolBox's activity memo page with the text filled in
 * (`/activities/new?text=…`); the person reviews it and saves there. SolBox runs on the company network and only
 * the company PC's browser can reach it, so this is a per-device setting kept in localStorage, not synced.
 */
export interface SolboxSettings {
  url: string; areaId?: string;
  /** 연결 열쇠 (솔박스 내 정보 › 띵즈 연결): with it, the work area's to-dos also go to SolBox's 메모함 (solboxPush). */
  key?: string;
}
const KEY = 'todo.solbox';
export const DEFAULT_AREA_TITLE = '업무';
/** SolBox reads at most this many characters of `text` (solbox/app/routers/activities.py PREFILL_TEXT_LIMIT). */
export const TEXT_LIMIT = 4000;

/** A meeting transcript sent by the iPhone shortcut (server `/api/quick`): SolBox reads the same `[회의]` title prefix. */
export const isMeetingTitle = (title: string) => /^\s*\[회의\]/.test(title);

export function loadSolbox(): SolboxSettings | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SolboxSettings | null;
    return s && typeof s.url === 'string' && s.url ? s : null;
  } catch { return null; }
}
export function saveSolbox(s: SolboxSettings | null) {
  try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch { /* private mode */ }
}

/** `https://solbox:8443/` → `https://solbox:8443`; a bare host gets https://. Returns null for anything but http(s). */
export function normalizeSolboxUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  } catch { return null; }
}

/** The chosen work area, or (when none was chosen or it was deleted) the live area titled 업무. */
export function workAreaId(s: State, settings: SolboxSettings | null): string | undefined {
  const live = s.areas.filter((a) => !a.trashedAt);
  if (settings?.areaId && live.some((a) => a.id === settings.areaId)) return settings.areaId;
  return live.find((a) => a.title.trim() === DEFAULT_AREA_TITLE)?.id;
}

/** In the area itself, or in a project of that area. */
export function inArea(t: Todo, s: State, areaId: string): boolean {
  if (t.location.kind === 'area') return t.location.areaId === areaId;
  if (t.location.kind === 'project') { const { projectId } = t.location; return s.projects.find((p) => p.id === projectId)?.areaId === areaId; }
  return false;
}

/** The memo text: title, where it lived, when it was finished, notes, the checklist and links. */
export function solboxText(t: Todo, s: State, zone: string): string {
  const lines = [t.title.trim() || '(제목 없음)'];
  const project = t.location.kind === 'project' ? s.projects.find((p) => p.id === (t.location as { projectId: string }).projectId) : undefined;
  if (project) lines.push(`프로젝트: ${project.title}`);
  if (t.completedAt) lines.push(`완료: ${Temporal.ZonedDateTime.from(t.completedAt).withTimeZone(zone).toPlainDate().toString()}`);
  if (t.notes.trim()) lines.push('', t.notes.trim());
  if (t.checklist.length) lines.push('', ...t.checklist.map((c) => `${c.done ? '[x]' : '[ ]'} ${c.title}`));
  if (t.links.length) lines.push('', ...t.links.map((l) => (l.title && l.title !== l.url ? `${l.title} ${l.url}` : l.url)));
  const text = lines.join('\n');
  return text.length > TEXT_LIMIT ? text.slice(0, TEXT_LIMIT) : text;
}

/** The SolBox page to open for this finished work to-do, or null when it does not apply. */
export function solboxLink(t: Todo, s: State, settings: SolboxSettings | null, zone: string): string | null {
  if (!settings || t.status !== 'done' || t.trashedAt) return null;
  const base = normalizeSolboxUrl(settings.url);
  const areaId = workAreaId(s, settings);
  if (!base || !areaId || !inArea(t, s, areaId)) return null;
  return `${base}/activities/new?${new URLSearchParams({ text: solboxText(t, s, zone) })}`;
}
