import { test } from 'node:test';
import assert from 'node:assert/strict';
import { THEMES, clean, ink, mix, resolve } from '../src/theme.js';

test('a theme file can only bring colours', () => {
  const choice = clean({ id: 'nope', colours: { canvas: 'url(x)', text: '#aabbcc', extra: '#000000' } });
  assert.deepEqual(choice, { id: 'default', many: true, colours: { text: '#AABBCC' } });
  assert.equal(clean({ id: '__proto__' }).id, 'default');
  assert.equal(clean(null).id, 'default');
});

test('every theme resolves and keeps the default greys', () => {
  for (const id of Object.keys(THEMES)) assert.match(resolve(clean({ id })).canvas, /^#[0-9A-F]{6}$/);
  assert.equal(mix('#FFFFFF', '#000000', 0.09), '#E8E8E8');
  assert.equal(ink('#191919'), '#FFFFFF');
  assert.equal(ink('#5CC83A'), '#000000');
});

test('picked card colours are kept only when all are colours', () => {
  assert.deepEqual(clean({ id: 'mono', tones: ['#123456'] }).tones, ['#123456']);
  assert.equal(resolve(clean({ id: 'mono', tones: ['#123456'] })).tones[0], '#123456');
  assert.equal(clean({ tones: ['#123456', 'url(x)'] }).tones, undefined);
  assert.equal(clean({ tones: [] }).tones, undefined);
});
