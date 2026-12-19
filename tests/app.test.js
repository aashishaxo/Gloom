'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { supportMessage, findCollection, directionOption, withColour } = require('../src/app.js');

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

test('directionOption maps the stored direction to a menu choice', () => {
  assert.equal(directionOption(0), '0');
  assert.equal(directionOption(1), '1');
  // 3 is the factory value seen in the capture: not a left/right choice, so show the first one.
  assert.equal(directionOption(3), '0');
});

const DEFAULTS = { effect: 1, brightness: 3, speed: 1, direction: 0, colorOn: true, color: '#F44E3B' };

test('withColour fills an unread colour from the defaults and says so', () => {
  const read = { effect: 2, brightness: 0, speed: 0, direction: 0, colorOn: null, color: null };
  assert.deepEqual(withColour(read, DEFAULTS),
    { settings: { ...read, colorOn: true, color: '#F44E3B' }, colourRead: false });
});

test('withColour keeps a colour the keyboard reported', () => {
  const read = { effect: 2, brightness: 4, speed: 1, direction: 1, colorOn: false, color: '#00ff00' };
  assert.deepEqual(withColour(read, DEFAULTS), { settings: read, colourRead: true });
});
