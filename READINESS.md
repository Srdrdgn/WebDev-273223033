# Readiness

## Live URL and verification
- **Target Render URL:** `https://webdev-273223033.onrender.com` (to be updated in `course.json` `liveUrl` once the updated JS app is pushed and redeployed).
- **Health endpoint:** `/health` returns `200 OK` with `{"status":"ok","db":"ok"}` when PostgreSQL responds to `SELECT 1`, and `503` with `{"status":"error","db":"down"}` when unreachable.
- **How I checked:** Tested locally against the Express app in `tests/server.test.js` (`200` and `503` verified) and verified full REST flows (`tests/app.test.js`). Live Render smoke check pending push & redeploy.

## Environment variables
| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No (default `3000`) | HTTP listen port |
| `DATABASE_URL` | Yes | PostgreSQL connection string (Neon in production) |
| `SESSION_SECRET` | Yes | HMAC key for hashing session tokens |
| `PUBLIC_BASE_URL` | No (default `http://localhost:3000`) | Base URL for Google OAuth callback & secure cookies |
| `GOOGLE_CLIENT_ID` | No (optional OAuth) | Google Cloud OAuth 2.0 client ID |
| `GOOGLE_CLIENT_SECRET` | No (optional OAuth) | Google Cloud OAuth 2.0 client secret |
| `GEMINI_API_KEY` | No (optional AI) | Google AI Studio key for Gemini 2.5 Flash |
| `MODEL_NAME` | No (default `gemini-2.5-flash`) | Gemini model identifier |
| `MCP_TOKEN` | No (MCP client only) | Personal user session token used by `mcp-server/server.js` |

## What happens when things fail
- **Database unreachable:** `/health` returns `503` (`{"status":"error","db":"down"}`); API endpoints catch errors in `src/server.js`, log full details server-side, and return a single-sentence client error (`Something went wrong on our side`).
- **Google OAuth not configured or cancelled:** `/api/auth/google` and `/api/auth/google/callback` redirect to `/login?error=...` with a human-readable message while local email/password sign-in keeps working.
- **Gemini slow, down, or rate-limited (429):** `services/summary.js` aborts after 4,000 ms and returns a deterministic local summary + keyword tags so the user's notes still save cleanly.
- **How I checked:** Simulated DB failures in `tests/server.test.js`, OAuth errors in `tests/server.test.js`, and 429/timeout/invalid JSON in `tests/services.test.js`.

## The four states of one screen
On `/groups` (`public/groups.html` + `public/js/groups.js`):
- **Loading:** Skeleton card grid + `Loading study groups...` live region shown immediately before `/api/groups` resolves.
- **Empty:** Dashed state panel explaining what study groups are for, with buttons to create a group or clear filters.
- **Error:** Readable sentence (`Could not load study groups...`) with a `Try again` button, never raw JSON.
- **Success:** Responsive card grid with course badge, open slot count, tags, and instant Join/Leave updates.
- **How I checked:** Verified all four state containers and handlers in `public/groups.html` and `public/js/groups.js`.

## The request waterfall
1. Browser requests `GET /groups` -> Express checks `sg_session` cookie -> serves `public/groups.html` (~10 ms warm; up to ~50 s on Render free-tier cold start).
2. `public/js/groups.js` fires `GET /api/auth/me`, `GET /api/courses`, and `GET /api/groups` in parallel.
3. Each API route runs `attachUser` -> service layer -> PostgreSQL query -> JSON response.
- **How I checked:** Traced network calls in `public/js/groups.js` and verified API status codes in `tests/app.test.js`.

## Security basics checked
- Passwords hashed with salted `crypto.scryptSync` and checked with `crypto.timingSafeEqual` (`services/auth.js`).
- Session cookies set `HttpOnly`, `SameSite=Lax`, and `Secure` when `PUBLIC_BASE_URL` uses HTTPS (`src/middleware/auth.js`).
- OAuth callback verifies CSRF `state` cookie and only links accounts when `email_verified === true`.
- Ownership checks (`NotOwnerError` 403) live in `services/groups.js` and `services/sessions.js`, not just route handlers.
- No secrets committed (`checks/ex2.mjs` secret scan passes; `.env` is ignored).
- **How I checked:** Automated unit + HTTP tests in `tests/services.test.js` and `tests/app.test.js`, plus `node checks/ex2.mjs`.

## The model feature in production
- **What data leaves the app:** Only the pasted study notes text (truncated to 4,000 characters) is sent to `generativelanguage.googleapis.com`. No user email, ID, password, or roster data is transmitted or logged.
- **Pricing per call:** Using Google Gemini 2.5 Flash pricing (checked 2026-12-01: free tier available with rate limits; paid tier ~\$0.15 / 1M input tokens and ~\$0.60 / 1M output tokens), one ~500-input / ~150-output token summarization call costs under **\$0.0002** (less than 0.02 cents).
- **When the provider is down or rate-limited (429):** `services/summary.js` enforces a 4,000 ms timeout and falls back to a deterministic 3-bullet extractor + keyword tagger, and `public/js/group-detail.js` shows a warning banner distinguishing the fallback from AI output.
- **How I checked:** Tested fake client, 429 status, timeout abort, invalid JSON, and unconfigured key in `tests/services.test.js`.

## The MCP server in production
- **How it authenticates and who may call tools:** `mcp-server/server.js` reads `MCP_TOKEN` from the environment and resolves the calling user via `getUserBySessionToken` in `services/auth.js` (never as an admin). Users can generate a personal `MCP_TOKEN` from the `/groups` UI (`POST /api/auth/mcp-token`).
- **Permission parity:** Every tool (`list_study_groups`, `join_study_group`, `get_group_roster`, `schedule_study_session`, `summarize_group_notes`) calls the exact same `services/` function as the HTTP route, enforcing full-group limits (`409`) and creator/member permissions (`403`).
- **How I checked:** Verified protocol conformance with `node mcp-server/check.mjs -- node mcp-server/server.js` (12/12) and auth/service delegation in `tests/mcp.test.js` and `tests/app.test.js`.

## Known gaps, ranked by risk
1. **High — Live Render + Neon deployment pending for the new JS build:** Until the user pushes this update to GitHub, sets Neon `DATABASE_URL` + `SESSION_SECRET` + optional OAuth/Gemini keys on Render, and updates `course.json` `liveUrl`, `checks/ex4.mjs` live URL check remains unverified against the public internet.
2. **Medium — Browser UI screenshots not yet captured from live Render deploy:** Automated tests verify all HTTP/service behaviors and static token contrast ratios, while live visual screenshots across 380/768/1280px need to be captured in a browser after deploy.
3. **Low — Exercise 5 partner review (`REVIEW.md`) not started:** Partner code review and `test(Rn)`/`fix(Rn)` commit history belong to Exercise 5 once paired with a partner repository.
