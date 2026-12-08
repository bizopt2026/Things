/**
 * Web Push (RFC 8291 aes128gcm payloads, RFC 8292 VAPID) on WebCrypto only, so it runs on Node and on Cloudflare Workers.
 * Keys use the same format as the `web-push` package: base64url raw P-256 public key (65 bytes) and private scalar (32 bytes).
 */
export interface VapidKeys { publicKey: string; privateKey: string }
export interface PushSubscriptionJson { endpoint?: string; keys?: Record<string, string> }

export type Bytes = Uint8Array<ArrayBuffer>;
const enc = new TextEncoder();
export const b64u = (b: Bytes) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));
const concat = (...parts: Bytes[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { out.set(p, i); i += p.length; } return out; };

export async function generateVapidKeys(): Promise<VapidKeys> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey;
  return { publicKey: b64u(raw), privateKey: jwk.d! };
}

function jwkFor(publicKey: Bytes, d?: string): JsonWebKey {
  return { kty: 'EC', crv: 'P-256', x: b64u(publicKey.slice(1, 33)), y: b64u(publicKey.slice(33, 65)), ...(d ? { d } : {}), ext: true };
}

async function vapidJwt(endpoint: string, subject: string, keys: VapidKeys, nowMs: number): Promise<string> {
  const key = await crypto.subtle.importKey('jwk', jwkFor(fromB64u(keys.publicKey), keys.privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`)));
  return `${head}.${body}.${b64u(sig)}`;
}

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, bytes: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** Encrypts `payload` for one subscription (single record, aes128gcm). */
export async function encryptPayload(sub: { p256dh: string; auth: string }, payload: string): Promise<Bytes> {
  const uaPublic = fromB64u(sub.p256dh), authSecret = fromB64u(sub.auth);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as unknown as { name: string }, local.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(enc.encode(payload), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 0x10, 0]); // record size 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

/** Sends one notification; returns the push service's status (404/410 mean the subscription is gone). */
export async function sendWebPush(sub: PushSubscriptionJson, payload: string, opts: { keys: VapidKeys; subject: string; ttl?: number; fetchImpl?: typeof fetch; now?: number }): Promise<{ statusCode: number }> {
  if (!sub.endpoint || !sub.keys?.p256dh || !sub.keys.auth) return { statusCode: 400 };
  try {
    const body = await encryptPayload({ p256dh: sub.keys.p256dh, auth: sub.keys.auth }, payload);
    const jwt = await vapidJwt(sub.endpoint, opts.subject, opts.keys, opts.now ?? Date.now());
    const res = await (opts.fetchImpl ?? fetch)(sub.endpoint, {
      method: 'POST', body,
      headers: { authorization: `vapid t=${jwt}, k=${opts.keys.publicKey}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(opts.ttl ?? 3600), urgency: 'high' },
    });
    return { statusCode: res.status };
  } catch {
    return { statusCode: 500 };
  }
}
