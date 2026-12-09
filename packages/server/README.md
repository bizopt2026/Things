# @todo/server

Personal sync + push server (one user). Production runs on Cloudflare (`worker/index.ts`, see `docs/deploy.md`); this Node entry point is for local development and tests.

## Run
```
ADMIN_SECRET=<long random string> DATA_DIR=./data WEB_DIR=../web/dist npm start
```
| env | default | |
|---|---|---|
| `ADMIN_SECRET` | — (required) | registers the first device |
| `PORT` | 8787 | |
| `DATA_DIR` | ./data | SQLite DB + `backups/` (7 daily copies) |
| `WEB_DIR` | — | built web app to serve at `/` |
| `VAPID_SUBJECT` | mailto:admin@localhost | web push contact |
| `TIME_ZONE` | Asia/Seoul | zone for company events and work hours |
| `PUBLIC_URL` | http://localhost:$PORT | public HTTPS address (Outlook sign-in returns here) |
| `MS_CLIENT_ID` | — | Azure app (client) id; enables “회사 계정 연결” |
| `MS_TENANT` | organizations | tenant id or `organizations` |
| `MS_CLIENT_SECRET` | — | only if the Azure app is a confidential “Web” client |

iPhone web push and service workers require HTTPS.

## Devices
1. First device: open the web app, enter the server URL and `ADMIN_SECRET`.
2. Other devices: on a registered device choose “Connect a device” to get a 6‑digit code (valid 10 minutes).
