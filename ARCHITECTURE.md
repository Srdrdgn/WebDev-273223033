# Architecture

Trace one request (`POST /api/groups/:groupId/sessions`) through the layers:
1. HTTP Request hits `src/middleware/auth.js` (`attachUser`) and `src/routes/sessions.js` (`requireAuthApi` returns 401 if unauthenticated).
2. Route passes `req.user.id`, `groupId`, `title`, `startsAt`, and `endsAt` to `createSession` in `services/sessions.js` (validates timestamps, verifies group ownership -> `NotOwnerError` 403, checks overlapping sessions -> `SessionConflictError` 409).
3. Service calls `db.js` to query/mutate PostgreSQL (`study_groups`, `study_sessions`).
4. Response returns through `src/server.js` back to the client (`public/js/group-detail.js`), which handles loading, empty, error, and success states.
