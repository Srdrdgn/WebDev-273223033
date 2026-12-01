import { saveGroupNotesSummary } from './groups.js';
import { ValidationError } from './errors.js';

export const ALLOWED_TAGS = [
  'algorithms',
  'databases',
  'web-dev',
  'networking',
  'exam-prep',
  'homework',
  'architecture',
  'testing',
  'ai-agents',
  'general',
];

const TAG_KEYWORDS = {
  algorithms: ['algorithm', 'tree', 'graph', 'sort', 'complexity', 'dp', 'recursion'],
  databases: ['sql', 'postgres', 'neon', 'index', 'migration', 'query', 'table', 'join'],
  'web-dev': ['http', 'rest', 'express', 'html', 'css', 'oauth', 'session', 'cookie'],
  networking: ['tcp', 'dns', 'tls', 'https', 'socket', 'latency'],
  'exam-prep': ['exam', 'midterm', 'final', 'quiz', 'revision', 'practice'],
  homework: ['homework', 'assignment', 'exercise', 'lab', 'deadline'],
  architecture: ['layer', 'service', 'route', 'boundary', 'separation', 'pattern'],
  testing: ['test', 'coverage', 'branch', 'mock', 'stub', 'assert'],
  'ai-agents': ['agent', 'mcp', 'gemini', 'model', 'prompt', 'tool'],
};

function buildDeterministicFallback(notes, reason) {
  const sentences = String(notes)
    .split(/[\n.!?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, 3)
    .map((s) => s.slice(0, 200));

  const bullets = sentences.length > 0 ? sentences : [String(notes).trim().slice(0, 200)];
  const lower = String(notes).toLowerCase();
  const matchedTags = Object.entries(TAG_KEYWORDS)
    .filter(([, words]) => words.some((w) => lower.includes(w)))
    .map(([tag]) => tag)
    .slice(0, 3);

  const tags = matchedTags.length > 0 ? matchedTags : ['general'];
  return {
    summary: bullets.map((b) => `- ${b}`).join('\n'),
    bullets,
    tags,
    source: 'fallback',
    fallbackReason: reason,
  };
}

function validateModelPayload(raw) {
  let parsed = raw;
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    parsed = JSON.parse(cleaned);
  }
  if (!parsed || !Array.isArray(parsed.bullets)) {
    throw new Error('Model response missing bullets array');
  }

  const bullets = parsed.bullets
    .filter((b) => typeof b === 'string' && b.trim().length > 0)
    .map((b) => b.trim().slice(0, 220))
    .slice(0, 3);

  if (bullets.length === 0) {
    throw new Error('Model returned zero valid summary bullets');
  }

  const rawTags = Array.isArray(parsed.tags) ? parsed.tags : [];
  const validTags = [...new Set(
    rawTags
      .filter((t) => typeof t === 'string')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => ALLOWED_TAGS.includes(t)),
  )].slice(0, 3);

  const tags = validTags.length > 0 ? validTags : ['general'];
  return {
    summary: bullets.map((b) => `- ${b}`).join('\n'),
    bullets,
    tags,
    source: 'model',
    fallbackReason: null,
  };
}

async function callGeminiApi(notes, apiKey, signal) {
  const modelName = process.env.MODEL_NAME || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = [
    'Summarize these study group notes into at most 3 short bullet points and up to 3 tags.',
    `Allowed tags only: ${ALLOWED_TAGS.join(', ')}.`,
    'Respond strictly as JSON: {"bullets":["..."],"tags":["..."]}.',
    `Notes:\n${notes.slice(0, 4000)}`,
  ].join('\n');

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal,
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' },
    }),
  });

  if (!response.ok) {
    throw new Error(`Gemini API responded with status ${response.status}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini API returned an empty candidate');
  }
  return text;
}

/**
 * Summarizes study notes with Gemini, enforcing timeout, output validation, and fallback.
 */
export async function summarizeStudyNotes(notes, options = {}) {
  const { client = null, timeoutMs = 4000 } = options;
  const cleanNotes = String(notes ?? '').trim();
  if (!cleanNotes) {
    throw new ValidationError('Please enter study notes before summarizing.');
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey && !client) {
    return buildDeterministicFallback(cleanNotes, 'API key is not configured');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  let outcome;
  try {
    const raw = client
      ? await client.generate(cleanNotes, { signal: controller.signal })
      : await callGeminiApi(cleanNotes, apiKey, controller.signal);

    outcome = validateModelPayload(raw);
  } catch (err) {
    console.warn('Model feature failed or timed out, using deterministic fallback:', err.message);
    outcome = buildDeterministicFallback(cleanNotes, err.name === 'AbortError' ? 'Request timed out' : err.message);
  } finally {
    clearTimeout(timeoutId);
  }
  return outcome;
}

/**
 * Legacy helper returning the formatted summary string or '' when notes are empty.
 */
export async function summarizeNotes(notes, client = null, timeoutMs = 4000) {
  if (!notes || !String(notes).trim()) return '';
  const result = await summarizeStudyNotes(notes, { client, timeoutMs });
  return result.summary;
}

/**
 * Generates and persists a validated notes summary for a study group.
 */
export async function summarizeGroupNotes(userId, groupId, notes, options = {}) {
  const cleanNotes = String(notes ?? '').trim();
  const result = await summarizeStudyNotes(cleanNotes, options);
  const saved = await saveGroupNotesSummary(userId, groupId, {
    notes: cleanNotes,
    bullets: result.bullets,
    tags: result.tags,
    source: result.source,
  });
  return { ...result, group: saved };
}
