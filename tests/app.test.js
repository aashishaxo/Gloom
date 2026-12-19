'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { supportMessage, findCollection, withColour, connectSettings } = require('../src/app.js');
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
