// Turns JSON, YAML, XML, CSV and JSONL into one tree shape:
// node  = { id, title, line, rows: [row] }
// row   = { k, v, line, child?: node }
import { parseTree, printParseErrorCode } from 'jsonc-parser';
import { parseDocument, isMap, isSeq, isScalar, isAlias, LineCounter } from 'yaml';
import Papa from 'papaparse';

export const MAX_NODES = 1200;

export class ParseError extends Error {
  constructor(message, line) {
    super(message);
    this.line = line;
  }
}

function builder() {
  let count = 0;
  return {
    truncated: false,
    node(title, line) {
      return { id: `n${count++}`, title: String(title), line, rows: [] };
    },
    full() {
      if (count < MAX_NODES) return false;
      this.truncated = true;
      return true;
    },
  };
}

const lineIndex = (text) => {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
};

const scalar = (v) => (typeof v === 'string' ? JSON.stringify(v) : String(v));
const summary = (kind, n) =>
  kind === 'array' ? `[${n} item${n === 1 ? '' : 's'}]` : `{${n} key${n === 1 ? '' : 's'}}`;

// Generic walk. `read(value)` returns { kind, entries: [[key, value, line]] } or { kind: 'value', text }.
function walk(b, title, value, line, read, depth = 0) {
  if (depth > 200) throw new ParseError('Nesting is too deep', line);
  const info = read(value);
  const node = b.node(title, line);
  if (info.kind === 'value') {
    node.rows.push({ k: '', v: info.text, line });
    return node;
  }
  for (const [key, child, childLine] of info.entries) {
    const c = read(child);
    if (c.kind === 'value') {
      node.rows.push({ k: String(key), v: c.text, line: childLine });
      continue;
    }
    const row = { k: String(key), v: summary(c.kind, c.entries.length), line: childLine };
    node.rows.push(row);
    if (c.entries.length && !b.full()) {
      const name = info.kind === 'array' ? `${title}[${key}]` : key;
      row.child = walk(b, name, child, childLine, read, depth + 1);
    }
  }
  return node;
}

function jsonReader(lineAt, shift = 0) {
  return (n) => {
    if (n.type === 'object') {
      return {
        kind: 'object',
        entries: (n.children ?? []).filter((p) => p.children?.length === 2).map((p) => [p.children[0].value, p.children[1], shift || lineAt(p.offset)]),
      };
    }
    if (n.type === 'array') {
      return { kind: 'array', entries: (n.children ?? []).map((c, i) => [i, c, shift || lineAt(c.offset)]) };
    }
    return { kind: 'value', text: scalar(n.value) };
  };
}

function parseJsonNode(text, firstLine) {
  const errors = [];
  const root = parseTree(text, errors, { disallowComments: false, allowTrailingComma: false });
  if (errors.length || !root) {
    const e = errors[0];
    const line = firstLine ?? lineIndex(text)(e?.offset ?? 0);
    const what = e ? printParseErrorCode(e.error).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() : 'no value';
    throw new ParseError(`JSON error: ${what}`, line);
  }
  return root;
}

export function parseJson(text) {
  const b = builder();
  const lineAt = lineIndex(text);
  const root = walk(b, 'root', parseJsonNode(text), 1, jsonReader(lineAt));
  return { root, truncated: b.truncated };
}

export function parseJsonl(text) {
  const b = builder();
  const root = b.node('records', 1);
  text.split('\n').forEach((raw, i) => {
    if (!raw.trim()) return;
    const parsed = parseJsonNode(raw, i + 1);
    const key = root.rows.length;
    const row = { k: String(key), v: `line ${i + 1}`, line: i + 1 };
    root.rows.push(row);
    if (b.full()) return;
    row.child = walk(b, `record[${key}]`, parsed, i + 1, jsonReader(() => i + 1, i + 1), 1);
  });
  return { root, truncated: b.truncated };
}

export function parseYaml(text) {
  const b = builder();
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter });
  if (doc.errors.length) {
    const e = doc.errors[0];
    throw new ParseError(`YAML error: ${e.message.split('\n')[0].replace(/ at line \d+, column \d+:?$/, '')}`, e.linePos?.[0]?.line ?? 1);
  }
  const lineOf = (n, fallback) => (n?.range ? lineCounter.linePos(n.range[0]).line : fallback);
  let expanded = 0;
  const read = (n) => {
    // Aliases can expand without limit, so count them.
    if (isAlias(n)) {
      if (++expanded > 500) {
        b.truncated = true;
        return { kind: 'value', text: `*${n.source}` };
      }
      return read(n.resolve(doc));
    }
    if (isMap(n)) {
      return {
        kind: 'object',
        entries: n.items.map((p) => [String(p.key?.value ?? p.key), p.value, lineOf(p.key, 1)]),
      };
    }
    if (isSeq(n)) return { kind: 'array', entries: n.items.map((c, i) => [i, c, lineOf(c, 1)]) };
    return { kind: 'value', text: scalar(isScalar(n) ? n.value : (n ?? null)) };
  };
  return { root: walk(b, 'root', doc.contents, 1, read), truncated: b.truncated };
}

export function parseCsv(text) {
  const result = Papa.parse(text.replace(/\s+$/, ''), { skipEmptyLines: false });
  const bad = result.errors.find((e) => e.code !== 'UndetectableDelimiter');
  if (bad) throw new ParseError(`CSV error: ${bad.message}`, (bad.row ?? 0) + 1);

  // A quoted field can span lines, so count the newlines inside each record.
  let line = 1;
  const records = [];
  for (const cells of result.data) {
    const start = line;
    line += 1 + cells.reduce((n, c) => n + (c.match(/\n/g)?.length ?? 0), 0);
    if (cells.length > 1 || cells[0] !== '') records.push({ cells, line: start });
  }
  if (!records.length) throw new ParseError('CSV has no rows', 1);

  const b = builder();
  const [head, ...body] = records;
  const root = b.node('table', head.line);
  root.rows.push({ k: 'columns', v: String(head.cells.length), line: head.line });
  const list = { k: 'rows', v: summary('array', body.length), line: head.line };
  root.rows.push(list);
  if (body.length) {
    list.child = b.node('rows', body[0].line);
    body.forEach(({ cells, line: at }, i) => {
      const row = { k: String(i), v: cells[0] ?? '', line: at };
      list.child.rows.push(row);
      if (b.full()) return;
      row.child = b.node(`row[${i}]`, at);
      row.child.rows = cells.map((v, c) => ({ k: head.cells[c] || `column ${c + 1}`, v, line: at }));
    });
  }
  return { root, truncated: b.truncated };
}

// DOMParser keeps no positions. Opening tags appear in the same order as
// document.getElementsByTagName('*'), so scan the source for them.
function tagLines(text) {
  const lineAt = lineIndex(text);
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>[]*(\[[\s\S]*?\])?>|<\?[\s\S]*?\?>|<(?![/!?])[^\s/>]+/g;
  const lines = [];
  for (const m of text.matchAll(re)) {
    if (!m[0].startsWith('<!') && !m[0].startsWith('<?')) lines.push(lineAt(m.index));
  }
  return lines;
}

export function parseXml(text) {
  const dom = new DOMParser().parseFromString(text, 'application/xml');
  const error = dom.getElementsByTagName('parsererror')[0];
  if (error) {
    const msg = error.textContent;
    const line = Number(msg.match(/line (?:number )?(\d+)/i)?.[1] ?? 1);
    const detail = msg.match(/error on line \d+ at column \d+: ([^\n]+)/i)?.[1] ?? 'the document is not well formed';
    throw new ParseError(`XML error: ${detail.split('Below is')[0].trim()}`, line);
  }
  const lines = tagLines(text);
  const lineOf = new Map([...dom.getElementsByTagName('*')].map((el, i) => [el, lines[i] ?? 1]));
  const b = builder();

  const leafText = (el) => (!el.attributes.length && !el.children.length ? el.textContent.trim() : null);

  const visit = (el, title, depth) => {
    if (depth > 200) throw new ParseError('Nesting is too deep', lineOf.get(el));
    const node = b.node(title, lineOf.get(el));
    for (const a of el.attributes) node.rows.push({ k: `@${a.name}`, v: a.value, line: node.line });
    const own = [...el.childNodes]
      .filter((c) => c.nodeType === 3 || c.nodeType === 4)
      .map((c) => c.textContent.trim())
      .filter(Boolean)
      .join(' ');
    if (own) node.rows.push({ k: 'text', v: own, line: node.line });
    for (const child of el.children) {
      const value = leafText(child);
      const line = lineOf.get(child);
      if (value !== null) {
        node.rows.push({ k: child.tagName, v: value, line });
        continue;
      }
      const row = { k: child.tagName, v: `<${child.children.length + child.attributes.length}>`, line };
      node.rows.push(row);
      if (!b.full()) row.child = visit(child, child.tagName, depth + 1);
    }
    return node;
  };

  const top = dom.documentElement;
  return { root: visit(top, top.tagName, 0), truncated: b.truncated };
}

export const DATA_PARSERS = { json: parseJson, yaml: parseYaml, xml: parseXml, csv: parseCsv, jsonl: parseJsonl };
