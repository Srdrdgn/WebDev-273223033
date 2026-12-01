import db from '../db.js';
import {
  ConflictError,
  GroupFullError,
  NotFoundError,
  NotOwnerError,
  ValidationError,
} from './errors.js';

export async function listCourses() {
  const result = await db.query('SELECT id, code, title FROM courses ORDER BY code ASC');
  return result.rows;
}

export async function listGroups(userId, filters = {}) {
  const conditions = [];
  const params = [userId ?? 0];

  if (filters.courseId) {
    params.push(Number(filters.courseId));
    conditions.push(`g.course_id = $${params.length}`);
  }
  if (filters.tag) {
    params.push(String(filters.tag).trim().toLowerCase());
    conditions.push(`$${params.length} = ANY(g.summary_tags)`);
  }
  if (filters.search) {
    params.push(`%${String(filters.search).trim()}%`);
    conditions.push(`(g.title ILIKE $${params.length} OR g.description ILIKE $${params.length})`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const result = await db.query(
    `SELECT
       g.id,
       g.course_id,
       c.code AS course_code,
       c.title AS course_title,
       g.creator_id,
       u.name AS creator_name,
       g.title,
       g.description,
       g.max_members,
       g.summary_bullets,
       g.summary_tags,
       g.summary_source,
       g.created_at,
       COUNT(gm.user_id)::int AS member_count,
       GREATEST(g.max_members - COUNT(gm.user_id)::int, 0) AS open_slots,
       BOOL_OR(gm.user_id = $1) IS TRUE AS is_member,
       (g.creator_id = $1) AS is_owner
     FROM study_groups g
     JOIN courses c ON c.id = g.course_id
     JOIN users u ON u.id = g.creator_id
     LEFT JOIN group_members gm ON gm.group_id = g.id
     ${whereClause}
     GROUP BY g.id, c.code, c.title, u.name
     ORDER BY g.created_at DESC, g.id DESC`,
    params,
  );
  return result.rows;
}

export async function getGroupDetail(userId, groupId) {
  const id = Number(groupId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError('Invalid study group id.');
  }

  const groupRes = await db.query(
    `SELECT
       g.*,
       c.code AS course_code,
       c.title AS course_title,
       u.name AS creator_name,
       COUNT(gm.user_id)::int AS member_count,
       GREATEST(g.max_members - COUNT(gm.user_id)::int, 0) AS open_slots,
       BOOL_OR(gm.user_id = $2) IS TRUE AS is_member,
       (g.creator_id = $2) AS is_owner
     FROM study_groups g
     JOIN courses c ON c.id = g.course_id
     JOIN users u ON u.id = g.creator_id
     LEFT JOIN group_members gm ON gm.group_id = g.id
     WHERE g.id = $1
     GROUP BY g.id, c.code, c.title, u.name`,
    [id, userId ?? 0],
  );

  if (groupRes.rows.length === 0) {
    throw new NotFoundError('Study group not found.');
  }

  const rosterRes = await db.query(
    `SELECT u.id, u.name, gm.joined_at
     FROM group_members gm
     JOIN users u ON u.id = gm.user_id
     WHERE gm.group_id = $1
     ORDER BY gm.joined_at ASC`,
    [id],
  );

  const sessionsRes = await db.query(
    `SELECT s.id, s.group_id, s.creator_id, s.title, s.starts_at, s.ends_at, u.name AS creator_name
     FROM study_sessions s
     JOIN users u ON u.id = s.creator_id
     WHERE s.group_id = $1
     ORDER BY s.starts_at ASC`,
    [id],
  );

  return {
    ...groupRes.rows[0],
    roster: rosterRes.rows,
    sessions: sessionsRes.rows,
  };
}

export async function getGroupRoster(userId, groupId) {
  const detail = await getGroupDetail(userId, groupId);
  if (!detail.is_owner && !detail.is_member) {
    throw new NotOwnerError('Only the group organizer or enrolled members can view the group roster.');
  }
  return detail.roster;
}

export async function createGroup(userId, { courseId, title, description = '', maxMembers }) {
  const cleanTitle = String(title ?? '').trim();
  const cleanDesc = String(description).trim();
  const parsedCourseId = Number(courseId);
  const parsedMax = Number(maxMembers);

  if (cleanTitle.length < 3) {
    throw new ValidationError('Group title must be at least 3 characters.');
  }
  if (!Number.isInteger(parsedCourseId) || parsedCourseId <= 0) {
    throw new ValidationError('Please select a valid course.');
  }
  if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 100) {
    throw new ValidationError('Maximum members must be a whole number between 1 and 100.');
  }

  const course = await db.query('SELECT id FROM courses WHERE id = $1', [parsedCourseId]);
  if (course.rows.length === 0) {
    throw new NotFoundError('Selected course does not exist.');
  }

  const created = await db.query(
    `INSERT INTO study_groups (course_id, creator_id, title, description, max_members)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [parsedCourseId, userId, cleanTitle, cleanDesc, parsedMax],
  );
  const group = created.rows[0];

  await db.query(
    'INSERT INTO group_members (group_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [group.id, userId],
  );

  return group;
}

export async function updateGroup(userId, groupId, { title, description, maxMembers }) {
  const id = Number(groupId);
  const currentRes = await db.query(
    `SELECT g.*, COUNT(gm.user_id)::int AS member_count
     FROM study_groups g
     LEFT JOIN group_members gm ON gm.group_id = g.id
     WHERE g.id = $1
     GROUP BY g.id`,
    [id],
  );

  if (currentRes.rows.length === 0) {
    throw new NotFoundError('Study group not found.');
  }
  const current = currentRes.rows[0];
  if (current.creator_id !== userId) {
    throw new NotOwnerError('Only the group creator can edit this study group.');
  }

  const nextTitle = title !== undefined ? String(title).trim() : current.title;
  const nextDesc = description !== undefined ? String(description).trim() : current.description;
  const nextMax = maxMembers !== undefined ? Number(maxMembers) : current.max_members;

  if (nextTitle.length < 3) {
    throw new ValidationError('Group title must be at least 3 characters.');
  }
  if (!Number.isInteger(nextMax) || nextMax < current.member_count || nextMax > 100) {
    throw new ValidationError(
      `Maximum members must be between ${Math.max(1, current.member_count)} and 100.`,
    );
  }

  const updated = await db.query(
    `UPDATE study_groups
     SET title = $1, description = $2, max_members = $3
     WHERE id = $4
     RETURNING *`,
    [nextTitle, nextDesc, nextMax, id],
  );
  return updated.rows[0];
}

export async function deleteGroup(userId, groupId) {
  const id = Number(groupId);
  const found = await db.query('SELECT id, creator_id FROM study_groups WHERE id = $1', [id]);
  if (found.rows.length === 0) {
    throw new NotFoundError('Study group not found.');
  }
  if (found.rows[0].creator_id !== userId) {
    throw new NotOwnerError('Only the group creator can delete this study group.');
  }
  await db.query('DELETE FROM study_groups WHERE id = $1', [id]);
  return { deleted: true };
}

export async function joinGroup(userId, groupId) {
  const id = Number(groupId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError('Invalid study group id.');
  }

  const found = await db.query('SELECT id, max_members FROM study_groups WHERE id = $1', [id]);
  if (found.rows.length === 0) {
    throw new NotFoundError('Study group not found.');
  }

  const already = await db.query(
    'SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2',
    [id, userId],
  );
  if (already.rows.length > 0) {
    throw new ConflictError('You have already joined this study group.');
  }

  const inserted = await db.query(
    `INSERT INTO group_members (group_id, user_id)
     SELECT $1, $2
     WHERE (SELECT COUNT(*) FROM group_members WHERE group_id = $1) < (SELECT max_members FROM study_groups WHERE id = $1)
     RETURNING group_id, user_id, joined_at`,
    [id, userId],
  );

  if (inserted.rows.length === 0) {
    throw new GroupFullError('This group is full');
  }

  return inserted.rows[0];
}

export async function leaveGroup(userId, groupId) {
  const id = Number(groupId);
  const found = await db.query('SELECT id FROM study_groups WHERE id = $1', [id]);
  if (found.rows.length === 0) {
    throw new NotFoundError('Study group not found.');
  }

  const removed = await db.query(
    'DELETE FROM group_members WHERE group_id = $1 AND user_id = $2 RETURNING group_id, user_id',
    [id, userId],
  );
  if (removed.rows.length === 0) {
    throw new NotFoundError('You are not a member of this study group.');
  }
  return { left: true };
}

export async function saveGroupNotesSummary(userId, groupId, { notes, bullets, tags, source }) {
  const detail = await getGroupDetail(userId, groupId);
  if (!detail.is_owner && !detail.is_member) {
    throw new NotOwnerError('Only group members can save notes for this study group.');
  }

  const updated = await db.query(
    `UPDATE study_groups
     SET notes = $1, summary_bullets = $2::jsonb, summary_tags = $3, summary_source = $4
     WHERE id = $5
     RETURNING id, notes, summary_bullets, summary_tags, summary_source`,
    [notes, JSON.stringify(bullets), tags, source, detail.id],
  );
  return updated.rows[0];
}
