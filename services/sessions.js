import db from '../db.js';
import { NotFoundError, NotOwnerError, SessionConflictError, ValidationError } from './errors.js';

export { NotOwnerError, SessionConflictError };

function validateSessionInput(title, startsAt, endsAt) {
  const cleanTitle = String(title ?? '').trim();
  if (cleanTitle.length < 3) {
    throw new ValidationError('Session title must be at least 3 characters.');
  }
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new ValidationError('Valid start and end timestamps are required.');
  }
  if (start >= end) {
    throw new ValidationError('Start time must be before end time');
  }
  return { cleanTitle, startIso: start.toISOString(), endIso: end.toISOString() };
}

export async function listSessions(groupId) {
  const id = Number(groupId);
  const result = await db.query(
    `SELECT s.id, s.group_id, s.creator_id, s.title, s.starts_at, s.ends_at, u.name AS creator_name
     FROM study_sessions s
     JOIN users u ON u.id = s.creator_id
     WHERE s.group_id = $1
     ORDER BY s.starts_at ASC`,
    [id],
  );
  return result.rows;
}

export async function createSession(userId, groupId, title, startsAt, endsAt) {
  const id = Number(groupId);
  const { cleanTitle, startIso, endIso } = validateSessionInput(title, startsAt, endsAt);

  const groupRes = await db.query('SELECT id, creator_id FROM study_groups WHERE id = $1', [id]);
  if (groupRes.rows.length === 0) {
    throw new NotFoundError('Study group not found.');
  }
  if (groupRes.rows[0].creator_id !== userId) {
    throw new NotOwnerError('Only the creator of this study group can schedule sessions.');
  }

  const existing = await db.query(
    `SELECT id, title FROM study_sessions
     WHERE group_id = $1 AND (($2 < ends_at) AND ($3 > starts_at))`,
    [id, startIso, endIso],
  );

  if (existing.rows.length > 0) {
    throw new SessionConflictError(
      `Session overlaps with "${existing.rows[0].title}" in this study group.`,
    );
  }

  const result = await db.query(
    `INSERT INTO study_sessions (group_id, creator_id, title, starts_at, ends_at)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [id, userId, cleanTitle, startIso, endIso],
  );

  return result.rows[0];
}

export async function rescheduleSession(userId, sessionId, { title, startsAt, endsAt }) {
  const id = Number(sessionId);
  const sessionRes = await db.query(
    `SELECT s.*, g.creator_id AS group_creator_id
     FROM study_sessions s
     JOIN study_groups g ON g.id = s.group_id
     WHERE s.id = $1`,
    [id],
  );
  if (sessionRes.rows.length === 0) {
    throw new NotFoundError('Session not found');
  }

  const session = sessionRes.rows[0];
  if (session.group_creator_id !== userId) {
    throw new NotOwnerError('Only the creator of this study group can reschedule sessions.');
  }

  const { cleanTitle, startIso, endIso } = validateSessionInput(
    title ?? session.title,
    startsAt ?? session.starts_at,
    endsAt ?? session.ends_at,
  );

  const existing = await db.query(
    `SELECT id, title FROM study_sessions
     WHERE group_id = $1 AND id <> $2 AND (($3 < ends_at) AND ($4 > starts_at))`,
    [session.group_id, id, startIso, endIso],
  );

  if (existing.rows.length > 0) {
    throw new SessionConflictError(
      `Session overlaps with "${existing.rows[0].title}" in this study group.`,
    );
  }

  const updated = await db.query(
    `UPDATE study_sessions
     SET title = $1, starts_at = $2, ends_at = $3
     WHERE id = $4
     RETURNING *`,
    [cleanTitle, startIso, endIso, id],
  );
  return updated.rows[0];
}

export async function cancelSession(userId, sessionId) {
  const id = Number(sessionId);
  const sessionRes = await db.query(
    `SELECT s.*, g.creator_id AS group_creator_id
     FROM study_sessions s
     JOIN study_groups g ON g.id = s.group_id
     WHERE s.id = $1`,
    [id],
  );
  if (sessionRes.rows.length === 0) {
    throw new NotFoundError('Session not found');
  }

  const session = sessionRes.rows[0];
  if (session.group_creator_id !== userId) {
    throw new NotOwnerError('Only the creator of this study group can cancel sessions.');
  }

  await db.query('DELETE FROM study_sessions WHERE id = $1', [id]);
  return { success: true };
}
