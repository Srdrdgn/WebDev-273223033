# Defence notes

## What it does

Study Groups is a web application for university students to browse course study groups, join groups with open seats, and coordinate study sessions. Group creators can schedule non-overlapping sessions, manage the member roster, and summarize raw session notes into structured bullet points and topic tags using Gemini 2.5 Flash.

## The three files I will open

1. `services/sessions.js`, because it enforces both business rules (`validateSessionInput`, overlap detection raising `SessionConflictError` 409) and ownership authorization (`NotOwnerError` 403) independently of HTTP or MCP.
2. `mcp-server/server.js`, because it shows how the JSON-RPC stdio MCP server authenticates via `MCP_TOKEN` and reuses the exact same `services/` functions as the Express routes without touching SQL.
3. `services/summary.js`, because it isolates the external Gemini 2.5 Flash API call behind a 4,000 ms `AbortController` timeout, strict JSON + `ALLOWED_TAGS` output validation, and a deterministic local fallback.

## Decisions I can defend

- Stack: Chose Node.js (ESM) + Express 5 + `pg` + plain HTML/CSS/vanilla JS instead of adding an ORM or frontend build framework. Keeping zero extra runtime dependencies beyond `express` and `pg` keeps Docker builds fast, eliminates build-step complexity, and makes every SQL query, cookie parser, and `scrypt` password check directly inspectable.
- Where the rules live: All business rules and authorization checks live in `services/` (`services/auth.js`, `services/groups.js`, `services/sessions.js`, `services/summary.js`), while `src/routes/` only maps HTTP input/status codes and `mcp-server/server.js` only maps JSON-RPC arguments. Duplicating checks in routes would leave MCP tools unguarded.
- Authentication and authorization: Local sign-in uses salted `crypto.scryptSync` + `timingSafeEqual`; Google OAuth 2.0 validates CSRF `state` cookies and links accounts by email only when `email_verified === true`. Both flows issue a token stored hashed in `user_sessions` and sent via `sg_session` `HttpOnly` cookie (or `Bearer` / `MCP_TOKEN`), separating authentication (`401`) from service-layer ownership checks (`403`).
- The model, and why that one: Chose Google Gemini 2.5 Flash via `fetch` in `services/summary.js` because it supports JSON output mode on a free tier. Only pasted notes text leaves the app; output is validated against `ALLOWED_TAGS` and bullet count limits, and timeouts or 429 errors fall back deterministically to local sentence extraction and keyword tags.
- What the MCP server exposes, and what it deliberately does not: Exposes `find_lecture`, `list_lectures`, `list_study_groups`, `join_study_group`, `get_group_roster`, `schedule_study_session`, and `summarize_group_notes` over stdio JSON-RPC. It deliberately does not expose admin queries, user password hashes, or delete-group actions, and rejects calls when `MCP_TOKEN` is missing or invalid.
- The database shape: Uses numbered SQL migrations in `migrations/` (`001_initial_schema.sql`, `002_sessions.sql`, `003_notes_and_seed.sql`) with `users`, `oauth_accounts`, `user_sessions`, `courses`, `study_groups`, `group_members` (many-to-many primary key `(group_id, user_id)`), and `study_sessions`.

## How I know it works

- `npm test` runs 24 automated tests (`tests/app.test.js`, `tests/services.test.js`, `tests/server.test.js`, `tests/mcp.test.js`) tracing every criterion `AC-1` through `AC-14` against real Express HTTP requests, an in-memory PostgreSQL query simulator, mocked Gemini `fetch` / fake clients, and the MCP handler.
- `node --test --experimental-test-coverage` confirms 100% line, function, and branch coverage across all files in `services/` and >= 80% line coverage across all files in `src/`.
- `node mcp-server/check.mjs -- node mcp-server/server.js` passes 12/12 MCP protocol conformance checks.
- Contrast ratios for all light and dark design tokens in `public/css/tokens.css` were verified programmatically at >= 4.79:1.

## What is wrong with it

- As listed in `READINESS.md`, the live Render + Neon deployment (`course.json` `liveUrl`) and browser screenshots still need to be completed after pushing to GitHub, and Exercise 5 partner review (`REVIEW.md`) is pending.
- Local tests use an in-memory `db.query` simulator rather than a live PostgreSQL instance, so SQL syntax nuances on PostgreSQL should also be smoke-tested against Neon after migration.

## The thing in this repository I did not write and cannot explain

- The course-provided self-check harness internals (`checks/lib.mjs`, `checks/ex2.mjs`–`ex5.mjs`) and `mcp-server/check.mjs` were provided by the course template rather than written for this project, and the `node:test` coverage flags in `package.json` rely on Node 22.9+ runtime internals.
