import './styles.css';
import { detect } from './detect.js';
import { DATA_PARSERS } from './parsers/data.js';
import { parseLoom } from './parsers/loom.js';
import { parseAbl } from './parsers/abl.js';
import { renderTree } from './render/tree.js';
import { renderGraph } from './render/graph.js';
import { renderMermaid, mermaidDirection, turnMermaid } from './render/mermaid.js';
import { createCanvas, toPng } from './canvas.js';
import { createMotion } from './motion.js';
import { createEditor } from './editor.js';
import { SAMPLES } from './samples.js';
import { createProjects } from './projects.js';
import { createCompare } from './compareview.js';
import { createRoomUi } from './room/ui.js';

const $ = (s) => document.querySelector(s);
const STORE = 'flowloom';
const GRAPH_PARSERS = { loom: parseLoom, abl: parseAbl };
const NAMES = { mermaid: 'Mermaid', loom: 'Loom', abl: 'ABL', json: 'JSON', yaml: 'YAML', xml: 'XML', csv: 'CSV', jsonl: 'JSONL' };
const EXTENSIONS = { mmd: 'mermaid', mermaid: 'mermaid', loom: 'loom', abl: 'abl', json: 'json', yaml: 'yaml', yml: 'yaml', xml: 'xml', csv: 'csv', tsv: 'csv', jsonl: 'jsonl', ndjson: 'jsonl' };

function restore() {
  try {
    return JSON.parse(localStorage.getItem(STORE)) ?? {};
  } catch {
    return {};
  }
}
// A page opened from a room link shows that room only, never what is stored here.
const guest = location.hash.startsWith('#room=');
const saved = guest ? {} : restore();
let rooms; // set up after the editor exists

const canvas = createCanvas($('#canvas'));
const motion = createMotion();
const typeSelect = $('#type');
let filename = saved.filename ?? 'untitled';
let collapsed = new Set();
let model = null; // last good parse, so collapse does not re-read the source
let run = 0;
let needsFit = true;
let timer;
let direction = localStorage.getItem(`${STORE}.direction`); // null follows the source
let projects; // set up after the editor exists

typeSelect.value = saved.type ?? 'auto';
$('#filename').value = filename;

const editor = createEditor($('#editor'), {
  doc: saved.text ?? '',
  onChange: () => {
    clearTimeout(timer);
    timer = setTimeout(update, 250);
  },
});

function persist() {
  if (guest) return;
  try {
    localStorage.setItem(STORE, JSON.stringify({ text: editor.get(), type: typeSelect.value, filename }));
  } catch {
    // The document is too large to keep. It still renders.
  }
  projects?.changed();
}

function status(state, message) {
  $('#dot').dataset.state = state;
  $('#status').textContent = message;
  $('#status').title = message;
}

function fail(error) {
  const line = error.line ?? error.hash?.loc?.first_line ?? Number(error.message.match(/line (\d+)/i)?.[1] || 0);
  status('error', line ? `Line ${line}: ${error.message.split('\n')[0]}` : error.message.split('\n')[0]);
  editor.mark(line ? [{ line, class: 'mark-error' }] : []);
  // Keep the last good diagram, faded.
  $('#canvas').classList.add('stale');
}

async function update() {
  const ticket = ++run;
  const source = editor.get();
  persist();

  const type = typeSelect.value === 'auto' ? detect(source) : typeSelect.value;
  $('#start').hidden = Boolean(source.trim());
  if (!source.trim()) {
    model = null;
    canvas.show(null);
    motion.reset();
    closeDetails();
    editor.mark([]);
    $('#canvas').classList.remove('stale');
    needsFit = true;
    status('idle', 'Ready');
    return;
  }
  editor.setLanguage(type);

  try {
    let next;
    if (type === 'mermaid') {
      const drawn = await renderMermaid(turnMermaid(source, direction));
      if (ticket !== run) return;
      next = { type, drawn, natural: mermaidDirection(source) };
    } else if (GRAPH_PARSERS[type]) {
      next = { type, doc: GRAPH_PARSERS[type](source) };
    } else {
      next = { type, ...DATA_PARSERS[type](source) };
    }
    if (model?.type !== type) {
      collapsed = new Set();
      needsFit = true;
      motion.reset();
    }
    model = next;
    closeDetails();
    editor.mark([]);
    draw(source, true);
  } catch (error) {
    if (ticket === run) fail(error);
  }
}

function draw(source = editor.get(), rebuilt = false) {
  let count = null;
  let cut = false;
  if (model.type === 'mermaid') {
    canvas.show(model.drawn.element);
  } else {
    const drawn = GRAPH_PARSERS[model.type]
      ? renderGraph(model.doc, { onSelect: showNode, direction })
      : renderTree(model.root, { collapsed, onSelect: showData, onToggle: toggle, down: direction === 'down' });
    canvas.show(drawn.element);
    count = drawn.count;
    cut = drawn.truncated;
  }
  $('#canvas').classList.remove('stale');
  if (needsFit) canvas.fit();
  else canvas.refresh();
  needsFit = false;
  motion.play(canvas.stage, model.type, { rebuilt, down: currentDirection() === 'down' });
  showDirection();

  const lines = source.trimEnd().split('\n').length;
  const size = count === null ? `${lines} lines` : `${count} node${count === 1 ? '' : 's'}`;
  status('ok', `${NAMES[model.type]} · ${size}${model.truncated || cut ? ' · large file, partly shown' : ''}`);
  $('#search').dispatchEvent(new Event('input'));
}

// Which way the diagram on screen runs. Null means it cannot be turned.
function currentDirection() {
  if (!model) return null;
  if (model.type === 'mermaid') return model.natural && (direction ?? model.natural);
  if (GRAPH_PARSERS[model.type]) return direction ?? model.doc.direction;
  return direction ?? 'right';
}

function showDirection() {
  const now = currentDirection();
  const button = $('[data-act=turn]');
  button.disabled = !now;
  button.textContent = now === 'down' ? 'Left right' : 'Top down';
}

async function turn() {
  const now = currentDirection();
  if (!now) return;
  direction = now === 'down' ? 'right' : 'down';
  try {
    localStorage.setItem(`${STORE}.direction`, direction);
  } catch {
    // Not saved. The turn still works.
  }
  closeDetails();
  if (model.type === 'mermaid') {
    needsFit = true;
    await update();
  } else {
    draw();
    canvas.fit(true);
  }
}

function toggle(childId, parentId) {
  const selector = `[data-id="${parentId}"]`;
  const before = canvas.anchor(selector);
  if (collapsed.has(childId)) collapsed.delete(childId);
  else collapsed.add(childId);
  draw();
  canvas.keepAt(selector, before);
}

// Details panel. Everything goes in as text, never as HTML.
const make = (tag, content, className) => {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
};

function closeDetails() {
  $('#details').hidden = true;
  for (const n of canvas.query('.selected, .lit')) n.classList.remove('selected', 'lit');
}

function select(id, line) {
  closeDetails();
  for (const n of canvas.query(`.card[data-id="${CSS.escape(id)}"]`)) n.classList.add('selected');
  editor.mark([{ line, class: 'mark-selected' }], true);
}

function openDetails(title, sub) {
  const panel = $('#details');
  const head = make('header');
  const names = make('div');
  names.style.flex = '1';
  names.append(make('h2', title));
  if (sub) names.append(make('div', sub, 'sub'));
  const close = make('button', '×');
  close.title = 'Close';
  close.onclick = () => {
    closeDetails();
    editor.mark([]);
  };
  head.append(names, close);
  panel.replaceChildren(head);
  panel.hidden = false;
  return panel;
}

function list(panel, heading, pairs) {
  if (!pairs.length) return;
  const dl = make('dl');
  for (const [k, v] of pairs) dl.append(make('dt', k), make('dd', v));
  panel.append(make('h3', heading), dl);
}

function showData(node, row) {
  select(node.id, row?.line ?? node.line);
  const panel = openDetails(node.title, `line ${row?.line ?? node.line}`);
  if (row) list(panel, row.k || 'value', [['value', row.v]]);
  else list(panel, 'Fields', node.rows.slice(0, 200).map((r) => [r.k || 'value', r.v]));
}

function showNode(node) {
  select(node.id, node.line);
  for (const link of canvas.query('.link')) {
    if (link.dataset.from === node.id || link.dataset.to === node.id) link.classList.add('lit');
  }
  const panel = openDetails(node.label, node.sub);
  if (node.notes.length) panel.append(make('h3', 'Description'), ...node.notes.map((n) => make('p', n)));
  list(panel, 'Details', node.props);
  if (node.links.length) {
    panel.append(make('h3', 'Links'));
    for (const url of node.links) {
      const p = make('p');
      // Only web links become clickable.
      if (/^https?:\/\//i.test(url)) {
        const a = make('a', url);
        Object.assign(a, { href: url, target: '_blank', rel: 'noopener noreferrer' });
        p.append(a);
      } else p.textContent = url;
      panel.append(p);
    }
  }
  const { nodes, edges } = model.doc;
  list(panel, 'Connections', edges.filter((e) => e.from === node.id || e.to === node.id)
    .map((e) => (e.from === node.id ? ['to', nodes.get(e.to).label] : ['from', nodes.get(e.from).label])));
}

function load(text, name, type = 'auto', { keepSession = false } = {}) {
  // A sample or file is a new document, not an edit of the open project.
  // In a room it replaces the shared text instead.
  if (!keepSession && !rooms.active()) projects.detach();
  filename = name;
  $('#filename').value = name;
  typeSelect.value = type;
  model = null;
  needsFit = true;
  motion.reset();
  editor.set(text);
  rooms.setMeta('type', type);
  rooms.setMeta('name', name);
  clearTimeout(timer);
  update();
}

async function openFile(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) return status('error', 'File is over 5 MB');
  load(await file.text(), file.name, EXTENSIONS[file.name.split('.').pop().toLowerCase()] ?? 'auto');
}

function download(blob, name) {
  const a = make('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function exportImage(kind) {
  if (!canvas.hasContent()) return status('error', 'Nothing to export yet');
  try {
    const out = await canvas.exportSvg();
    const base = filename.replace(/\.[^.]+$/, '');
    const blob = kind === 'svg' ? new Blob([out.markup], { type: 'image/svg+xml' }) : await toPng(out);
    download(blob, `${base}.${kind}`);
    status('ok', `Exported ${base}.${kind}`);
  } catch (error) {
    status('error', error.message);
  }
}

// Start panel
for (const [type, sample] of Object.entries(SAMPLES)) {
  const card = make('button', sample.name);
  card.dataset.type = type;
  card.append(make('span', sample.hint));
  card.style.setProperty('--i', $('#cards').children.length);
  card.onclick = () => load(sample.text, sample.file);
  $('#cards').append(card);
}
const openCard = make('button', 'Open file');
openCard.id = 'start-open';
openCard.style.setProperty('--i', 7);
openCard.append(make('span', 'From your computer'));
$('#cards').append(openCard);

$('#new').onclick = () => {
  rooms.leave();
  load('', 'untitled');
  editor.focus();
};
$('#open').onclick = openCard.onclick = () => $('#file').click();
$('#file').onchange = (e) => {
  openFile(e.target.files[0]);
  e.target.value = '';
};
$('#save').onclick = () => download(new Blob([editor.get()], { type: 'text/plain' }), filename === 'untitled' ? 'untitled.txt' : filename);
typeSelect.onchange = () => {
  rooms.setMeta('type', typeSelect.value);
  needsFit = true;
  update();
};

$('#toolbar').addEventListener('click', (e) => {
  const act = e.target.dataset.act;
  if (act === 'in') canvas.zoomBy(1.25);
  if (act === 'out') canvas.zoomBy(0.8);
  if (act === 'fit') canvas.fit(true);
  if (act === 'play' && model) {
    // Redraw first so running effects do not stack.
    canvas.fit(true);
    draw();
    motion.play(canvas.stage, model.type, { replay: true, down: currentDirection() === 'down' });
  }
  if (act === 'turn') turn();
  if (act === 'flow') setFlow($('#canvas').classList.contains('no-flow'));
  if (act === 'png' || act === 'svg') exportImage(act);
});
function setFlow(on) {
  $('#canvas').classList.toggle('no-flow', !on);
  $('[data-act=flow]').setAttribute('aria-pressed', String(on));
  try {
    localStorage.setItem(`${STORE}.flow`, on ? '1' : '0');
  } catch {
    // Not saved. The toggle still works.
  }
}
setFlow(localStorage.getItem(`${STORE}.flow`) !== '0');
canvas.onZoom((k) => {
  $('#zoom').textContent = `${Math.round(k * 100)}%`;
  rooms?.reposition();
});

$('#search').addEventListener('input', (e) => {
  const q = e.target.value;
  const n = canvas.search(q);
  $('#found').textContent = q.trim() ? `${n} found` : '';
});
$('#search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const at = canvas.step(e.shiftKey ? -1 : 1);
    if (at) $('#found').textContent = `${at} of ${canvas.query('text.found').length}`;
  }
  if (e.key === 'Escape') {
    e.target.value = '';
    e.target.dispatchEvent(new Event('input'));
  }
});

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    $('#file').click();
  }
});

window.addEventListener('dragover', (e) => e.preventDefault(), true);
window.addEventListener('drop', (e) => {
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  e.stopPropagation();
  openFile(e.dataTransfer.files[0]);
}, true);

$('#splitter').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const move = (ev) => $('#pane').style.setProperty('--pane', `${Math.min(70, Math.max(15, (ev.clientX / window.innerWidth) * 100))}%`);
  const up = () => window.removeEventListener('pointermove', move);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up, { once: true });
});

projects = createProjects({
  state: () => ({ text: editor.get(), type: typeSelect.value, name: filename }),
  apply(doc, { fresh }) {
    if (fresh) {
      // Opening another project must not push it into the room.
      rooms.leave();
      return load(doc.text, doc.name, doc.type, { keepSession: true });
    }
    // Same diagram, changed elsewhere: keep the view so only the changes move.
    filename = doc.name;
    $('#filename').value = doc.name;
    typeSelect.value = doc.type;
    editor.set(doc.text);
    rooms.setMeta('type', doc.type);
    rooms.setMeta('name', doc.name);
    // Draw now, so a status set afterwards is not overwritten.
    clearTimeout(timer);
    return update();
  },
  rename(name) {
    filename = name;
    $('#filename').value = name;
    rooms.setMeta('name', name);
    persist();
  },
  status,
  compare: (a, b) => compareView.open(a, b),
});
const compareView = createCompare({ projects, direction: () => direction, current: () => ({ text: editor.get(), type: typeSelect.value, name: filename }) });
$('#compare-open').onclick = () => compareView.open();
// The panel changes the canvas width, so fit again.
$('#projects').addEventListener('click', () => requestAnimationFrame(() => canvas.fit(true)));
for (const id of ['#chat-open', '#chat-close']) $(id).addEventListener('click', () => requestAnimationFrame(() => canvas.fit(true)));

rooms = createRoomUi({
  guest,
  editor,
  canvas,
  status,
  beforeForeign: () => projects.detach(),
  // A hosted page is its own room server.
  defaultServer: () => (document.body.classList.contains('hosted') ? location.origin : 'http://localhost:5180'),
  current: () => ({ text: editor.get(), type: typeSelect.value, name: filename }),
  view: () => `${model?.type}:${currentDirection()}`,
  applyMeta({ type, name }) {
    filename = name;
    $('#filename').value = name;
    if (typeSelect.value !== type) {
      typeSelect.value = type;
      needsFit = true;
      update();
    }
    persist();
  },
});
// The room server has no projects, so hide what needs them.
document.body.classList.toggle('guest', guest);
fetch('/api/library').then((r) => document.body.classList.toggle('hosted', !r.ok), () => {});

// Card sizes come from text measurement, so wait for the fonts.
Promise.all([
  document.fonts.load("600 13px 'Inter Tight'"),
  document.fonts.load("400 12px 'Source Code Pro'"),
]).finally(async () => {
  if (guest) {
    await update();
    rooms.join();
  } else if (!(await projects.restore())) update();
});
