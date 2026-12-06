import { createHash, randomBytes } from 'node:crypto';

export interface OAuthConfig { clientId: string; tenant: string; redirectUri: string; clientSecret?: string }
export interface Tokens { access: string; refresh: string; expiresAt: number; scope: string }
export type Access = 'write' | 'read';
export class GraphNotFound extends Error {}
export class GraphAuthError extends Error {}

const SCOPES: Record<Access, string> = { write: 'offline_access Calendars.ReadWrite', read: 'offline_access Calendars.Read' };
const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function pkce() { const verifier = b64url(randomBytes(32)); return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) }; }
const base = (cfg: OAuthConfig) => `https://login.microsoftonline.com/${encodeURIComponent(cfg.tenant)}/oauth2/v2.0`;

export function authorizeUrl(cfg: OAuthConfig, access: Access, state: string, challenge: string): string {
  const u = new URL(`${base(cfg)}/authorize`);
  u.search = new URLSearchParams({
    client_id: cfg.clientId, response_type: 'code', redirect_uri: cfg.redirectUri, response_mode: 'query',
    scope: SCOPES[access], state, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
  }).toString();
  return u.toString();
}

async function token(cfg: OAuthConfig, form: Record<string, string>, f: typeof fetch, now: number): Promise<Tokens> {
  const body = new URLSearchParams({ client_id: cfg.clientId, ...(cfg.clientSecret ? { client_secret: cfg.clientSecret } : {}), ...form });
  const res = await f(`${base(cfg)}/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string };
  // Only a refusal of the grant needs the user to sign in again; outages and throttling are retried later.
  if ((res.status === 400 || res.status === 401) && /invalid_grant|interaction_required|consent_required|invalid_client|unauthorized_client/.test(j.error ?? '')) throw new GraphAuthError(j.error!);
  if (!res.ok || !j.access_token) throw new Error(j.error ?? `token ${res.status}`);
  return { access: j.access_token, refresh: j.refresh_token ?? form.refresh_token ?? '', expiresAt: now + (j.expires_in ?? 3600) * 1000, scope: j.scope ?? '' };
}
export const exchangeCode = (cfg: OAuthConfig, code: string, verifier: string, f: typeof fetch, now: number) =>
  token(cfg, { grant_type: 'authorization_code', code, redirect_uri: cfg.redirectUri, code_verifier: verifier }, f, now);
export const refreshTokens = (cfg: OAuthConfig, t: Tokens, f: typeof fetch, now: number) =>
  token(cfg, { grant_type: 'refresh_token', refresh_token: t.refresh }, f, now);
export const levelOf = (scope: string): 1 | 2 => (/Calendars\.ReadWrite/i.test(scope) ? 1 : 2);

export interface GraphEvent {
  id: string; subject?: string; isAllDay?: boolean; isCancelled?: boolean; showAs?: string;
  start: { dateTime: string; timeZone: string }; end: { dateTime: string; timeZone: string }; location?: { displayName?: string };
}
export interface BusyBody { subject: string; start: string; end: string }
export interface GraphClient {
  calendarView(startIso: string, endIso: string): Promise<GraphEvent[]>;
  createEvent(b: BusyBody): Promise<{ id: string }>;
  updateEvent(id: string, b: BusyBody): Promise<void>;
  deleteEvent(id: string): Promise<void>;
}

/** The busy placeholder written to Outlook: fixed subject, no body or location, private, busy (spec §5.7). */
export function busyEventJson(b: BusyBody) {
  return {
    subject: b.subject, body: { contentType: 'text', content: '' }, location: { displayName: '' },
    start: { dateTime: b.start, timeZone: 'UTC' }, end: { dateTime: b.end, timeZone: 'UTC' },
    sensitivity: 'private', showAs: 'busy', isReminderOn: false, categories: [],
  };
}

export function graphClient(getToken: () => Promise<string>, f: typeof fetch): GraphClient {
  const G = 'https://graph.microsoft.com/v1.0';
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await f(url, { method, headers: { authorization: `Bearer ${await getToken()}`, 'content-type': 'application/json', prefer: 'outlook.timezone="UTC"' }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 404 || res.status === 410) throw new GraphNotFound(url);
    if (res.status === 401) throw new GraphAuthError('unauthorized');
    if (!res.ok) throw new Error(`graph ${method} ${res.status}`);
    return res.status === 204 ? null : res.json();
  };
  return {
    async calendarView(s, e) {
      const out: GraphEvent[] = [];
      let url: string | undefined = `${G}/me/calendarView?${new URLSearchParams({ startDateTime: s, endDateTime: e, $top: '200', $select: 'id,subject,start,end,isAllDay,isCancelled,showAs,location' })}`;
      for (let i = 0; url && i < 50; i++) { const j = (await call('GET', url)) as { value: GraphEvent[]; '@odata.nextLink'?: string }; out.push(...j.value); url = j['@odata.nextLink']; }
      return out;
    },
    async createEvent(b) { return (await call('POST', `${G}/me/events`, busyEventJson(b))) as { id: string }; },
    async updateEvent(id, b) { await call('PATCH', `${G}/me/events/${encodeURIComponent(id)}`, { start: busyEventJson(b).start, end: busyEventJson(b).end, subject: b.subject }); },
    async deleteEvent(id) { await call('DELETE', `${G}/me/events/${encodeURIComponent(id)}`); },
  };
}
