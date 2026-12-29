import { C, tone } from './svg.js';

let mermaidPromise;
let serial = 0;

// Sankey and architecture pick their own blues and oranges, so repaint them.
function repaint(svg) {
  // Timeline draws a white axis and brightens its events.
  for (const n of svg.querySelectorAll('.timeline-node, .timeline-node *')) n.style.filter = 'none';
  if (svg.getAttribute('aria-roledescription') === 'timeline') {
    for (const line of svg.querySelectorAll('.lineWrapper line')) line.style.stroke = C.g600;
    for (const head of svg.querySelectorAll('marker path')) head.style.fill = C.g600;
  }
  [...svg.querySelectorAll('.nodes .node rect, .node > rect[data-sankey]')]
    .filter((r) => !r.style.fill) // boxes painted above keep their own text colour
    .forEach((r, i) => (r.style.fill = tone(i)[0]));
  for (const icon of svg.querySelectorAll('[style*="#087ebf" i], [fill="#087ebf" i]')) icon.style.fill = '#191919';
}

// Colours go inline so they survive export.
function colour(svg) {
  const paint = (shapes, labels, i) => {
    const [fill, ink] = tone(i);
    for (const s of shapes) Object.assign(s.style, { fill, stroke: fill });
    for (const t of labels) t.style.fill = ink;
  };
  // ER tables keep their rows readable: the colour goes on the name and the lines.
  const table = (node, i) => {
    const [fill, ink] = tone(i);
    Object.assign(node.querySelector('.outer-path').style, { fill, stroke: fill });
    for (const r of node.querySelectorAll('[class^="row-rect"] rect, [class^="row-rect"] path')) Object.assign(r.style, { fill: C.white, stroke: 'none' });
    for (const d of node.querySelectorAll('.divider, .divider path')) Object.assign(d.style, { fill: 'none', stroke: C.g300 });
    for (const t of node.querySelectorAll('text, tspan')) t.style.fill = t.closest('[class^="row-rect"]') || t.closest('.attribute-type, .attribute-name, .attribute-keys, .attribute-comment') ? C.black : ink;
  };
  [...svg.querySelectorAll('.node')].forEach((node, i) => {
    const shapes = [...node.querySelectorAll('rect, polygon, circle, ellipse, path')].filter((s) => !s.closest('.label'));
    if (node.querySelector('.divider')) table(node, i);
    else paint(shapes, node.querySelectorAll('text, tspan'), i);
  });
  // Sequence diagrams draw each actor twice, top and bottom, in the same column.
  const boxes = [...svg.querySelectorAll('rect.actor')];
  const middle = (b) => Math.round(Number(b.getAttribute('x')) + Number(b.getAttribute('width')) / 2);
  const columns = [...new Set(boxes.map(middle))].sort((a, b) => a - b);
  const labels = [...svg.querySelectorAll('text.actor')];
  columns.forEach((x, i) => {
    const mine = labels.filter((t) => Math.abs(Number(t.getAttribute('x')) - x) < 2);
    paint(boxes.filter((b) => middle(b) === x), mine.flatMap((t) => [t, ...t.querySelectorAll('tspan')]), i);
  });
}

// Mermaid reads colours once, so a new theme sets it up again.
export function resetMermaid() {
  mermaidPromise = undefined;
}

function load() {
  mermaidPromise ??= import('mermaid').then(({ default: mermaid }) => {
    const pies = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`pie${i + 1}`, tone(i)[0]]));
    // Charts, mind maps and boards take their colours from numbered scales.
    const scales = {};
    for (let i = 0; i < 12; i++) {
      const [fill, ink] = tone(i);
      Object.assign(scales, { [`cScale${i}`]: fill, [`cScaleInv${i}`]: ink, [`cScaleLabel${i}`]: ink, [`cScalePeer${i}`]: fill });
    }
    for (let i = 0; i < 8; i++) Object.assign(scales, { [`git${i}`]: tone(i)[0], [`gitBranchLabel${i}`]: tone(i)[1], [`fillType${i}`]: tone(i * 2)[0] });
    const actors = Array.from({ length: 6 }, (_, i) => tone(i)[0]);

    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      // Plain SVG labels, so PNG export does not taint the canvas.
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      journey: { actorColours: actors, sectionFills: actors, sectionColours: [C.black] },
      sankey: { linkColor: C.g400 },
      theme: 'base',
      fontFamily: "'Inter Tight', system-ui, sans-serif",
      themeVariables: {
        background: C.oat,
        primaryColor: C.white,
        primaryTextColor: C.black,
        primaryBorderColor: C.g400,
        secondaryColor: C.g200,
        tertiaryColor: C.oat,
        lineColor: C.g600,
        textColor: C.black,
        noteBkgColor: C.g200,
        noteBorderColor: C.g400,
        ...pies,
        ...scales,
        xyChart: { backgroundColor: C.oat, plotColorPalette: [C.green, '#191919', C.g600, '#8CD875', C.g400].join(',') },
      },
    });
    return mermaid;
  });
  return mermaidPromise;
}

// Only flowcharts and state diagrams have a direction to flip.
export function mermaidDirection(source) {
  const flow = source.match(/^[ \t]*(?:flowchart|graph)(?:-elk)?[ \t]+(TB|TD|BT|LR|RL)\b/m);
  if (flow) return /LR|RL/.test(flow[1]) ? 'right' : 'down';
  if (/^[ \t]*(flowchart|graph)\b/m.test(source)) return 'down';
  if (/^[ \t]*stateDiagram/m.test(source)) return /^[ \t]*direction[ \t]+(LR|RL)/m.test(source) ? 'right' : 'down';
  return null;
}

// Changes the drawing only. The text in the editor stays as written.
export function turnMermaid(source, direction) {
  if (!direction || !mermaidDirection(source)) return source;
  const code = direction === 'down' ? 'TB' : 'LR';
  if (/^[ \t]*stateDiagram/m.test(source)) {
    const plain = source.replace(/^[ \t]*direction[ \t]+\w+[ \t]*$/m, '');
    return plain.replace(/^([ \t]*stateDiagram(-v2)?.*)$/m, `$1\ndirection ${code}`);
  }
  return source.replace(/^([ \t]*(?:flowchart|graph)(?:-elk)?)([ \t]+(?:TB|TD|BT|LR|RL)\b)?/m, `$1 ${code}`);
}

export async function renderMermaid(source) {
  const mermaid = await load();
  const id = `mm${serial++}`;
  try {
    const { svg } = await mermaid.render(id, source);
    const holder = document.createElement('div');
    holder.innerHTML = svg;
    const element = holder.querySelector('svg');
    const [, , width, height] = element.getAttribute('viewBox').split(/[\s,]+/).map(Number);
    element.setAttribute('width', width);
    element.setAttribute('height', height);
    element.style.maxWidth = 'none';
    colour(element);
    repaint(element);
    return { element, width, height };
  } finally {
    // Mermaid leaves its scratch element behind when rendering fails.
    document.getElementById(`d${id}`)?.remove();
  }
}
