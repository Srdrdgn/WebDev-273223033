import test from 'node:test';
import assert from 'node:assert';
import { handleMessage } from '../mcp-server/server.js';

test('MCP server protocol, lectures, auth enforcement, and service delegation', async () => {
  const init = await handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-11-25' },
  });
  assert.strictEqual(init.result.serverInfo.name, 'study-groups-mcp');

  assert.strictEqual(
    await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    null,
  );

  const listed = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.ok(listed.result.tools.length >= 7);
  assert.ok(listed.result.tools.every((t) => t.description.length >= 20));

  const lec5 = await handleMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'find_lecture', arguments: { number: 5 } },
  });
  assert.strictEqual(lec5.result.isError, false);

  const lec99 = await handleMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'find_lecture', arguments: { number: 99 } },
  });
  assert.strictEqual(lec99.result.isError, true);

  const allLec = await handleMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'list_lectures', arguments: {} },
  });
  assert.match(allLec.result.content[0].text, /1\./);

  const unknownTool = await handleMessage({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'no_such_tool', arguments: {} },
  });
  assert.strictEqual(unknownTool.error.code, -32602);

  const unknownMethod = await handleMessage({
    jsonrpc: '2.0',
    id: 7,
    method: 'bogus/method',
  });
  assert.strictEqual(unknownMethod.error.code, -32601);

  const deps = {
    getToken: () => 'tok-1',
    getUserBySessionToken: async (t) => (t === 'tok-1' ? { id: 1, name: 'Alice' } : null),
    listGroups: async () => [{ id: 1, title: 'Group A' }],
    joinGroup: async (_uid, gid) => ({ group_id: gid }),
    getGroupRoster: async () => [{ id: 1, name: 'Alice' }],
    createSession: async (_uid, _gid, title) => ({ id: 9, title }),
    summarizeGroupNotes: async () => ({ source: 'model', bullets: ['B1'], tags: ['testing'] }),
  };

  const groupsRes = await handleMessage(
    { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'list_study_groups', arguments: {} } },
    deps,
  );
  assert.match(groupsRes.result.content[0].text, /Group A/);

  const joinRes = await handleMessage(
    { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'join_study_group', arguments: { group_id: 2 } } },
    deps,
  );
  assert.match(joinRes.result.content[0].text, /Joined study group 2/);

  const rosterRes = await handleMessage(
    { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'get_group_roster', arguments: { group_id: 2 } } },
    deps,
  );
  assert.match(rosterRes.result.content[0].text, /Alice/);

  const schedRes = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'schedule_study_session', arguments: { group_id: 1, title: 'Prep', starts_at: '2026-12-10T10:00:00Z', ends_at: '2026-12-10T11:00:00Z' } },
    },
    deps,
  );
  assert.match(schedRes.result.content[0].text, /Scheduled session "Prep"/);

  const sumRes = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'summarize_group_notes', arguments: { group_id: 1, notes: 'Testing MCP' } },
    },
    deps,
  );
  assert.match(sumRes.result.content[0].text, /"testing"/);

  const errRes = await handleMessage(
    { jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'join_study_group', arguments: { group_id: 1 } } },
    { ...deps, joinGroup: async () => { throw new Error('This group is full'); } },
  );
  assert.strictEqual(errRes.result.isError, true);
  assert.strictEqual(errRes.result.content[0].text, 'This group is full');
});
