'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowed, HidLink } = require('../src/hid.js');
const kb = require('../src/drivers/ant-mk1300v2.js');
const { FakeDevice } = require('./fake-device.js');

const bytes = (data, from, to) => Array.from(data.subarray(from, to));
const zeros = (n) => new Array(n).fill(0);

// A read reply as laid out in the vendor app's code: the 11 lighting fields start at byte 5.
// Bytes 0-4 are left zero because their real content is not known yet.
function lightReply() {
  const reply = new Uint8Array(64);
  reply.set([0x01, 0x00, 0x07, 0x04, 0x02, 0x00, 0x01, 0x00, 0x00, 0xFF, 0xFF], 5);
  return reply;
}

test('hexToHsvBytes converts pure colours', () => {
  assert.deepEqual(kb.hexToHsvBytes('#FF0000'), [0, 255, 255]);
  assert.deepEqual(kb.hexToHsvBytes('#00FF00'), [85, 255, 255]);
  assert.deepEqual(kb.hexToHsvBytes('#0000FF'), [170, 255, 255]);
  assert.deepEqual(kb.hexToHsvBytes('#000000'), [0, 0, 0]);
  assert.deepEqual(kb.hexToHsvBytes('#FFFFFF'), [0, 0, 255]);
});

test('hsvBytesToHex converts back to lowercase hex', () => {
  assert.equal(kb.hsvBytesToHex(0, 255, 255), '#ff0000');
  assert.equal(kb.hsvBytesToHex(85, 255, 255), '#00ff00');
  assert.equal(kb.hsvBytesToHex(170, 255, 255), '#0000ff');
});

test('encodeLight layout', () => {
  const data = kb.encodeLight({ effect: 5, brightness: 2, speed: 3, direction: 1, colorOn: true, color: '#0000FF' });
  assert.equal(data.length, 64);
  assert.deepEqual(bytes(data, 0, 16),
    [0x06, 0x0B, 0x0B, 0x00, 0x00, 0x01, 0x00, 0x05, 0x02, 0x03, 0x01, 0x01, 0x00, 0xAA, 0xFF, 0xFF]);
  assert.deepEqual(bytes(data, 16, 64), zeros(48));
});

test('encodeLight forces colour flag off for effect 0', () => {
  const data = kb.encodeLight({ ...kb.defaults, effect: 0, colorOn: true });
  assert.equal(data[11], 0);
});

test('encodeLight clamps', () => {
  const data = kb.encodeLight({ ...kb.defaults, effect: 5, brightness: 9, speed: -2, direction: 5 });
  assert.equal(data[8], 4);
  assert.equal(data[9], 0);
  assert.equal(data[10], 1);
});

test('encodeLight rejects', () => {
  assert.throws(() => kb.encodeLight({ ...kb.defaults, effect: 16 }), RangeError);
  assert.throws(() => kb.encodeLight({ ...kb.defaults, effect: 99 }), RangeError);
  assert.throws(() => kb.encodeLight({ ...kb.defaults, color: 'red' }), RangeError);
  assert.throws(() => kb.encodeLight({ ...kb.defaults, brightness: Number.NaN }), RangeError);
});

test('every encoded packet passes the allow-list', () => {
  for (let effect = 0; effect <= 15; effect++) {
    const report = { kind: 'output', reportId: 0, data: kb.encodeLight({ ...kb.defaults, effect }) };
    assert.equal(isAllowed(kb.rules, report), true, `effect ${effect}`);
  }
  assert.equal(isAllowed(kb.rules, { kind: 'output', reportId: 0, data: kb.encodeReadLight() }), true);
});

test('encodeReadLight is command 0A and nothing else', () => {
  const data = kb.encodeReadLight();
  assert.deepEqual(bytes(data, 0, 2), [0x06, 0x0A]);
  assert.deepEqual(bytes(data, 2, 64), zeros(62));
});

test('decodeLight reads bytes 7-15', () => {
  assert.deepEqual(kb.decodeLight(lightReply()),
    { effect: 7, brightness: 4, speed: 2, direction: 0, colorOn: true, color: '#ff0000' });
});

test('isUnsolicited', () => {
  assert.equal(kb.isUnsolicited(Uint8Array.from([0xAA, 0xFA, 0x01])), true);
  assert.equal(kb.isUnsolicited(Uint8Array.from([0x06, 0x0A, 0x00])), false);
});

test('read and apply use one request each', async () => {
  const fake = new FakeDevice();
  fake.onSend = () => fake.reply(Array.from(lightReply()));
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();

  assert.deepEqual(await kb.read(link),
    { effect: 7, brightness: 4, speed: 2, direction: 0, colorOn: true, color: '#ff0000' });
  assert.equal(fake.sent.length, 1);
  assert.deepEqual(bytes(fake.sent[0].data, 0, 2), [0x06, 0x0A]);

  await kb.apply(link, { effect: 5, brightness: 2, speed: 3, direction: 1, colorOn: true, color: '#0000FF' });
  assert.equal(fake.sent.length, 2);
  assert.deepEqual(bytes(fake.sent[1].data, 0, 16),
    [0x06, 0x0B, 0x0B, 0x00, 0x00, 0x01, 0x00, 0x05, 0x02, 0x03, 0x01, 0x01, 0x00, 0xAA, 0xFF, 0xFF]);
});
