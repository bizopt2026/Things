import type { Server } from 'node:http';
import { WebSocketServer } from 'ws';
import type { Db } from './db';
import type { Hub } from './hub';
import { deviceForToken } from './auth';

/** `/api/ws?token=…` pushes {"type":"changed","seq":N} whenever new ops are stored. */
export function attachWs(server: Server, db: Db, hub: Hub): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/api/ws' || !deviceForToken(db, url.searchParams.get('token') ?? '')) {
      socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });
  hub.subscribe((seq) => {
    const msg = JSON.stringify({ type: 'changed', seq });
    for (const c of wss.clients) if (c.readyState === c.OPEN) c.send(msg);
  });
  return wss;
}
