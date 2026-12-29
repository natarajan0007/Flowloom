// Brand colours only. Presentation attributes keep exported files self contained.
export const C = {
  black: '#000000',
  white: '#FFFFFF',
  oat: '#F8F6F1',
  green: '#5CC83A',
  g900: '#454545',
  g800: '#5D5D5D',
  g600: '#8B8B8B',
  g400: '#B9B9B9',
  g300: '#D1D1D1',
  g200: '#E8E8E8',
};

// Node colours: brand green and its tints, plus greys. Neighbours in the list contrast.
export const TONES = [
  ['#5CC83A', C.black],
  ['#191919', C.white],
  ['#BEE9B0', C.black],
  ['#454545', C.white],
  ['#8CD875', C.black],
  ['#B9B9B9', C.black],
  ['#DEF4D8', C.black],
  ['#747474', C.white],
];
export const tone = (i) => TONES[i % TONES.length];

export const SANS = "'Inter Tight', system-ui, sans-serif";
export const MONO = "'Source Code Pro', ui-monospace, monospace";

export function el(name, attrs = {}, parent) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) node.setAttribute(k, v);
  parent?.appendChild(node);
  return node;
}

export function text(parent, content, attrs) {
  const node = el('text', attrs, parent);
  node.textContent = content;
  return node;
}

// Made on first use, so tests can load this file without a page.
let ctx;
export function measure(content, size, family, weight = 400) {
  ctx ??= document.createElement('canvas').getContext('2d');
  ctx.font = `${weight} ${size}px ${family}`;
  return ctx.measureText(content).width;
}

export function clip(content, max) {
  const flat = String(content).replace(/\s+/g, ' ');
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}
