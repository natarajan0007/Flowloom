// Full screen comparison: two diagrams side by side, a change list and a text diff.
import { compare } from './compare.js';
import { renderTree } from './render/tree.js';
import { renderGraph } from './render/graph.js';
import { renderMermaid, turnMermaid } from './render/mermaid.js';
import { createCanvas } from './canvas.js';
import { C } from './render/svg.js';

const $ = (s) => document.querySelector(s);

const STYLES = {
  added: { tone: ['#5CC83A', C.black], badge: '+ ' },
  removed: { tone: ['#191919', C.white], badge: '− ', outline: C.black, dashed: true },
  changed: { tone: ['#DEF4D8', C.black], badge: '~ ', outline: '#5CC83A' },
  same: { tone: [C.g200, C.black] },
};
const ROWS = { added: '#BEE9B0', removed: C.g300, changed: '#DEF4D8' };

const cell = (tag, text, className) => {
  const node = document.createElement(tag);
  node.textContent = text ?? '';
  if (className) node.className = className;
  return node;
};
const tr = (cells, className) => {
  const row = document.createElement('tr');
  if (className) row.className = className;
  row.append(...cells);
  return row;
};

export function createCompare({ projects, current, direction }) {
  const boards = ['#board-a', '#board-b'].map((id) => createCanvas($(id)));
  boards[0].onMove((next, previous) => boards[1].follow(next, previous));
  boards[1].onMove((next, previous) => boards[0].follow(next, previous));
  let ticket = 0;

  async function source(value) {
    if (value === 'current') return current();
    const [kind, id, n] = value.split(':');
    const doc = await projects.get(id);
    if (kind === 'd') return doc;
    const version = doc.versions.find((v) => v.n === Number(n));
    if (!version) throw new Error('That version is gone');
    return { ...version, name: doc.name };
  }

  async function options() {
    const { diagrams } = await projects.library();
    const session = projects.session();
    const list = [['current', 'Editor now']];
    if (session) {
      const doc = await projects.get(session.id);
      for (const v of [...doc.versions].reverse()) list.push([`v:${doc.id}:${v.n}`, `${v.label || `Version ${v.n}`} (${v.by})`, v.text]);
    }
    for (const d of diagrams) list.push([`d:${d.id}`, `${d.folder} / ${d.name}`]);
    return list;
  }

  function note(board, message) {
    const p = cell('div', message, 'note');
    $(board).append(p);
  }

  async function side(index, result, input) {
    const key = index ? 'b' : 'a';
    const board = `#board-${key}`;
    const data = result[key];
    const marks = result.marks;
    const styleOf = (id) => (marks ? STYLES[marks[key].get(id) ?? 'same'] : undefined);
    try {
      if (!data) return note(board, result.error);
      let drawn;
      if (data.shape === 'tree') {
        drawn = renderTree(data.root, {
          collapsed: new Set(), onSelect() {}, onToggle() {}, down: direction() === 'down',
          style: (node) => styleOf(node.id),
          rowFill: (node, i) => ROWS[marks?.[index ? 'rowsB' : 'rowsA'].get(`${node.id}:${i}`)],
        }).element;
      } else if (data.shape === 'graph') {
        const edges = marks?.[index ? 'edgesB' : 'edgesA'];
        drawn = renderGraph(data.doc, {
          onSelect() {}, direction: direction(),
          style: (node) => styleOf(node.id),
          edgeStyle: (i) => {
            const kind = edges?.get(i);
            if (kind === 'added') return { stroke: '#5CC83A', 'stroke-width': 4 };
            if (kind === 'removed') return { stroke: C.black, 'stroke-width': 3, 'stroke-dasharray': '6 4' };
          },
        }).element;
      } else if (data.kind === 'mermaid') {
        drawn = (await renderMermaid(turnMermaid(input.text, direction()))).element;
      } else return note(board, 'Nothing to draw');
      boards[index].show(drawn);
      boards[index].fit();
    } catch (error) {
      note(board, error.message.split('\n')[0]);
    }
  }

  function changesView(result) {
    const list = $('#cmp-list');
    if (!result.changes) {
      list.replaceChildren(cell('p', 'No structural diff for these two types. Use the Text tab.'));
      return;
    }
    if (!result.changes.length) return list.replaceChildren(cell('p', 'No structural changes.'));
    const table = document.createElement('table');
    table.append(tr(['Change', 'Where', 'Before', 'After'].map((h) => cell('th', h))));
    for (const c of result.changes.slice(0, 1000)) {
      table.append(tr([cell('td', c.kind), cell('td', c.path), cell('td', c.before), cell('td', c.after)]));
    }
    list.replaceChildren(table);
  }

  function textView(lines) {
    const table = document.createElement('table');
    for (const line of lines.slice(0, 5000)) {
      const mark = line.op === '+' ? 'add' : line.op === '-' ? 'del' : '';
      table.append(tr([cell('td', line.a, 'n'), cell('td', line.b, 'n'), cell('td', `${line.op} ${line.text}`)], mark));
    }
    $('#cmp-text').replaceChildren(table);
  }

  async function run() {
    const mine = ++ticket;
    boards.forEach((b) => b.show(null));
    document.querySelectorAll('.board .note').forEach((n) => n.remove());
    try {
      const [left, right] = await Promise.all([source($('#cmp-a').value), source($('#cmp-b').value)]);
      if (mine !== ticket) return;
      const result = compare(left, right);
      const count = (kind) => result.changes?.filter((c) => c.kind === kind).length ?? 0;
      const edited = result.lines.filter((l) => l.op !== ' ').length;
      $('#cmp-summary').textContent = result.changes
        ? `+ ${count('added')} added · − ${count('removed')} removed · ~ ${count('changed')} changed`
        : `${edited} lines differ`;
      changesView(result);
      textView(result.lines);
      await side(0, result, left);
      await side(1, result, right);
    } catch (error) {
      $('#cmp-summary').textContent = error.message;
    }
  }

  function tab(name) {
    for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-pressed', String(b.dataset.tab === name));
    for (const id of ['boards', 'list', 'text']) $(`#cmp-${id}`).hidden = id !== name;
    if (name === 'boards') boards.forEach((b) => b.hasContent() && b.fit());
  }

  async function open(before, after = 'current') {
    try {
      await projects.flush();
      const list = await options();
      for (const id of ['#cmp-a', '#cmp-b']) $(id).replaceChildren(...list.map(([value, label]) => new Option(label, value)));
      const session = projects.session();
      // Default to the latest version of this diagram, else another saved one.
      // Skip versions that match the editor, so there is something to see.
      const { text } = current();
      $('#cmp-a').value = before ?? (list.find(([v, , old]) => v.startsWith('v:') && old !== text) ?? list.find(([v]) => v.startsWith('d:') && v !== `d:${session?.id}`) ?? list[0])[0];
      $('#cmp-b').value = after;
      $('#compare').hidden = false;
      tab('boards');
      await run();
    } catch (error) {
      $('#status').textContent = error.message;
    }
  }

  const close = () => {
    ticket++;
    $('#compare').hidden = true;
  };
  $('#cmp-a').onchange = $('#cmp-b').onchange = run;
  $('#cmp-swap').onclick = () => {
    const a = $('#cmp-a').value;
    $('#cmp-a').value = $('#cmp-b').value;
    $('#cmp-b').value = a;
    run();
  };
  $('#cmp-close').onclick = close;
  document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => tab(b.dataset.tab)));
  window.addEventListener('keydown', (e) => e.key === 'Escape' && !$('#compare').hidden && close());

  return { open };
}
