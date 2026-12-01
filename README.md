# Study Groups · WebDev Course Project

A full-stack JavaScript (**Node.js + Express + PostgreSQL**) web application and **MCP server** for organizing university course study groups, scheduling non-overlapping study sessions, and summarizing session notes with **Gemini 2.5 Flash** (with deterministic fallback).

## Quick start

```bash
cp .env.example .env
# Fill in DATABASE_URL and SESSION_SECRET (plus optional GOOGLE_CLIENT_ID/SECRET and GEMINI_API_KEY)
npm ci
npm run migrate
npm run seed
npm start
```

## Scripts

- `npm start` — Run migrations (unless `AUTO_MIGRATE=false`) and start Express on `PORT` (default `3000`).
- `npm run migrate` — Apply numbered SQL migrations in `migrations/`.
- `npm run seed` — Seed sample courses, users, study groups, and sessions.
- `npm test` — Run all automated unit, REST API, OAuth, model-fake, and MCP tests.
- `npm run coverage` — Run Node coverage gates (`100%` on `services/**`, `>= 80%` on `src/**`; requires Node 22.9+).
- `npm run mcp` — Start the JavaScript MCP stdio server (`mcp-server/server.js`).

## MCP checker

```bash
node mcp-server/check.mjs -- npm run --silent mcp
```
