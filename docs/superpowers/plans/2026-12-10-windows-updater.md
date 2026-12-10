# Windows 앱 업데이트 버튼·버전 관리 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 설정 › "버전과 업데이트"에서 화면·앱 버전을 보고, Windows 앱을 버튼 한 번으로 새 버전으로 올린다.

**Architecture:** 껍데기(Tauri 2)에 `tauri-plugin-updater` 를 넣고, 확인 주소·받는 주소를 저장한 서버로 만든다. 웹 화면은 껍데기 명령 세 개(`shell_version`, `update_check`, `update_install`)만 부른다. GitHub Actions 가 main 의 버전이 오르면 서명한 설치 파일과 `windows-latest.json` 을 `packages/web/public/download/` 에 커밋하고 Cloudflare 가 배포한다.

**Tech Stack:** Rust(Tauri 2, tauri-plugin-updater 2), TypeScript/React(vitest, Playwright), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-09-windows-updater-design.md`

## Global Constraints

- 서명 확인 없이 받은 파일을 실행하지 않는다 (플러그인 기본 동작을 끄지 않는다).
- 서명 비밀 열쇠는 저장소·문서·대화 글에 남기지 않는다. 세션 임시 파일로만 건넨다.
- 세 명령 모두 `outlook::check_page` 를 통과해야 한다. `updater:default` 는 어떤 capability 에도 넣지 않는다.
- 확인 주소는 `https://` 서버에서만 만든다. 안전하지 않은 전송 옵션은 켜지 않는다.
- 설치 파일 경로는 정확히 `/download/ddingz-windows-setup.exe` 여야 한다.
- 버전은 `tauri.conf.json`, `src-tauri/Cargo.toml`, `apps/windows/CHANGELOG.md` 세 곳이 같아야 한다. 이번 버전은 `0.2.0`.
- 화면 글은 기존 설정 화면 말투(…합니다)를 따른다.
- 이 환경에서는 Windows 빌드·실행을 못 한다. Rust 는 `shell-core` 시험과 가능한 만큼의 `cargo check` 로만 확인한다.

## Review Focus

1. 서버 주소가 `http://` 이거나 없음 → 확인하지 않고 "https 서버에서만 업데이트합니다"로 알린다. (Task 1 시험)
2. `windows-latest.json` 의 `url` 이 다른 경로·다른 파일을 가리킴 → 설치하지 않는다. (Task 1 시험)
3. 0.1.x 껍데기(명령 없음)에서 설정을 엶 → 오류 대신 안내 글과 내려받기 링크. (Task 3 시험)
4. 확인 중 네트워크 실패 → "확인하지 못했습니다", 버튼은 다시 누를 수 있다. (Task 3 시험)
5. 서버의 버전이 지금 버전과 같거나 낮음 → "최신 버전입니다", 업데이트 버튼 없음. (Task 3 시험; 껍데기는 플러그인이 비교)

---

### Task 1: shell-core 주소 규칙

**Files:**
- Create: `apps/windows/shell-core/src/update.rs`
- Modify: `apps/windows/shell-core/src/lib.rs` (`pub mod update;`)

**Interfaces:**
- Produces:
  - `pub const INSTALLER_PATH: &str = "/download/ddingz-windows-setup.exe";`
  - `pub fn manifest_url(server: &str) -> Result<String, &'static str>` — `https://` 서버면 `<server>/download/windows-latest.json`, 아니면 `Err("https 서버에서만 업데이트합니다")`.
  - `pub fn installer_url(server: &str, listed: &str) -> Result<String, &'static str>` — `listed`(JSON 의 url)의 경로가 `INSTALLER_PATH` 이면 `<server><경로>?<쿼리>` , 아니면 `Err("설치 파일 주소가 올바르지 않습니다")`. 서버가 https 가 아니면 위와 같은 오류.

- [ ] **Step 1: 실패하는 시험** (`update.rs` 안 `#[cfg(test)]`)

```rust
#[test] fn manifest_only_for_https() {
    assert_eq!(manifest_url("https://t.example").unwrap(), "https://t.example/download/windows-latest.json");
    assert!(manifest_url("http://t.example").is_err());
    assert!(manifest_url("").is_err());
}
#[test] fn installer_moves_to_the_saved_server() {
    let l = "https://download.invalid/download/ddingz-windows-setup.exe?v=0.2.1";
    assert_eq!(installer_url("https://t.example", l).unwrap(), "https://t.example/download/ddingz-windows-setup.exe?v=0.2.1");
    assert_eq!(installer_url("https://t.example", "https://x.invalid/download/ddingz-windows-setup.exe").unwrap(), "https://t.example/download/ddingz-windows-setup.exe");
}
#[test] fn installer_rejects_other_paths() {
    for bad in ["https://x.invalid/download/other.exe", "https://x.invalid/download/ddingz-windows-setup.exe/../evil.exe",
                "https://x.invalid/a/download/ddingz-windows-setup.exe", "ftp://x/download/ddingz-windows-setup.exe", "", "https://x.invalid"] {
        assert!(installer_url("https://t.example", bad).is_err(), "{bad}");
    }
    assert!(installer_url("http://t.example", "https://x.invalid/download/ddingz-windows-setup.exe").is_err());
}
```

- [ ] **Step 2:** `cd apps/windows && cargo test -p shell-core update` → 컴파일 실패(함수 없음).
- [ ] **Step 3:** 구현. 새 의존성 없이 문자열로 나눈다(`https://` 뒤 첫 `/` 부터 경로, `?` 뒤 쿼리, `#` 는 버린다).
- [ ] **Step 4:** `cargo test -p shell-core` → 전부 통과.
- [ ] **Step 5:** 커밋 `Updater: server-bound manifest and installer URLs`.

### Task 2: 껍데기 명령·플러그인·설정

**Files:**
- Create: `apps/windows/src-tauri/src/update.rs`, `apps/windows/CHANGELOG.md`
- Modify: `src-tauri/Cargo.toml`(버전 0.2.0, `tauri-plugin-updater = "2"`), `tauri.conf.json`(버전 0.2.0, `bundle.createUpdaterArtifacts: true`, `plugins.updater.pubkey`, `plugins.updater.windows.installMode: "passive"`), `build.rs`(명령 3개), `src/main.rs`(플러그인, 핸들러, 트레이 "업데이트 확인"), `capabilities/server.json`(`allow-shell-version`, `allow-update-check`, `allow-update-install`), `Cargo.lock`

**Interfaces:**
- Consumes: Task 1 의 `manifest_url`, `installer_url`.
- Produces (웹이 부르는 명령, 인자는 camelCase):
  - `shell_version() -> String` (예 `"0.2.0"`)
  - `update_check() -> { current: string, available: { version: string, notes: string, date: string | null } | null }`
  - `update_install(onProgress: Channel<{ received: number, total: number | null }>) -> Err(string)` 만 돌아옴.
  - 트레이 "업데이트 확인" → 메인 창을 `<server>/settings` 로 보여 준다.

- [ ] **Step 1:** 서명 열쇠 쌍을 세션 임시 폴더에 만든다(`npx @tauri-apps/cli@2 signer generate --ci -w <scratchpad>/ddingz-updater.key`, 비밀번호 없음). 공개 열쇠만 `tauri.conf.json` 에 넣는다. 비밀 열쇠 파일은 저장소 밖에 둔다.
- [ ] **Step 2:** `update.rs` 작성. 공통 `fn updater(app) -> Result<Updater, String>` 가 `crate::server` → `manifest_url` → `app.updater_builder().endpoints(vec![url])` 로 만든다. `update_install` 은 다시 `check()` 한 뒤 `installer_url(server, update.download_url)` 로 주소를 바꾸고 `download_and_install` 의 조각 콜백에서 Channel 로 보낸다. 오류 글: 확인 실패 `"업데이트를 확인하지 못했습니다"`, 새 버전 없음 `"새 버전이 없습니다"`, 설치 실패 `"업데이트하지 못했습니다: <원인>"`.
- [ ] **Step 3:** `main.rs`·`build.rs`·capability·트레이 연결, `CHANGELOG.md` 에 `## 0.2.0` 항목.
- [ ] **Step 4:** 확인: `cargo test -p shell-core` 통과. `src-tauri` 는 이 환경에서 되는 데까지 `cargo check`(Windows 대상 교차 확인을 시도하고, 안 되면 못 했다고 적는다). JSON 파일은 `python -m json.tool` 로 문법 확인.
- [ ] **Step 5:** 커밋 `Windows app 0.2.0: updater plugin and commands`.

### Task 3: 웹 "버전과 업데이트"

**Files:**
- Create: `packages/web/src/sync/appUpdate.ts`, `packages/web/src/ui/settings/VersionSection.tsx`, `packages/web/test/app-update.test.ts`, `packages/web/e2e/version.spec.ts`
- Modify: `packages/web/vite.config.ts`(`define`: `__APP_VERSION__`, `__APP_COMMIT__`, `__APP_BUILT__`), `packages/web/src/vite-env.d.ts` 또는 새 선언 파일, `Settings.tsx`("일반" 묶음 맨 위), `Sidebar.tsx`·`HomeList.tsx`(설정 링크의 점), `settings.css`(필요하면)

**Interfaces:**
- Consumes: Task 2 의 명령 세 개, `desktopInvoke()`.
- Produces (`appUpdate.ts`):
  - `type ShellUpdate = { kind: 'none' } | { kind: 'old' } | { kind: 'checking' | 'latest' | 'failed'; current: string; error?: string } | { kind: 'available'; current: string; version: string; notes: string; date: string | null } | { kind: 'installing'; current: string; version: string; received: number; total: number | null }`
  - `checkShellUpdate(invoke?): Promise<ShellUpdate>` — invoke 없음 → `none`; `shell_version` 거부 → `old`; `update_check` 실패 → `failed`(오류 글 포함).
  - `installShellUpdate(onProgress, invoke?): Promise<string>` — 돌아오면 오류 글.
  - `useShellUpdate(): ShellUpdate` + `startShellUpdateWatch()` — 시작할 때와 24시간마다 확인(`CHECK_EVERY_MS = 24 * 60 * 60_000`).
  - `screenVersion(): string` — `"0.1.0 · abc1234 · 2026-12-10"`.
  - `progressText(received, total): string` — `"3.1 / 6.2MB (50%)"`, total 모르면 `"3.1MB"`.

- [ ] **Step 1: 실패하는 시험** `app-update.test.ts`:
  - invoke 없음 → `{kind:'none'}`
  - `shell_version` 이 거부 → `{kind:'old'}`
  - `update_check` → `{current:'0.2.0', available:null}` → `latest`
  - `available:{version:'0.2.1',notes:'고침',date:null}` → `available` 에 그 값
  - `update_check` 가 `'업데이트를 확인하지 못했습니다'` 로 거부 → `failed`, `error` 가 그 글
  - `installShellUpdate`: Channel 을 넘겼는지, 거부 글을 돌려주는지
  - `progressText(3_250_586, 6_501_172)` → `'3.1 / 6.2MB (50%)'`; `progressText(1_048_576, null)` → `'1.0MB'`
- [ ] **Step 2:** `npm test -w @todo/web -- app-update` → 실패.
- [ ] **Step 3:** 구현. Channel 은 `window.__TAURI__.core.Channel` 을 쓰고 없으면 진행 표시 없이 부른다.
- [ ] **Step 4:** `VersionSection`: 줄 제목 "버전과 업데이트". 화면 버전 줄 + "화면 새로 고침"(서비스 워커 `update()` 뒤 `location.reload()`). 상태별 글:
  - `old`: "이 Windows 앱은 업데이트 버튼이 없는 옛 버전입니다. 새 설치 파일을 한 번만 받아 설치하세요." + 링크 `/download/ddingz-windows-setup.exe` "설치 파일 받기"
  - `latest`: "Windows 앱 <버전> · 최신 버전입니다" + "다시 확인"
  - `available`: "Windows 앱 <지금> → <새 버전>" + 바뀐 내용 + "업데이트" 버튼
  - `installing`: 진행 글, 버튼 잠금. `failed`: 오류 글 + "다시 확인"
- [ ] **Step 5:** 설정 링크 점: `available` 일 때 `Sidebar`·`HomeList` 의 설정 링크에 `aria-label="새 버전이 있습니다"` 점.
- [ ] **Step 6: e2e** `version.spec.ts`: (a) 브라우저에서 "버전과 업데이트" 줄에 화면 버전이 보이고 Windows 앱 글은 없다. (b) `addInitScript` 로 가짜 `__TAURI__`(새 버전 0.2.1)를 넣으면 "업데이트" 버튼과 바뀐 내용이 보이고 설정 링크에 점이 뜬다. (c) `shell_version` 을 거부하는 가짜 → 옛 버전 안내와 링크.
- [ ] **Step 7:** `npm test -w @todo/web`, `npm run typecheck`, `npx playwright test version settings --trace off` 통과. 화면을 PC·휴대폰 폭으로 찍어 본다.
- [ ] **Step 8:** 커밋 `Settings: version and Windows app update`.

### Task 4: CI 릴리스와 문서

**Files:**
- Modify: `.github/workflows/windows-shell.yml`, `docs/deploy.md`, `docs/m0-company-environment-checklist.md`, `README.md`(한 줄)
- Create: `apps/windows/release-manifest.mjs`(JSON 을 만드는 작은 스크립트), `apps/windows/release-manifest.test.mjs`

**Interfaces:**
- `release-manifest.mjs`: `manifest({ version, notes, signature, date }) -> object`, `notesFor(changelog, version) -> string`, `isNewer(a, b) -> boolean`(숫자 세 칸 비교), `versionsAgree(conf, cargoToml, changelog) -> string | null`(안 맞으면 이유). CLI: `node release-manifest.mjs check` (버전 일치·새 버전 여부를 `GITHUB_OUTPUT` 에 `release=true|false`, `version=`), `node release-manifest.mjs write <sig 파일> <나갈 JSON>`.

- [ ] **Step 1:** `node --test` 시험: `isNewer('0.2.1','0.2.0')` 참, `('0.2.0','0.2.0')`·`('0.1.9','0.2.0')` 거짓, `('0.10.0','0.9.0')` 참; `notesFor` 가 `## 0.2.0` 아래 글만 뽑음; `manifest` 의 url 이 `https://download.invalid/download/ddingz-windows-setup.exe?v=0.2.0`; `versionsAgree` 가 어긋난 버전을 잡음. 실행 → 실패.
- [ ] **Step 2:** 구현 → 통과.
- [ ] **Step 3:** 워크플로:
  - `permissions: contents: write`.
  - "Unit tests" 뒤 `node --test apps/windows/` 와 `node release-manifest.mjs check`.
  - 열쇠가 있고(`secrets.TAURI_SIGNING_PRIVATE_KEY != ''`) main push 이며 `release=true` 일 때만: 서명 빌드(`TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ""`) → `*-setup.exe` 와 `.sig` 를 `packages/web/public/download/ddingz-windows-setup.exe(.sig)` 로 복사 → `write` 로 `windows-latest.json` → `git pull --rebase` 뒤 `Release Windows app <버전>` 커밋·push.
  - 그 밖에는 `--config '{"bundle":{"createUpdaterArtifacts":false}}'` 로 빌드만.
- [ ] **Step 4:** 문서: 릴리스 순서(버전 세 곳 올림 → main 병합 → CI 커밋 → Cloudflare 배포 → 앱에서 버튼), 열쇠 등록·보관·잃었을 때, 0.1.x 는 한 번 손으로 설치.
- [ ] **Step 5:** 워크플로 YAML 문법 확인(`python -c "import yaml…"`), 커밋 `CI: sign and publish the Windows app on a version bump`.

### 끝난 뒤

- 전체 확인: `cargo test -p shell-core`, `npm run typecheck`, 웹·서버 vitest, e2e.
- 새 검토자 한 명이 브랜치 전체를 본다.
- 사용자에게: 비밀 열쇠 파일 위치, GitHub Secrets 등록 방법, 등록 뒤 main 병합 → 0.2.0 손 설치 → 빈 0.2.1 로 버튼 시험.
