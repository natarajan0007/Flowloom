// Themes. Renderers read C and TONES, the page reads CSS variables, and this sets both.
// Built in themes use green, black, white and greys. People pick any other colour themselves.
import { C, TONES } from './render/svg.js';

export const FIELDS = [
  ['canvas', 'Canvas'], ['card', 'Card'], ['header', 'Header'], ['text', 'Text'], ['key', 'Key'], ['line', 'Line'],
  ['accent', 'Accent'], ['number', 'Number'], ['yes', 'True'], ['no', 'False'], ['nil', 'Null'],
];

const BRIGHT = ['#5CC83A', '#191919', '#BEE9B0', '#454545', '#8CD875', '#B9B9B9', '#DEF4D8', '#747474'];
const NIGHT = ['#5CC83A', '#D1D1D1', '#2F6A1F', '#5D5D5D', '#BEE9B0', '#8B8B8B', '#8CD875', '#454545'];

const light = (name, over) => ({
  name, dark: false, many: true, tones: BRIGHT,
  canvas: '#F8F6F1', card: '#FFFFFF', header: '#E8E8E8', text: '#000000', key: '#5D5D5D', line: '#8B8B8B',
  accent: '#5CC83A', number: '#454545', yes: '#2F6A1F', no: '#000000', nil: '#8B8B8B', ...over,
});
const dark = (name, over) => ({
  name, dark: true, many: true, tones: NIGHT,
  canvas: '#191919', card: '#000000', header: '#454545', text: '#F8F6F1', key: '#B9B9B9', line: '#8B8B8B',
  accent: '#5CC83A', number: '#D1D1D1', yes: '#8CD875', no: '#FFFFFF', nil: '#747474', ...over,
});

export const THEMES = {
  default: light('Default'),
  mono: light('Mono', { canvas: '#FFFFFF', header: '#000000', tones: ['#000000', '#FFFFFF', '#454545', '#E8E8E8', '#8B8B8B', '#D1D1D1'] }),
  stone: light('Stone', { canvas: '#E8E8E8', header: '#D1D1D1', tones: ['#FFFFFF', '#454545', '#D1D1D1', '#747474', '#B9B9B9', '#191919'] }),
  leaf: light('Leaf', { canvas: '#DEF4D8', header: '#BEE9B0', tones: ['#5CC83A', '#BEE9B0', '#2F6A1F', '#8CD875', '#FFFFFF', '#191919'] }),
  charcoal: dark('Charcoal'),
  black: dark('Black', { canvas: '#000000', card: '#191919' }),
  slate: dark('Slate', { canvas: '#454545', card: '#191919', header: '#5D5D5D', line: '#B9B9B9', nil: '#8B8B8B' }),
  forest: dark('Forest', { canvas: '#0E2109', card: '#193A12', header: '#2F6A1F', key: '#BEE9B0', line: '#8CD875', tones: ['#5CC83A', '#2F6A1F', '#BEE9B0', '#23511A', '#8CD875', '#DEF4D8'] }),
};

const HEX = /^#[0-9a-f]{6}$/i;
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
// A colour part of the way from a to b.
export const mix = (a, b, t) => {
  const to = channels(b);
  return `#${channels(a).map((v, i) => Math.round(v + (to[i] - v) * t).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
};
// Black or white, whichever reads better on the colour.
export const ink = (hex) => {
  const [r, g, b] = channels(hex);
  return r * 0.299 + g * 0.587 + b * 0.114 > 140 ? '#000000' : '#FFFFFF';
};

// A saved or imported choice. Anything unexpected is dropped, so only colours get through.
export function clean(choice) {
  const id = Object.hasOwn(THEMES, choice?.id) ? choice.id : 'default';
  const colours = {};
  for (const [key] of FIELDS) if (HEX.test(choice?.colours?.[key] ?? '')) colours[key] = choice.colours[key].toUpperCase();
  const out = { id, many: choice?.many !== false, colours };
  // Card colours someone picked themselves. All of them must be colours.
  const tones = choice?.tones;
  if (Array.isArray(tones) && tones.length && tones.length <= 8 && tones.every((c) => HEX.test(c))) out.tones = tones.map((c) => c.toUpperCase());
  return out;
}

export const resolve = (choice) => ({ ...THEMES[choice.id], ...choice.colours, ...(choice.tones && { tones: choice.tones }), many: choice.many });

export function applyTheme(choice, root = document.documentElement) {
  const t = resolve(choice);
  const shade = (amount) => mix(t.card, t.text, amount);
  Object.assign(C, {
    oat: t.canvas, white: t.card, black: t.text, green: t.accent,
    g200: shade(0.09), g300: shade(0.18), g400: shade(0.275), g600: t.line, g800: t.key, g900: shade(0.73),
    number: t.number, yes: t.yes, no: t.no, nil: t.nil,
  });
  const fills = t.many ? t.tones : [t.header];
  TONES.splice(0, TONES.length, ...fills.map((fill) => [fill, ink(fill)]));
  for (const name of ['oat', 'white', 'black', 'green', 'g200', 'g300', 'g600', 'g800']) root.style.setProperty(`--${name}`, C[name]);
  root.style.colorScheme = t.dark ? 'dark' : 'light';
  return t;
}
