// Draws a Loom document: cards, groups and labelled edges, laid out by dagre.
import dagre from '@dagrejs/dagre';
import { C, MONO, SANS, el, text, measure, clip, tone } from './svg.js';

let serial = 0;

export function renderGraph(doc, { onSelect, style, edgeStyle, direction }) {
  const arrow = `arrow${serial++}`; // Unique, so two boards do not share one marker.
  const graph = new dagre.graphlib.Graph({ multigraph: true, compound: true });
  graph.setGraph({ rankdir: (direction ?? doc.direction) === 'down' ? 'TB' : 'LR', nodesep: 32, ranksep: 90, marginx: 20, marginy: 20 });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const group of doc.groups) graph.setNode(group.id, {});
  for (const group of doc.groups) if (group.parent) graph.setParent(group.id, group.parent);
  for (const node of doc.nodes.values()) {
    const width = Math.max(150, measure(clip(node.label, 40), 14, SANS, 600), measure(clip(node.sub, 44), 11, MONO)) + 32;
    graph.setNode(node.id, { width, height: node.sub ? 56 : 42 });
    if (node.group) graph.setParent(node.id, node.group);
  }
  doc.edges.forEach((e, i) => {
    const width = e.label ? measure(clip(e.label, 30), 11, MONO) + 14 : 0;
    graph.setEdge(e.from, e.to, { width, height: e.label ? 20 : 0, labelpos: 'c' }, `e${i}`);
  });
  dagre.layout(graph);

  const g = el('g');
  const defs = el('defs', {}, g);
  const marker = el('marker', { id: arrow, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 9, markerHeight: 9, markerUnits: 'userSpaceOnUse', orient: 'auto-start-reverse' }, defs);
  el('path', { d: 'M0,0 L10,5 L0,10 z', fill: C.g600 }, marker);

  // Outer groups first so inner groups paint over them.
  for (const group of doc.groups) {
    const { x, y, width, height } = graph.node(group.id);
    if (!width) continue;
    const box = el('g', { class: 'group' }, g);
    el('rect', { x: x - width / 2, y: y - height / 2, width, height, rx: 12, fill: C.g200, 'fill-opacity': 0.45, stroke: C.g300 }, box);
    text(box, clip(group.label, 40).toUpperCase(), {
      x: x - width / 2 + 10, y: y - height / 2 + 15, 'font-family': MONO, 'font-size': 10, 'font-weight': 600, 'letter-spacing': 1, fill: C.g800,
    });
  }

  const edgeLayer = el('g', {}, g);
  doc.edges.forEach((e, i) => {
    const info = graph.edge(e.from, e.to, `e${i}`);
    const pts = info.points;
    let d = `M${pts[0].x},${pts[0].y}`;
    for (let p = 1; p < pts.length - 1; p++) {
      const mid = { x: (pts[p].x + pts[p + 1].x) / 2, y: (pts[p].y + pts[p + 1].y) / 2 };
      d += ` Q${pts[p].x},${pts[p].y} ${p === pts.length - 2 ? pts[p + 1].x : mid.x},${p === pts.length - 2 ? pts[p + 1].y : mid.y}`;
    }
    if (pts.length === 2) d += ` L${pts[1].x},${pts[1].y}`;
    const link = el('g', { class: 'link', 'data-key': `${e.from}>${e.to}:${e.label}`, 'data-from': e.from, 'data-to': e.to }, edgeLayer);
    el('path', {
      class: 'edge', d, fill: 'none', stroke: C.g600, 'stroke-width': 1.25,
      'stroke-dasharray': e.dashed ? '5 4' : undefined,
      'marker-end': `url(#${arrow})`,
      'marker-start': e.both ? `url(#${arrow})` : undefined,
      ...edgeStyle?.(i),
    }, link);
    if (e.label) {
      el('rect', { x: info.x - info.width / 2, y: info.y - 9, width: info.width, height: 18, rx: 4, fill: C.oat }, link);
      text(link, clip(e.label, 30), { x: info.x, y: info.y + 4, 'text-anchor': 'middle', 'font-family': MONO, 'font-size': 11, fill: C.g900 });
    }
  });

  for (const [index, node] of [...doc.nodes.values()].entries()) {
    const custom = style?.(node);
    const [fill, ink] = custom?.tone ?? tone(index);
    const { x, y, width, height } = graph.node(node.id);
    const card = el('g', { class: 'card hit', 'data-id': node.id, 'data-key': node.id, 'data-line': node.line, transform: `translate(${x - width / 2},${y - height / 2})` }, g);
    el('rect', { class: 'frame', width, height, rx: 10, fill, stroke: custom?.outline ?? fill, 'stroke-width': custom?.outline ? 3 : 1.5, 'stroke-dasharray': custom?.dashed ? '6 4' : undefined }, card);
    text(card, `${custom?.badge ?? ''}${clip(node.label, 38)}`, { x: 16, y: node.sub ? 24 : 26, 'font-family': SANS, 'font-size': 14, 'font-weight': 600, fill: ink });
    if (node.sub) text(card, clip(node.sub, 44), { x: 16, y: 42, 'font-family': MONO, 'font-size': 11, fill: ink });
    if (node.notes.length || node.links.length || node.props.length) el('circle', { cx: width - 10, cy: 10, r: 2.5, fill: ink }, card);
    card.addEventListener('click', () => onSelect(node));
  }

  return { element: g, count: doc.nodes.size };
}
