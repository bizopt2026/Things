import { type Bytes, b64u, fromB64u, generateVapidKeys, sendWebPush } from '../src/webpush';

const enc = new TextEncoder();
async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, bytes: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** A browser's side of a subscription: decrypts what the push service would deliver (RFC 8291). */
async function browser() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    sub: { endpoint: 'https://push.example.com/send/abc', keys: { p256dh: b64u(uaPublic), auth: b64u(auth) } },
    async decrypt(body: Bytes) {
      const salt = body.slice(0, 16), idlen = body[20]!, asPublic = body.slice(21, 21 + idlen), cipher = body.slice(21 + idlen);
      const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
      const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey } as unknown as { name: string }, pair.privateKey, 256));
      const info = new Uint8Array([...enc.encode('WebPush: info\0'), ...uaPublic, ...asPublic]);
      const ikm = await hkdf(auth, shared, info, 32);
      const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
      const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
      const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, aes, cipher));
      expect(plain[plain.length - 1]).toBe(2);
      return new TextDecoder().decode(plain.slice(0, -1));
    },
  };
}

test('delivers an encrypted payload the browser can read, signed with a valid VAPID JWT', async () => {
  const keys = await generateVapidKeys();
  expect(fromB64u(keys.publicKey)).toHaveLength(65);
  const b = await browser();
  let req: { url: string; init: RequestInit } | undefined;
  const fetchImpl = (async (url: string, init: RequestInit) => { req = { url, init }; return new Response(null, { status: 201 }); }) as unknown as typeof fetch;
  const now = 1_800_000_000_000;
  const r = await sendWebPush(b.sub, '{"title":"약 먹기"}', { keys, subject: 'mailto:me@example.com', fetchImpl, now });
  expect(r.statusCode).toBe(201);
  expect(req!.url).toBe(b.sub.endpoint);
  const h = req!.init.headers as Record<string, string>;
  expect(h['content-encoding']).toBe('aes128gcm');
  expect(h.ttl).toBe('3600');
  expect(await b.decrypt(req!.init.body as Bytes)).toBe('{"title":"약 먹기"}');

  const m = /^vapid t=([^,]+), k=(.+)$/.exec(h.authorization!)!;
  expect(m[2]).toBe(keys.publicKey);
  const [head, body, sig] = m[1]!.split('.');
  expect(JSON.parse(new TextDecoder().decode(fromB64u(body!)))).toEqual({ aud: 'https://push.example.com', exp: now / 1000 + 12 * 3600, sub: 'mailto:me@example.com' });
  const pub = await crypto.subtle.importKey('raw', fromB64u(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, fromB64u(sig!), enc.encode(`${head}.${body}`))).toBe(true);
});

test('gone subscriptions report their status; broken ones do not throw', async () => {
  const keys = await generateVapidKeys();
  const b = await browser();
  const gone = (async () => new Response(null, { status: 410 })) as unknown as typeof fetch;
  expect((await sendWebPush(b.sub, 'x', { keys, subject: 'mailto:a@b', fetchImpl: gone })).statusCode).toBe(410);
  expect((await sendWebPush({ endpoint: 'https://x', keys: { p256dh: 'k', auth: 'a' } }, 'x', { keys, subject: 'mailto:a@b', fetchImpl: gone })).statusCode).toBe(500);
});
