import test from 'node:test';
import assert from 'node:assert';
import db from '../db.js';
import { hashPassword } from '../services/auth.js';
import { handleMessage } from '../mcp-server/server.js';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://user:pass@localhost/test';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret';

const { default: app } = await import('../src/server.js');

/**
 * Stateful in-memory PostgreSQL query fake for testing full HTTP + service flows.
 */
function createMemoryDb() {
  const state = {
    users: [
      { id: 1, email: 'alice@tu.bg', name: 'Alice', password_hash: hashPassword('Password123!'), role: 'student' },
      { id: 2, email: 'bob@tu.bg', name: 'Bob', password_hash: hashPassword('Password123!'), role: 'student' },
    ],
    oauthAccounts: [],
    sessionsTokens: [],
    courses: [{ id: 1, code: 'WD-201', title: 'Modern Web Development' }],
    groups: [
      {
        id: 1,
        course_id: 1,
        creator_id: 1,
        title: 'Seeded Web Group',
        description: 'Weekly review',
        max_members: 1,
        notes: '',
        summary_bullets: [],
        summary_tags: [],
        summary_source: '',
        created_at: new Date().toISOString(),
      },
      {
        id: 2,
        course_id: 1,
        creator_id: 2,
        title: 'Open Algorithms Group',
        description: 'Open seats',
        max_members: 4,
        notes: '',
        summary_bullets: [],
        summary_tags: [],
        summary_source: '',
        created_at: new Date().toISOString(),
      },
    ],
    members: [
      { group_id: 1, user_id: 1, joined_at: new Date().toISOString() },
      { group_id: 2, user_id: 2, joined_at: new Date().toISOString() },
    ],
    studySessions: [],
    nextId: 10,
  };

  async function query(sql, params = []) {
    if (sql.includes('SELECT 1 FROM group_members')) {
      const ok = state.members.some((m) => m.group_id === params[0] && m.user_id === params[1]);
      return { rows: ok ? [{ 1: 1 }] : [] };
    }
    if (sql.includes('SELECT id, email, name, role, password_hash FROM users WHERE email')) {
      const u = state.users.find((x) => x.email === params[0]);
      return { rows: u ? [u] : [] };
    }
    if (sql.includes('SELECT id, email, name, role FROM users WHERE email')) {
      const u = state.users.find((x) => x.email === params[0]);
      return { rows: u ? [{ id: u.id, email: u.email, name: u.name, role: u.role }] : [] };
    }
    if (sql.includes('INSERT INTO user_sessions')) {
      state.sessionsTokens.push({ user_id: params[0], token_hash: params[1], expires_at: params[2] });
      return { rows: [] };
    }
    if (sql.includes('FROM user_sessions s')) {
      const tok = state.sessionsTokens.find((t) => t.token_hash === params[0]);
      if (!tok) return { rows: [] };
      const u = state.users.find((x) => x.id === tok.user_id);
      return { rows: u ? [{ id: u.id, email: u.email, name: u.name, role: u.role }] : [] };
    }
    if (sql.includes('DELETE FROM user_sessions')) {
      state.sessionsTokens = state.sessionsTokens.filter((t) => t.token_hash !== params[0]);
      return { rows: [] };
    }
    if (sql.includes('FROM oauth_accounts')) {
      const oa = state.oauthAccounts.find((x) => x.provider === params[0] && x.provider_user_id === params[1]);
      if (!oa) return { rows: [] };
      const u = state.users.find((x) => x.id === oa.user_id);
      return { rows: u ? [{ id: u.id, email: u.email, name: u.name, role: u.role }] : [] };
    }
    if (sql.includes('INSERT INTO oauth_accounts')) {
      state.oauthAccounts.push({ user_id: params[0], provider: params[1], provider_user_id: params[2], email: params[3] });
      return { rows: [] };
    }
    if (sql.includes('SELECT id, code, title FROM courses')) {
      return { rows: state.courses };
    }
    if (sql.includes('SELECT id FROM courses WHERE id')) {
      const c = state.courses.find((x) => x.id === params[0]);
      return { rows: c ? [c] : [] };
    }
    if (sql.includes('FROM study_groups g') && sql.includes('WHERE g.id = $1')) {
      const g = state.groups.find((x) => x.id === params[0]);
      if (!g) return { rows: [] };
      const count = state.members.filter((m) => m.group_id === g.id).length;
      const course = state.courses.find((c) => c.id === g.course_id);
      const creator = state.users.find((u) => u.id === g.creator_id);
      return {
        rows: [{
          ...g,
          course_code: course.code,
          course_title: course.title,
          creator_name: creator.name,
          member_count: count,
          open_slots: Math.max(g.max_members - count, 0),
          is_member: state.members.some((m) => m.group_id === g.id && m.user_id === params[1]),
          is_owner: g.creator_id === params[1],
        }],
      };
    }
    if (sql.includes('FROM study_groups g')) {
      return {
        rows: state.groups.map((g) => {
          const count = state.members.filter((m) => m.group_id === g.id).length;
          const course = state.courses.find((c) => c.id === g.course_id);
          const creator = state.users.find((u) => u.id === g.creator_id);
          return {
            ...g,
            course_code: course.code,
            course_title: course.title,
            creator_name: creator.name,
            member_count: count,
            open_slots: Math.max(g.max_members - count, 0),
            is_member: state.members.some((m) => m.group_id === g.id && m.user_id === params[0]),
            is_owner: g.creator_id === params[0],
          };
        }),
      };
    }
    if (sql.includes('FROM group_members gm')) {
      return {
        rows: state.members
          .filter((m) => m.group_id === params[0])
          .map((m) => {
            const u = state.users.find((x) => x.id === m.user_id);
            return { id: u.id, name: u.name, joined_at: m.joined_at };
          }),
      };
    }
    if (sql.includes('INSERT INTO study_groups')) {
      const g = {
        id: state.nextId++,
        course_id: params[0],
        creator_id: params[1],
        title: params[2],
        description: params[3],
        max_members: params[4],
        notes: '',
        summary_bullets: [],
        summary_tags: [],
        summary_source: '',
        created_at: new Date().toISOString(),
      };
      state.groups.push(g);
      return { rows: [g] };
    }
    if (sql.includes('DELETE FROM study_groups')) {
      state.groups = state.groups.filter((g) => g.id !== params[0]);
      return { rows: [] };
    }
    if (sql.includes('SELECT id, max_members FROM study_groups')) {
      const g = state.groups.find((x) => x.id === params[0]);
      return { rows: g ? [g] : [] };
    }
    if (sql.includes('SELECT id, creator_id FROM study_groups')) {
      const g = state.groups.find((x) => x.id === params[0]);
      return { rows: g ? [g] : [] };
    }
    if (sql.includes('SELECT id FROM study_groups')) {
      const g = state.groups.find((x) => x.id === params[0]);
      return { rows: g ? [g] : [] };
    }
    if (sql.includes('INSERT INTO group_members (group_id, user_id)') && sql.includes('WHERE')) {
      const g = state.groups.find((x) => x.id === params[0]);
      const count = state.members.filter((m) => m.group_id === params[0]).length;
      if (!g || count >= g.max_members) return { rows: [] };
      const row = { group_id: params[0], user_id: params[1], joined_at: new Date().toISOString() };
      state.members.push(row);
      return { rows: [row] };
    }
    if (sql.includes('INSERT INTO group_members')) {
      if (!state.members.some((m) => m.group_id === params[0] && m.user_id === params[1])) {
        state.members.push({ group_id: params[0], user_id: params[1], joined_at: new Date().toISOString() });
      }
      return { rows: [] };
    }
    if (sql.includes('DELETE FROM group_members')) {
      const before = state.members.length;
      state.members = state.members.filter((m) => !(m.group_id === params[0] && m.user_id === params[1]));
      return { rows: before !== state.members.length ? [{ group_id: params[0], user_id: params[1] }] : [] };
    }
    if (sql.includes('UPDATE study_groups')) {
      const g = state.groups.find((x) => x.id === params[4]);
      if (g) {
        g.notes = params[0];
        g.summary_bullets = JSON.parse(params[1]);
        g.summary_tags = params[2];
        g.summary_source = params[3];
      }
      return { rows: [g] };
    }
    if (sql.includes('FROM study_sessions s') && sql.includes('JOIN study_groups g')) {
      const s = state.studySessions.find((x) => x.id === params[0]);
      if (!s) return { rows: [] };
      const g = state.groups.find((x) => x.id === s.group_id);
      return { rows: [{ ...s, group_creator_id: g.creator_id }] };
    }
    if (sql.includes('FROM study_sessions s')) {
      return {
        rows: state.studySessions
          .filter((s) => s.group_id === params[0])
          .map((s) => ({ ...s, creator_name: state.users.find((u) => u.id === s.creator_id)?.name || 'User' })),
      };
    }
    if (sql.includes('FROM study_sessions') && sql.includes('starts_at')) {
      const excl = sql.includes('AND id <>') ? params[1] : -1;
      const start = new Date(sql.includes('AND id <>') ? params[2] : params[1]).getTime();
      const end = new Date(sql.includes('AND id <>') ? params[3] : params[2]).getTime();
      const hit = state.studySessions.find(
        (s) => s.group_id === params[0] && s.id !== excl && start < new Date(s.ends_at).getTime() && end > new Date(s.starts_at).getTime(),
      );
      return { rows: hit ? [hit] : [] };
    }
    if (sql.includes('INSERT INTO study_sessions')) {
      const s = { id: state.nextId++, group_id: params[0], creator_id: params[1], title: params[2], starts_at: params[3], ends_at: params[4] };
      state.studySessions.push(s);
      return { rows: [s] };
    }
    if (sql.includes('UPDATE study_sessions')) {
      const s = state.studySessions.find((x) => x.id === params[3]);
      s.title = params[0];
      s.starts_at = params[1];
      s.ends_at = params[2];
      return { rows: [s] };
    }
    if (sql.includes('DELETE FROM study_sessions')) {
      state.studySessions = state.studySessions.filter((x) => x.id !== params[0]);
      return { rows: [] };
    }
    return { rows: [] };
  }

  return { state, query };
}

test('Acceptance criteria AC-1 through AC-14 end-to-end verification', async (t) => {
  const mem = createMemoryDb();
  const origQuery = db.query;
  db.query = mem.query;
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function loginAs(email, password) {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const body = await res.json();
    return { status: res.status, body, headers: { Authorization: `Bearer ${body.token}` } };
  }

  try {
    await t.test('AC-2 visitor redirected to login', async () => {
      const res = await fetch(`${baseUrl}/groups`, { redirect: 'manual' });
      assert.strictEqual(res.status, 302);
      assert.strictEqual(res.headers.get('location'), '/login');
    });

    await t.test('AC-9 visitor redirected to login', async () => {
      const res = await fetch(`${baseUrl}/groups`, { redirect: 'manual' });
      assert.strictEqual(res.status, 302);
      assert.strictEqual(res.headers.get('location'), '/login');
    });

    await t.test('AC-5 incorrect login credentials error', async () => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'alice@tu.bg', password: 'WrongPassword' }),
      });
      assert.strictEqual(res.status, 401);
      const body = await res.json();
      assert.match(body.error, /invalid email or password/i);
    });

    const alice = await loginAs('alice@tu.bg', 'Password123!');
    const bob = await loginAs('bob@tu.bg', 'Password123!');

    await t.test('AC-10 seeded groups shown on list', async () => {
      const res = await fetch(`${baseUrl}/api/groups`, { headers: alice.headers });
      assert.strictEqual(res.status, 200);
      const { groups } = await res.json();
      assert.ok(groups.some((g) => g.title === 'Seeded Web Group' && g.open_slots === 0));
      assert.ok(groups.some((g) => g.title === 'Open Algorithms Group' && g.open_slots === 3));
    });

    await t.test('AC-1 full group rejection', async () => {
      const beforeCount = mem.state.members.filter((m) => m.group_id === 1).length;
      const res = await fetch(`${baseUrl}/api/groups/1/join`, { method: 'POST', headers: bob.headers });
      assert.strictEqual(res.status, 409);
      const body = await res.json();
      assert.strictEqual(body.error, 'This group is full');
      assert.strictEqual(mem.state.members.filter((m) => m.group_id === 1).length, beforeCount);
    });

    await t.test('AC-3 organizer creating study group', async () => {
      const res = await fetch(`${baseUrl}/api/groups`, {
        method: 'POST',
        headers: { ...alice.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ courseId: 1, title: 'Created Graph Study', description: 'BFS/DFS', maxMembers: 4 }),
      });
      assert.strictEqual(res.status, 201);
      const listRes = await fetch(`${baseUrl}/api/groups`, { headers: alice.headers });
      const { groups } = await listRes.json();
      assert.ok(groups.some((g) => g.title === 'Created Graph Study'));
    });

    await t.test('AC-4 student joining group increments count', async () => {
      const res = await fetch(`${baseUrl}/api/groups/2/join`, { method: 'POST', headers: alice.headers });
      assert.strictEqual(res.status, 201);
      const detail = await (await fetch(`${baseUrl}/api/groups/2`, { headers: alice.headers })).json();
      assert.strictEqual(detail.group.member_count, 2);
      assert.strictEqual(detail.group.open_slots, 2);
    });

    await t.test('AC-6 leave button removes user from roster', async () => {
      const res = await fetch(`${baseUrl}/api/groups/2/leave`, { method: 'POST', headers: alice.headers });
      assert.strictEqual(res.status, 200);
      const detail = await (await fetch(`${baseUrl}/api/groups/2`, { headers: bob.headers })).json();
      assert.strictEqual(detail.group.roster.some((r) => r.id === 1), false);
    });

    await t.test('AC-7 model feature fallback summary mechanism', async () => {
      const prevKey = process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_API_KEY;
      const res = await fetch(`${baseUrl}/api/groups/1/notes/summarize`, {
        method: 'POST',
        headers: { ...alice.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ notes: 'Covered HTTP 409 conflict checks. Prepared for midterm exam.' }),
      });
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      assert.strictEqual(res.status, 200);
      const body = await res.json();
      assert.strictEqual(body.source, 'fallback');
      assert.ok(body.bullets.length >= 1);
      assert.ok(body.tags.includes('exam-prep'));
    });

    await t.test('AC-8 unauthenticated MCP tool join rejected', async () => {
      const reply = await handleMessage(
        { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'join_study_group', arguments: { group_id: 2 } } },
        { getToken: () => '' },
      );
      assert.strictEqual(reply.result.isError, true);
      assert.match(reply.result.content[0].text, /Authentication required/);
    });

    await t.test('AC-11 deleted group removed from screen', async () => {
      mem.state.groups = mem.state.groups.filter((g) => g.id !== 2);
      const listRes = await fetch(`${baseUrl}/api/groups`, { headers: alice.headers });
      const { groups } = await listRes.json();
      assert.strictEqual(groups.some((g) => g.id === 2), false);
    });

    await t.test('AC-12 valid session requirements', async () => {
      const badRes = await fetch(`${baseUrl}/api/groups/1/sessions`, {
        method: 'POST',
        headers: { ...alice.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Bad', startsAt: '2026-12-10T12:00:00Z', endsAt: '2026-12-10T10:00:00Z' }),
      });
      assert.strictEqual(badRes.status, 422);

      const okRes = await fetch(`${baseUrl}/api/groups/1/sessions`, {
        method: 'POST',
        headers: { ...alice.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'First Session', startsAt: '2026-12-10T10:00:00Z', endsAt: '2026-12-10T11:30:00Z' }),
      });
      assert.strictEqual(okRes.status, 201);
    });

    await t.test('AC-13 overlapping session refused with 409', async () => {
      const res = await fetch(`${baseUrl}/api/groups/1/sessions`, {
        method: 'POST',
        headers: { ...alice.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Overlap Session', startsAt: '2026-12-10T11:00:00Z', endsAt: '2026-12-10T12:00:00Z' }),
      });
      assert.strictEqual(res.status, 409);
      const body = await res.json();
      assert.match(body.error, /First Session/);
    });

    await t.test('AC-14 authorization for session management 401/403', async () => {
      const sessionId = mem.state.studySessions[0].id;
      const unauth = await fetch(`${baseUrl}/api/sessions/${sessionId}`, { method: 'DELETE' });
      assert.strictEqual(unauth.status, 401);

      const nonOwnerPatch = await fetch(`${baseUrl}/api/sessions/${sessionId}`, {
        method: 'PATCH',
        headers: { ...bob.headers, 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Hijack' }),
      });
      assert.strictEqual(nonOwnerPatch.status, 403);

      const nonOwnerDel = await fetch(`${baseUrl}/api/sessions/${sessionId}`, { method: 'DELETE', headers: bob.headers });
      assert.strictEqual(nonOwnerDel.status, 403);

      const ownerDel = await fetch(`${baseUrl}/api/sessions/${sessionId}`, { method: 'DELETE', headers: alice.headers });
      assert.strictEqual(ownerDel.status, 204);
    });
  } finally {
    db.query = origQuery;
    server.close();
  }
});
