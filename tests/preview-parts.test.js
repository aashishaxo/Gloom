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
