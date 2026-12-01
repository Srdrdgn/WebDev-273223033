# Instructions for the agent

Read this file at the start of every session. Keep it short and correct; update it when the project changes.

## Project
Study Groups web application for university students: browse/create study groups, manage memberships, schedule non-overlapping sessions, and summarize study notes with Gemini 2.5 Flash. See `SPEC.md` for goals, non-goals, and acceptance criteria.

## Commands
- Install: `npm ci`
- Run: `npm start`
- Migrate: `npm run migrate`
- Seed demo data: `npm run seed`
- Test: `npm test`
- Coverage: `npm run coverage`
- MCP server: `npm run mcp` (`node mcp-server/server.js`)

## Conventions
- Follow strict layer separation: HTTP routes in `src/routes/` call `services/`, services hold all business and ownership rules, and `db.js` executes parameterized PostgreSQL queries.
- Always validate user input and throw typed `AppError` subclasses (`services/errors.js`) mapped cleanly in `src/server.js`.

## Layers
Requests arrive two ways and both end in the same place:

- HTTP route handler (`src/routes/`) → service (`services/`) → `db.js` → PostgreSQL
- MCP tool (`mcp-server/server.js`) → **the same service (`services/`)** → `db.js` → PostgreSQL

A route handler reads the request and turns a result into a status code. A service holds the rules and knows nothing about HTTP or about MCP. Never add an MCP tool that queries `db.js` directly.

## The model feature
- The provider (`generativelanguage.googleapis.com`) is named in exactly one file: `services/summary.js`.
- The key (`GEMINI_API_KEY`) comes from an environment variable and is never committed or logged.
- Every call has a 4,000 ms `AbortController` timeout and a deterministic local fallback when the key is missing, rate-limited (429), or down.
- The model's output is validated against JSON structure and `ALLOWED_TAGS` before anything is saved or shown.
- Tests pass in fake clients or mock `fetch` and never hit the live Gemini API.

## The MCP server
- Lives in `mcp-server/server.js` (JavaScript, grown out of Exercise 1).
- Every project tool calls `services/` directly; none touches `db.js` or writes SQL.
- Authenticates via `MCP_TOKEN` resolved through `services/auth.js` (`getUserBySessionToken`) and enforces the exact same ownership rules as the HTTP API.
- Adding a tool means adding a row to the table in `SPEC.md` too.

## Tests and coverage
- Every acceptance criterion in `SPEC.md` has an id like `AC-3`, and a test whose title contains that id.
- The coverage gate runs in CI: 100% lines/functions/branches on `services/**`, 80%+ lines on `src/**`.
- A test is evidence. Changing a test so the code passes destroys the evidence.

## Always ask before
- deleting files or folders
- editing a migration that has already run
- installing or removing dependencies
- pushing, tagging or changing CI
- anything that touches secrets or `.env`
- changing an authentication or authorization rule
- adding, renaming or removing an MCP tool
- changing a coverage threshold
- sending user data to a third-party model

## Never
- commit secrets, passwords, API keys or an OAuth client secret
- weaken or delete a test to make it pass
- lower a coverage threshold or switch off a CI job to make the build green
- add an MCP tool that reaches past the service layer
- log a prompt that contains somebody's personal data
