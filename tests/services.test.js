import test from 'node:test';
import assert from 'node:assert';
import db from '../db.js';
import {
  hashPassword,
  verifyPassword,
  createSessionToken,
  getUserBySessionToken,
  revokeSessionToken,
  registerLocalUser,
  loginLocalUser,
  loginWithOAuth,
  exchangeGoogleCodeForUser,
} from '../services/auth.js';
import {
  listCourses,
  listGroups,
  getGroupDetail,
  getGroupRoster,
  createGroup,
  updateGroup,
  deleteGroup,
  joinGroup,
  leaveGroup,
  saveGroupNotesSummary,
} from '../services/groups.js';
import {
  listSessions,
  createSession,
  rescheduleSession,
  cancelSession,
  SessionConflictError,
  NotOwnerError,
} from '../services/sessions.js';
import {
  ALLOWED_TAGS,
  summarizeNotes,
  summarizeStudyNotes,
  summarizeGroupNotes,
} from '../services/summary.js';
import {
  AppError,
  ConflictError,
  GroupFullError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../services/errors.js';

function mockQuery(handler) {
  const original = db.query;
  db.query = handler;
  return () => {
    db.query = original;
  };
}

test('errors expose expected status and names', () => {
  const err = new AppError('msg', 418);
  assert.strictEqual(err.status, 418);
  assert.strictEqual(err.name, 'AppError');
  assert.strictEqual(new ValidationError('v').status, 422);
  assert.strictEqual(new UnauthorizedError().status, 401);
  assert.strictEqual(new NotOwnerError().status, 403);
  assert.strictEqual(new NotFoundError().status, 404);
  assert.strictEqual(new ConflictError().status, 409);
  assert.strictEqual(new GroupFullError().status, 409);
});

test('auth service: password hashing, session lifecycle, register, login, and OAuth linking', async () => {
  const hash = hashPassword('StrongPass123');
  assert.strictEqual(verifyPassword('StrongPass123', hash), true);
  assert.strictEqual(verifyPassword('WrongPass', hash), false);
  assert.strictEqual(verifyPassword('any', ''), false);
  assert.strictEqual(verifyPassword('any', 'salt:00'), false);

  const prevSecret = process.env.SESSION_SECRET;
  delete process.env.SESSION_SECRET;

  let restore = mockQuery(async (sql) => {
    if (sql.includes('INSERT INTO user_sessions')) return { rows: [] };
    if (sql.includes('FROM user_sessions s')) {
      return { rows: [{ id: 1, email: 'a@b.com', name: 'Alice', role: 'student' }] };
    }
    return { rows: [] };
  });

  try {
    const token = await createSessionToken(1);
    assert.ok(token.length > 20);
    assert.strictEqual(await getUserBySessionToken(''), null);
    const user = await getUserBySessionToken(token);
    assert.strictEqual(user.email, 'a@b.com');
    await revokeSessionToken('');
    await revokeSessionToken(token);
  } finally {
    restore();
    if (prevSecret !== undefined) process.env.SESSION_SECRET = prevSecret;
  }

  restore = mockQuery(async () => ({ rows: [] }));
  try {
    assert.strictEqual(await getUserBySessionToken('missing'), null);
  } finally {
    restore();
  }

  await assert.rejects(() => registerLocalUser({ email: 'bad', name: 'Al', password: 'password1' }), ValidationError);
  await assert.rejects(() => registerLocalUser({ email: 'a@b.com', name: 'A', password: 'password1' }), ValidationError);
  await assert.rejects(() => registerLocalUser({ email: 'a@b.com', name: 'Alice', password: 'short' }), ValidationError);
  await assert.rejects(() => registerLocalUser({}), ValidationError);

  restore = mockQuery(async () => ({ rows: [{ id: 9 }] }));
  try {
    await assert.rejects(
      () => registerLocalUser({ email: 'a@b.com', name: 'Alice', password: 'Password123' }),
      ConflictError,
    );
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.startsWith('SELECT id FROM users')) return { rows: [] };
    if (sql.startsWith('INSERT INTO users')) return { rows: [{ id: 5, email: 'a@b.com', name: 'Alice', role: 'student' }] };
    return { rows: [] };
  });
  try {
    const reg = await registerLocalUser({ email: 'A@B.COM', name: 'Alice', password: 'Password123' });
    assert.strictEqual(reg.user.id, 5);
    assert.ok(reg.token);
  } finally {
    restore();
  }

  await assert.rejects(() => loginLocalUser({ email: '', password: '' }), UnauthorizedError);
  await assert.rejects(() => loginLocalUser({}), UnauthorizedError);
  restore = mockQuery(async () => ({ rows: [] }));
  try {
    await assert.rejects(() => loginLocalUser({ email: 'a@b.com', password: 'Password123' }), UnauthorizedError);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM users')) {
      return { rows: [{ id: 5, email: 'a@b.com', name: 'Alice', role: 'student', password_hash: hash }] };
    }
    return { rows: [] };
  });
  try {
    const logged = await loginLocalUser({ email: 'a@b.com', password: 'StrongPass123' });
    assert.strictEqual(logged.user.id, 5);
  } finally {
    restore();
  }

  await assert.rejects(() => loginWithOAuth({ provider: '', providerUserId: '', email: '' }), ValidationError);
  await assert.rejects(() => loginWithOAuth({}), ValidationError);

  restore = mockQuery(async () => ({ rows: [] }));
  try {
    await assert.rejects(
      () => loginWithOAuth({ provider: 'google', providerUserId: 'g1', email: 'a@b.com', emailVerified: false, name: 'A' }),
      UnauthorizedError,
    );
  } finally {
    restore();
  }

  // Existing OAuth link
  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM oauth_accounts')) {
      return { rows: [{ id: 5, email: 'a@b.com', name: 'Alice', role: 'student' }] };
    }
    return { rows: [] };
  });
  try {
    const res = await loginWithOAuth({ provider: 'google', providerUserId: 'g1', email: 'a@b.com', emailVerified: true });
    assert.strictEqual(res.user.id, 5);
  } finally {
    restore();
  }

  // Link to existing user by verified email
  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM oauth_accounts')) return { rows: [] };
    if (sql.includes('FROM users WHERE email')) return { rows: [{ id: 7, email: 'a@b.com', name: 'Alice', role: 'student' }] };
    return { rows: [] };
  });
  try {
    const res = await loginWithOAuth({ provider: 'google', providerUserId: 'g2', email: 'a@b.com', emailVerified: true });
    assert.strictEqual(res.user.id, 7);
  } finally {
    restore();
  }

  // Brand new OAuth user (fallback name from email prefix)
  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM oauth_accounts')) return { rows: [] };
    if (sql.includes('FROM users WHERE email')) return { rows: [] };
    if (sql.includes('INSERT INTO users')) return { rows: [{ id: 8, email: 'neo@tu.bg', name: 'neo', role: 'student' }] };
    return { rows: [] };
  });
  try {
    const res = await loginWithOAuth({ provider: 'google', providerUserId: 'g3', email: 'neo@tu.bg', emailVerified: true });
    assert.strictEqual(res.user.id, 8);
  } finally {
    restore();
  }

  // OAuth code exchange failure branches (token & profile errors)
  const failedTokenRes = await exchangeGoogleCodeForUser({
    code: 'bad-code',
    redirectUri: 'http://localhost:3000/api/auth/google/callback',
    clientId: 'client-id',
    clientSecret: 'client-secret',
    fetchImpl: async () => ({ ok: false }),
  });
  assert.strictEqual(
    failedTokenRes.errorRedirect,
    '/login?error=Could+not+complete+Google+sign-in.+Please+try+again.',
  );

  const failedProfileRes = await exchangeGoogleCodeForUser({
    code: 'good-code',
    redirectUri: 'http://localhost:3000/api/auth/google/callback',
    clientId: 'client-id',
    clientSecret: 'client-secret',
    fetchImpl: async (url) => {
      if (String(url).includes('/token')) {
        return { ok: true, json: async () => ({ access_token: 'access-123' }) };
      }
      return { ok: false };
    },
  });
  assert.strictEqual(
    failedProfileRes.errorRedirect,
    '/login?error=Could+not+read+your+Google+profile.',
  );
});

test('groups service: courses, filtering, detail, roster auth, CRUD, join/leave, notes saving', async () => {
  let restore = mockQuery(async () => ({ rows: [{ id: 1, code: 'WD-201', title: 'Web Dev' }] }));
  try {
    const courses = await listCourses();
    assert.strictEqual(courses[0].code, 'WD-201');
  } finally {
    restore();
  }

  const capturedSql = [];
  restore = mockQuery(async (sql, params) => {
    capturedSql.push({ sql, params });
    return { rows: [{ id: 1, title: 'REST Group' }] };
  });
  try {
    await listGroups(null);
    const filtered = await listGroups(1, { courseId: 2, tag: 'web-dev', search: 'REST' });
    assert.strictEqual(filtered.length, 1);
    assert.ok(capturedSql[1].sql.includes('WHERE'));
  } finally {
    restore();
  }

  await assert.rejects(() => getGroupDetail(1, 'abc'), ValidationError);
  await assert.rejects(() => getGroupDetail(1, 0), ValidationError);
  restore = mockQuery(async () => ({ rows: [] }));
  try {
    await assert.rejects(() => getGroupDetail(1, 99), NotFoundError);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM study_groups g')) {
      return { rows: [{ id: 3, creator_id: 2, is_owner: false, is_member: false }] };
    }
    return { rows: [] };
  });
  try {
    await assert.rejects(() => getGroupRoster(1, 3), NotOwnerError);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM study_groups g')) {
      return { rows: [{ id: 3, creator_id: 1, is_owner: false, is_member: true }] };
    }
    if (sql.includes('FROM group_members gm')) {
      return { rows: [{ id: 1, name: 'Alice' }] };
    }
    return { rows: [] };
  });
  try {
    const roster = await getGroupRoster(null, 3);
    assert.strictEqual(roster.length, 1);
  } finally {
    restore();
  }

  await assert.rejects(() => createGroup(1, { courseId: 1, title: 'ab', maxMembers: 5 }), ValidationError);
  await assert.rejects(() => createGroup(1, {}), ValidationError);
  await assert.rejects(() => createGroup(1, { courseId: 0, title: 'Valid', maxMembers: 5 }), ValidationError);
  await assert.rejects(() => createGroup(1, { courseId: 1, title: 'Valid', maxMembers: 0 }), ValidationError);
  await assert.rejects(() => createGroup(1, { courseId: 1, title: 'Valid', maxMembers: 101 }), ValidationError);
  await assert.rejects(() => createGroup(1, { courseId: 1, title: 'Valid', maxMembers: 'bad' }), ValidationError);

  restore = mockQuery(async () => ({ rows: [] }));
  try {
    await assert.rejects(() => createGroup(1, { courseId: 99, title: 'Valid', maxMembers: 5 }), NotFoundError);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM courses')) return { rows: [{ id: 1 }] };
    if (sql.includes('INSERT INTO study_groups')) return { rows: [{ id: 11, title: 'Valid' }] };
    return { rows: [] };
  });
  try {
    const g = await createGroup(1, { courseId: 1, title: 'Valid', maxMembers: 5 });
    assert.strictEqual(g.id, 11);
  } finally {
    restore();
  }

  // updateGroup & deleteGroup
  restore = mockQuery(async () => ({ rows: [] }));
  try {
    await assert.rejects(() => updateGroup(1, 10, {}), NotFoundError);
    await assert.rejects(() => deleteGroup(1, 10), NotFoundError);
  } finally {
    restore();
  }

  restore = mockQuery(async () => ({ rows: [{ id: 10, creator_id: 2, title: 'Old', description: '', max_members: 4, member_count: 2 }] }));
  try {
    await assert.rejects(() => updateGroup(1, 10, { title: 'New' }), NotOwnerError);
    await assert.rejects(() => deleteGroup(1, 10), NotOwnerError);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM study_groups g')) {
      return { rows: [{ id: 10, creator_id: 1, title: 'Old', description: 'Desc', max_members: 4, member_count: 2 }] };
    }
    return { rows: [{ id: 10, title: 'New' }] };
  });
  try {
    await assert.rejects(() => updateGroup(1, 10, { title: 'x' }), ValidationError);
    await assert.rejects(() => updateGroup(1, 10, { maxMembers: 1 }), ValidationError);
    await assert.rejects(() => updateGroup(1, 10, { maxMembers: 101 }), ValidationError);
    await assert.rejects(() => updateGroup(1, 10, { maxMembers: 'x' }), ValidationError);
    const updated = await updateGroup(1, 10, {});
    assert.strictEqual(updated.id, 10);
    const updated2 = await updateGroup(1, 10, { title: 'New', description: 'D2', maxMembers: 6 });
    assert.strictEqual(updated2.id, 10);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.startsWith('SELECT')) return { rows: [{ id: 10, creator_id: 1 }] };
    return { rows: [] };
  });
  try {
    assert.deepStrictEqual(await deleteGroup(1, 10), { deleted: true });
  } finally {
    restore();
  }

  // joinGroup & leaveGroup
  await assert.rejects(() => joinGroup(1, 'bad'), ValidationError);
  await assert.rejects(() => joinGroup(1, 0), ValidationError);
  restore = mockQuery(async () => ({ rows: [] }));
  try {
    await assert.rejects(() => joinGroup(1, 99), NotFoundError);
    await assert.rejects(() => leaveGroup(1, 99), NotFoundError);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM study_groups')) return { rows: [{ id: 10, max_members: 2 }] };
    if (sql.includes('SELECT 1 FROM group_members')) return { rows: [{ 1: 1 }] };
    return { rows: [] };
  });
  try {
    await assert.rejects(() => joinGroup(1, 10), ConflictError);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('INSERT INTO group_members')) return { rows: [] };
    if (sql.includes('FROM study_groups')) return { rows: [{ id: 10, max_members: 2 }] };
    if (sql.includes('SELECT 1 FROM group_members')) return { rows: [] };
    return { rows: [] };
  });
  try {
    await assert.rejects(() => joinGroup(1, 10), (e) => e instanceof GroupFullError && e.message === 'This group is full');
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('INSERT INTO group_members')) return { rows: [{ group_id: 10, user_id: 1 }] };
    if (sql.includes('FROM study_groups')) return { rows: [{ id: 10, max_members: 2 }] };
    if (sql.includes('SELECT 1 FROM group_members')) return { rows: [] };
    return { rows: [] };
  });
  try {
    const m = await joinGroup(1, 10);
    assert.strictEqual(m.group_id, 10);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM study_groups')) return { rows: [{ id: 10 }] };
    return { rows: [] };
  });
  try {
    await assert.rejects(() => leaveGroup(1, 10), NotFoundError);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM study_groups')) return { rows: [{ id: 10 }] };
    if (sql.includes('DELETE FROM group_members')) return { rows: [{ group_id: 10, user_id: 1 }] };
    return { rows: [] };
  });
  try {
    assert.deepStrictEqual(await leaveGroup(1, 10), { left: true });
  } finally {
    restore();
  }

  // saveGroupNotesSummary
  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM study_groups g')) return { rows: [{ id: 10, is_owner: false, is_member: false }] };
    return { rows: [] };
  });
  try {
    await assert.rejects(() => saveGroupNotesSummary(1, 10, { notes: 'n', bullets: [], tags: [], source: 'fallback' }), NotOwnerError);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM study_groups g')) return { rows: [{ id: 10, is_owner: false, is_member: true }] };
    if (sql.includes('UPDATE study_groups')) return { rows: [{ id: 10, notes: 'n' }] };
    return { rows: [] };
  });
  try {
    const saved = await saveGroupNotesSummary(1, 10, { notes: 'n', bullets: ['b'], tags: ['general'], source: 'fallback' });
    assert.strictEqual(saved.id, 10);
  } finally {
    restore();
  }
});

test('sessions service: list, create, reschedule, cancel, overlap 409, and ownership 403', async () => {
  let restore = mockQuery(async () => ({ rows: [{ id: 1, title: 'Kickoff' }] }));
  try {
    assert.strictEqual((await listSessions(2)).length, 1);
  } finally {
    restore();
  }

  await assert.rejects(() => createSession(1, 2, 'ab', '2026-11-25T10:00:00Z', '2026-11-25T11:00:00Z'), ValidationError);
  await assert.rejects(() => createSession(1, 2, null, '2026-11-25T10:00:00Z', '2026-11-25T11:00:00Z'), ValidationError);
  await assert.rejects(() => createSession(1, 2, 'Title', 'bad-date', '2026-11-25T11:00:00Z'), ValidationError);
  await assert.rejects(() => createSession(1, 2, 'Title', '2026-11-25T12:00:00Z', '2026-11-25T11:00:00Z'), /Start time must be before end time/);

  restore = mockQuery(async () => ({ rows: [] }));
  try {
    await assert.rejects(() => createSession(1, 2, 'Title', '2026-11-25T10:00:00Z', '2026-11-25T11:00:00Z'), NotFoundError);
  } finally {
    restore();
  }

  restore = mockQuery(async () => ({ rows: [{ id: 2, creator_id: 99 }] }));
  try {
    await assert.rejects(() => createSession(1, 2, 'Title', '2026-11-25T10:00:00Z', '2026-11-25T11:00:00Z'), NotOwnerError);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM study_groups')) return { rows: [{ id: 2, creator_id: 1 }] };
    return { rows: [{ id: 99, title: 'Existing Review' }] };
  });
  try {
    await assert.rejects(
      () => createSession(1, 2, 'Title', '2026-11-25T10:00:00Z', '2026-11-25T11:00:00Z'),
      (err) => err instanceof SessionConflictError && err.status === 409 && err.message.includes('Existing Review'),
    );
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('FROM study_groups')) return { rows: [{ id: 2, creator_id: 1 }] };
    if (sql.includes('FROM study_sessions')) return { rows: [] };
    return { rows: [{ id: 10, title: 'Study' }] };
  });
  try {
    const created = await createSession(1, 2, 'Study', '2026-11-25T10:00:00Z', '2026-11-25T11:00:00Z');
    assert.strictEqual(created.id, 10);
  } finally {
    restore();
  }

  // rescheduleSession
  restore = mockQuery(async () => ({ rows: [] }));
  try {
    await assert.rejects(() => rescheduleSession(1, 55, {}), NotFoundError);
    await assert.rejects(() => cancelSession(1, 55), /Session not found/);
  } finally {
    restore();
  }

  restore = mockQuery(async () => ({ rows: [{ id: 55, group_id: 2, group_creator_id: 99 }] }));
  try {
    await assert.rejects(() => rescheduleSession(1, 55, {}), NotOwnerError);
    await assert.rejects(() => cancelSession(1, 55), (err) => err instanceof NotOwnerError && err.status === 403);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('JOIN study_groups')) {
      return { rows: [{ id: 55, group_id: 2, group_creator_id: 1, title: 'Session 1', starts_at: '2026-11-25T10:00:00Z', ends_at: '2026-11-25T11:00:00Z' }] };
    }
    return { rows: [{ id: 56, title: 'Conflict Session' }] };
  });
  try {
    await assert.rejects(() => rescheduleSession(1, 55, {}), SessionConflictError);
  } finally {
    restore();
  }

  restore = mockQuery(async (sql) => {
    if (sql.includes('JOIN study_groups')) {
      return { rows: [{ id: 55, group_id: 2, group_creator_id: 1, title: 'Session 1', starts_at: '2026-11-25T10:00:00Z', ends_at: '2026-11-25T11:00:00Z' }] };
    }
    if (sql.includes('AND id <>')) return { rows: [] };
    return { rows: [{ id: 55, title: 'Updated' }] };
  });
  try {
    const res = await rescheduleSession(1, 55, { title: 'Updated', startsAt: '2026-11-25T12:00:00Z', endsAt: '2026-11-25T13:00:00Z' });
    assert.strictEqual(res.title, 'Updated');
  } finally {
    restore();
  }

  const queries = [];
  restore = mockQuery(async (sql) => {
    queries.push(sql);
    if (queries.length === 1) return { rows: [{ id: 55, group_creator_id: 1 }] };
    return { rows: [] };
  });
  try {
    assert.deepStrictEqual(await cancelSession(1, 55), { success: true });
  } finally {
    restore();
  }
});

test('summary service: validation, fake client, tag filtering, timeout, Gemini fetch mock, and fallback', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  const prevModel = process.env.MODEL_NAME;
  const prevFetch = globalThis.fetch;
  delete process.env.GEMINI_API_KEY;
  delete process.env.MODEL_NAME;

  const restore = mockQuery(async (sql) => {
    if (sql.includes('FROM study_groups g')) return { rows: [{ id: 1, is_owner: true, is_member: true }] };
    if (sql.includes('UPDATE study_groups')) return { rows: [{ id: 1, summary_source: 'model' }] };
    return { rows: [] };
  });

  try {
    assert.strictEqual(await summarizeNotes(''), '');
    assert.strictEqual(await summarizeNotes('   '), '');
    await assert.rejects(() => summarizeStudyNotes('   '), ValidationError);
    await assert.rejects(() => summarizeStudyNotes(), ValidationError);
    await assert.rejects(() => summarizeGroupNotes(1, 1, null), ValidationError);

    // Missing key fallback with keyword matching and default general tag
    const fbMatched = await summarizeStudyNotes('Reviewed SQL postgres index. Preparing for exam.', { timeoutMs: 100 });
    assert.strictEqual(fbMatched.source, 'fallback');
    assert.ok(fbMatched.tags.includes('databases'));
    assert.ok(fbMatched.tags.includes('exam-prep'));

    const fbGeneral = await summarizeStudyNotes('Meet in room 302 at noon.', {});
    assert.deepStrictEqual(fbGeneral.tags, ['general']);

    const fbPunctuationOnly = await summarizeStudyNotes('...');
    assert.strictEqual(fbPunctuationOnly.bullets[0], '...');

    // Valid fake client with markdown code fence + invalid tag filtered
    const fakeClient = {
      generate: async () => '```json\n{"bullets":["Point 1","Point 2"],"tags":["web-dev","hallucinated-tag"]}\n```',
    };
    const okRes = await summarizeStudyNotes('Notes about REST', { client: fakeClient });
    assert.strictEqual(okRes.source, 'model');
    assert.deepStrictEqual(okRes.tags, ['web-dev']);
    assert.strictEqual(await summarizeNotes('Notes', fakeClient), '- Point 1\n- Point 2');

    // Fake client returning object with no allowed tags -> defaults to ['general']
    const objClient = { generate: async () => ({ bullets: ['Valid bullet'], tags: ['bad'] }) };
    const objRes = await summarizeStudyNotes('Notes', { client: objClient });
    assert.deepStrictEqual(objRes.tags, ['general']);

    const noTagsFieldClient = { generate: async () => ({ bullets: ['Valid bullet'] }) };
    const noTagsRes = await summarizeStudyNotes('Notes', { client: noTagsFieldClient });
    assert.deepStrictEqual(noTagsRes.tags, ['general']);

    // Fake client returning invalid payload shapes -> fallback
    const nullObjClient = { generate: async () => null };
    assert.strictEqual((await summarizeStudyNotes('Fallback notes', { client: nullObjClient })).source, 'fallback');

    const badObjClient = { generate: async () => ({ nope: true }) };
    assert.strictEqual((await summarizeStudyNotes('Fallback notes', { client: badObjClient })).source, 'fallback');

    const emptyBulletsClient = { generate: async () => ({ bullets: ['  '], tags: [] }) };
    assert.strictEqual((await summarizeStudyNotes('Fallback notes', { client: emptyBulletsClient })).source, 'fallback');

    // Timeout abort -> fallback
    const slowClient = {
      generate: async (_n, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            const e = new Error('aborted');
            e.name = 'AbortError';
            reject(e);
          });
        }),
    };
    const timedOut = await summarizeStudyNotes('Slow notes', { client: slowClient, timeoutMs: 5 });
    assert.strictEqual(timedOut.source, 'fallback');
    assert.strictEqual(timedOut.fallbackReason, 'Request timed out');

    // Real fetch path with GEMINI_API_KEY mocked (both default MODEL_NAME and explicit MODEL_NAME)
    process.env.GEMINI_API_KEY = 'fake-test-key';
    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"bullets":["Gemini bullet"],"tags":["testing"]}' }] } }],
      }),
    });
    const defaultModelRes = await summarizeStudyNotes('Testing default model');
    assert.strictEqual(defaultModelRes.source, 'model');
    process.env.MODEL_NAME = 'gemini-2.5-flash';
    const geminiRes = await summarizeGroupNotes(1, 1, 'Testing branches');
    assert.strictEqual(geminiRes.source, 'model');
    assert.ok(ALLOWED_TAGS.includes(geminiRes.tags[0]));

    // HTTP 429 rate-limit -> fallback
    globalThis.fetch = async () => ({ ok: false, status: 429 });
    const rateLimited = await summarizeStudyNotes('Rate limited notes');
    assert.strictEqual(rateLimited.source, 'fallback');

    // Empty candidate -> fallback
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ candidates: [] }) });
    const emptyCand = await summarizeStudyNotes('Empty candidate notes');
    assert.strictEqual(emptyCand.source, 'fallback');

    globalThis.fetch = async () => ({ ok: true, json: async () => null });
    const nullCand = await summarizeStudyNotes('Null json notes');
    assert.strictEqual(nullCand.source, 'fallback');
  } finally {
    restore();
    globalThis.fetch = prevFetch;
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    else delete process.env.GEMINI_API_KEY;
    if (prevModel !== undefined) process.env.MODEL_NAME = prevModel;
    else delete process.env.MODEL_NAME;
  }
});