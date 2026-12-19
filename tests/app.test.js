'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { supportMessage, findCollection, withColour, connectSettings, controlState, fitSpeed, isDirty } = require('../src/app.js');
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
    'ICTUS needs a desktop Chromium browser with WebHID, such as Chrome, Edge or Helium.');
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

// A pretend keyboard: 0A says which effect is on; 16 returns the asked effect's own record.
async function keyboardOn(currentEffect) {
  const fake = new FakeDevice();
  fake.onSend = (report) => {
    const d = report.data;
    const reply = new Uint8Array(64);
    const effect = d[1] === 0x16 ? d[7] : currentEffect;
    reply.set([0xAA, d[1], 0x0B, 0x00, 0x00, 0x01, 0x00, effect, effect === 1 ? 2 : 4, effect === 1 ? 1 : 3, 0x01, 0x01, 0x00, 0x55, 0xFF, 0xFF]);
    fake.reply(Array.from(reply));
  };
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  return { fake, link };
}

test('connectSettings shows the current effect with its own saved settings', async () => {
  const { fake, link } = await keyboardOn(2);
  const result = await connectSettings(kb, link);
  assert.equal(result.offered, true);
  assert.equal(result.colourRead, true);
  assert.deepEqual(result.settings, { effect: 2, brightness: 4, speed: 3, direction: 1, colorOn: true, color: '#00ff00' });
  assert.deepEqual(fake.sent.map((r) => [r.data[1], r.data[7]]), [[0x0A, 0], [0x16, 2]]);
});

// Per-key custom lighting (16) is not offered: the form must not mix its values into Static.
test('connectSettings loads Static\'s own settings when the keyboard is on an effect ICTUS does not offer', async () => {
  const { fake, link } = await keyboardOn(16);
  const result = await connectSettings(kb, link);
  assert.equal(result.offered, false);
  assert.deepEqual(result.settings, { effect: 1, brightness: 2, speed: 1, direction: 1, colorOn: true, color: '#00ff00' });
  assert.deepEqual(fake.sent.map((r) => [r.data[1], r.data[7]]), [[0x0A, 0], [0x16, 1]]);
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

test('controlState greys out Breathing brightness only while its colour is on', () => {
  assert.deepEqual(controlState(kb, at(2, { colorOn: true })).brightness,
    { on: false, note: 'With a colour chosen, Breathing ignores brightness. Turn off Use this colour to change it.' });
  assert.deepEqual(controlState(kb, at(2, { colorOn: false })).brightness, { on: true, note: '' });
});

test('controlState says why Rain has no speed 4', () => {
  assert.deepEqual(controlState(kb, at(9)).speed,
    { on: true, note: 'Speed 4 turns Rain\'s lights off, in the Ant Esports app too, so ICTUS does not offer it.' });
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

test('isDirty: nothing to save before Connect; always something when the keyboard holds an effect ICTUS cannot show', () => {
  assert.equal(isDirty(kb, null, null), false);
  assert.equal(isDirty(kb, null, at(1)), true);
});
