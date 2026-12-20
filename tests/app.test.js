'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  supportMessage, findCollection, withColour, connectSettings, controlState, fitSpeed, isDirty,
  keyWrites, paintKeys, packetsToSend, saveMessage,
} = require('../src/app.js');
const { HidLink } = require('../src/hid.js');
const kb = require('../src/drivers/ant-mk1300v2.js');
const { FakeDevice } = require('./fake-device.js');

// Collection objects shaped like WebHID's HIDCollectionInfo.
function collection(usagePage, usage) {
  return { usagePage, usage, type: 1, children: [], inputReports: [], outputReports: [], featureReports: [] };
}

const KEYBOARD = { vendorId: 0x36AE, productId: 0xFE9C, usagePage: 0xFF00, usage: 0x0002 };

test('supportMessage explains a browser without WebHID', () => {
  assert.equal(supportMessage({}, true),
    'Gloom needs a desktop Chromium browser with WebHID, such as Chrome, Edge or Helium.');
});

test('supportMessage explains an insecure page', () => {
  assert.equal(supportMessage({ hid: {} }, false),
    'Open this page from a file or localhost, not a plain http address.');
});

test('supportMessage is null when WebHID can be used', () => {
  assert.equal(supportMessage({ hid: {} }, true), null);
});

test('findCollection ignores the keyboard interface without the settings collection', () => {
  const sdMulti = { productName: 'SDMulti', collections: [collection(0x01, 0x0C), collection(0x0C, 0x01)] };
  assert.equal(findCollection(sdMulti, KEYBOARD), null);
});

test('findCollection returns the vendor settings collection', () => {
  const settings = collection(0xFF00, 0x0002);
  const device = { productName: 'Gaming Keyboard ', collections: [settings] };
  assert.equal(findCollection(device, KEYBOARD), settings);
});

const DEFAULTS = { effect: 1, brightness: 3, speed: 1, colorOn: true, color: '#F44E3B' };

test('withColour fills an unread colour from the defaults and says so', () => {
  const read = { effect: 2, brightness: 0, speed: 0, direction: 0, colorOn: null, color: null };
  assert.deepEqual(withColour(read, DEFAULTS),
    { settings: { ...read, colorOn: true, color: '#F44E3B' }, colourRead: false });
});

test('withColour keeps a colour the keyboard reported', () => {
  const read = { effect: 2, brightness: 4, speed: 1, direction: 1, colorOn: false, color: '#00ff00' };
  assert.deepEqual(withColour(read, DEFAULTS), { settings: read, colourRead: true });
});

// A pretend keyboard: 0A says which effect is on; 16 returns the asked effect's own record;
// 13 returns a piece of the per-key colours, with Esc (key 0) red and every other key dark.
async function keyboardOn(currentEffect) {
  const fake = new FakeDevice();
  fake.onSend = (report) => {
    const d = report.data;
    const reply = new Uint8Array(64);
    if (d[1] === 0x13) {
      reply.set([0xAA, 0x13, 0x3A, d[3], d[4]]);
      if (d[3] === 0 && d[4] === 0) reply.set([0xFF, 0x00, 0x00], 8);
      fake.reply(Array.from(reply));
      return;
    }
    const effect = d[1] === 0x16 ? d[7] : currentEffect;
    reply.set([0xAA, d[1], 0x0B, 0x00, 0x00, 0x01, 0x00, effect, effect === 1 ? 2 : 4, effect === 1 ? 1 : 3, 0x01, 0x01, 0x00, 0x55, 0xFF, 0xFF]);
    fake.reply(Array.from(reply));
  };
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  return { fake, link };
}

const SEVEN_KEY_READS = new Array(7).fill([0x13, 0]);

test('connectSettings shows the current effect with its own saved settings', async () => {
  const { fake, link } = await keyboardOn(2);
  const result = await connectSettings(kb, link);
  assert.equal(result.offered, true);
  assert.equal(result.colourRead, true);
  assert.deepEqual(result.settings, { effect: 2, brightness: 4, speed: 3, direction: 1, colorOn: true, color: '#00ff00' });
  assert.equal(result.keys.length, 126);
  assert.equal(result.keys[0], '#ff0000');
  assert.equal(result.keys[64], '#000000');
  assert.deepEqual(fake.sent.map((r) => [r.data[1], r.data[7]]), [[0x0A, 0], [0x16, 2], ...SEVEN_KEY_READS]);
});

test('connectSettings shows Custom lighting when the keyboard is on it', async () => {
  const { fake, link } = await keyboardOn(16);
  const result = await connectSettings(kb, link);
  assert.equal(result.offered, true);
  assert.equal(result.settings.effect, 16);
  assert.equal(result.keys[0], '#ff0000');
  assert.deepEqual(fake.sent.map((r) => [r.data[1], r.data[7]]), [[0x0A, 0], [0x16, 16], ...SEVEN_KEY_READS]);
});

// An effect Gloom does not offer (17, none known): the form must not mix its values into Static.
test('connectSettings loads Static\'s own settings when the keyboard is on an effect Gloom does not offer', async () => {
  const { fake, link } = await keyboardOn(17);
  const result = await connectSettings(kb, link);
  assert.equal(result.offered, false);
  assert.deepEqual(result.settings, { effect: 1, brightness: 2, speed: 1, direction: 1, colorOn: true, color: '#00ff00' });
  assert.equal(result.keys.length, 126);
  assert.deepEqual(fake.sent.map((r) => [r.data[1], r.data[7]]), [[0x0A, 0], [0x16, 1], ...SEVEN_KEY_READS]);
});

const at = (effect, extra = {}) => ({ ...kb.defaults, effect, ...extra });

test('controlState greys out what an effect has no setting for, with a note', () => {
  assert.deepEqual(controlState(kb, at(0)), {
    brightness: { on: false, note: 'Off has no brightness setting.' },
    speed: { on: false, note: 'Off has no speed setting.' },
    colour: { on: false, note: 'Off has no colour setting.' },
  });
  assert.deepEqual(controlState(kb, at(1)).speed, { on: false, note: 'Static has no speed setting.' });
  assert.deepEqual(controlState(kb, at(10)).colour, { on: false, note: 'Meteor has no colour setting.' });
  assert.deepEqual(controlState(kb, at(5)), {
    brightness: { on: true, note: '' }, speed: { on: true, note: '' }, colour: { on: true, note: '' },
  });
});

test('controlState greys out Breath brightness only while its colour is on', () => {
  assert.deepEqual(controlState(kb, at(2, { colorOn: true })).brightness,
    { on: false, note: 'With a colour chosen, Breath ignores brightness. Turn off Use this colour to change it.' });
  assert.deepEqual(controlState(kb, at(2, { colorOn: false })).brightness, { on: true, note: '' });
});

test('controlState says why Rain has no speed 4', () => {
  assert.deepEqual(controlState(kb, at(9)).speed,
    { on: true, note: 'Speed 4 turns Rain\'s lights off, in the Ant Esports app too, so Gloom does not offer it.' });
  assert.deepEqual(controlState(kb, at(10)).speed, { on: true, note: '' });
});

test('fitSpeed shows a Rain saved at speed 4 at speed 3, and says so', () => {
  assert.deepEqual(fitSpeed(kb, at(9, { speed: 4 })), {
    settings: at(9, { speed: 3 }),
    note: 'Rain is saved at speed 4, which turns its lights off, so this shows speed 3. Save to fix it.',
  });
});

test('fitSpeed leaves speeds that light the keys alone', () => {
  assert.deepEqual(fitSpeed(kb, at(9, { speed: 3 })), { settings: at(9, { speed: 3 }), note: '' });
  assert.deepEqual(fitSpeed(kb, at(10, { speed: 4 })), { settings: at(10, { speed: 4 }), note: '' });
  assert.deepEqual(fitSpeed(kb, at(16, { speed: 4 })), { settings: at(16, { speed: 4 }), note: '' });
});

test('isDirty compares the bytes Save would send with what the keyboard holds', () => {
  const held = at(2, { brightness: 3, colorOn: false });
  assert.equal(isDirty(kb, held, { ...held }), false);
  assert.equal(isDirty(kb, held, { ...held, brightness: 1 }), true);
  assert.equal(isDirty(kb, held, { ...held, effect: 5 }), true);
  // A colour change on an effect without a colour setting sends the same flag, so nothing to save.
  assert.equal(isDirty(kb, at(10, { colorOn: false }), at(10, { colorOn: true })), false);
});

test('isDirty: nothing to save before Connect; always something when the keyboard holds an effect Gloom cannot show', () => {
  assert.equal(isDirty(kb, null, null), false);
  assert.equal(isDirty(kb, null, at(1)), true);
});

// ------------------------------------------------------------ per-key colours (Custom lighting)
const dark = () => new Array(126).fill('#000000');

test('controlState for Custom lighting: no brightness or speed, the colour is the brush', () => {
  assert.deepEqual(controlState(kb, at(16)), {
    brightness: { on: false, note: 'Custom lighting has no brightness setting.' },
    speed: { on: false, note: 'Custom lighting has no speed setting.' },
    colour: { on: true, note: 'Pick a colour, then click or drag across keys on the drawing.' },
  });
});

test('keyWrites lists only keys whose colour changed, ignoring case', () => {
  const stored = dark();
  stored[0] = '#ff0000';
  const painted = [...stored];
  painted[0] = '#FF0000'; // same colour, other case
  painted[64] = '#080CFE';
  painted[5] = '#00ff00';
  assert.deepEqual(keyWrites(stored, painted), [{ index: 5, colour: '#00ff00' }, { index: 64, colour: '#080cfe' }]);
});

test('keyWrites with nothing stored writes every lit key', () => {
  const painted = dark();
  painted[3] = '#123456';
  painted[100] = '#abcdef';
  assert.deepEqual(keyWrites(null, painted), [{ index: 3, colour: '#123456' }, { index: 100, colour: '#abcdef' }]);
});

test('painting a key back to its stored colour leaves nothing to write', () => {
  const stored = dark();
  stored[64] = '#080cfe';
  const once = paintKeys(stored, [64], '#ff0000');
  const back = paintKeys(once, [64], '#080CFE');
  assert.deepEqual(keyWrites(stored, back), []);
});

test('paintKeys returns a new array and never touches other slots', () => {
  const keys = dark();
  keys[16] = '#010203'; // a grid slot no key uses keeps what was read
  const painted = paintKeys(keys, [0, 64], '#FF0000');
  assert.notEqual(painted, keys);
  assert.equal(keys[0], '#000000');
  assert.equal(painted[0], '#ff0000');
  assert.equal(painted[64], '#ff0000');
  assert.equal(painted[16], '#010203');
  assert.equal(painted.filter((c, i) => c !== keys[i]).length, 2);
});

test('isDirty: Custom lighting with a painted key is dirty; with none it is not', () => {
  const stored = dark();
  const held = at(16, { colorOn: false });
  assert.equal(isDirty(kb, held, { ...held, keys: [...stored] }, stored), false);
  assert.equal(isDirty(kb, held, { ...held, keys: paintKeys(stored, [64], '#ff0000') }, stored), true);
});

test('packetsToSend: the effect switch first, then keys in index order', () => {
  const stored = dark();
  const held = at(1);
  const shown = { ...at(16, { colorOn: false }), keys: paintKeys(paintKeys(stored, [64], '#080cfe'), [0], '#ff0000') };
  const packets = packetsToSend(kb, held, shown, stored);
  assert.deepEqual(packets.map((p) => Array.from(p)), [
    Array.from(kb.encodeLight(shown)),
    Array.from(kb.encodeKeyColour(0, '#ff0000')),
    Array.from(kb.encodeKeyColour(64, '#080cfe')),
  ]);
  assert.equal(packets[0][7], 0x10);
});

test('packetsToSend: nothing when nothing changed', () => {
  const stored = dark();
  const held = at(16, { colorOn: false });
  assert.deepEqual(packetsToSend(kb, held, { ...held, keys: [...stored] }, stored), []);
  assert.deepEqual(packetsToSend(kb, at(5), at(5), stored), []);
});

test('packetsToSend: painted keys are not sent while another effect is chosen', () => {
  const stored = dark();
  const shown = { ...at(5), keys: paintKeys(stored, [64], '#ff0000') };
  assert.deepEqual(packetsToSend(kb, at(5), shown, stored), []);
});

test('saveMessage counts what the keyboard confirmed', () => {
  assert.equal(saveMessage({ switched: false, total: 0, saved: 0 }), 'Saved. The keyboard confirmed it.');
  assert.equal(saveMessage({ switched: true, total: 12, saved: 12 }),
    'Switched to Custom lighting and saved 12 keys. The keyboard confirmed each.');
  assert.equal(saveMessage({ switched: false, total: 1, saved: 1 }), 'Saved 1 key. The keyboard confirmed it.');
  assert.equal(saveMessage({ switched: false, total: 12, saved: 5, error: 'No reply from the device within 1000 ms' }),
    'Saved 5 of 12 keys, then: No reply from the device within 1000 ms. Save again to send the rest.');
  assert.equal(saveMessage({ switched: false, total: 12, saved: 0, error: 'x' }), 'Not saved: x');
});

// An unplug mid-save ends the connection and the page drops the painting, so the status must not
// say "Save again": it says what the keyboard confirmed and that the rest needs a new Connect.
test('saveMessage after an unplug mid-save never asks to save again', () => {
  assert.equal(saveMessage({ switched: true, total: 104, saved: 3, disconnected: true }),
    'Switched to Custom lighting and saved 3 of 104 keys, then the keyboard was disconnected. Connect again; the other 101 keys were not saved.');
  assert.equal(saveMessage({ switched: false, total: 2, saved: 1, disconnected: true }),
    'Saved 1 of 2 keys, then the keyboard was disconnected. Connect again; the other key was not saved.');
  assert.equal(saveMessage({ switched: false, total: 12, saved: 0, disconnected: true }),
    'The keyboard was disconnected before any key was saved. Connect again.');
  assert.equal(saveMessage({ switched: true, total: 5, saved: 0, disconnected: true }),
    'Switched to Custom lighting, then the keyboard was disconnected before any key was saved. Connect again.');
});
