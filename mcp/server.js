#!/usr/bin/env node
// MCP server over stdio. It reads and writes the same projects as the web app.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createStore } from '../server/store.js';
import { compare, read } from '../src/compare.js';
import { TYPES, detect } from '../src/detect.js';

const store = createStore();
const APP = (process.env.FLOWLOOM_URL || 'http://localhost:5173').replace(/\/$/, '');
const server = new McpServer({ name: 'flowloom', version: '0.2.0' });

const reply = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
const tool = (name, description, inputSchema, run) =>
  server.registerTool(name, { description, inputSchema }, async (args) => {
    try {
      return reply(await run(args));
    } catch (error) {
      return { ...reply({ error: error.message }), isError: true };
    }
  });

const sessionId = z.string().describe('Diagram session ID, like s-1a2b3c4d5e6f');
const type = z.enum(['auto', ...TYPES]).optional();
const open = (doc) => `${APP}/?s=${doc.id}`;

// Say whether the source draws. XML and Mermaid can only be checked in the browser.
function check(text, kind) {
  const actual = !kind || kind === 'auto' ? detect(text) : kind;
  if (!actual || actual === 'xml' || actual === 'mermaid') return { type: actual, checked: false };
  try {
    read(text, actual);
    return { type: actual, checked: true };
  } catch (error) {
    return { type: actual, checked: true, problem: `${error.line ? `Line ${error.line}: ` : ''}${error.message}` };
  }
}

tool('list_projects', 'List folders and saved diagrams with their session IDs.', {}, () => {
  const { folders, diagrams } = store.list();
  return { folders, diagrams: diagrams.map((d) => ({ ...d, url: `${APP}/?s=${d.id}` })) };
});

tool('create_folder', 'Create a project folder.', { name: z.string() }, ({ name }) => ({ folder: store.createFolder(name) }));

tool(
  'create_diagram',
  'Create a diagram and get its session ID. Source can be Mermaid, Loom, ABL, SQL, JSON, YAML, XML, CSV or JSONL. ' +
    'Loom: "id: Label | subtitle" declares a node, "a -> b: label" links two, "group Name" ... "end" groups them.',
  { name: z.string(), text: z.string(), folder: z.string().optional(), type },
  (args) => {
    const doc = store.create({ ...args, by: 'mcp' });
    return { session_id: doc.id, folder: doc.folder, url: open(doc), ...check(doc.text, doc.type) };
  },
);

tool('get_diagram', 'Read a diagram, its version list, or one old version.', { session_id: sessionId, version: z.number().int().optional() }, ({ session_id, version }) => {
  const doc = store.get(session_id);
  if (version !== undefined) {
    const found = doc.versions.find((v) => v.n === version);
    if (!found) throw new Error(`No version ${version}`);
    return found;
  }
  return { ...doc, versions: doc.versions.map(({ text, ...v }) => v), url: open(doc) };
});

tool(
  'update_diagram',
  'Replace the source, name or folder of a diagram. The old source is kept as a version. The open page updates itself.',
  { session_id: sessionId, text: z.string().optional(), name: z.string().optional(), folder: z.string().optional(), type, label: z.string().optional().describe('Name this new version') },
  ({ session_id, ...changes }) => {
    const doc = store.save(session_id, { ...changes, by: 'mcp', keep: true });
    return { session_id: doc.id, rev: doc.rev, versions: doc.versions.length, url: open(doc), ...check(doc.text, doc.type) };
  },
);

const side = z.object({ session_id: sessionId, version: z.number().int().optional() });
tool('compare_diagrams', 'Compare two diagrams, or two versions of one. Returns structural changes and a line diff.', { before: side, after: side }, ({ before, after }) => {
  const pick = ({ session_id, version }) => {
    const doc = store.get(session_id);
    if (version === undefined) return doc;
    const found = doc.versions.find((v) => v.n === version);
    if (!found) throw new Error(`No version ${version} in ${session_id}`);
    return found;
  };
  const result = compare(pick(before), pick(after));
  const diff = result.lines.filter((l) => l.op !== ' ').map((l) => `${l.op} ${l.text}`);
  return { structural_changes: result.changes, problem: result.error, lines_changed: diff.length, line_diff: diff.slice(0, 400) };
});

await server.connect(new StdioServerTransport());
