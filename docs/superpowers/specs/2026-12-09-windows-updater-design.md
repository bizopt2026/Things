# Windows 앱 업데이트 버튼과 버전 표시 설계

- 작성일: 2026-12-09
- 상태: 방식(A. Tauri 공식 업데이터)은 사용자가 정함. "내가 정한 것"은 승인 전 제안.

## 1. 의도
Windows 앱(껍데기)이 바뀔 때마다 설치 파일을 받아 다시 까는 일을 없앤다. 설정에서 지금 버전을 보고, 새 버전이 있으면 버튼 하나로 받아 설치하고 다시 켠다. 설치 파일을 만들어 서버에 올리는 일도 사람 손을 거치지 않는다.

쓰는 사람은 본인 한 명, 회사가 관리하는 Windows PC 와 iPhone.

## 2. 목표 / 하지 않는 것 / 피할 것
- 목표
  - 설정 › "버전과 업데이트": 화면 버전, Windows 앱 버전(앱 안에서만), 새 버전 유무, 바뀐 내용, "업데이트" 버튼.
  - Windows 앱: 서명이 확인된 업데이트만 설치하고, 설치 뒤 저절로 다시 켜진다.
  - `apps/windows/` 의 버전을 올려 main 에 넣으면 GitHub Actions 가 빌드·서명하고 서버 `/download/` 에 올린다.
  - 화면(웹): "화면 새로 고침" 버튼으로 새 화면을 바로 받는다 (지금도 저절로 받지만 켜 둔 창은 옛 화면으로 남는다).
- 하지 않는 것
  - 이전 버전으로 되돌리기, 업데이트 건너뛰기·예약, 저절로 설치(누르지 않았는데 설치).
  - 코드 서명 인증서(SmartScreen·V3 경고 없애기). 업데이트 서명은 변조 확인용이고 Windows 가 믿는 인증서가 아니다.
  - iPhone·Chrome 웹앱의 설치 방식 변경.
- 피할 것
  - 서명 확인 없이 받은 파일 실행.
  - 서명 비밀 열쇠를 저장소·문서·대화 글에 남기는 것 (세션의 임시 파일로만 건넨다).
  - 저장한 서버가 아닌 페이지가 업데이트 명령을 부를 수 있게 되는 것.

## 3. 지금 있는 것
- 껍데기 `apps/windows/src-tauri` (Tauri 2, NSIS, 현재 사용자 설치, 버전 0.1.3): 트레이, 전역 단축키, 알림, Outlook. 화면은 저장한 서버 주소의 웹을 띄운다. 서버 페이지가 부를 수 있는 명령은 `capabilities/` 에 적고 명령마다 `outlook::check_page` 로 저장한 서버의 페이지인지 확인한다.
- 설치 파일: `.github/workflows/windows-shell.yml` 이 빌드해 Actions 산출물로 올리고, 사람이(세션이) 받아 `packages/web/public/download/ddingz-windows-setup.exe` 로 커밋한다. 회사 PC 는 GitHub 산출물을 받지 못해 서버에서 받는다. 서비스 워커는 `/download/` 를 건드리지 않는다.
- 웹: 서비스 워커가 새 화면을 저절로 받는다(`swUpdate.ts`). 버전은 어디에도 보이지 않는다. 웹은 `desktopInvoke()` 로 껍데기 안인지 안다.

## 4. 검토한 방식
| 방식 | 장단점 | 결정 |
|---|---|---|
| A. Tauri 공식 업데이터(`tauri-plugin-updater`) | 서명 확인, 설치·재시작까지 표준 동작. 서명 열쇠를 GitHub 비밀 값으로 한 번 등록 | **채택 (사용자)** |
| B. 직접 만든 업데이터 | 열쇠 등록이 없다. 서명 확인이 없어 서버가 뚫리면 PC 까지 위험 | 제외 |
| C. 버전 표시와 알림만 | 가장 간단. 다시 설치하는 불편이 그대로 | 제외 |

## 5. 흐름
```
개발   apps/windows 버전을 올려 main 에 병합
CI     windows-shell: 빌드 + 서명 → packages/web/public/download/ 에
         ddingz-windows-setup.exe, ddingz-windows-setup.exe.sig, windows-latest.json 을 main 에 커밋
배포   Cloudflare 가 main 을 배포 → https://<서버>/download/windows-latest.json
앱     설정 › 버전과 업데이트 (열 때, 그리고 하루 한 번) → 껍데기가 <저장한 서버>/download/windows-latest.json 확인
       새 버전이면 "0.2.1 이 나왔습니다" + 바뀐 내용 + [업데이트]
       누르면 받기 → 서명 확인 → 설치 → 앱이 다시 켜짐
```

## 6. 만들 것
### 6.1 껍데기 (Rust)
- `tauri-plugin-updater` 추가. 공개 열쇠는 `tauri.conf.json` 에, 확인 주소는 실행 중에 저장한 서버 주소로 만든다 (`<서버>/download/windows-latest.json`). 서버 주소가 없거나 `https://` 가 아니면 확인하지 않고 "확인하지 못했습니다(https 서버에서만 업데이트합니다)"로 알린다 (안전하지 않은 전송 허용 옵션은 켜지 않는다).
- 서버 페이지가 부르는 명령 셋 (모두 `check_page` 통과, 메인 창만):
  - `shell_version` → 지금 버전 글.
  - `update_check` → `{ current, available?: { version, notes, date } }`. 닿지 못하면 오류 글.
  - `update_install` → 받기·서명 확인·설치. 진행(받은 양/전체)은 명령의 `Channel` 인자로 알린다 (원격 페이지에 이벤트 듣기 권한을 열지 않는다). 설치 프로그램이 뜨면 앱이 끝나므로 성공은 돌아오지 않고, 실패했을 때만 오류 글이 돌아오며 앱은 그대로 돈다. 설치는 `passive`(작은 진행 창, 누를 것 없음)로 하고 설치 프로그램이 앱을 다시 켠다.
- 세 명령은 `build.rs` 의 명령 목록, `generate_handler!`, `capabilities/server.json`(`allow-shell-version` 등)에 올린다. 플러그인 자체의 JS 명령(`updater:default`)은 원격 페이지에 열지 않는다.
- 트레이 메뉴에 "업데이트 확인" (메인 창의 설정 › 버전과 업데이트를 연다).
- `bundle.createUpdaterArtifacts` 를 켠다. 버전을 0.2.0 으로 올린다.
- 버전 비교·주소 만들기처럼 Windows 없이 시험할 수 있는 부분은 `shell-core` 에 둔다.

### 6.2 릴리스 자동화 (`windows-shell.yml`)
- 지금처럼 PR·push 에서 시험과 빌드. 서명 열쇠가 없으면(PR·열쇠 미등록) `createUpdaterArtifacts` 를 끈 설정으로 빌드만 하고 릴리스 단계를 건너뛴다 (열쇠 없이 켜 두면 빌드가 실패한다). 워크플로에 `permissions: contents: write` 를 준다 (main 에는 보호 규칙이 없다).
- main 에 push 됐고 `tauri.conf.json` 의 버전이 `windows-latest.json` 의 버전보다 높을 때만 릴리스: 세 파일을 `packages/web/public/download/` 에 쓰고 main 에 커밋한다 (커밋 메시지 `Release Windows app <버전>`). 이 커밋은 `apps/windows/` 를 건드리지 않아 워크플로를 다시 깨우지 않는다.
- `windows-latest.json`: Tauri 정적 형식 `{ version, notes, pub_date, platforms: { "windows-x86_64": { signature, url } } }`. `url` 은 절대 주소여야 읽힌다. CI 는 서버 주소를 모르므로 자리표시 주소(`https://download.invalid/download/ddingz-windows-setup.exe?v=<버전>`)를 쓰고, **껍데기가 받기 전에 저장한 서버 주소로 바꾼다** (`Update.download_url`). 경로가 `/download/ddingz-windows-setup.exe` 가 아니면 설치하지 않는다.
- `notes` 는 `apps/windows/CHANGELOG.md` 의 그 버전 단락.
- 버전은 세 곳(`tauri.conf.json`, `src-tauri/Cargo.toml`, `CHANGELOG.md`)이 같아야 하고, 다르면 CI 가 실패한다.

### 6.3 웹: 설정 › "버전과 업데이트"
- 화면 버전: 빌드할 때 넣는 `패키지 버전 · 커밋 7자리 · 빌드 날짜`. "화면 새로 고침"은 서비스 워커 업데이트를 확인하고 다시 읽는다.
- Windows 앱 안에서만: Windows 앱 버전, 상태 한 줄("최신입니다" / "0.2.1 이 나왔습니다" / "확인하지 못했습니다: …"), 바뀐 내용, "업데이트" 버튼과 진행 표시("받는 중 43%", "설치하는 중… 앱이 다시 켜집니다").
- 업데이터가 없는 옛 껍데기(0.1.x) 안에서는: "이 버전은 버튼으로 업데이트할 수 없습니다. 한 번만 새 설치 파일로 설치하세요" + 받기 링크.
- 껍데기 밖(Chrome 웹앱·iPhone): 화면 버전과 새로 고침만. PC 에서는 Windows 앱 받기 링크를 그대로 둔다.
- 새 버전이 있으면 설정 메뉴(사이드바의 설정 항목)에 점 하나. 하루 한 번, 그리고 설정을 열 때 확인한다.

### 6.4 문서
- `docs/deploy.md`: Windows 앱 릴리스 방법(버전 올리기 → 병합), 서명 열쇠 등록, 열쇠를 잃었을 때.
- `apps/windows/CHANGELOG.md` 새로 만들기 (0.2.0: 업데이트 버튼).

## 7. 내가 정한 것 (승인 때 봐 주세요)
1. **설치 파일을 계속 저장소에 커밋한다** (CI 가 main 에 직접). 릴리스마다 약 2MB 가 저장소에 쌓인다. 회사 PC 가 GitHub 에서 못 받으므로 서버가 내려 줘야 하고, R2 등 다른 저장소는 Cloudflare 토큰 등록이 더 필요하다.
2. **서명 열쇠 (사용자 결정 대기).** 이 세션은 GitHub 비밀 값을 등록할 권한이 없다 (확인함). 그래서 열쇠 쌍을 이 세션에서 만들어(비밀번호 없음) 공개 열쇠는 `tauri.conf.json` 에 넣고, 비밀 열쇠는 세션의 임시 파일로만 드려 사용자가 GitHub 저장소 설정 › Secrets 에 `TAURI_SIGNING_PRIVATE_KEY` 로 직접 붙여 넣는다. 비밀 열쇠는 저장소·문서·대화 글에 남기지 않고, 세션이 끝나면 파일도 사라진다. **열쇠를 잃으면** 새 열쇠로 만든 버전을 한 번 더 손으로 설치해야 하므로, 등록한 뒤 비밀번호 관리자에도 보관하기를 권한다.
3. **설치는 누를 때만.** 새 버전이 있다는 표시만 저절로 한다.
4. **버전 번호는 사람이 올린다** (0.2.0 → 0.2.1). 올리지 않은 변경은 릴리스되지 않는다.
5. **되돌리기는 만들지 않는다.** 문제가 생기면 고친 버전을 다음 번호로 낸다.

## 8. 제약과 확인하지 못하는 것
- 이 세션(Linux)에서는 Windows 설치 파일을 만들거나 업데이트를 실행해 볼 수 없다. 확인할 수 있는 것: `shell-core` 단위 시험, 웹 단위·화면 시험, GitHub Actions 의 Windows 빌드 성공과 산출물(서명·`windows-latest.json`) 모양.
- **실기기에서만 확인되는 것:** 0.2.0 을 손으로 설치 → 0.2.1 을 버튼으로 업데이트 → 다시 켜짐, 설정·단축키·로그인 시 실행 유지, V3·SmartScreen 이 조용한 설치를 막는지.
- 그래서 0.2.0 을 낸 뒤 **바로 0.2.1(내용 없는 확인용)** 을 내서 버튼 업데이트를 한 번 시험할 수 있게 한다.
- 회사 PC 가 `/download/` 를 내려받을 수 있다는 것은 지금 설치 파일을 그렇게 받고 있어 확인된 사실이다.

## 9. 만드는 사람에게 맡기는 것
- 명령·이벤트 이름의 세부, 화면 문구, 진행 표시 모양, 하루 한 번 확인의 구현.
- `windows-latest.json` 의 `url` 을 완성하는 방법(6.2 의 두 길 중 플러그인이 허용하는 쪽).
- CI 에서 버전을 비교하고 커밋하는 스크립트.
