# @todo/mcp

띵즈 할 일을 Claude Code에서 조회·추가·완료하는 로컬 MCP 서버(stdio 전용, 포트 없음). 띵즈 서버에 기기로 연결해 앱과 같은 API(`/api/state`, `/api/sync`)만 씁니다.

기능 목록, 회사 PC 등록 명령(`claude mcp add ...`), 사용 예시는 [저장소의 CLAUDE.md](../../CLAUDE.md#띵즈-mcp-packagesmcp)에 있습니다.

| env | |
|---|---|
| `THINGS_URL` | 띵즈 서버 주소 (필수, 예: `http://<사내 서버>:8787`) |
| `THINGS_TOKEN` | `things-mcp pair <코드>`로 받은 기기 토큰 (필수) |
| `THINGS_ALLOW_WRITE` | `1`이면 `add_todo`·`complete_todo`·`set_deadline`을 켭니다. 없으면 조회만 |
| `TIME_ZONE` | 기본 `Asia/Seoul` |
