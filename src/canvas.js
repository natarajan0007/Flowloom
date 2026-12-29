// Pan, zoom, fit, search and export for whatever SVG is on the canvas.
import { C, el } from './render/svg.js';
import { still } from './motion.js';

const MIN = 0.05;
const MAX = 4;
const PAD = 24;

export function createCanvas(viewport) {
  const stage = document.createElement('div');
  stage.className = 'stage';
  viewport.appendChild(stage);

  let view = { x: 0, y: 0, k: 1 };
  let svg = null;
  let box = { width: 0, height: 0 };
  let onZoom = () => {};
  let hits = [];
  let hit = -1;
  let onMove = null;
  let last = { ...view };

  const apply = (silent = false) => {
    stage.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
    viewport.style.backgroundSize = `${18 * view.k}px ${18 * view.k}px`;
    viewport.style.backgroundPosition = `${view.x}px ${view.y}px`;
    onZoom(view.k);
    const previous = last;
    last = { ...view };
    if (!silent) onMove?.(view, previous);
  };

  // Glide to a new view. Any direct input cancels it.
  let frame = 0;
  const stop = () => cancelAnimationFrame(frame);
  const glide = (to, duration = 420) => {
    stop();
    if (still() || document.hidden) {
      view = to;
      return apply();
    }
    const from = { ...view };
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      const e = 1 - (1 - t) ** 3;
      view = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e };
      apply();
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };

  const zoomAt = (factor, cx = viewport.clientWidth / 2, cy = viewport.clientHeight / 2, smooth = false) => {
    const k = Math.min(MAX, Math.max(MIN, view.k * factor));
    const to = { x: cx - ((cx - view.x) / view.k) * k, y: cy - ((cy - view.y) / view.k) * k, k };
    if (smooth) return glide(to, 260);
    stop();
    view = to;
    apply();
  };

  const fit = (smooth = false) => {
    if (!svg) return;
    const w = viewport.clientWidth;
    const h = viewport.clientHeight;
    const k = Math.max(MIN, Math.min(1.25, (w - 80) / box.width, (h - 140) / box.height));
    const to = { x: (w - box.width * k) / 2, y: (h - box.height * k) / 2, k };
    if (smooth) return glide(to);
    stop();
    view = to;
    apply();
  };

  // Accepts a full <svg> (mermaid) or a <g> (our renderers).
  const show = (element) => {
    clearSearch();
    stage.replaceChildren();
    if (!element) {
      svg = null;
      return;
    }
    if (element.tagName.toLowerCase() === 'svg') {
      svg = element;
      stage.appendChild(svg);
      box = { width: Number(svg.getAttribute('width')), height: Number(svg.getAttribute('height')) };
    } else {
      svg = el('svg');
      svg.appendChild(element);
      stage.appendChild(svg);
      const bb = element.getBBox();
      box = { width: bb.width + PAD * 2, height: bb.height + PAD * 2 };
      svg.setAttribute('viewBox', `${bb.x - PAD} ${bb.y - PAD} ${box.width} ${box.height}`);
      svg.setAttribute('width', box.width);
      svg.setAttribute('height', box.height);
    }
  };

  const anchor = (selector) => {
    const node = stage.querySelector(selector);
    if (!node) return null;
    const a = node.getBoundingClientRect();
    const b = viewport.getBoundingClientRect();
    return { x: a.left - b.left, y: a.top - b.top };
  };

  const centerOn = (node) => {
    const a = node.getBoundingClientRect();
    const b = viewport.getBoundingClientRect();
    // Work out the target at the final zoom, then glide there in one move.
    const k = Math.max(1, view.k);
    const px = (a.left + a.width / 2 - b.left - view.x) / view.k;
    const py = (a.top + a.height / 2 - b.top - view.y) / view.k;
    glide({ x: b.width / 2 - px * k, y: b.height / 2 - py * k, k });
  };

  function clearSearch() {
    for (const n of hits) n.classList.remove('found', 'current');
    hits = [];
    hit = -1;
  }

  const search = (query) => {
    clearSearch();
    const q = query.trim().toLowerCase();
    if (!q || !svg) return 0;
    hits = [...svg.querySelectorAll('text')].filter((t) => t.textContent.toLowerCase().includes(q));
    for (const n of hits) n.classList.add('found');
    return hits.length;
  };

  const step = (dir) => {
    if (!hits.length) return 0;
    hits[hit]?.classList.remove('current');
    hit = (hit + dir + hits.length) % hits.length;
    hits[hit].classList.add('current');
    centerOn(hits[hit]);
    return hit + 1;
  };

  let drag = null;
  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.overlay')) return;
    stop();
    drag = { x: e.clientX - view.x, y: e.clientY - view.y, sx: e.clientX, sy: e.clientY, moved: false };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
    drag.moved = true;
    viewport.classList.add('dragging');
    view.x = e.clientX - drag.x;
    view.y = e.clientY - drag.y;
    apply();
  });
  let dragged = false;
  window.addEventListener('pointerup', () => {
    dragged = Boolean(drag?.moved);
    drag = null;
    viewport.classList.remove('dragging');
  });
  // A drag that ends on a card must not count as a click.
  viewport.addEventListener('click', (e) => {
    if (dragged) e.stopPropagation();
    dragged = false;
  }, true);

  viewport.addEventListener('wheel', (e) => {
    if (e.target.closest('.overlay')) return;
    e.preventDefault();
    stop();
    const b = viewport.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.006), e.clientX - b.left, e.clientY - b.top);
    else {
      view.x -= e.deltaX;
      view.y -= e.deltaY;
      apply();
    }
  }, { passive: false });

  return {
    stage,
    show,
    fit,
    anchor,
    search,
    step,
    zoomBy: (f) => zoomAt(f, undefined, undefined, true),
    keepAt(selector, before) {
      const after = anchor(selector);
      if (!before || !after) return apply();
      view.x += before.x - after.x;
      view.y += before.y - after.y;
      apply();
    },
    refresh: apply,
    onZoom: (fn) => (onZoom = fn),
    onMove: (fn) => (onMove = fn),
    // Repeat another board's pan or zoom here, without echoing it back.
    follow(next, previous) {
      const ratio = next.k / previous.k;
      view = { x: ratio * view.x + next.x - ratio * previous.x, y: ratio * view.y + next.y - ratio * previous.y, k: view.k * ratio };
      apply(true);
    },
    hasContent: () => Boolean(svg),
    // Between screen and diagram positions, for other people's pointers.
    toLocal(clientX, clientY) {
      const b = viewport.getBoundingClientRect();
      return { x: (clientX - b.left - view.x) / view.k, y: (clientY - b.top - view.y) / view.k };
    },
    toScreen: (x, y) => ({ x: view.x + x * view.k, y: view.y + y * view.k }),
    query: (selector) => stage.querySelectorAll(selector),
    exportSvg: () => buildExport(svg, box),
  };
}

let fontCss;
async function fonts() {
  fontCss ??= (async () => {
    const face = async (family, file) => {
      const blob = await (await fetch(`/fonts/${file}`)).blob();
      const url = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(blob);
      });
      return `@font-face{font-family:'${family}';src:url(${url}) format('truetype');font-weight:100 900;}`;
    };
    return (await face('Inter Tight', 'InterTight-variable.ttf')) + (await face('Source Code Pro', 'SourceCodePro-variable.ttf'));
  })();
  return fontCss;
}

async function buildExport(svg, box) {
  if (!svg) return null;
  const copy = svg.cloneNode(true);
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', box.width);
  copy.setAttribute('height', box.height);
  // Mermaid keeps its theme as CSS variables in the root style, so leave it.
  for (const n of copy.querySelectorAll('.flow')) n.remove();
  for (const n of copy.querySelectorAll('.found, .current, .selected')) n.classList.remove('found', 'current', 'selected');

  const [x, y, w, h] = copy.getAttribute('viewBox').split(/[\s,]+/).map(Number);
  const bg = el('rect', { x, y, width: w, height: h, fill: C.oat });
  copy.insertBefore(bg, copy.firstChild);
  const style = el('style');
  style.textContent = await fonts();
  copy.insertBefore(style, copy.firstChild);
  return { markup: new XMLSerializer().serializeToString(copy), ...box };
}

export async function toImage({ markup, width, height }, type = 'image/png') {
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  await image.decode();
  // Browsers refuse very large canvases, so lower the scale for big diagrams.
  const scale = Math.min(2, 12000 / width, 12000 / height, Math.sqrt(80e6 / (width * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.drawImage(image, 0, 0, width, height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image export failed'))), type, 0.92));
}
