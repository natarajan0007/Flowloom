// XML needs the browser's DOMParser, so it is checked in the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detect } from '../src/detect.js';
import { parseJson, parseYaml, parseCsv, parseJsonl } from '../src/parsers/data.js';
import { parseLoom } from '../src/parsers/loom.js';
import { parseAbl, parseAblAgent, splitAgents } from '../src/parsers/abl.js';
import { parseSql, sqlToMermaid } from '../src/parsers/sql.js';
import { SAMPLES } from '../src/samples.js';

test('every sample is detected as its own type', () => {
  for (const [type, sample] of Object.entries(SAMPLES)) assert.equal(detect(sample.text), type, type);
});

test('detection edge cases', () => {
  assert.equal(detect('  '), null);
  assert.equal(detect('%% note\ngraph TD\n A-->B'), 'mermaid');
  assert.equal(detect('{"a": 1,}'), 'json');
  assert.equal(detect('timeline: 3\nowner: x'), 'yaml');
  assert.equal(detect('list:\n  - a, b\n  - c, d'), 'yaml');
});

test('json keeps source lines and nests children', () => {
  const { root } = parseJson(SAMPLES.json.text);
  const items = root.rows.find((r) => r.k === 'items');
  assert.equal(items.line, 8);
  assert.equal(items.child.rows.length, 3);
});

test('errors carry a line number', () => {
  assert.throws(() => parseJson('{\n "a": ,\n}'), { line: 2 });
  assert.throws(() => parseJsonl('{"a":1}\n{bad'), { line: 2 });
  assert.throws(() => parseLoom('a: A\nend'), { line: 2 });
});

test('yaml, csv and jsonl build trees', () => {
  assert.equal(parseYaml(SAMPLES.yaml.text).root.rows[2].k, 'jobs');
  const rows = parseCsv('a,b\n"x\ny",2\nz,3').root.rows[1].child.rows;
  assert.deepEqual(rows.map((r) => r.line), [2, 4]);
  assert.equal(parseJsonl(SAMPLES.jsonl.text).root.rows.length, 4);
});

test('yaml alias bombs stay bounded', () => {
  let bomb = 'a0: &a0 [x, x, x, x, x, x, x, x, x, x]\n';
  for (let i = 1; i < 9; i++) bomb += `a${i}: &a${i} [${Array(10).fill(`*a${i - 1}`).join(', ')}]\n`;
  assert.equal(parseYaml(bomb).truncated, true);
});

test('loom reads groups, notes and edges', () => {
  const doc = parseLoom(SAMPLES.loom.text);
  assert.equal(doc.groups.length, 3);
  assert.equal(doc.nodes.get('api').notes.length, 2);
  assert.equal(doc.edges.at(-1).dashed, true);
});

test('abl shows sections, tools, fields and handoffs', () => {
  const doc = parseAbl(SAMPLES.abl.text);
  assert.equal(doc.title, 'Library_Helper');
  assert.deepEqual([...doc.nodes.keys()].filter((id) => id.startsWith('tool:')), ['tool:search_books', 'tool:renew_loan']);
  assert.equal(doc.nodes.get('tool:renew_loan').notes[1], 'Extend a loan by two weeks.');
  assert.equal(doc.nodes.get('section:PERSONA').notes.length, 2);
  assert.equal(doc.nodes.get('section:LIMITATIONS').sub, 'Never waive a fine.');
  assert.ok(doc.nodes.has('gather:member_id'));
  assert.equal(doc.edges.find((e) => e.to === 'agent:Fines_Desk').label, 'caller disputes a fine');
  assert.equal(doc.nodes.get('agent').line, 1);
});

test('abl flow links steps, and text blocks are not read as sections', () => {
  const doc = parseAbl(`AGENT: A
INSTRUCTIONS: |
  NOTE: this is text, not a section
  help(them) -> ok

FLOW:
  entry_point: greet
  steps:
    - greet
    - done
  greet:
    RESPOND: "Hi"
    THEN: done
  done:
    THEN: COMPLETE
`);
  assert.equal(doc.nodes.has('section:NOTE'), false);
  assert.deepEqual(doc.edges.filter((e) => e.from.startsWith('step:')).map((e) => `${e.from}>${e.to}`), ['step:greet>step:done']);
  assert.ok(doc.edges.some((e) => e.label === 'starts' && e.to === 'step:greet'));
});

test('abl needs a named agent, and yaml agents stay yaml', () => {
  assert.equal(detect('agent: A\ngoal: g'), 'yaml');
  assert.equal(detect('# c\nSUPERVISOR: Router\nGOAL: "x"'), 'abl');
  assert.throws(() => parseAbl('GOAL: "x"'), { line: 1 });
});

test('sql tables and foreign keys become an ER diagram', () => {
  const out = sqlToMermaid(SAMPLES.sql.text);
  assert.match(out, /members \|\|--o\{ loans : "member_id"/);
  assert.match(out, /uuid member_id FK/);
  assert.match(out, /bigint id PK/);
  const tricky = parseSql(`CREATE TABLE "A b" (x int, y text default 'a,)b', primary key (x));
    alter table only public.c add constraint f foreign key (x) references "A b"(x);
    create table c (x int -- ) , (
    );`);
  assert.deepEqual([...tricky.tables.keys()], ['A_b', 'c']);
  assert.equal(tricky.tables.get('A_b').get('x').pk, true);
  assert.deepEqual(tricky.links, [['c', ['x'], 'A_b']]);
  assert.throws(() => parseSql('create table a (x int'), { line: 1 });
  assert.equal(detect('-- note\nCREATE TABLE a (x int);'), 'sql');
});

test('several ABL agents draw as one map and keep their line numbers', () => {
  const source = `SUPERVISOR: Desk
HANDOFF:
  - TO: Billing
    WHEN: intent == "bill"
  - TO: Repairs

AGENT: Billing
DESCRIPTION: "Bills"
TOOLS:
  find_bill(id: string) -> object
`;
  const agents = splitAgents(source);
  assert.deepEqual(agents.map((a) => [a.name, a.line]), [['Desk', 1], ['Billing', 7]]);
  const map = parseAbl(source);
  assert.deepEqual([...map.nodes.keys()], ['Desk', 'Billing', 'Repairs']);
  assert.equal(map.nodes.get('Repairs').sub, 'File not added');
  assert.equal(map.nodes.get('Billing').sub, 'Agent · 1 tool');
  assert.equal(map.edges.length, 2);
  assert.equal(parseAblAgent(agents[1]).nodes.get('tool:find_bill').line, 10);
  assert.deepEqual(splitAgents('AGENT: A\nAGENT: A').map((a) => a.name), ['A', 'A (2)']);
});
