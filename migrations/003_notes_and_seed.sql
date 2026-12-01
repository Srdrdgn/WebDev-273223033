ALTER TABLE study_groups ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '';
ALTER TABLE study_groups ADD COLUMN IF NOT EXISTS summary_bullets JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE study_groups ADD COLUMN IF NOT EXISTS summary_tags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE study_groups ADD COLUMN IF NOT EXISTS summary_source TEXT NOT NULL DEFAULT '';

INSERT INTO courses (code, title) VALUES
    ('CS-101', 'Algorithms and Data Structures'),
    ('WD-201', 'Modern Web Development'),
    ('DB-301', 'Relational Database Systems'),
    ('AI-401', 'Applied AI Agents')
ON CONFLICT (code) DO NOTHING;
