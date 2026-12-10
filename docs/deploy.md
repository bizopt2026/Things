# 배포 안내 (Cloudflare 무료)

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

주소는 `https://things.<계정이름>.workers.dev`입니다. 서버를 띄우는 방법은 이것 하나입니다. 로컬 개발용 Node 서버(`npm start -w packages/server`)는 같은 코드를 쓰고, Cloudflare 진입점은 `packages/server/worker/index.ts`, 설정은 저장소 루트의 `wrangler.jsonc`에 있습니다.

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

### iPhone 빠른 입력 단축어

단축어 앱에서 “URL 열기: `https://things.<계정이름>.workers.dev/add?title=…`”로 빠른 입력 단축어를 만들 수 있습니다. 단축어는 Safari로 열리므로 Safari 쪽도 동기화를 연결해 두세요(연결 안 된 Safari에서 열면 화면에 안내가 뜹니다).

Safari를 열지 않고 보내려면 설정 → 단축어 입력에서 열쇠를 만들어 `POST /api/quick`으로 보냅니다. 회의 녹음 전사본을 솔박스 메모함까지 보내는 단축어는 [meeting-shortcut.md](meeting-shortcut.md)에 있습니다.

### Windows

Windows 앱(Tauri 껍데기) 설치 파일은 `https://<주소>/download/ddingz-windows-setup.exe`나 GitHub Actions `windows-shell` 산출물입니다. 설치가 막히면 Chrome 웹앱만 씁니다. 자세한 확인 순서는 [M0 점검표](m0-company-environment-checklist.md).

#### Windows 앱 업데이트 (0.2.0부터)

앱 안 설정 → **버전과 업데이트**에서 새 버전을 확인하고 **업데이트** 버튼으로 올립니다. 앱은 하루에 한 번, 그리고 설정을 열 때 `https://<주소>/download/windows-latest.json`을 읽고, 설치 파일은 같은 서버의 `/download/ddingz-windows-setup.exe`에서만 받습니다. 받은 파일은 앱에 들어 있는 공개 열쇠로 서명을 확인한 뒤에만 실행합니다. 서명에는 버전도 들어 있어(`requireSignedVersion`), 버전 파일이 옛 설치 파일을 새 버전인 척 가리켜도 설치하지 않습니다. 그래서 서명은 CI가 쓰는 Tauri CLI(워크플로에 고정한 버전)로 만든 것이어야 합니다. `https` 서버에서만 동작합니다.

0.1.x 앱에는 이 기능이 없어 0.2.0은 설치 파일을 받아 한 번 설치해야 합니다(설정에 안내와 링크가 뜹니다). 이전 버전으로 되돌리는 기능은 없습니다.

**새 버전 내기**

1. 버전을 세 곳에서 같게 올립니다: `apps/windows/src-tauri/tauri.conf.json`, `apps/windows/src-tauri/Cargo.toml`(`cargo check`로 `Cargo.lock`도 맞춤), `apps/windows/CHANGELOG.md` 맨 위 `## <버전>` 항목. 이 항목의 글이 앱에 “바뀐 내용”으로 보입니다. 셋이 다르면 CI가 실패합니다.
2. main에 병합합니다. `windows-shell` 워크플로가 서명한 설치 파일을 만들고 `packages/web/public/download/`에 `ddingz-windows-setup.exe`, `.sig`, `windows-latest.json`을 `Release Windows app <버전>` 커밋으로 올립니다.
3. Cloudflare가 그 커밋을 배포하면 앱에 새 버전이 뜹니다.

버전이 이미 나간 것과 같거나 낮으면, 또는 서명 열쇠가 없으면 워크플로는 빌드만 하고 아무것도 올리지 않습니다. 열쇠를 나중에 넣었다면 Actions에서 `windows-shell`을 main으로 직접 실행(Run workflow)하세요.

**서명 열쇠**

- 비밀 열쇠는 GitHub 저장소 **Settings → Secrets and variables → Actions**의 `TAURI_SIGNING_PRIVATE_KEY`에만 둡니다(비밀번호 없음). 저장소·문서에 적지 않습니다. 비밀번호 관리자에도 한 벌 보관하세요.
- 공개 열쇠는 `tauri.conf.json`의 `plugins.updater.pubkey`입니다.
- 비밀 열쇠를 잃으면 새 열쇠 쌍을 만들어(`npx @tauri-apps/cli signer generate`) 공개 열쇠를 바꾸고, 그 버전을 한 번 더 손으로 설치해야 합니다. 이미 깔린 앱은 옛 열쇠의 서명만 믿기 때문입니다.

## 환경 변수 (선택)

`TIME_ZONE`(`Asia/Seoul`)은 `wrangler.jsonc`의 `vars`에 들어 있습니다. 나머지는 대시보드 **Variables and Secrets**에서 **Secret**으로 넣으세요. 일반 변수로 넣으면 다음 배포 때 지워집니다.

| 이름 | 설명 |
|---|---|
| `ADMIN_SECRET` | 필수. 16자 이상 |
| `VAPID_SUBJECT` | 알림 발신자 연락처. 비워 두면 앱의 https 주소를 씁니다 (아이폰은 `mailto:admin@localhost`를 거부합니다) |
| `PUBLIC_URL` | 비워 두면 첫 요청의 주소를 씁니다 |
| `MS_CLIENT_ID`, `MS_TENANT`, `MS_CLIENT_SECRET` | Outlook 1·2단계 연결(Graph)용. 아래 “Outlook 연결” |

## 카카오 톡캘린더 연결

카카오톡 → 캘린더 → 설정 → 캘린더 관리에서 iCal 주소를 만들어 복사하고, 앱 설정 → 카카오 톡캘린더의 “iCal 주소”에 붙여 넣으세요. 카카오 앱 등록 없이 일정 제목까지 15분마다 가져옵니다. 주소는 서버에 암호화해 저장합니다. 연결 방법은 이것 하나입니다(예전의 카카오 계정 연결은 없앴습니다. 그 방식으로 연결돼 있던 서버는 설정에 “iCal 주소로 다시 연결 필요”가 뜹니다).

## Outlook 연결

### Azure 앱 등록 (Outlook “회사 계정 연결”용)

회사가 사용자 동의를 허용할 때만 됩니다. 안 되면 ICS 게시(설정의 “ICS 구독 · 일정 읽기만”)를 쓰세요.

1. [Microsoft Entra 관리 센터](https://entra.microsoft.com) → 앱 등록 → **새 등록**.
   - 이름: 아무거나(예: “띵즈”).
   - 지원되는 계정 유형: “이 조직 디렉터리의 계정만” 또는 “모든 조직 디렉터리”.
   - 리디렉션 URI: 플랫폼 **모바일 및 데스크톱 애플리케이션**(공용 클라이언트), 값 `https://things.<계정이름>.workers.dev/api/outlook/callback` (`PUBLIC_URL` + `/api/outlook/callback`). 서버가 PKCE로 코드를 바꾸므로 비밀이 필요 없습니다.
   - **단일 페이지 애플리케이션(SPA)**은 고르지 마세요. SPA용 코드는 브라우저에서만 바꿀 수 있어 서버에서 실패합니다.
   - 회사 정책상 공용 클라이언트가 막혀 있으면 플랫폼 **웹**으로 등록하고 “인증서 및 비밀”에서 클라이언트 비밀을 만들어 `MS_CLIENT_SECRET`에 넣습니다.
2. **API 권한** → Microsoft Graph → **위임된 권한**: `Calendars.ReadWrite`, `offline_access` (읽기만 쓸 거면 `Calendars.Read`).
3. 개요의 **애플리케이션(클라이언트) ID**를 `MS_CLIENT_ID`에, 테넌트 ID를 `MS_TENANT`에 넣습니다(대시보드 **Variables and Secrets**의 Secret).
4. 앱 설정 → Outlook → “회사 계정 연결(읽기·쓰기)”.

토큰은 서버 DB에만 AES-256-GCM으로 암호화해 저장합니다. Outlook에는 설정한 문구(기본 “바쁨”)만 비공개·바쁨 상태로 쓰고, 개인 일정의 제목·장소·메모는 보내지 않습니다.

### Azure 없이: Windows 앱이 이 PC의 Outlook에 쓰기

회사가 Graph 쓰기를 막았거나 ICS로 연결했다면, Windows 앱(Tauri 껍데기)이 회사 PC의 **클래식 Outlook**에 바쁨을 직접 씁니다. Microsoft 로그인·동의가 필요 없습니다.

1. 회사 PC에 Windows 앱을 설치하고 서버를 연결합니다.
2. 앱 설정 → Outlook → **“이 PC의 Outlook에 바쁨 쓰기”**를 켭니다.
3. 업무 시간의 개인 일정·시간 블록이 Outlook 기본 일정에 설정한 문구(기본 “바쁨”)로, 비공개·바쁨·알림 없음으로 들어갑니다. 제목·장소·메모는 쓰지 않습니다.

- 앱이 켜져 있을 때(트레이에 있어도 됨) 바뀐 지 몇 초 뒤, 그리고 5분마다 맞춥니다. “로그인 시 실행”을 켜 두세요.
- Outlook에서 직접 지운 바쁨은 다시 만들지 않습니다. 끄면 앞으로의 바쁨을 지우고, 지난 것은 남깁니다.
- 앱이 Outlook의 COM 개체를 직접 호출합니다(다른 프로그램을 띄우지 않음). **새 Outlook**(new Outlook for Windows)에는 COM이 없어 안 되고, 회사가 Outlook 자동화를 막아 두었으면 설정에 오류가 보입니다.
- 서버가 Graph로 쓸 수 있는 연결(Outlook 1단계)이면 이 기능은 쓰지 않습니다(두 번 쓰지 않도록).
- 어떤 바쁨을 썼는지는 PC의 앱 설정 폴더 `outlook_busy.json`에 남습니다.

**회사 일정 빨리 가져오기:** 같은 칸의 **“이 PC의 Outlook에서 회사 일정 읽기”**를 켜면, 앱이 2분마다 클래식 Outlook의 기본 일정(일주일 전~60일 뒤, 반복 일정 펼침)을 읽어 서버로 보냅니다. Teams 회의가 몇 시간 늦는 ICS를 기다리지 않고 바로 보입니다. 켜 두는 동안 서버는 ICS를 가져오지 않습니다. 게시된 ICS에서는 이 앱이 쓴 비공개 바쁨이 “비공개 약속”으로 보여 회사 일정과 구별할 수 없어서, PC가 잠시 꺼져 있어도 중복이 생기지 않게 하려는 것입니다. 읽기를 끄면 바로 ICS로 돌아가고, PC 앱이 3일 넘게 아무것도 보내지 않으면(앱 삭제, PC 교체 등) 일정이 낡지 않도록 ICS로 돌아갑니다. 이 앱이 쓴 바쁨(`ThingsKey` 속성이 붙은 일정, 또는 이 PC가 기록한 일정)은 읽지 않습니다. 서버가 회사 계정(Graph)으로 연결돼 있으면 쓰이지 않습니다.

## 무료 한도

한 사람이 쓰는 정도면 한도에 한참 못 미칩니다.

- **요청:** 기기 하나가 1분마다 동기화해도 하루 1,440건입니다. Cron도 하루 1,440건입니다. Workers와 Durable Objects는 각각 하루 10만 건까지 무료입니다.
- **저장:** 할 일 기록은 수 MB 수준이고, 무료 한도는 5GB입니다.
- **차가운 시작:** 서버가 잠들었다 깨면 저장해 둔 스냅샷에서 바로 복원합니다. 기록 전체를 다시 읽지 않습니다.

## 백업

Durable Object 저장소는 Cloudflare가 지난 30일 안의 시점으로 되돌릴 수 있습니다(Point-in-time recovery). 기기에도 전체 사본이 있으므로, 서버 데이터가 사라져도 기기를 다시 연결하면 다시 올라갑니다.

여기에 더해 서버는 하루 한 번(UTC 날짜 기준, 첫 Cron에서) 할 일 전체를 R2 버킷 `things-backups`에 `backups/todo-YYYY-MM-DD.json`으로 저장하고 최근 7개만 남깁니다. 동기화되는 데이터만 들어갑니다. Outlook 토큰·카카오 iCal 주소, 설정, 기기 목록은 넣지 않습니다. 무료 범위(10GB) 안입니다. 백업이 실패하면 로그에 남기고 알림·동기화는 그대로 돕니다.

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
