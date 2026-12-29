// XML needs the browser's DOMParser, so it is checked in the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detect } from '../src/detect.js';
import { parseJson, parseYaml, parseCsv, parseJsonl } from '../src/parsers/data.js';
import { parseLoom } from '../src/parsers/loom.js';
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
