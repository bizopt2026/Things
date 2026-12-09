import { createHash, randomBytes } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import { generateKeyBetween } from 'fractional-indexing';
import type { Hono } from 'hono';
import type { Area, Todo } from '@todo/core';
import type { Env } from './app';
import { safeEqual } from './auth';
import type { Db } from './db';
import type { Hub } from './hub';
import { serverOps } from './outlook/importer';

/**
 * Quick entry from outside the app (the iPhone shortcut that sends a meeting transcript): `POST /api/quick` makes
 * one to-do. It is guarded by its own key, made in Settings on a paired device; only the key's hash is kept.
 * There is no lockout: the key is 256 random bits, and a lockout would only let a stranger block the shortcut.
 */
export const QUICK_KEY_PREFIX = 'qk_';
export const QUICK_MAX_BODY = 1_000_000;
export const QUICK_NOTES_MAX = 100_000; // SolBox's memo inbox keeps this many characters of notes
export const QUICK_TITLE_MAX = 500;
export const QUICK_DEFAULT_AREA = '업무';

export interface QuickDeps { db: Db; now: () => number; zone: string }

const hash = (key: string) => createHash('sha256').update(key).digest('hex');

function keyOk(db: Db, auth: string | undefined): boolean {
  const key = auth?.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const stored = db.kvGet('quick.key_hash');
  return !!stored && key.startsWith(QUICK_KEY_PREFIX) && key.length <= 200 && safeEqual(hash(key), stored);
}

/** An order key above every existing to-do (the same place the app's quick entry uses). */
function topOrder(todos: Todo[]): string {
  const first = todos.map((t) => t.order).filter((o) => typeof o === 'string' && o).sort()[0] ?? null;
  try { return generateKeyBetween(null, first); } catch { return generateKeyBetween(null, null); }
}

export function quickRoutes(deps: QuickDeps) {
  const { db, now, zone } = deps;
  return (app: Hono<Env>, hub: Hub) => {
    app.get('/api/quick/key', (c) => {
      if (!db.kvGet('quick.key_hash')) return c.json({ exists: false });
      const used = Number(db.kvGet('quick.key_used') ?? 0);
      return c.json({ exists: true, createdAt: Number(db.kvGet('quick.key_created') ?? 0), ...(used ? { lastUsedAt: used } : {}) });
    });
    app.post('/api/quick/key', (c) => {
      const key = QUICK_KEY_PREFIX + randomBytes(32).toString('base64url');
      db.kvSet('quick.key_hash', hash(key));
      db.kvSet('quick.key_created', String(now()));
      db.kvSet('quick.key_used', '0');
      return c.json({ key });
    });
    app.delete('/api/quick/key', (c) => { db.kvSet('quick.key_hash', ''); return c.json({ ok: true }); });

    // Public path (see PUBLIC_PATHS): the key is checked here, not by the device-token middleware.
    app.post('/api/quick', async (c) => {
      if (!keyOk(db, c.req.header('authorization'))) return c.json({ ok: false, error: '입력 열쇠가 맞지 않습니다.' }, 401);
      const text = await c.req.text();
      if (text.length > QUICK_MAX_BODY) return c.json({ ok: false, error: '보낸 내용이 너무 큽니다.' }, 413);
      let body: unknown = null;
      try { body = JSON.parse(text); } catch { /* 400 below */ }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return c.json({ ok: false, error: '보낸 내용을 읽지 못했습니다.' }, 400);
      const b = body as Record<string, unknown>;
      const title = typeof b.title === 'string' ? b.title.trim().slice(0, QUICK_TITLE_MAX) : '';
      if (!title) return c.json({ ok: false, error: '제목(title)이 없습니다.' }, 400);
      const notes = typeof b.notes === 'string' ? b.notes : '';
      if (notes.length > QUICK_NOTES_MAX) return c.json({ ok: false, error: `메모가 ${QUICK_NOTES_MAX.toLocaleString('ko-KR')}자를 넘습니다. 나눠서 보내 주세요.` }, 413);
      const areaTitle = (typeof b.area === 'string' && b.area.trim() ? b.area : QUICK_DEFAULT_AREA).trim();
      const state = hub.replica().state;
      const area = (state.areas as Area[]).find((a) => !a.trashedAt && typeof a.title === 'string' && a.title.trim() === areaTitle);
      const at = now();
      const id = randomBytes(8).toString('hex');
      const todo: Todo = {
        id, title, notes, location: area ? { kind: 'area', areaId: area.id } : { kind: 'inbox' }, when: { kind: 'none' },
        tagIds: [], checklist: [], reminders: [], links: [], order: topOrder(state.todos as Todo[]),
        ...(b.done === true
          ? { status: 'done' as const, completedAt: Temporal.Instant.fromEpochMilliseconds(at).toZonedDateTimeISO(zone).toString({ smallestUnit: 'second' }) }
          : { status: 'open' as const }),
      };
      hub.append('server', serverOps([{ kind: 'put', collection: 'todos', id, fields: { ...todo } }], at));
      db.kvSet('quick.key_used', String(at));
      return c.json({ ok: true, id, placed: area ? 'area' : 'inbox' });
    });
  };
}
