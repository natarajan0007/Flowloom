// Structural and line comparison. Pure functions, shared by the app and the MCP server.
import { DATA_PARSERS } from './parsers/data.js';
import { parseLoom } from './parsers/loom.js';
import { parseAbl } from './parsers/abl.js';
import { detect } from './detect.js';

// Longest common subsequence over two lists of strings: [[i, j], ...] pairs.
function common(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);
  const pairs = Array.from({ length: start }, (_, i) => [i, i]);
  // Very large middles are reported as replaced rather than filling memory.
  if (x.length * y.length <= 4e6) {
    const table = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) table[i][j] = x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
    for (let i = 0, j = 0; i < x.length && j < y.length; ) {
      if (x[i] === y[j]) pairs.push([start + i++, start + j++]);
      else if (table[i + 1][j] >= table[i][j + 1]) i++;
      else j++;
    }
  }
  for (let k = end; k > 0; k--) pairs.push([a.length - k, b.length - k]);
  return pairs;
}

export function lineDiff(before, after) {
  const a = before.replace(/\n$/, '').split('\n');
  const b = after.replace(/\n$/, '').split('\n');
  const out = [];
  let i = 0;
  let j = 0;
  for (const [x, y] of [...common(a, b), [a.length, b.length]]) {
    while (i < x) out.push({ op: '-', a: i + 1, text: a[i++] });
    while (j < y) out.push({ op: '+', b: j + 1, text: b[j++] });
    if (x < a.length) out.push({ op: ' ', a: ++i, b: ++j, text: a[x] });
  }
  return out;
}

export function read(text, type) {
  const kind = !type || type === 'auto' ? detect(text) : type;
  if (kind === 'loom') return { kind, shape: 'graph', doc: parseLoom(text) };
  if (kind === 'abl') return { kind, shape: 'graph', doc: parseAbl(text) };
  if (DATA_PARSERS[kind]) return { kind, shape: 'tree', ...DATA_PARSERS[kind](text) };
  return { kind, shape: 'text' };
}

const signature = (row) => (row.child ? `{${row.child.rows.map((r) => `${r.k}:${signature(r)}`).join(',')}}` : row.v);
const isList = (node) => node.rows.length > 0 && node.rows.every((r) => /^\d+$/.test(r.k));
const ID_KEYS = ['id', '@id', 'key', 'sku', 'name', 'agent', 'title'];

// List items match by an id-like field when both sides have unique ones, else by content.
function pairRows(a, b) {
  if (!isList(a) || !isList(b)) {
    const seen = new Map();
    const keyed = (node) => node.rows.map((r) => {
      const n = seen.get(node)?.get(r.k) ?? 0;
      if (!seen.has(node)) seen.set(node, new Map());
      seen.get(node).set(r.k, n + 1);
      return `${r.k}#${n}`;
    });
    const right = new Map(keyed(b).map((k, j) => [k, j]));
    return keyed(a).flatMap((k, i) => (right.has(k) ? [[i, right.get(k)]] : []));
  }
  for (const field of ID_KEYS) {
    const ids = (node) => node.rows.map((r) => r.child?.rows.find((c) => c.k === field)?.v);
    const [x, y] = [ids(a), ids(b)];
    const unique = (list) => list.every((v) => v !== undefined) && new Set(list).size === list.length;
    if (unique(x) && unique(y)) {
      const right = new Map(y.map((v, j) => [v, j]));
      return x.flatMap((v, i) => (right.has(v) ? [[i, right.get(v)]] : []));
    }
  }
  const same = common(a.rows.map(signature), b.rows.map(signature));
  // Pair what is left in order, so an edited item counts as changed.
  const used = [new Set(same.map((p) => p[0])), new Set(same.map((p) => p[1]))];
  const left = a.rows.map((_, i) => i).filter((i) => !used[0].has(i));
  const right = b.rows.map((_, j) => j).filter((j) => !used[1].has(j));
  return [...same, ...left.slice(0, right.length).map((i, n) => [i, right[n]])];
}

export function diffTrees(rootA, rootB) {
  const marks = { a: new Map(), b: new Map(), rowsA: new Map(), rowsB: new Map() };
  const changes = [];
  const whole = (node, map, rows, kind) => {
    map.set(node.id, kind);
    node.rows.forEach((r, i) => {
      rows.set(`${node.id}:${i}`, kind);
      if (r.child) whole(r.child, map, rows, kind);
    });
  };
  const walk = (a, b, at) => {
    let touched = false;
    const pairs = pairRows(a, b);
    const matched = [new Set(pairs.map((p) => p[0])), new Set(pairs.map((p) => p[1]))];
    const name = (k) => (/^\d+$/.test(k) ? `${at}[${k}]` : at ? `${at}.${k}` : k || 'value');
    a.rows.forEach((r, i) => {
      if (matched[0].has(i)) return;
      touched = true;
      marks.rowsA.set(`${a.id}:${i}`, 'removed');
      if (r.child) whole(r.child, marks.a, marks.rowsA, 'removed');
      changes.push({ kind: 'removed', path: name(r.k), before: r.v });
    });
    b.rows.forEach((r, j) => {
      if (matched[1].has(j)) return;
      touched = true;
      marks.rowsB.set(`${b.id}:${j}`, 'added');
      if (r.child) whole(r.child, marks.b, marks.rowsB, 'added');
      changes.push({ kind: 'added', path: name(r.k), after: r.v });
    });
    for (const [i, j] of pairs) {
      const [x, y] = [a.rows[i], b.rows[j]];
      let differs = false;
      if (x.child && y.child) differs = walk(x.child, y.child, name(y.k));
      else if (x.v !== y.v || x.child || y.child) {
        differs = true;
        if (x.child) whole(x.child, marks.a, marks.rowsA, 'removed');
        if (y.child) whole(y.child, marks.b, marks.rowsB, 'added');
        changes.push({ kind: 'changed', path: name(y.k), before: x.v, after: y.v });
      }
      if (differs) {
        touched = true;
        marks.rowsA.set(`${a.id}:${i}`, 'changed');
        marks.rowsB.set(`${b.id}:${j}`, 'changed');
      }
    }
    if (touched) {
      marks.a.set(a.id, 'changed');
      marks.b.set(b.id, 'changed');
    }
    return touched;
  };
  walk(rootA, rootB, '');
  return { marks, changes };
}

export function diffGraphs(a, b) {
  const marks = { a: new Map(), b: new Map(), edgesA: new Map(), edgesB: new Map() };
  const changes = [];
  const groupName = (doc, node) => doc.groups.find((g) => g.id === node.group)?.label ?? '';
  const fields = (doc, n) => ({
    label: n.label, subtitle: n.sub, group: groupName(doc, n),
    notes: n.notes.join(' '), links: n.links.join(' '), details: n.props.map((p) => p.join(': ')).join('; '),
  });
  for (const [id, node] of a.nodes) {
    if (!b.nodes.has(id)) {
      marks.a.set(id, 'removed');
      changes.push({ kind: 'removed', path: `node ${id}`, before: node.label });
    }
  }
  for (const [id, node] of b.nodes) {
    const old = a.nodes.get(id);
    if (!old) {
      marks.b.set(id, 'added');
      changes.push({ kind: 'added', path: `node ${id}`, after: node.label });
      continue;
    }
    const [x, y] = [fields(a, old), fields(b, node)];
    for (const key of Object.keys(y)) {
      if (x[key] === y[key]) continue;
      marks.a.set(id, 'changed');
      marks.b.set(id, 'changed');
      changes.push({ kind: 'changed', path: `${id}.${key}`, before: x[key], after: y[key] });
    }
  }
  const edgeKey = (e) => `${e.from} ${e.both ? '<->' : e.dashed ? '-->' : '->'} ${e.to}${e.label ? `: ${e.label}` : ''}`;
  const one = (from, to, map, kind, side) => {
    const rest = to.edges.map(edgeKey);
    from.edges.forEach((e, i) => {
      const at = rest.indexOf(edgeKey(e));
      if (at >= 0) return void (rest[at] = null);
      map.set(i, kind);
      changes.push({ kind, path: `edge ${edgeKey(e)}`, [side]: e.label });
    });
  };
  one(a, b, marks.edgesA, 'removed', 'before');
  one(b, a, marks.edgesB, 'added', 'after');
  return { marks, changes };
}

export function compare(left, right) {
  const lines = lineDiff(left.text, right.text);
  const result = { lines, changes: null, marks: null, a: null, b: null, error: null };
  try {
    result.a = read(left.text, left.type);
    result.b = read(right.text, right.type);
  } catch (error) {
    result.error = error.message;
    return result;
  }
  const { a, b } = result;
  if (a.shape === 'tree' && b.shape === 'tree') Object.assign(result, diffTrees(a.root, b.root));
  else if (a.shape === 'graph' && b.shape === 'graph') Object.assign(result, diffGraphs(a.doc, b.doc));
  return result;
}
