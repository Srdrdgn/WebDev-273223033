# Agent Log

## What the agent built

The agent initially built the Exercise 1 MCP server (`find_lecture`, `list_lectures`) and later expanded the project into a full-stack JavaScript **Study Groups** web application.

## Implementation

- Converted the MCP server to JavaScript (`mcp-server/server.js`) keeping Exercise 1 lecture tools and adding 5 Study Groups tools (`list_study_groups`, `join_study_group`, `get_group_roster`, `schedule_study_session`, `summarize_group_notes`) wired directly to `services/` with `MCP_TOKEN` session authentication.
- Added numbered SQL migrations in `migrations/` (`001_initial_schema.sql`, `002_sessions.sql`, `003_notes_and_seed.sql`) and `src/db/migrate.js`.
- Implemented `services/auth.js` (salted `scrypt` local auth, `user_sessions`, Google OAuth verified-email linking), `services/groups.js`, `services/sessions.js`, `services/summary.js` (Gemini 2.5 Flash + timeout + schema validation + deterministic fallback), and `services/errors.js`.
- Wired REST routes (`src/routes/auth.js`, `src/routes/groups.js`, `src/routes/sessions.js`, `src/routes/pages.js`) and middleware (`src/middleware/auth.js`) into `src/server.js`.
- Built responsive, keyboard-accessible HTML/CSS/JS frontend screens (`/login`, `/groups`, `/groups/new`, `/groups/:id`) using CSS design tokens with light/dark mode and all four UI states.
- Replaced placeholder assertions with real unit, HTTP, OAuth, model-fake, and MCP tests achieving 100% line/branch/function coverage on `services/` and >= 80% line coverage on `src/`.

## Verification

- `node mcp-server/check.mjs -- node mcp-server/server.js`: 12/12 checks passed.
- `node --test --experimental-test-coverage`: 24/24 tests passed (`services/`: 100% lines/branches/funcs; `src/`: >= 80% lines).
- `node checks/ex2.mjs`: 32/32 checks passed.
