// Draws a data tree as cards with key/value rows, left to right.
import { C, MONO, SANS, el, text, measure, clip, tone } from './svg.js';

const HEAD = 30;
const ROW = 22;
const PAD = 12;
const GAP_X = 72;
const GAP_Y = 18;
const MAX_ROWS = 100; // per card, or one long list becomes thousands of elements

// Numbers, true, false and null each have their own theme colour.
function valueColour(value) {
  const v = String(value);
  if (v === 'true') return C.yes ?? C.black;
  if (v === 'false') return C.no ?? C.black;
  if (v === 'null') return C.nil ?? C.black;
  return /^-?\d+(\.\d+)?$/.test(v) ? (C.number ?? C.black) : C.black;
}

export function renderTree(root, { collapsed, onSelect, onToggle, style, rowFill, down = false }) {
  const boxes = [];
  const columns = [];
  let hiddenRows = false;

  const size = (node, depth, parentRow, key = 'root') => {
    // First rows, plus any a comparison has marked further down.
    const shown = node.rows.map((_, i) => i).filter((i) => i < MAX_ROWS);
    for (let i = MAX_ROWS; rowFill && i < node.rows.length && shown.length < MAX_ROWS * 2; i++) if (rowFill(node, i)) shown.push(i);
    const rows = shown.map((index) => {
      const r = node.rows[index];
      return { ...r, index, key: r.k, k: clip(r.k, 28), v: clip(r.v, 44), open: r.child && !collapsed.has(r.child.id) };
    });
    if (shown.length < node.rows.length) {
      hiddenRows = true;
      rows.push({ k: '…', v: `${node.rows.length - shown.length} more`, more: true });
    }
    const rowWidth = rows.reduce((w, r) => {
      const toggle = r.child ? 18 : 0;
      return Math.max(w, measure(r.k, 12, MONO) + measure(r.v, 12, MONO) + 28 + toggle);
    }, 0);
    const width = Math.min(440, Math.max(150, rowWidth, measure(clip(node.title, 36), 13, SANS, 600)) + PAD * 2);
    const box = { node, key, rows, depth, parentRow, width, height: HEAD + rows.length * ROW + (rows.length ? 4 : 0), kids: [] };
    // Depth runs along x (left to right) or y (top down). Siblings stack on the other axis.
    box.along = down ? box.height : box.width;
    box.across = down ? box.width : box.height;
    columns[depth] = Math.max(columns[depth] ?? 0, box.along);
    rows.forEach((r, i) => {
      if (r.open) box.kids.push(size(r.child, depth + 1, i, `${key}/${r.key}`));
    });
    const kidsHeight = box.kids.reduce((h, k) => h + k.span, 0) + GAP_Y * Math.max(0, box.kids.length - 1);
    box.span = Math.max(box.across, kidsHeight);
    box.kidsHeight = kidsHeight;
    return box;
  };

  const place = (box, along, from) => {
    const across = from + (box.span - box.across) / 2;
    box.x = down ? across : along;
    box.y = down ? along : across;
    boxes.push(box);
    let next = from + (box.span - box.kidsHeight) / 2;
    for (const kid of box.kids) {
      place(kid, along + columns[box.depth] + (down ? GAP_X * 0.8 : GAP_X), next);
      next += kid.span + GAP_Y;
    }
  };

  place(size(root, 0), 0, 0);

  const g = el('g');
  const edges = el('g', { fill: 'none', stroke: C.g400, 'stroke-width': 1.25 }, g);
  for (const box of boxes) {
    box.kids.forEach((kid, n) => {
      let d;
      if (down) {
        // Leave from the bottom edge, one point per child, in the same order as the rows.
        const x1 = box.x + (box.width * (n + 1)) / (box.kids.length + 1);
        const y1 = box.y + box.height;
        const x2 = kid.x + kid.width / 2;
        const mid = y1 + (kid.y - y1) / 2;
        d = `M${x1},${y1} C${x1},${mid} ${x2},${mid} ${x2},${kid.y}`;
      } else {
        const x1 = box.x + box.width;
        const y1 = box.y + HEAD + kid.parentRow * ROW + ROW / 2;
        const y2 = kid.y + HEAD / 2;
        const mid = x1 + (kid.x - x1) / 2;
        d = `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${kid.x},${y2}`;
      }
      el('path', { d, class: 'edge', 'data-from': box.key, 'data-to': kid.key, 'data-key': kid.key }, edges);
    });
  }

  for (const box of boxes) {
    const card = el('g', { class: 'card', 'data-id': box.node.id, 'data-key': box.key, transform: `translate(${box.x},${box.y})` }, g);
    const custom = style?.(box.node);
    const [fill, ink] = custom?.tone ?? tone(Number(box.node.id.slice(1)));
    el('rect', { width: box.width, height: box.height, rx: 10, fill: C.white }, card);
    const head = el('g', { class: 'hit', 'data-line': box.node.line }, card);
    const r = 10;
    const band = box.rows.length
      ? `M0,${HEAD} V${r} Q0,0 ${r},0 H${box.width - r} Q${box.width},0 ${box.width},${r} V${HEAD} Z`
      : `M${r},0 H${box.width - r} Q${box.width},0 ${box.width},${r} V${HEAD - r} Q${box.width},${HEAD} ${box.width - r},${HEAD} H${r} Q0,${HEAD} 0,${HEAD - r} V${r} Q0,0 ${r},0 Z`;
    el('path', { d: band, fill }, head);
    text(head, `${custom?.badge ?? ''}${clip(box.node.title, 34)}`, { x: PAD, y: 20, 'font-family': SANS, 'font-size': 13, 'font-weight': 600, fill: ink });
    head.addEventListener('click', () => onSelect(box.node, null));

    box.rows.forEach((r, i) => {
      const y = HEAD + i * ROW;
      const row = el('g', { class: 'hit row', 'data-line': r.line }, card);
      el('rect', { class: 'rowbg', x: 1, y: y + 1, width: box.width - 2, height: ROW, fill: (!r.more && rowFill?.(box.node, r.index)) || 'transparent' }, row);
      text(row, r.k, { x: PAD, y: y + 16, 'font-family': MONO, 'font-size': 12, fill: C.g800 });
      text(row, r.v, {
        x: box.width - PAD - (r.child ? 18 : 0),
        y: y + 16,
        'text-anchor': 'end',
        'font-family': MONO,
        'font-size': 12,
        'font-weight': 500,
        fill: r.child ? C.g600 : valueColour(r.v),
      });
      if (r.child) {
        text(row, r.open ? '−' : '+', { x: box.width - PAD, y: y + 16, 'text-anchor': 'end', 'font-family': MONO, 'font-size': 14, fill: C.black });
      }
      row.addEventListener('click', () => {
        if (r.more) return;
        if (r.child) onToggle(r.child.id, box.node.id);
        else onSelect(box.node, box.node.rows[r.index]);
      });
    });
    // Outline goes last so the colour band does not cover it.
    el('rect', { class: 'frame', width: box.width, height: box.height, rx: 10, fill: 'none', stroke: custom?.outline ?? fill, 'stroke-width': custom?.outline ? 3 : 1.5, 'stroke-dasharray': custom?.dashed ? '6 4' : undefined, 'pointer-events': 'none' }, card);
  }

  return { element: g, count: boxes.length, truncated: hiddenRows };
}

