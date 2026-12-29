// All diagram motion. Uses the Web Animations API, so SVG attributes stay clean for export.
import { C, el } from './render/svg.js';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
export const still = () => reduced.matches;

const EASE = 'cubic-bezier(.2,.8,.2,1)';
const POP = 'cubic-bezier(.3,1.5,.5,1)';
const BUILD_MS = 900; // how long the left to right wave takes
const HEAVY = 300; // above this many cards, only fade

const run = (node, frames, options) => node.animate(frames, { duration: 450, easing: EASE, fill: 'backwards', ...options });

const position = (node) => {
  const m = node.getAttribute('transform')?.match(/translate\(([-\d.]+)[, ]+([-\d.]+)\)/);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
};
const at = (p, dx = 0, dy = 0) => `translate(${p.x + dx}px, ${p.y + dy}px)`;

export function createMotion() {
  let seen = new Map(); // card key -> last position and text
  let links = new Set();

  const draw = (path, delay, duration = 600) => {
    // Dashed lines keep their pattern, so they only fade.
    if (path.getAttribute('stroke-dasharray')) return run(path, [{ opacity: 0 }, { opacity: 1 }], { delay, duration });
    const length = path.getTotalLength();
    run(path, [
      { strokeDasharray: `${length} ${length}`, strokeDashoffset: length, markerEnd: 'none' },
      { strokeDasharray: `${length} ${length}`, strokeDashoffset: 0, markerEnd: 'none' },
    ], { delay, duration });
  };

  // Green dots that travel along an edge.
  const flow = (path, delay) => {
    const d = path.getAttribute('d') ?? `M${path.getAttribute('x1')},${path.getAttribute('y1')} L${path.getAttribute('x2')},${path.getAttribute('y2')}`;
    const dots = el('path', { d, class: 'flow', fill: 'none' });
    path.after(dots);
    run(dots, [{ opacity: 0 }, { opacity: 1 }], { delay, duration: 400 });
  };

  const own = (stage, replay, down) => {
    const cards = [...stage.querySelectorAll('.card')];
    const heavy = cards.length > HEAVY;
    const spots = cards.map(position);
    const fresh = replay || !seen.size;
    const xs = spots.map((p) => p.x);
    const ys = spots.map((p) => p.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const spanX = Math.max(1, Math.max(...xs) - minX);
    const spanY = Math.max(1, Math.max(...ys) - minY);
    const next = new Map();
    const delays = new Map();
    let added = 0;

    cards.forEach((card, i) => {
      const key = card.dataset.key;
      const p = spots[i];
      const before = fresh ? null : seen.get(key);
      next.set(key, { ...p, text: card.textContent });
      let delay = 0;
      if (!before) {
        // The wave follows the direction of the diagram.
        const [ahead, side] = [(p.x - minX) / spanX, (p.y - minY) / spanY];
        delay = fresh ? (down ? side : ahead) * BUILD_MS + (down ? ahead : side) * 250 : Math.min(added++ * 50, 500);
        if (heavy) run(card, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
        else run(card, [{ opacity: 0, transform: at(p, -28, 8) }, { opacity: 1, transform: at(p) }], { delay, duration: 520, easing: POP });
      } else if (!heavy && (before.x !== p.x || before.y !== p.y)) {
        run(card, [{ transform: at(before) }, { transform: at(p) }], { duration: 500 });
      }
      if (before && before.text !== card.textContent) {
        run(card.querySelector('.frame'), [{ stroke: C.black, strokeWidth: 6, offset: 0 }], { duration: 1100 });
      }
      delays.set(key, delay);
    });

    // Group boxes settle in behind the cards.
    if (fresh) stage.querySelectorAll('.group').forEach((g, i) => run(g, [{ opacity: 0 }, { opacity: 1 }], { delay: i * 120, duration: 600 }));

    const nextLinks = new Set();
    for (const path of [...stage.querySelectorAll('.edge')]) {
      const holder = path.closest('.link') ?? path;
      const key = holder.dataset.key;
      nextLinks.add(key);
      const isNew = fresh || !links.has(key);
      const delay = isNew ? Math.max(0, (delays.get(holder.dataset.to) ?? 0) - 120) : 250;
      if (!heavy) {
        if (isNew) draw(path, delay);
        else run(path, [{ opacity: 0 }, { opacity: 1 }], { delay: 200, duration: 350 });
        flow(path, delay + 500);
      }
      const label = holder.classList.contains('link') ? holder.querySelectorAll('rect, text') : [];
      if (isNew) label.forEach((n) => run(n, [{ opacity: 0 }, { opacity: 1 }], { delay: delay + 400 }));
    }

    seen = next;
    links = nextLinks;
  };

  const mermaid = (stage) => {
    const nodes = [...stage.querySelectorAll('.node, .cluster, .actor, .entity, .pieCircle, .note, .mindmap-node, .task')];
    // Flow, state and ER edges are groups of a line plus arrow heads. Sequence messages are bare lines.
    const groups = [...stage.querySelectorAll('.flowchart-link, .transition, .relationshipLine, .relation')];
    const paths = [
      ...groups.flatMap((g) => (g.tagName === 'g' ? [...g.querySelectorAll(':scope > path:not(.marker)')] : [g])),
      ...stage.querySelectorAll('.messageLine0, .messageLine1'),
    ];
    const step = Math.min(110, 1200 / Math.max(1, nodes.length));
    if (!nodes.length && !paths.length) {
      run(stage.firstElementChild, [{ opacity: 0 }, { opacity: 1 }], { duration: 700 });
      return;
    }
    // Opacity only: Mermaid positions nodes with transforms.
    nodes.forEach((n, i) => run(n, [{ opacity: 0, filter: 'blur(6px)' }, { opacity: 1, filter: 'blur(0)' }], { delay: i * step }));
    paths.forEach((p, i) => {
      const delay = 250 + i * step;
      // Arrow heads land as the line reaches them.
      p.parentNode.querySelectorAll(':scope > .marker').forEach((m) => run(m, [{ opacity: 0 }, { opacity: 1 }], { delay: delay + 500, duration: 200 }));
      if (getComputedStyle(p).strokeDasharray !== 'none') run(p, [{ opacity: 0 }, { opacity: 1 }], { delay });
      else draw(p, delay);
      if (paths.length <= HEAVY) flow(p, delay + 500);
    });
    stage.querySelectorAll('.edgeLabel, .messageText').forEach((n, i) => run(n, [{ opacity: 0 }, { opacity: 1 }], { delay: 500 + i * step }));
  };

  return {
    reset() {
      seen = new Map();
      links = new Set();
    },
    // force: a video export animates even when the screen is set to reduce motion.
    play(stage, type, { replay = false, rebuilt = true, down = false, force = false } = {}) {
      if ((still() && !force) || !stage.firstElementChild) return;
      if (type !== 'mermaid') own(stage, replay, down);
      else if (replay || rebuilt) {
        // Mermaid reuses its SVG, so drop the old dots first.
        stage.querySelectorAll('.flow').forEach((n) => n.remove());
        mermaid(stage);
      }
    },
  };
}
