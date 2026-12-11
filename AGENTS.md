# AGENTS.md

<!-- handoff:learnings:begin -->
## Session Learnings (auto-updated by handoff)

### Implicit Rules
- Stack: npm workspaces, TypeScript ESM, vitest, Hono server, Temporal polyfill, tsx
- MCP env: THINGS_URL, THINGS_TOKEN, THINGS_ALLOW_WRITE=1, TIME_ZONE (default Asia/Seoul), THINGS_DEVICE_NAME
- Main pushes auto-deploy to Cloudflare Workers (Workers Builds)
- User wants Things on intranet only; no cloud/public endpoints for new work
- When changing web actions.ts write rules, update packages/mcp/src/write.ts too
- User-facing text in Korean

### Key Decisions
- Decision: MCP acts as paired device using only GET /api/state and POST /api/sync — Reason: user forbade direct DB writes; same path as apps keeps sync/HLC semantics
- Decision: write rules mirrored in packages/mcp/src/write.ts from packages/web/src/store/actions.ts (complete creates next repeat occurrence; set_deadline moves 60-min auto reminder) — Reason: web store is browser-bound; user forbade touching existing code
- Decision: write tools not registered unless THINGS_ALLOW_WRITE=1; server instructions explain switch — Reason: default read-only per user
- Decision: no delete/trash/cancel tools — Reason: user rule
- Decision: add_todo accepts only existing tags, suggests similar names — Reason: user confirmed, avoids typo tags
- Decision: today_summary excludes calendar events — Reason: user confirmed
- Decision: dates parsed via core parseQuickEntry (deadline read as '…까지'); when rejects times — Reason: reuse app parser; a time makes an event in app
- Decision: client stamps HLC after max stamp in replica (receive) — Reason: writes must win over newer device stamps despite clock skew
- Decision: bin/things-mcp.mjs registers tsx/esm/api — Reason: run .ts from any cwd without build step
- Decision: pair command prints token to stdout and device id to stderr — Reason: app lacks device revoke UI; id needed for DELETE /api/devices/:id

<!-- handoff:learnings:end -->
