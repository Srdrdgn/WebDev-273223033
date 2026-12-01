# Study Groups

## Project option
Study groups.

## Goals
- A student signs in (with email/password or Google OAuth), browses course study groups, filters by course or AI summary tag, and joins a group that has open slots.
- A group creator creates a study group, schedules non-overlapping study sessions, views the enrolled roster, and summarizes session notes into structured bullets and tags.

## Non-goals
- No payments or premium memberships: every study group is completely free to join.
- No real-time chat messaging: members coordinate via scheduled sessions and shared notes.
- No mobile native app: one responsive web UI using CSS design tokens works at 380px, 768px, and 1280px.

## Constraints
- Node.js (ESM) with Express 5, PostgreSQL (`pg` + numbered SQL migrations in `migrations/`), and plain HTML/CSS/vanilla JavaScript in `public/`.
- Passwords are salted and hashed with `node:crypto` `scryptSync` and compared with `timingSafeEqual`; session tokens are HMAC-SHA256 hashed in `user_sessions`.

## The model feature
- Model: Google Gemini 2.5 Flash (`gemini-2.5-flash`), text modality, called from `services/summary.js` (`summarizeStudyNotes`) and nowhere else.
- Why this model: Free-tier availability, low latency for short structured JSON outputs, and native JSON MIME type support.
- Input: Raw study session notes pasted by an enrolled member or group creator. Only the pasted notes text (truncated to 4,000 characters) leaves the app to the Gemini API; no user email, password, session token, or roster PII is ever sent or logged.
- Output: Validated JSON with 1–3 concise summary bullets (max 220 characters each) and up to 3 topic tags strictly filtered against a fixed allowlist (`ALLOWED_TAGS`).
- When it fails: Enforces a 4,000 ms `AbortController` timeout. If `GEMINI_API_KEY` is missing, the provider returns 429/5xx, the request times out, or the output fails JSON/schema validation, `services/summary.js` logs a warning and returns a deterministic local fallback summary and keyword-matched tags while keeping the rest of the screen functional.

## Auth
- Local: Email and password sign-up/sign-in (`/api/auth/register`, `/api/auth/login`) with salted `scrypt` password hashes stored in `users.password_hash`.
- Provider: Google OAuth 2.0 (`/api/auth/google` and `/api/auth/google/callback`) with CSRF `state` cookie validation.
- Linking: Accounts with the same email address are automatically linked in `oauth_accounts` ONLY when Google reports `email_verified === true`; unverified emails are rejected with `401`. Both sign-in methods issue a token stored in `user_sessions` and the same `sg_session` HttpOnly cookie.

## MCP tools
| Tool | What it does | Who may call it |
| --- | --- | --- |
| `list_study_groups` | List active study groups with course code, open slots, and membership status for the authenticated user. | Authenticated user (`MCP_TOKEN`) |
| `join_study_group` | Register the authenticated user into a study group when open slots remain and they are not already enrolled. | Authenticated user (`MCP_TOKEN`) |
| `get_group_roster` | Retrieve the list of members enrolled in a study group when the authenticated user is the organizer or a member. | Group organizer or enrolled member |
| `schedule_study_session` | Schedule a new non-overlapping study session inside a study group owned by the authenticated user. | Group organizer |
| `summarize_group_notes` | Summarize study group notes into up to three concise bullets and validated tags using Gemini with deterministic fallback. | Group organizer or enrolled member |

## UI
- Stack: Server-served static HTML, CSS design tokens (`public/css/tokens.css`, `public/css/app.css`), and vanilla ES module JavaScript (`public/js/*.js`).
- Screens:
  1. `/login` — Sign-in and registration tabs plus Google OAuth button.
  2. `/groups` — Filterable list of study groups with loading, empty, error, and success states plus personal `MCP_TOKEN` generator.
  3. `/groups/new` — Form for creating a new study group for a course.
  4. `/groups/:id` — Group detail page with join/leave actions, member roster table, study sessions schedule/cancel controls, and AI notes summarizer (showing thinking indicator, AI suggestion vs fallback badge, and failure banner).

## Architecture
1. HTTP request hits `src/server.js` -> `src/middleware/auth.js` (`attachUser`) resolves `req.user` from the `sg_session` cookie or Bearer token.
2. Route handler in `src/routes/sessions.js`, `src/routes/groups.js`, or `src/routes/auth.js` delegates directly to `services/sessions.js`, `services/groups.js`, `services/auth.js`, or `services/summary.js`.
3. Services enforce all business rules and ownership checks (`NotOwnerError` 403, `GroupFullError` 409, `SessionConflictError` 409, `ValidationError` 422) and query PostgreSQL via `db.js`.
4. The JavaScript MCP server (`mcp-server/server.js`) authenticates `MCP_TOKEN` via `services/auth.js` and invokes the exact same service functions with zero direct SQL.
- Deviation: `src/db/migrate.js` runs numbered SQL files from `migrations/` and seeds demo data directly via `db.query` as infrastructure bootstrap rather than user-facing service logic.

## Acceptance criteria
- [AC-1] A member who signs up for a study group with no free places sees "This group is full", and no new row appears in `group_members`.
- [AC-2] A visitor opening `/groups` without signing in is automatically redirected to `/login`.
- [AC-3] An organizer creating a new study group sees it immediately appear in the `/groups` list.
- [AC-4] A student joining a group successfully increments the member count shown on the page.
- [AC-5] Entering incorrect login credentials displays an invalid email or password error message.
- [AC-6] Clicking the leave button on an enrolled group removes the user from the roster table.
- [AC-7] Uploading study notes correctly triggers the Gemini model feature fallback/summary mechanism.
- [AC-8] An unauthenticated request to the MCP tool `join_study_group` is rejected with an authorization error.
- [AC-9] A visitor who opens `/groups` without signing in lands on `/login` instead.
- [AC-10] After signing in with a seeded account, `/groups` shows the seeded study groups with their titles and available slots.
- [AC-11] Deleting one group row in the database and reloading `/groups` removes that group from the screen.
- [AC-12] A study session requires a valid start time and end time within an existing group.
- [AC-13] Scheduling a second session for the same study group at an overlapping time is refused with `409 Conflict` and names the conflicting session.
- [AC-14] Only the creator of the study group can reschedule or cancel a session; another signed-in user receives `403 Forbidden`, and an unauthenticated user receives `401 Unauthorized`.

## Traceability
| Criterion | Test |
| --- | --- |
| AC-1 | `tests/app.test.js` (`AC-1 full group rejection`) |
| AC-2 | `tests/app.test.js` (`AC-2 visitor redirected to login`) |
| AC-3 | `tests/app.test.js` (`AC-3 organizer creating study group`) |
| AC-4 | `tests/app.test.js` (`AC-4 student joining group increments count`) |
| AC-5 | `tests/app.test.js` (`AC-5 incorrect login credentials error`) |
| AC-6 | `tests/app.test.js` (`AC-6 leave button removes user from roster`) |
| AC-7 | `tests/app.test.js` (`AC-7 model feature fallback summary mechanism`) |
| AC-8 | `tests/app.test.js` (`AC-8 unauthenticated MCP tool join rejected`) |
| AC-9 | `tests/app.test.js` (`AC-9 visitor redirected to login`) |
| AC-10 | `tests/app.test.js` (`AC-10 seeded groups shown on list`) |
| AC-11 | `tests/app.test.js` (`AC-11 deleted group removed from screen`) |
| AC-12 | `tests/app.test.js` (`AC-12 valid session requirements`) |
| AC-13 | `tests/app.test.js` (`AC-13 overlapping session refused with 409`) |
| AC-14 | `tests/app.test.js` (`AC-14 authorization for session management 401/403`) |

## Spec vs result
- All core features, authentication (local `scrypt` + Google OAuth with verified-email linking), study group CRUD/membership, non-overlapping session scheduling, Gemini summary with deterministic fallback, JavaScript MCP server, responsive accessible UI, and automated tests were implemented in JavaScript.
- During implementation, the MCP server was migrated from the Exercise 1 Python script (`mcp-server/server.py`) to `mcp-server/server.js` so it directly imports and executes the same `services/` functions as the Express REST API.
