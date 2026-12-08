# 배포 안내

> 서버를 직접 운영하지 않으려면 [Cloudflare 무료 배포](deploy-cloudflare.md)를 보세요.

한 사람이 쓰는 서버 하나에 웹앱·동기화·알림·Outlook·카카오 톡캘린더 연동이 모두 들어 있습니다. 서버는 HTTPS 주소로 열어야 합니다(iPhone 알림과 오프라인 동작이 HTTPS에서만 됩니다).

## 1. 서버 띄우기

### Docker

```bash
npm ci
npm run build:web
docker build -f packages/server/Dockerfile -t todo-server .
docker run -d --name todo --restart unless-stopped \
  -p 8787:8787 -v todo-data:/data \
  -e ADMIN_SECRET="$(openssl rand -hex 24)" \
  -e PUBLIC_URL=https://todo.example.com \
  -e TIME_ZONE=Asia/Seoul \
  todo-server
```

`ADMIN_SECRET`은 처음 기기를 연결할 때 쓰므로 따로 적어 두세요(`docker inspect todo`로도 볼 수 있습니다).

### Node (Docker 없이)

Node 22 이상.

```bash
npm ci
npm run build:web
cd packages/server
ADMIN_SECRET=<16자 이상 임의 문자열> DATA_DIR=./data WEB_DIR=../web/dist \
PUBLIC_URL=https://todo.example.com npm start
```

계속 돌리려면 systemd 서비스나 `pm2`로 감쌉니다.

### 환경 변수

| 변수 | 기본값 | 설명 |
|---|---|---|
| `ADMIN_SECRET` | 없음(필수, 16자 이상) | 첫 기기 연결용 비밀번호. Outlook·카카오 토큰 암호화 키도 여기서 만든다. 바꾸면 Outlook과 카카오를 다시 연결해야 한다. |
| `PORT` | 8787 | |
| `DATA_DIR` | `./data` | SQLite DB와 `backups/`(하루 1개, 7일치) |
| `WEB_DIR` | 없음 | 빌드한 웹앱 폴더(`packages/web/dist`) |
| `PUBLIC_URL` | `http://localhost:$PORT` | 바깥에서 쓰는 HTTPS 주소. Outlook 로그인 후 돌아올 주소이자 카카오 리디렉션 URI(`/api/kakao/callback`)의 기준이 된다. |
| `TIME_ZONE` | `Asia/Seoul` | 회사 일정·업무 시간의 시간대 |
| `VAPID_SUBJECT` | `PUBLIC_URL`(https일 때), 아니면 `mailto:admin@localhost` | 웹 푸시 연락처. 아이폰(Apple)은 `localhost` 주소를 거부하니 https 주소나 실제 메일을 쓰세요 |
| `MS_CLIENT_ID` | 없음 | Azure 앱(클라이언트) ID. 있으면 설정에 “회사 계정 연결”이 켜진다. |
| `MS_TENANT` | `organizations` | 회사 테넌트 ID 또는 `organizations` |
| `MS_CLIENT_SECRET` | 없음 | Azure 앱을 “웹” 플랫폼(기밀 클라이언트)으로 등록했을 때만 |
| `KAKAO_CLIENT_ID` | 없음 | 카카오 앱의 REST API 키. 있으면 설정에 카카오 연결이 켜진다. |
| `KAKAO_CLIENT_SECRET` | 없음 | 카카오 앱에서 클라이언트 시크릿을 사용 설정했을 때만 |

## 2. HTTPS로 열기

집 PC·NAS·작은 VPS 어디든 됩니다. 회사 네트워크에서 열리는지는 [M0 점검표](m0-company-environment-checklist.md) 3번으로 확인하세요.

### Cloudflare Tunnel (도메인이 Cloudflare에 있을 때)

```bash
cloudflared tunnel login
cloudflared tunnel create todo
cloudflared tunnel route dns todo todo.example.com
cloudflared tunnel run --url http://localhost:8787 todo
```

공개 주소가 생기므로 `ADMIN_SECRET`을 길게 두세요. 비밀번호·코드를 5번 틀리면 기기 연결이 15분 동안 잠깁니다.

### Tailscale Funnel (도메인 없이)

```bash
tailscale funnel --bg 8787
```

`https://<기기이름>.<tailnet>.ts.net` 주소가 생깁니다. 이 주소를 `PUBLIC_URL`에 넣으세요. 회사 PC에 Tailscale을 깔 수 없어도 Funnel 주소는 일반 인터넷에서 열립니다.

## 3. Azure 앱 등록 (Outlook “회사 계정 연결”용)

회사가 사용자 동의를 허용할 때만 됩니다. 안 되면 ICS 게시(설정의 “ICS 구독 · 일정 읽기만”)를 쓰세요.

1. [Microsoft Entra 관리 센터](https://entra.microsoft.com) → 앱 등록 → **새 등록**.
   - 이름: 아무거나(예: “띵즈”).
   - 지원되는 계정 유형: “이 조직 디렉터리의 계정만” 또는 “모든 조직 디렉터리”.
   - 리디렉션 URI: 플랫폼 **모바일 및 데스크톱 애플리케이션**(공용 클라이언트), 값 `https://todo.example.com/api/outlook/callback` (`PUBLIC_URL` + `/api/outlook/callback`). 서버가 PKCE로 코드를 바꾸므로 비밀이 필요 없습니다.
   - **단일 페이지 애플리케이션(SPA)**은 고르지 마세요. SPA용 코드는 브라우저에서만 바꿀 수 있어 서버에서 실패합니다.
   - 회사 정책상 공용 클라이언트가 막혀 있으면 플랫폼 **웹**으로 등록하고 “인증서 및 비밀”에서 클라이언트 비밀을 만들어 `MS_CLIENT_SECRET`에 넣습니다.
2. **API 권한** → Microsoft Graph → **위임된 권한**: `Calendars.ReadWrite`, `offline_access` (읽기만 쓸 거면 `Calendars.Read`).
3. 개요의 **애플리케이션(클라이언트) ID**를 `MS_CLIENT_ID`에, 테넌트 ID를 `MS_TENANT`에 넣고 서버를 다시 시작합니다.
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

## 3-1. 카카오 앱 등록 (톡캘린더 가져오기용)

1. [Kakao Developers](https://developers.kakao.com)에서 **애플리케이션 추가하기**로 앱을 만듭니다.
2. **제품 설정 → 카카오 로그인**을 활성화합니다.
3. 같은 화면의 **Redirect URI**에 `<PUBLIC_URL>/api/kakao/callback`(예: `https://todo.example.com/api/kakao/callback`)을 등록합니다(로컬 시험용은 `http://localhost:8799/api/kakao/callback`).
4. **동의항목**에서 `talk_calendar`(톡캘린더 읽기)를 설정합니다.
5. **앱 키**의 **REST API 키**를 `KAKAO_CLIENT_ID`에 넣습니다. 보안 메뉴에서 **클라이언트 시크릿**을 사용 설정했다면 그 값을 `KAKAO_CLIENT_SECRET`에 넣습니다.
6. 앱 설정 → 카카오에서 연결합니다.

톡캘린더 사용 권한(앱 → 추가 기능 신청)이 없는 앱은 로그인한 앱 멤버라도 일정의 시간만 받고 제목은 받지 못합니다. 이때 일정은 "카카오 일정"으로 보입니다. 제목까지 보려면 사용 권한을 신청하세요.

**더 간단한 방법(권장): iCal 주소.** 카카오톡 → 캘린더 → 설정 → 캘린더 관리에서 iCal 주소를 만들어 복사하고, 앱 설정 → 카카오 톡캘린더의 “iCal 주소”에 붙여 넣으세요. 카카오 앱 등록이나 `KAKAO_CLIENT_*` 없이 일정 제목까지 15분마다 가져옵니다. 주소는 서버에 암호화해 저장합니다.

리디렉션 URI는 `PUBLIC_URL` + `/api/kakao/callback`입니다. 서버는 15분마다 톡캘린더 일정을 가져옵니다.

## 4. 기기 연결

- **첫 기기:** 앱 → 설정 → 동기화 → 서버 주소와 `ADMIN_SECRET`.
- **다른 기기:** 연결된 기기의 설정에서 “기기 연결 코드 만들기” → 새 기기에서 “코드로 연결”에 6자리(10분, 한 번만).

### iPhone

1. Safari로 서버 주소를 열고 공유 → **홈 화면에 추가**.
2. 홈 화면 아이콘으로 연 앱에서 동기화를 연결합니다(Safari와 홈 화면 앱은 저장 공간이 따로입니다).
3. 설정 → 알림 → 켜기. iOS 16.4 이상, 홈 화면 앱에서만 됩니다.
4. 단축어 앱에서 “URL 열기: `https://todo.example.com/add?title=…`”로 빠른 입력 단축어를 만들 수 있습니다. 단축어는 Safari로 열리므로 Safari 쪽도 동기화를 연결해 두세요(연결 안 된 Safari에서 열면 화면에 안내가 뜹니다).

### Windows

[M0 점검표](m0-company-environment-checklist.md) 1–2번: Tauri 껍데기(설치 파일은 GitHub Actions `windows-shell` 산출물), 또는 Chrome 웹앱 + 확장(`apps/chrome-extension`).

## 5. 백업과 복구

- 서버가 매일 `DATA_DIR/backups/`에 DB 사본을 만들고 7개를 남깁니다. 이 폴더를 다른 곳(클라우드 드라이브 등)에 주기적으로 복사하세요.
- 복구: 서버를 멈추고 `DATA_DIR/todo.sqlite`를 백업 파일로 바꾼 뒤 다시 시작합니다.
- 각 기기에도 전체 데이터가 남아 있습니다. 다만 기기는 “어디까지 받았는지”(순번)를 기억하므로, 예전 백업으로 되돌렸거나 새 서버로 옮긴 뒤에는 각 기기의 앱 데이터를 지우고(Chrome: 주소창 자물쇠 → 사이트 설정 → 데이터 삭제, iPhone: 홈 화면 앱 삭제 후 다시 추가) 다시 연결해 서버 상태를 처음부터 받게 하세요. 지우기 전에 설정 → 데이터 → “전체 내보내기”로 사본을 받아 두면 안전합니다. 이 순번을 서버가 바뀌면 자동으로 다시 맞추는 기능은 아직 없습니다.
