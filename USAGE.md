# Usage

## Start the MCP server

Run:

```bash
npm run mcp
```

(Or directly `node mcp-server/server.js`.)

The server reads JSON-RPC messages from standard input and writes JSON-RPC responses to standard output.

## Available tools

### find_lecture

Find a lecture by its number.

Example:

```json
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"find_lecture","arguments":{"number":5}}}
```

### list_lectures

List all course lectures.

Example:

```json
{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"list_lectures","arguments":{}}}
```

## Run the checker

```bash
node mcp-server/check.mjs -- npm run --silent mcp
```

The expected result is: 12/12 checks passed.

## Gemini CLI

The MCP server is configured in:

`.gemini/settings.json`

Gemini can discover the server and its two tools with `/mcp`.

| Date | Task / Description | Tokens / Stats |
| --- | --- | --- |
| 2026-10-20 | Exercise 2: Writing SPEC.md and setting up project specs | Session tokens: /stats |
| 2026-12-01 | Full JavaScript app, auth, Gemini summary, JS MCP server, UI, and tests | Completed via Antigravity |
