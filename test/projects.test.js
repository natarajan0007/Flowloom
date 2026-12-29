import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createStore } from '../server/store.js';
import { compare } from '../src/compare.js';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nodeloom-'));

test('store keeps versions, rejects stale saves and bad ids', () => {
  const store = createStore(temp());
  const doc = store.create({ name: 'a', folder: 'Demo', text: 'x: 1' });
  assert.match(doc.id, /^s-[a-f0-9]{12}$/);
  const next = store.save(doc.id, { text: 'x: 2', by: 'mcp', baseRev: 1 });
  assert.equal(next.versions[0].text, 'x: 1');
  assert.throws(() => store.save(doc.id, { text: 'x: 3', baseRev: 1 }), { status: 409 });
  assert.throws(() => store.get('../folders'), { status: 404 });
  assert.throws(() => store.deleteFolder('Demo'), { status: 409 });
  store.remove(doc.id);
  assert.equal(store.list().diagrams.length, 0);
});

test('compare matches list items by id, not position', () => {
  const before = '{"items":[{"id":1,"q":1},{"id":2,"q":2}]}';
  const after = '{"items":[{"id":0,"q":9},{"id":1,"q":1},{"id":2,"q":5}]}';
  const { changes } = compare({ text: before }, { text: after });
  assert.deepEqual(changes.map((c) => c.kind).sort(), ['added', 'changed']);
});

test('compare reports loom nodes and edges', () => {
  const { changes } = compare({ text: 'a: A\nb: B\na -> b' }, { text: 'a: A2\nc: C\na -> c' });
  assert.deepEqual(changes.map((c) => `${c.kind} ${c.path}`), [
    'removed node b', 'changed a.label', 'added node c', 'removed edge a -> b', 'added edge a -> c',
  ]);
});

test('mcp server creates, updates and compares', async () => {
  const home = temp();
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({ command: 'node', args: ['mcp/server.js'], env: { ...process.env, NODELOOM_HOME: home } }));
  const call = async (name, args) => JSON.parse((await client.callTool({ name, arguments: args })).content[0].text);
  const names = (await client.listTools()).tools.map((t) => t.name);
  assert.ok(names.includes('create_diagram') && names.includes('compare_diagrams'));
  const { session_id } = await call('create_diagram', { name: 'm', text: 'a -> b' });
  await call('update_diagram', { session_id, text: 'a -> b\nb -> c' });
  const diff = await call('compare_diagrams', { before: { session_id, version: 1 }, after: { session_id } });
  assert.equal(diff.structural_changes.length, 2);
  assert.equal((await call('get_diagram', { session_id: 's-000000000000' })).error, 'Unknown session ID');
  await client.close();
});
