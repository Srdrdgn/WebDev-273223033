import test from 'node:test';
import assert from 'node:assert';
import express from 'express';
import db from '../db.js';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://user:pass@localhost/test';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';

const { config } = await import('../src/config.js');
const { createAuthRouter } = await import('../src/routes/auth.js');
const { attachUser } = await import('../src/middleware/auth.js');
const { runMigrations, seedDemoData } = await import('../src/db/migrate.js');
const { hashSessionToken } = await import('../services/auth.js');
const { default: app } = await import('../src/server.js');

test('GET /health returns 200 when DB is up and 503 when DB is down, plus 404 and 400', async () => {
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const originalQuery = db.query;

  try {
    db.query = async () => ({ rows: [{ '?column?': 1 }] });
    const okRes = await fetch(`${baseUrl}/health`);
    assert.strictEqual(okRes.status, 200);
    assert.deepStrictEqual(await okRes.json(), { status: 'ok', db: 'ok' });

    db.query = async () => {
      throw new Error('db offline');
    };
    const errRes = await fetch(`${baseUrl}/health`);
    assert.strictEqual(errRes.status, 503);
    assert.deepStrictEqual(await errRes.json(), { status: 'error', db: 'down' });

    const notFound = await fetch(`${baseUrl}/does-not-exist`);
    assert.strictEqual(notFound.status, 404);
    assert.deepStrictEqual(await notFound.json(), { error: 'Not found' });

    const badJson = await fetch(`${baseUrl}/health`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid-json',
    });
    assert.strictEqual(badJson.status, 400);
  } finally {
    db.query = originalQuery;
    server.close();
  }
});

test('Pages, auth endpoints, Google OAuth flow, and group/session routes work cleanly', async () => {
  const originalQuery = db.query;
  const tokenValue = 'valid-cookie-token';
  const tokenHash = hashSessionToken(tokenValue);

  db.query = async (sql, params = []) => {
    if (sql.includes('FROM user_sessions s') && params[0] === tokenHash) {
      return { rows: [{ id: 1, email: 'alice@tu.bg', name: 'Alice', role: 'student' }] };
    }
    if (sql.includes('FROM oauth_accounts')) {
      return { rows: [] };
    }
    if (sql.includes('FROM users WHERE email')) {
      return { rows: [{ id: 1, email: 'alice@tu.bg', name: 'Alice', role: 'student' }] };
    }
    if (sql.includes('SELECT id, code, title FROM courses')) {
      return { rows: [{ id: 1, code: 'WD-201', title: 'Web Dev' }] };
    }
    if (sql.includes('UPDATE study_groups SET title')) {
      return { rows: [{ id: 1, title: 'Updated' }] };
    }
    if (sql.includes('FROM study_groups g') && sql.includes('WHERE g.id = $1')) {
      return { rows: [{ id: 1, creator_id: 1, title: 'Group', max_members: 5, member_count: 1, is_owner: true, is_member: true }] };
    }
    if (sql.includes('FROM study_sessions s')) {
      return { rows: [{ id: 2, title: 'Session' }] };
    }
    return { rows: [] };
  };

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Public routes
    assert.strictEqual((await fetch(`${baseUrl}/`, { redirect: 'manual' })).headers.get('location'), '/login');
    assert.strictEqual((await fetch(`${baseUrl}/login`)).status, 200);
    assert.strictEqual((await fetch(`${baseUrl}/groups/new`, { redirect: 'manual' })).status, 302);
    assert.strictEqual((await fetch(`${baseUrl}/groups/1`, { redirect: 'manual' })).status, 302);

    // Authenticated pages + routes
    const cookieHeader = { Cookie: `sg_session=${tokenValue}; extra=1` };
    assert.strictEqual((await fetch(`${baseUrl}/`, { headers: cookieHeader, redirect: 'manual' })).headers.get('location'), '/groups');
    assert.strictEqual((await fetch(`${baseUrl}/login`, { headers: cookieHeader, redirect: 'manual' })).headers.get('location'), '/groups');
    assert.strictEqual((await fetch(`${baseUrl}/groups`, { headers: cookieHeader })).status, 200);
    assert.strictEqual((await fetch(`${baseUrl}/groups/new`, { headers: cookieHeader })).status, 200);
    assert.strictEqual((await fetch(`${baseUrl}/groups/1`, { headers: cookieHeader })).status, 200);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: cookieHeader });
    assert.strictEqual(meRes.status, 200);
    const mcpRes = await fetch(`${baseUrl}/api/auth/mcp-token`, { method: 'POST', headers: cookieHeader });
    assert.strictEqual(mcpRes.status, 201);

    const coursesRes = await fetch(`${baseUrl}/api/courses`);
    assert.strictEqual(coursesRes.status, 200);

    const savedQuery = db.query;
    db.query = async () => { throw new Error('unexpected db failure'); };
    const serverErr = await fetch(`${baseUrl}/api/courses`);
    assert.strictEqual(serverErr.status, 500);
    assert.deepStrictEqual(await serverErr.json(), { error: 'Something went wrong on our side' });
    db.query = savedQuery;

    const patchGroup = await fetch(`${baseUrl}/api/groups/1`, {
      method: 'PATCH',
      headers: { ...cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Updated' }),
    });
    assert.strictEqual(patchGroup.status, 200);

    const sessionsList = await fetch(`${baseUrl}/api/groups/1/sessions`, { headers: cookieHeader });
    assert.strictEqual(sessionsList.status, 200);

    // Register validation error + logout
    const regBad = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'bad', name: 'A', password: '123' }),
    });
    assert.strictEqual(regBad.status, 422);

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', headers: cookieHeader });
    assert.strictEqual(logoutRes.status, 200);

    // Google OAuth unconfigured vs configured with mocked fetchImpl
    const prevId = config.googleClientId;
    const prevSecret = config.googleClientSecret;
    config.googleClientId = '';
    config.googleClientSecret = '';
    const gUnconf = await fetch(`${baseUrl}/api/auth/google`, { headers: { Accept: 'application/json' } });
    assert.strictEqual(gUnconf.status, 503);

    config.googleClientId = 'cid';
    config.googleClientSecret = 'csec';
    const gStart = await fetch(`${baseUrl}/api/auth/google`, { redirect: 'manual' });
    assert.strictEqual(gStart.status, 302);
    const stateMatch = (gStart.headers.get('set-cookie') || '').match(/sg_oauth_state=([^;]+)/);
    assert.ok(stateMatch);

    // Separate app with mocked OAuth fetchImpl
    const oauthApp = express();
    oauthApp.use(attachUser);
    oauthApp.use(createAuthRouter({
      fetchImpl: async (url) => {
        if (String(url).includes('oauth2.googleapis.com')) {
          return { ok: true, json: async () => ({ access_token: 'gtok' }) };
        }
        return { ok: true, json: async () => ({ sub: 'sub-1', email: 'alice@tu.bg', email_verified: true, name: 'Alice' }) };
      },
    }));
    const oauthServer = oauthApp.listen(0);
    const oauthPort = oauthServer.address().port;
    try {
      const cbOk = await fetch(
        `http://127.0.0.1:${oauthPort}/api/auth/google/callback?code=c1&state=${stateMatch[1]}`,
        { headers: { Cookie: `sg_oauth_state=${stateMatch[1]}` }, redirect: 'manual' },
      );
      assert.strictEqual(cbOk.status, 302);
      assert.strictEqual(cbOk.headers.get('location'), '/groups');

      const cbBadState = await fetch(
        `http://127.0.0.1:${oauthPort}/api/auth/google/callback?code=c1&state=wrong`,
        { headers: { Cookie: `sg_oauth_state=${stateMatch[1]}` }, redirect: 'manual' },
      );
      assert.strictEqual(cbBadState.status, 302);
      assert.match(cbBadState.headers.get('location'), /Invalid\+OAuth\+state/);
    } finally {
      oauthServer.close();
      config.googleClientId = prevId;
      config.googleClientSecret = prevSecret;
    }
  } finally {
    db.query = originalQuery;
    server.close();
  }
});

test('Migration runner and demo seeder apply numbered migrations idempotently', async () => {
  const applied = [];
  const fakeQuery = async (sql, params = []) => {
    if (sql.includes('SELECT filename FROM schema_migrations')) {
      return { rows: applied.map((filename) => ({ filename })) };
    }
    if (sql.includes('INSERT INTO schema_migrations')) {
      applied.push(params[0]);
      return { rows: [] };
    }
    if (sql.includes('SELECT COUNT(*)')) {
      return { rows: [{ total: 0 }] };
    }
    if (sql.includes('SELECT id, code FROM courses')) {
      return { rows: [{ id: 1, code: 'WD-201' }, { id: 2, code: 'DB-301' }] };
    }
    if (sql.includes('RETURNING id')) {
      return { rows: [{ id: 1 }] };
    }
    return { rows: [] };
  };

  const firstRun = await runMigrations(fakeQuery);
  assert.ok(firstRun.length >= 3);
  const secondRun = await runMigrations(fakeQuery);
  assert.strictEqual(secondRun.length, 0);

  const seeded = await seedDemoData(fakeQuery);
  assert.strictEqual(seeded, true);
});
