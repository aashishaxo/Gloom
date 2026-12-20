'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowed, HidLink } = require('../src/hid.js');
const orcus = require('../src/drivers/cosmicbyte-orcus.js');
const { FakeDevice } = require('./fake-device.js');

const fixtures = require('./fixtures/orcus-lighting.json');
const hex = (n, width) => n.toString(16).padStart(width, '0');
const allowed = (data) => isAllowed(orcus.rules, { kind: 'feature', reportId: 7, data: Uint8Array.from(data) });

test('lightingBytes matches every recorded upload', () => {
  assert.equal(fixtures.length, 70);
  for (const f of fixtures) {
    const got = Object.fromEntries([...orcus.lightingBytes(f.settings)].map(([a, v]) => ['0x' + hex(a, 4), hex(v, 2)]));
    assert.deepEqual(got, f.bytes, f.note);
  }
});

test('effects follow the app menu, with the controls the app shows', () => {
  assert.deepEqual(orcus.effects.map((e) => e.name), ['DPI Breathing Effect', 'Cycle Breathing Effect', 'Light On',
    'Flowing Water Effect', 'Mono Water Effect', 'Comet Streak', 'Neon', 'Ambilight', 'Flicker', 'Star Trek', 'Ripple',
    'Enraptured', 'Button Response', 'LED Off']);
  assert.deepEqual(orcus.effects.map((e) => e.value), [...Array(14).keys()]);
  const flowing = orcus.effects[3];
  assert.deepEqual(flowing.controls, { brightness: true, speed: true, colours: true, symmetry: true, direction: [0, 1, 2, 3] });
  assert.deepEqual(orcus.effects[4].controls.direction, [0, 1, 2]);
  assert.deepEqual(orcus.effects[10].controls, { brightness: false, speed: true, colours: false, symmetry: false, direction: [0, 1] });
  assert.deepEqual(orcus.effects[13].controls, { brightness: false, speed: false, colours: false, symmetry: false, direction: [] });
  assert.equal(orcus.effects[12].buttonResponse, true);
});

test('defaults are the factory lighting', () => {
  assert.deepEqual(orcus.defaults, {
    effect: 7, brightness: 2, speed: 3,
    colours: [[15, 14, 0], [0, 7, 15], [15, 0, 7], [0, 15, 4], [15, 0, 0], [0, 15, 15], [7, 0, 15]],
    colourOn: 127, symmetry: 0, direction: 0,
  });
  assert.deepEqual(orcus.ranges, { brightness: [0, 6], speed: [0, 5] });
  assert.equal(orcus.swatches.length, 10);
});

test('chunks splits runs at 8-byte boundaries and at gaps', () => {
  const m = new Map([[0x1c, 1], [0x1d, 2], [0x1e, 3], [0x1f, 4], [0x20, 5], [0x33, 6]]);
  assert.deepEqual(orcus.chunks(m), [{ base: 0x1c, values: [1, 2, 3, 4] }, { base: 0x20, values: [5] }, { base: 0x33, values: [6] }]);
});

test('savePackets keeps the app frame and every packet passes the rules', () => {
  const p = orcus.savePackets(orcus.defaults).map((d) => Array.from(d));
  assert.deepEqual(p.slice(0, 3), [[0x18, 0x03, 0x00, 0x01, 0x00, 0x03, 0x00], [0x18, 0x09, 0x00, 0x01, 0x00, 0x00, 0x00],
    [0x18, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00]]);
  assert.deepEqual(p.at(-2), [0x18, 0x10, 0, 0, 0, 0, 0]);
  assert.deepEqual(p.at(-1), [0x18, 0x00, 0, 0, 0, 0, 0]);
  // The effect byte chunk: two loads (0x1c, 0x1d), the write and the 00 after it.
  assert.deepEqual(p.slice(3, 7), [[0x18, 0x03, 0x00, 0x1c, 0x00, 0xf3, 0x01], [0x18, 0x03, 0x01, 0x1c, 0x00, 0xff, 0x01],
    [0x18, 0x09, 0x00, 0x1c, 0x00, 0x00, 0x01], [0x18, 0x00, 0x00, 0x1c, 0x00, 0x00, 0x00]]);
  for (const d of p) assert.equal(allowed(d), true, d.map((b) => hex(b, 2)).join(' '));
});

test('rules block a write to a non-lighting address', () => {
  assert.equal(allowed([0x18, 0x03, 0x00, 0x08, 0x00, 0x21, 0x07]), false); // 0x0008: button block
  assert.equal(allowed([0x18, 0x03, 0x00, 0x1e, 0x00, 0x01, 0x00]), false); // 0x001e: polling rate
  assert.equal(allowed([0x18, 0x09, 0x00, 0x18, 0x00, 0x00, 0x07]), false); // whole 0x0018 block
});

test('rules block a lighting write that would change a DPI colour or a recorded constant', () => {
  assert.equal(allowed([0x18, 0x03, 0x00, 0x20, 0x00, 0xf0, 0x00]), true); // colour 1 red, DPI 1 red kept at 0
  assert.equal(allowed([0x18, 0x03, 0x00, 0x20, 0x00, 0xff, 0x00]), false); // DPI 1 red changed
  assert.equal(allowed([0x18, 0x03, 0x00, 0x33, 0x00, 0x80, 0x00]), false); // 0x33 low bits must stay 0x7f
});

test('normalize falls back per field and clamps', () => {
  assert.deepEqual(orcus.normalize(null), orcus.defaults);
  assert.equal(orcus.normalize({ ...orcus.defaults, brightness: 999 }).brightness, 6);
  assert.equal(orcus.normalize({ ...orcus.defaults, speed: -3 }).speed, 0);
  assert.deepEqual(orcus.normalize({ ...orcus.defaults, colours: 'x' }).colours, orcus.defaults.colours);
  assert.equal(orcus.normalize({ ...orcus.defaults, effect: 14 }).effect, orcus.defaults.effect);
  assert.equal(orcus.normalize({ ...orcus.defaults, direction: 4 }).direction, 0);
});

test('normalize never leaves all seven colours unticked (the app was never seen sending that)', () => {
  assert.equal(orcus.normalize({ ...orcus.defaults, colourOn: 0 }).colourOn, orcus.defaults.colourOn);
  assert.equal(orcus.normalize({ ...orcus.defaults, colourOn: 1 }).colourOn, 1);
  assert.equal(allowed([0x18, 0x03, 1, 0x1C, 0x00, 0x80, 1]), false); // 0x1D with no colour ticked
  assert.equal(allowed([0x18, 0x03, 1, 0x1C, 0x00, 0xFF, 1]), true);
});

test('apply reads first, paces writes and reports how far an interrupted save got', async () => {
  const fake = new FakeDevice();
  const link = new HidLink(fake, { rules: orcus.rules });
  await link.open();
  const waits = [];
  await orcus.apply(link, orcus.defaults, { sleep: async (ms) => waits.push(ms) });
  assert.equal(fake.sent[0].kind, 'feature-read');
  const packets = orcus.savePackets(orcus.defaults);
  assert.equal(fake.sent.length, packets.length + 1);
  assert.deepEqual(waits, packets.filter((d) => d[1] === 0x09).map(() => 20));
  fake.sent.length = 0;
  fake.onSend = () => { if (fake.sent.length === 4) throw new Error('unplugged'); };
  await assert.rejects(orcus.apply(link, orcus.defaults, { sleep: async () => {} }), (e) => e.sentCount === 2 && /unplugged/.test(e.message));
});
