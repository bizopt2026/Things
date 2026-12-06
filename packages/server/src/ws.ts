import type { Server } from 'node:http';
import { WebSocketServer } from 'ws';
import type { Db } from './db';
import type { Hub } from './hub';
import { deviceForToken, onDeviceRevoked } from './auth';

/** `/api/ws?token=…` pushes {"type":"changed","seq":N} whenever new ops are stored. */
export function attachWs(server: Server, db: Db, hub: Hub): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });
  const byDevice = new WeakMap<object, string>();
  onDeviceRevoked((id) => { for (const c of wss.clients) if (byDevice.get(c) === id) c.close(4001, 'revoked'); });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const device = url.pathname === '/api/ws' ? deviceForToken(db, url.searchParams.get('token') ?? '') : undefined;
    if (!device) {
      socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => { byDevice.set(ws, device); wss.emit('connection', ws); });
  });
  hub.subscribe((seq) => {
    const msg = JSON.stringify({ type: 'changed', seq });
    for (const c of wss.clients) if (c.readyState === c.OPEN) c.send(msg);
  });
  return wss;
}
