import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { getUserBySessionToken } from '../services/auth.js';
import { getGroupRoster, joinGroup, listGroups } from '../services/groups.js';
import { createSession } from '../services/sessions.js';
import { summarizeGroupNotes } from '../services/summary.js';

const here = dirname(fileURLToPath(import.meta.url));
const lectures = JSON.parse(readFileSync(join(here, 'lectures.json'), 'utf8'));

export const TOOLS = [
  {
    name: 'find_lecture',
    description:
      'Return the title and topics of one course lecture by its number, 1 to 10. Use it when asked what a lecture covers.',
    inputSchema: {
      type: 'object',
      properties: {
        number: { type: 'integer', description: 'Lecture number, 1 to 10' },
      },
      required: ['number'],
    },
  },
  {
    name: 'list_lectures',
    description:
      'List the number and title of every course lecture. Use it when asked what the course covers.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_study_groups',
    description:
      'List active study groups with course code, open slots, and membership status for the authenticated user.',
    inputSchema: {
      type: 'object',
      properties: {
        course_id: { type: 'integer', description: 'Optional course id filter' },
        tag: { type: 'string', description: 'Optional summary tag filter' },
        search: { type: 'string', description: 'Optional keyword search on group title or description' },
      },
    },
  },
  {
    name: 'join_study_group',
    description:
      'Register the authenticated user into a study group when open slots remain and they are not already enrolled.',
    inputSchema: {
      type: 'object',
      properties: {
        group_id: { type: 'integer', description: 'Study group id to join' },
      },
      required: ['group_id'],
    },
  },
  {
    name: 'get_group_roster',
    description:
      'Retrieve the list of members enrolled in a study group when the authenticated user is the organizer or a member.',
    inputSchema: {
      type: 'object',
      properties: {
        group_id: { type: 'integer', description: 'Study group id' },
      },
      required: ['group_id'],
    },
  },
  {
    name: 'schedule_study_session',
    description:
      'Schedule a new non-overlapping study session inside a study group owned by the authenticated user.',
    inputSchema: {
      type: 'object',
      properties: {
        group_id: { type: 'integer', description: 'Study group id' },
        title: { type: 'string', description: 'Session title' },
        starts_at: { type: 'string', description: 'ISO-8601 start timestamp' },
        ends_at: { type: 'string', description: 'ISO-8601 end timestamp' },
      },
      required: ['group_id', 'title', 'starts_at', 'ends_at'],
    },
  },
  {
    name: 'summarize_group_notes',
    description:
      'Summarize study group notes into up to three concise bullets and validated tags using Gemini with deterministic fallback.',
    inputSchema: {
      type: 'object',
      properties: {
        group_id: { type: 'integer', description: 'Study group id' },
        notes: { type: 'string', description: 'Raw study session notes to summarize' },
      },
      required: ['group_id', 'notes'],
    },
  },
];

function toolResult(text, isError = false) {
  return {
    content: [{ type: 'text', text }],
    isError,
  };
}

async function resolveAuthenticatedUser(deps) {
  const token = deps.getToken ? deps.getToken() : process.env.MCP_TOKEN;
  if (!token) return null;
  return deps.getUserBySessionToken(token);
}

export async function handleMessage(msg, customDeps = {}) {
  const deps = {
    getUserBySessionToken,
    listGroups,
    joinGroup,
    getGroupRoster,
    createSession,
    summarizeGroupNotes,
    ...customDeps,
  };

  if (msg.method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        protocolVersion: msg.params?.protocolVersion ?? '2025-11-25',
        capabilities: { tools: {} },
        serverInfo: { name: 'study-groups-mcp', version: '1.0.0' },
      },
    };
  }

  if (msg.method === 'notifications/initialized') {
    return null;
  }

  if (msg.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id: msg.id,
      result: { tools: TOOLS },
    };
  }

  if (msg.method === 'tools/call') {
    const name = msg.params?.name;
    const args = msg.params?.arguments ?? {};

    if (name === 'find_lecture') {
      const lecture = lectures.find((l) => l.number === args.number);
      if (!lecture) {
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: toolResult(
            `There is no lecture ${args.number}. The course has lectures 1 to 10.`,
            true,
          ),
        };
      }
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: toolResult(`Lecture ${lecture.number}: ${lecture.title}. Topics: ${lecture.topics}`),
      };
    }

    if (name === 'list_lectures') {
      const text = lectures.map((l) => `${l.number}. ${l.title}`).join('\n');
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: toolResult(text),
      };
    }

    const projectTools = new Set([
      'list_study_groups',
      'join_study_group',
      'get_group_roster',
      'schedule_study_session',
      'summarize_group_notes',
    ]);

    if (!projectTools.has(name)) {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        error: { code: -32602, message: `Unknown tool: ${name}` },
      };
    }

    try {
      const user = await resolveAuthenticatedUser(deps);
      if (!user) {
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: toolResult(
            'Authentication required: set MCP_TOKEN to a valid user session token.',
            true,
          ),
        };
      }

      if (name === 'list_study_groups') {
        const groups = await deps.listGroups(user.id, {
          courseId: args.course_id,
          tag: args.tag,
          search: args.search,
        });
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: toolResult(JSON.stringify(groups, null, 2)),
        };
      }

      if (name === 'join_study_group') {
        const membership = await deps.joinGroup(user.id, args.group_id);
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: toolResult(`Joined study group ${membership.group_id} as ${user.name}.`),
        };
      }

      if (name === 'get_group_roster') {
        const roster = await deps.getGroupRoster(user.id, args.group_id);
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: toolResult(JSON.stringify(roster, null, 2)),
        };
      }

      if (name === 'schedule_study_session') {
        const session = await deps.createSession(
          user.id,
          args.group_id,
          args.title,
          args.starts_at,
          args.ends_at,
        );
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: toolResult(`Scheduled session "${session.title}" (id ${session.id}).`),
        };
      }

      if (name === 'summarize_group_notes') {
        const result = await deps.summarizeGroupNotes(user.id, args.group_id, args.notes);
        return {
          jsonrpc: '2.0',
          id: msg.id,
          result: toolResult(JSON.stringify({
            source: result.source,
            bullets: result.bullets,
            tags: result.tags,
          }, null, 2)),
        };
      }
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        result: toolResult(err.message, true),
      };
    }
  }

  if (msg.id !== undefined) {
    return {
      jsonrpc: '2.0',
      id: msg.id,
      error: { code: -32601, message: `Unknown method: ${msg.method}` },
    };
  }
  return null;
}

/* c8 ignore start */
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const msg = JSON.parse(trimmed);
      const reply = await handleMessage(msg);
      if (reply !== null) {
        process.stdout.write(`${JSON.stringify(reply)}\n`);
      }
    } catch (err) {
      console.error('MCP parse/dispatch error:', err.message);
    }
  });
}
/* c8 ignore stop */
