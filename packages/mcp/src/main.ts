/**
 * 띵즈 MCP server, stdio only: Claude Code starts it as a child process and talks over stdin/stdout. It opens no port.
 *   things-mcp            run the server (env: THINGS_URL, THINGS_TOKEN, THINGS_ALLOW_WRITE=1, TIME_ZONE)
 *   things-mcp pair CODE  register as a device with a 6-digit code from 설정 › 기기 연결, print the token
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { pair, ThingsClient } from './client';
import { createServer } from './server';

const env = process.env;
const die = (msg: string): never => { console.error(msg); process.exit(1); };
const url = env.THINGS_URL?.trim() || die('THINGS_URL이 없습니다. 예: THINGS_URL=http://<사내 서버>:8787');

if (process.argv[2] === 'pair') {
  const code = process.argv[3] ?? die('사용법: things-mcp pair <6자리 연결 코드>');
  const { deviceId, token } = await pair(url, code, env.THINGS_DEVICE_NAME?.trim() || 'Claude Code (MCP)').catch((e: Error) => die(e.message));
  // The token goes to stdout once, for THINGS_TOKEN; this tool stores it nowhere. The device id (to disconnect it later) goes to stderr.
  console.error(`연결했습니다. 기기 id: ${deviceId} (연결을 끊을 때 필요합니다)\n아래 토큰을 THINGS_TOKEN에 넣으세요:`);
  console.log(token);
  process.exit(0);
}

const token = env.THINGS_TOKEN?.trim() || die('THINGS_TOKEN이 없습니다. 먼저 `things-mcp pair <코드>`로 토큰을 받아 주세요.');
const server = createServer({
  client: new ThingsClient(url, token),
  zone: env.TIME_ZONE?.trim() || 'Asia/Seoul',
  allowWrite: env.THINGS_ALLOW_WRITE === '1',
});
await server.connect(new StdioServerTransport());
