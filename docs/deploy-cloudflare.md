# Cloudflare에 배포하기 (무료)

PC를 켜 둘 필요가 없고 도메인도 필요 없습니다. Cloudflare 무료 요금제 안에서 아래가 모두 돌아갑니다.

| 기능 | Cloudflare에서 쓰는 것 |
|---|---|
| 웹앱(PWA) | Workers Static Assets |
| 동기화 서버와 데이터 저장 | Durable Object 1개 (SQLite 저장소) |
| 실시간 동기화 | WebSocket (Hibernation API) |
| 마감·리마인더 알림 | 1분마다 도는 Cron Trigger와 Web Push |
| Outlook 가져오기 | 같은 Cron에서 15분마다 실행 |
| 카카오 톡캘린더 가져오기 | 같은 Cron에서 15분마다 실행 |
| 일일 백업 | 같은 Cron에서 하루 한 번 R2 버킷에 저장 (선택, 아래 “백업”) |

주소는 `https://things.<계정이름>.workers.dev`입니다. 서버 코드는 Node 서버와 같고, Cloudflare 진입점은 `packages/server/worker/index.ts`, 설정은 저장소 루트의 `wrangler.jsonc`에 있습니다.

## 방법 A: GitHub 연결 (PC에 아무것도 설치하지 않음, 권장)

Cloudflare가 GitHub에서 코드를 받아 직접 빌드하고 배포합니다. `main`에 푸시할 때마다 자동으로 다시 배포됩니다.

1. https://dash.cloudflare.com 에 가입하고 로그인합니다. 카드 등록은 필요 없습니다.
2. **Workers & Pages → Create application → Import a repository**에서 GitHub를 연결하고 `Things` 저장소를 고릅니다.
3. 설정 화면에 아래 값을 넣습니다.
   - **Project name:** `things`. `wrangler.jsonc`의 `name`과 같아야 합니다.
   - **Build command:** `npm run build:web`
   - **Deploy command:** `npx wrangler deploy` (기본값)
   - **Root directory:** 비워 둡니다(저장소 루트).
   - **Build variables:** `NODE_VERSION` = `22`
4. **Deploy**를 누르고 빌드가 끝날 때까지 기다립니다(몇 분).
5. 관리자 비밀번호를 넣습니다.
   - 만든 Worker → **Settings → Variables and Secrets → Add**로 들어갑니다.
   - **Type:** `Secret`, **Name:** `ADMIN_SECRET`, **Value:** 16자 이상의 임의 문자열
   - 이 값은 기기를 처음 연결할 때 쓰므로 따로 적어 두세요.
6. 확인: `https://things.<계정이름>.workers.dev/api/health`가 `{"ok":true}`면 완료입니다.

비밀번호를 넣기 전에는 `/api/...` 요청이 `503`을 돌려줍니다. 정상입니다.

## 방법 B: 명령어로 배포

Node 22와 이 저장소가 있는 PC에서 실행합니다.

```bash
npm ci
npm run build:web
npx wrangler login          # 브라우저에서 Cloudflare 로그인
npx wrangler deploy
npx wrangler secret put ADMIN_SECRET   # 16자 이상 입력
```

## 기기 연결

1. **PC (Chrome):** 주소를 열고 설정 → 동기화에서 서버 주소를 그대로 두고 `ADMIN_SECRET`으로 연결합니다. 주소창의 "앱 설치"로 설치합니다.
2. **iPhone (Safari):** 주소를 열고 공유 → **홈 화면에 추가**를 누릅니다. 홈 화면 앱에서 PC가 만든 6자리 연결 코드로 연결합니다. 알림은 홈 화면 앱에서만 켤 수 있습니다.

## 환경 변수 (선택)

`TIME_ZONE`(`Asia/Seoul`)과 `KAKAO_CLIENT_ID`(카카오 REST API 키, 로그인 주소에 그대로 보이는 공개 값)는 `wrangler.jsonc`의 `vars`에 들어 있습니다. 나머지는 대시보드 **Variables and Secrets**에서 **Secret**으로 넣으세요. 일반 변수로 넣으면 다음 배포 때 지워집니다.

| 이름 | 설명 |
|---|---|
| `ADMIN_SECRET` | 필수. 16자 이상 |
| `VAPID_SUBJECT` | 알림 발신자 연락처. 비워 두면 앱의 https 주소를 씁니다 (아이폰은 `mailto:admin@localhost`를 거부합니다) |
| `PUBLIC_URL` | 비워 두면 첫 요청의 주소를 씁니다 |
| `MS_CLIENT_ID`, `MS_TENANT`, `MS_CLIENT_SECRET` | Outlook 1·2단계 연결(Graph)용. 리디렉션 URI는 `https://<주소>/api/outlook/callback` |
| `KAKAO_CLIENT_SECRET` | 카카오 톡캘린더 가져오기용. 클라이언트 시크릿을 사용 설정한 경우에만. 리디렉션 URI는 `https://<주소>/api/kakao/callback`, 동의 항목은 `talk_calendar` |

### 카카오 톡캘린더 연결

REST API 키는 `wrangler.jsonc`의 `vars.KAKAO_CLIENT_ID`에 넣습니다(다른 카카오 앱을 쓰면 이 값을 바꾸세요). 클라이언트 시크릿을 켰다면 그 값만 Secret으로 넣습니다. 터미널에서는 저장소 폴더가 아니어도 Worker 이름을 주면 됩니다.

```bash
npx wrangler login
npx wrangler secret put KAKAO_CLIENT_SECRET --name things
```

카카오 앱 설정 순서:

1. [Kakao Developers](https://developers.kakao.com)에서 **애플리케이션 추가하기**로 앱을 만듭니다.
2. **제품 설정 → 카카오 로그인**을 활성화합니다.
3. 같은 화면의 **Redirect URI**에 `https://<주소>/api/kakao/callback`을 등록합니다(로컬 시험용은 `http://localhost:8799/api/kakao/callback`).
4. **동의항목**에서 `talk_calendar`(톡캘린더 읽기)를 설정합니다.
5. **앱 키**의 **REST API 키**를 `wrangler.jsonc`의 `KAKAO_CLIENT_ID`에 넣습니다. 보안 메뉴에서 **클라이언트 시크릿**을 사용 설정했다면 그 값을 `KAKAO_CLIENT_SECRET`에 넣습니다.
6. 앱 설정 → 카카오에서 연결합니다.

톡캘린더 사용 권한(앱 → 추가 기능 신청)이 없는 앱은 로그인한 앱 멤버라도 일정의 시간만 받고 제목은 받지 못합니다. 이때 일정은 "카카오 일정"으로 보입니다. 제목까지 보려면 사용 권한을 신청하세요.

**더 간단한 방법(권장): iCal 주소.** 카카오톡 → 캘린더 → 설정 → 캘린더 관리에서 iCal 주소를 만들어 복사하고, 앱 설정 → 카카오 톡캘린더의 “iCal 주소”에 붙여 넣으세요. 카카오 앱 등록이나 `KAKAO_CLIENT_*` 없이 일정 제목까지 15분마다 가져옵니다. 주소는 서버에 암호화해 저장합니다.

## 무료 한도

한 사람이 쓰는 정도면 한도에 한참 못 미칩니다.

- **요청:** 기기 하나가 1분마다 동기화해도 하루 1,440건입니다. Cron도 하루 1,440건입니다. Workers와 Durable Objects는 각각 하루 10만 건까지 무료입니다.
- **저장:** 할 일 기록은 수 MB 수준이고, 무료 한도는 5GB입니다.
- **차가운 시작:** 서버가 잠들었다 깨면 저장해 둔 스냅샷에서 바로 복원합니다. 기록 전체를 다시 읽지 않습니다.

## 백업

Durable Object 저장소는 Cloudflare가 지난 30일 안의 시점으로 되돌릴 수 있습니다(Point-in-time recovery). 기기에도 전체 사본이 있으므로, 서버 데이터가 사라져도 기기를 다시 연결하면 다시 올라갑니다.

여기에 더해 서버는 하루 한 번(UTC 날짜 기준, 첫 Cron에서) 할 일 전체를 R2 버킷 `things-backups`에 `backups/todo-YYYY-MM-DD.json`으로 저장하고 최근 7개만 남깁니다. 동기화되는 데이터만 들어갑니다. Outlook·카카오 토큰, 설정, 기기 목록은 넣지 않습니다. 무료 범위(10GB) 안입니다. 백업이 실패하면 로그에 남기고 알림·동기화는 그대로 돕니다.

### 버킷 만들기 (배포 전에 한 번)

`wrangler.jsonc`에 `BACKUPS` 버킷 연결이 들어 있습니다. **계정에서 R2를 켜지 않은 채 배포하면 배포가 실패합니다**(버킷 자체는 없으면 배포할 때 자동으로 만들어집니다). 배포가 실패해도 이전 버전은 그대로 돌아갑니다. 아래 순서를 지키세요.

1. 대시보드 **R2 Object Storage**에서 R2를 켭니다. 무료 범위만 써도 결제 수단 등록을 요구할 수 있습니다.
2. (선택) 버킷을 미리 만듭니다. 대시보드 **Create bucket**에서 이름 `things-backups`로 만들거나, 터미널에서:
   ```bash
   npx wrangler login
   npx wrangler r2 bucket create things-backups
   ```
3. 다시 배포합니다(방법 A는 `main`에 푸시하거나 대시보드에서 **Retry deployment**, 방법 B는 `npx wrangler deploy`).
4. 확인: `npx wrangler r2 bucket list`에 `things-backups`가 보이고, 배포 뒤 첫 Cron(1분 안)이 지나면 대시보드 버킷 화면이나 아래 목록 API에 `backups/todo-<오늘 UTC 날짜>.json`이 보이면 됩니다.

R2를 쓰지 않으려면 `wrangler.jsonc`에서 `r2_buckets` 줄을 지우고 배포하세요. 백업만 꺼지고 나머지는 그대로입니다. 브랜치 미리보기(`previews`)에는 버킷이 연결되지 않아 백업하지 않습니다.

### 백업 목록과 복원

두 요청 모두 기기 토큰 대신 `x-admin-secret` 헤더에 `ADMIN_SECRET`을 넣습니다. 틀린 값이 계속되면 기기 연결과 같은 잠금이 걸립니다. 버킷이 연결되지 않았으면 `501`을 돌려줍니다.

```bash
URL=https://things.<계정이름>.workers.dev
# 목록
curl -H "x-admin-secret: <ADMIN_SECRET>" "$URL/api/backup/list"
# {"keys":["backups/todo-2026-12-08.json","backups/todo-2026-12-09.json"]}

# 복원
curl -X POST -H "x-admin-secret: <ADMIN_SECRET>" -H "content-type: application/json" \
  -d '{"key":"backups/todo-2026-12-08.json"}' "$URL/api/backup/restore"
# {"ok":true,"key":"backups/todo-2026-12-08.json","seq":1234}
```

복원하면 서버 상태를 그 백업으로 바꾸고, 기록(op log)을 비우고, 동기화 세대(epoch)를 새로 만든 뒤 서버를 다시 시작합니다. 이때 열린 실시간 연결이 끊기고, 각 기기는 다음 동기화(1분 안, 앱으로 돌아올 때, 또는 다음 편집)에서 서버 상태를 다시 받습니다.

**잃는 것과 남는 것**

- 잃습니다: 그 백업 이후 서버에 동기화된 모든 편집(다른 기기에서 한 것 포함).
- 남습니다: 복원 시점에 기기에서 아직 보내지 않은 편집. 기기가 서버 상태를 다시 받은 뒤 다시 보냅니다.
- 그대로: Outlook·카카오 연결, 설정, 연결된 기기 목록(백업에 들어 있지 않으므로 바뀌지 않습니다).

## 로컬에서 Cloudflare 런타임으로 실행

```bash
npm run build:web
npx wrangler dev --test-scheduled --var ADMIN_SECRET:local-secret-123456
# 1분 Cron을 바로 실행: curl "http://localhost:8787/cdn-cgi/handler/scheduled?cron=*+*+*+*+*"
```
