'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const orcus = require('../src/drivers/cosmicbyte-orcus.js');
const fs = require('node:fs');
const path = require('node:path');
const { toLevel, fromLevel, loadSaved, rememberSaved, saveMessage, disconnectMessage, hasSettingsCollection } = require('../src/mouse.js');

const memoryStorage = () => {
  const store = new Map();
  return {
    store,
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
};

test('toLevel snaps to the 16 levels the mouse stores', () => {
  assert.deepEqual(toLevel('#808080'), [8, 8, 8]);
  assert.equal(fromLevel([8, 8, 8]), '#888888');
  assert.deepEqual(toLevel('#ffffff'), [15, 15, 15]);
  assert.deepEqual(toLevel('#0f1f20'), [0, 1, 2]); // rounded down, as the Cosmic Byte app does (v >> 4)
});

test('loadSaved falls back to the factory lighting', () => {
  const storage = memoryStorage();
  assert.deepEqual(loadSaved(storage), { settings: orcus.defaults, fromGloom: false });
  storage.store.set('gloom.orcus.lighting', '{not json');
  assert.deepEqual(loadSaved(storage), { settings: orcus.defaults, fromGloom: false });
  rememberSaved(storage, { ...orcus.defaults, brightness: orcus.ranges.brightness[0] });
  assert.equal(loadSaved(storage).fromGloom, true);
  assert.equal(loadSaved(storage).settings.brightness, 0);
});

// Until 2026-12-20 the project was called ICTUS and kept the last save under ictus.orcus.lighting.
test('a save kept under the old name moves to the new one, and the old key goes', () => {
  const storage = memoryStorage();
  storage.store.set('ictus.orcus.lighting', JSON.stringify({ ...orcus.defaults, brightness: 0 }));
  const { settings, fromGloom } = loadSaved(storage);
  assert.equal(fromGloom, true);
  assert.equal(settings.brightness, 0);
  assert.equal(storage.store.has('ictus.orcus.lighting'), false);
  assert.equal(JSON.parse(storage.store.get('gloom.orcus.lighting')).brightness, 0);

  storage.store.set('ictus.orcus.lighting', JSON.stringify({ ...orcus.defaults, brightness: 3 }));
  assert.equal(loadSaved(storage).settings.brightness, 0, 'a save under the new name wins');
  assert.equal(storage.store.has('ictus.orcus.lighting'), false);
});

test('loadSaved replaces only the fields that are missing or out of range', () => {
  const storage = memoryStorage();
  storage.store.set('gloom.orcus.lighting', JSON.stringify({ effect: 99, brightness: 3, speed: 'fast', colours: [[1, 2, 3]] }));
  const { settings, fromGloom } = loadSaved(storage);
  assert.equal(fromGloom, true);
  assert.equal(settings.effect, orcus.defaults.effect);
  assert.equal(settings.brightness, 3);
  assert.equal(settings.speed, orcus.defaults.speed);
  assert.deepEqual(settings.colours, orcus.defaults.colours);
  const throwing = { getItem() { throw new Error('storage blocked'); }, setItem() { throw new Error('storage blocked'); } };
  assert.deepEqual(loadSaved(throwing), { settings: orcus.defaults, fromGloom: false });
  assert.doesNotThrow(() => rememberSaved(throwing, orcus.defaults));
});

test('saveMessage names an interrupted save', () => {
  const error = Object.assign(new Error('unplugged'), { sentCount: 5 });
  assert.match(saveMessage({ error, total: 40 }), /interrupted.*save again/i);
  assert.match(saveMessage({ error, total: 40 }), /5 of 40/);
  assert.match(saveMessage({ total: 40 }), /saved/i);
});

test('saveMessage tells an unplugged mouse to reconnect before saving again', () => {
  const error = Object.assign(new Error('unplugged'), { sentCount: 10 });
  const message = saveMessage({ error, total: 43, unplugged: true });
  assert.match(message, /interrupted after 10 of 43/i);
  assert.match(message, /plug it back in, connect and save again\.$/i);
});

test('saveMessage says nothing was written when the save failed before the first packet', () => {
  const error = Object.assign(new Error('device not open'), { sentCount: 0 });
  const message = saveMessage({ error, total: 43 });
  assert.match(message, /not saved/i);
  assert.match(message, /device not open/);
  assert.doesNotMatch(message, /interrupted/i);
});

test('hasSettingsCollection accepts only the 0xFF01/1 collection', () => {
  assert.equal(hasSettingsCollection({ collections: [{ usagePage: 0x000C, usage: 1 }, { usagePage: 0xFF01, usage: 1 }] }, orcus.match), true);
  assert.equal(hasSettingsCollection({ collections: [{ usagePage: 0xFF00, usage: 1 }] }, orcus.match), false);
});

test('an unplug after a failed save still reports the interrupted save', () => {
  // Windows usually rejects the write before the disconnect event arrives
  const error = Object.assign(new Error('write failed'), { sentCount: 12 });
  assert.match(disconnectMessage({ error, total: 43 }), /interrupted after 12 of 43.*plug it back in, connect and save again\.$/i);
  assert.equal(disconnectMessage(null), 'Mouse disconnected. Plug it back in and connect again.');
});

test('the page says outside the bytes panel that saves reset the DPI stage colours', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'mouse.html'), 'utf8');
  const visible = html.replace(/<details[\s\S]*?<\/details>/, '');
  assert.match(visible, /DPI stage colours go back to the factory colours/);
});

// The strip on each effect tile: one lap round the lit area.
test('a mouse effect strip gives n colours in range, dark where the effect is dark', () => {
  const { strip } = require('../src/mouse-preview.js');
  const settings = orcus.normalize(orcus.defaults);
  for (const e of orcus.effects) {
    for (const t of [0, 1.35, 4.2]) {
      const cells = strip(orcus, settings, e.value, t, 28);
      assert.equal(cells.length, 28);
      assert.ok(cells.every((c) => c === null || (c.length === 3 && c.every((v) => v >= 0 && v <= 255))), `${e.name} t ${t}`);
    }
  }
  const named = (name) => orcus.effects.find((e) => e.name === name).value;
  assert.ok(strip(orcus, settings, named('LED Off'), 1.35, 12).every((c) => c === null));
  assert.ok(strip(orcus, settings, named('Light On'), 1.35, 12).every((c) => c && c[0] > 200));
});
