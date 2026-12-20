'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const layout = require('../src/layout.js');
const fx = require('../src/effects.js');

const key = (x, y) => ({ x, y, w: 1, h: 1 });
const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

test('layout has the 104 keys of a full-size board, inside the board and not overlapping', () => {
  assert.equal(layout.keys.length, 104);
  for (const k of layout.keys) {
    assert.ok(k.x >= 0 && k.y >= 0 && k.x + k.w <= layout.width && k.y + k.h <= layout.height, k.label);
  }
  for (let i = 0; i < layout.keys.length; i++) {
    for (let j = i + 1; j < layout.keys.length; j++) {
      const a = layout.keys[i];
      const b = layout.keys[j];
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert.equal(overlap, false, `${a.label || a.code} overlaps ${b.label || b.code}`);
    }
  }
  const codes = layout.keys.map((k) => k.code).filter(Boolean);
  assert.equal(new Set(codes).size, codes.length);
});

test('every effect draws a colour and an intensity in range, with and without a chosen colour', () => {
  for (let effect = 0; effect <= 15; effect++) {
    for (const colour of [null, [1, 0.3, 0.2]]) {
      for (const t of [0, 0.7, 3.1]) {
        const { rgb, i } = fx.sample(effect, layout.keys[40], t, { colour, speed: 2, presses: [] });
        assert.equal(rgb.length, 3);
        assert.ok(rgb.every((c) => c >= 0 && c <= 1) && i >= 0 && i <= 1, `effect ${effect} t ${t}`);
      }
    }
  }
});

// On the keyboard Stream runs left to right and Wave top to bottom, whatever the direction byte.
test('second legends: shifted symbols on the number row, navigation on the numpad, none on letters', () => {
  const by = (code) => layout.keys.find((k) => k.code === code);
  assert.equal(by('Digit1').alt, '!');
  assert.equal(by('Slash').alt, '?');
  assert.equal(by('Numpad7').alt, 'Home');
  assert.equal(by('NumpadDecimal').alt, 'Del');
  assert.equal(by('KeyA').alt, undefined);
  assert.equal(layout.keys.filter((k) => k.alt).length, 31);
});

test('the preview runs Stream left to right', () => {
  const ctx = { colour: null, speed: 2, presses: [] };
  const later = (2.3 / 23) / (fx.RATE[2] * 0.35); // time for the pattern to travel 2.3 keys
  assert.ok(close(fx.sample(5, key(4.3, 2), 1 + later, ctx).rgb, fx.sample(5, key(2, 2), 1, ctx).rgb));
});

test('the preview runs Wave top to bottom', () => {
  const ctx = { colour: null, speed: 2, presses: [] };
  const later = (0.5 * 2 / 6.25) / (fx.RATE[2] * 0.35); // time for the pattern to travel 2 rows
  assert.ok(close(fx.sample(7, key(5, 3), 1 + later, ctx).rgb, fx.sample(7, key(5, 1), 1, ctx).rgb));
});

// The keyboard numbers keys by grid position, row × 21 + column (the vendor app's device file).
test('every key has a unique grid number, row by row', () => {
  const indexes = layout.keys.map((k) => k.index);
  assert.ok(indexes.every((i) => Number.isInteger(i) && i >= 0 && i < 126), 'grid numbers in 0-125');
  assert.equal(new Set(indexes).size, 104);
  const rows = [...new Set(layout.keys.map((k) => k.y))].sort((a, b) => a - b);
  for (const k of layout.keys) assert.equal(Math.floor(k.index / 21), rows.indexOf(k.y), k.code || k.label);
});

test('grid numbers match the keyboard\'s own', () => {
  const byCode = Object.fromEntries(layout.keys.filter((k) => k.code).map((k) => [k.code, k.index]));
  assert.deepEqual(
    ['Escape', 'F1', 'PrintScreen', 'ScrollLock', 'Pause', 'Backquote', 'Digit1', 'KeyA', 'KeyM', 'NumpadEnter', 'Space', 'Numpad0', 'NumpadDecimal']
      .map((code) => byCode[code]),
    [0, 1, 13, 14, 15, 21, 22, 64, 92, 104, 111, 123, 124]);
});

test('Custom lighting draws each key in its own colour', () => {
  const a = layout.keys.find((k) => k.code === 'KeyA');
  const keys = new Array(126).fill('#000000');
  const draw = (colour) => { keys[64] = colour; return fx.sample(16, a, 0, { colour: null, speed: 2, presses: [], keys }); };
  assert.deepEqual(draw('#ff0000'), { rgb: [1, 0, 0], i: 1 });
  const dim = draw('#800000');
  assert.ok(close(dim.rgb, [1, 0, 0]) && Math.abs(dim.i - 128 / 255) < 1e-9, JSON.stringify(dim));
  assert.equal(draw('#000000').i, 0);
  assert.equal(fx.sample(16, a, 0, { colour: null, speed: 2, presses: [] }).i, 0);
});

// The strip on each effect tile: the number row lit with that effect.
test('an effect strip gives one colour in range per key of the row', () => {
  const row = layout.keys.filter((k) => k.y === 1.25);
  const keys = new Array(126).fill('#336699');
  for (let effect = 0; effect <= 16; effect++) {
    const colours = fx.strip(effect, row, 1.35, { colour: null, speed: 2, keys });
    assert.equal(colours.length, row.length);
    assert.ok(colours.every((c) => c.length === 3 && c.every((v) => v >= 0 && v <= 1)), `effect ${effect}`);
  }
  assert.ok(fx.strip(0, row, 1.35, { colour: null, speed: 2 }).every((c) => c.every((v) => v === 0)), 'Off is dark');
  assert.ok(close(fx.strip(16, row, 1.35, { colour: null, speed: 2, keys })[3], [0x33 / 255, 0x66 / 255, 0x99 / 255]), 'Custom shows the key colours');
});

test('a press effect strip lights the middle key just after its press', () => {
  const row = layout.keys.filter((k) => k.y === 1.25);
  const mid = Math.floor(row.length / 2);
  for (const t of [1.35, 1.35 + 1.6 * 3]) {
    const colours = fx.strip(13, row, t, { colour: [1, 1, 1], speed: 2 });
    assert.ok(colours[mid][0] > 0.5, `middle key lit at t ${t}`);
    assert.ok(colours.every((c, i) => i === mid || c[0] === 0), `only the middle key at t ${t}`);
  }
});
