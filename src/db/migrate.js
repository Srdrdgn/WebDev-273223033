import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import db from '../../db.js';
import { hashPassword } from '../../services/auth.js';

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, '../../migrations');

/**
 * Applies numbered SQL files from migrations/ once, tracked in schema_migrations.
 */
export async function runMigrations(queryFn = db.query, dir = migrationsDir) {
  await queryFn(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const appliedResult = await queryFn('SELECT filename FROM schema_migrations');
  const applied = new Set(appliedResult.rows.map((r) => r.filename));

  const files = readdirSync(dir)
    .filter((f) => /^\d+_.*\.sql$/.test(f))
    .sort();

  const newlyApplied = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(dir, file), 'utf8');
    await queryFn(sql);
    await queryFn('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
    newlyApplied.push(file);
  }
  return newlyApplied;
}

/**
 * Seeds sample users, study groups, memberships, and sessions if none exist yet.
 */
export async function seedDemoData(queryFn = db.query) {
  const existingUsers = await queryFn('SELECT COUNT(*)::int AS total FROM users');
  if (existingUsers.rows[0].total > 0) return false;

  const demoPass = hashPassword('StudentPass123!');
  const alice = await queryFn(
    `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id`,
    ['alice@tu-sofia.example', 'Alice Petrova', demoPass],
  );
  const bob = await queryFn(
    `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id`,
    ['bob@tu-sofia.example', 'Bob Georgiev', demoPass],
  );

  const courses = await queryFn('SELECT id, code FROM courses ORDER BY id');
  const wdCourse = courses.rows.find((c) => c.code === 'WD-201') || courses.rows[0];
  const dbCourse = courses.rows.find((c) => c.code === 'DB-301') || courses.rows[0];

  const g1 = await queryFn(
    `INSERT INTO study_groups (course_id, creator_id, title, description, max_members, notes, summary_bullets, summary_tags, summary_source)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9) RETURNING id`,
    [
      wdCourse.id,
      alice.rows[0].id,
      'REST API & Layers Workshop',
      'Practicing route/service/data separation and Express error handling.',
      5,
      'Reviewed REST status codes (401 vs 403 vs 409) and service-layer ownership checks.',
      JSON.stringify(['Reviewed REST status codes (401, 403, 409)', 'Separated route handlers from service rules']),
      ['web-dev', 'architecture'],
      'fallback',
    ],
  );

  const g2 = await queryFn(
    `INSERT INTO study_groups (course_id, creator_id, title, description, max_members)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [
      dbCourse.id,
      bob.rows[0].id,
      'PostgreSQL Indexing & Joins',
      'Weekly problem set review for query plans and numbered migrations.',
      2,
    ],
  );

  await queryFn(
    'INSERT INTO group_members (group_id, user_id) VALUES ($1, $2), ($3, $4) ON CONFLICT DO NOTHING',
    [g1.rows[0].id, alice.rows[0].id, g2.rows[0].id, bob.rows[0].id],
  );

  await queryFn(
    `INSERT INTO study_sessions (group_id, creator_id, title, starts_at, ends_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '1 day', NOW() + INTERVAL '1 day 2 hours')`,
    [g1.rows[0].id, alice.rows[0].id, 'Lab 3 Architecture Walkthrough'],
  );

  return true;
}

/* c8 ignore next 5 */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runMigrations();
  if (process.argv.includes('--seed')) await seedDemoData();
  console.log('Migrations complete.');
  process.exit(0);
}
