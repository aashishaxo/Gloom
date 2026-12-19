'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowed, HidLink } = require('../src/hid.js');
const kb = require('../src/drivers/ant-mk1300v2.js');
const { FakeDevice } = require('./fake-device.js');

const bytes = (data, from, to) => Array.from(data.subarray(from, to));
const zeros = (n) => new Array(n).fill(0);

const FIXTURE = require('./fixtures/mk1300v2-lighting.json');
const fromHex = (hex) => Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16));

// A reply as captured: AA <command> 0B 00 00, then the 11 lighting fields from byte 5.
function lightReply(command = 0x0A) {
  const reply = new Uint8Array(64);
  reply.set([0xAA, command, 0x0B, 0x00, 0x00]);
  reply.set([0x01, 0x00, 0x07, 0x04, 0x02, 0x00, 0x01, 0x00, 0x00, 0xFF, 0xFF], 5);
  return reply;
}

// FakeDevice answering every command like the keyboard: AA + the command's own number.
function keyboardLike() {
  const fake = new FakeDevice();
  fake.onSend = (report) => fake.reply(Array.from(lightReply(report.data[1])));
  return fake;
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

// The keyboard draws a colourless effect (Meteor) in one colour if the flag is on (seen 2026-12-19);
// the vendor app never sends the flag for those effects, so they keep their own colours.
test('encodeLight sends the colour flag only for effects with a colour setting', () => {
  for (const effect of kb.effects) {
    const flag = kb.encodeLight({ ...kb.defaults, effect: effect.value, colorOn: true })[11];
    assert.equal(flag, effect.color ? 1 : 0, effect.name);
  }
});

test('encodeLight clamps', () => {
  const data = kb.encodeLight({ ...kb.defaults, effect: 5, brightness: 9, speed: -2, direction: 5 });
  assert.equal(data[8], 4);
  assert.equal(data[9], 0);
  assert.equal(data[10], 1);
});

// The vendor app's Stream and Wave arrows send 0 or 1, but the keyboard ignores the byte (seen
// 2026-12-19: Stream always runs right, Wave always down). ICTUS sends the app's no-arrow value.
test('encodeLight always sends direction 1, the vendor app\'s value with no arrow chosen', () => {
  for (const effect of kb.effects) {
    assert.equal(kb.encodeLight({ ...kb.defaults, effect: effect.value, direction: 0 })[10], 1, effect.name);
  }
});

test('no effect offers a direction setting', () => {
  for (const effect of kb.effects) assert.equal('direction' in effect, false, effect.name);
  assert.equal('direction' in kb.defaults, false);
});

// The Ant Esports app's English names (its language table, keys 2001-2029), with its typos
// fixed (ColorLoop, UDWawe, Soduko), so people who know the app find each effect.
test('effects carry the Ant Esports app\'s names', () => {
  assert.deepEqual(kb.effects.map((e) => e.name), ['Off', 'Static', 'Breath', 'Spin', 'Colour loop', 'Stream',
    'Bloom', 'Up-down wave', 'Cross', 'Rain', 'Meteor', 'TrigSpread', 'TrigSpreadReverse', 'TrigSingle', 'Sudoku', 'Tide']);
});

// Seen 2026-12-19, in ICTUS and in the vendor app: Rain at speed 4 leaves every key dark.
test('only Rain stops below speed 4', () => {
  for (const effect of kb.effects) assert.equal(effect.maxSpeed, effect.name === 'Rain' ? 3 : 4, effect.name);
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

test('encodeReadEffect is command 16 for one effect and nothing else', () => {
  const data = kb.encodeReadEffect(5);
  assert.deepEqual(bytes(data, 0, 8), [0x06, 0x16, 0x00, 0x00, 0x00, 0x01, 0x00, 0x05]);
  assert.deepEqual(bytes(data, 8, 64), zeros(56));
  assert.equal(isAllowed(kb.rules, { kind: 'output', reportId: 0, data }), true);
  assert.throws(() => kb.encodeReadEffect(16), RangeError);
  assert.throws(() => kb.encodeReadEffect(99), RangeError);
});

test('fixture: the vendor app\'s effect reads match encodeReadEffect', () => {
  const reads = FIXTURE.filter((e) => fromHex(e.sent)[1] === 0x16 && fromHex(e.sent)[7] <= 15);
  assert.ok(reads.length >= 15, `expected the capture's 16 reads, got ${reads.length}`);
  for (const e of reads) {
    const sent = fromHex(e.sent);
    assert.deepEqual(Array.from(kb.encodeReadEffect(sent[7])), Array.from(sent), e.sent.slice(0, 16));
  }
});

test('readEffect decodes the captured reply for Meteor', async () => {
  const fake = new FakeDevice();
  fake.onSend = () => fake.reply(Array.from(fromHex('aa160b000001000a0404010008ffff3c'.padEnd(128, '0'))));
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  assert.deepEqual(await kb.readEffect(link, 10),
    { effect: 10, brightness: 4, speed: 4, direction: 1, colorOn: false, color: '#3c0000' });
  assert.deepEqual(bytes(fake.sent[0].data, 0, 8), [0x06, 0x16, 0x00, 0x00, 0x00, 0x01, 0x00, 0x0A]);
});

test('readEffect rejects a reply about another effect', async () => {
  const fake = new FakeDevice();
  fake.onSend = () => fake.reply(Array.from(lightReply(0x16)));
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  await assert.rejects(kb.readEffect(link, 2), /reply/i);
});

// After a write, 0A moves its colour bytes (seen 2026-12-19); the effect's own record (16) does not.
test('readCurrent names the effect with 0A, then reads that effect\'s own record', async () => {
  const fake = new FakeDevice();
  const replies = {
    0x0A: 'aa0a0a00000100020000' + '00ff59ff3d00',
    0x16: 'aa160b00000100020000' + '000100' + '59ff3d',
  };
  fake.onSend = (report) => fake.reply(Array.from(fromHex(replies[report.data[1]].padEnd(128, '0'))));
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  assert.deepEqual(await kb.readCurrent(link),
    { effect: 2, brightness: 0, speed: 0, direction: 0, colorOn: true, color: kb.hsvBytesToHex(0x59, 0xFF, 0x3D) });
  assert.deepEqual(fake.sent.map((r) => bytes(r.data, 0, 8)),
    [[0x06, 0x0A, 0, 0, 0, 0, 0, 0], [0x06, 0x16, 0x00, 0x00, 0x00, 0x01, 0x00, 0x02]]);
});

test('readCurrent stops after 0A when the keyboard is on an effect ICTUS does not offer', async () => {
  const fake = new FakeDevice();
  fake.onSend = () => fake.reply(Array.from(fromHex('aa0a0b0000010010040203010800ff3c'.padEnd(128, '0'))));
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  assert.equal((await kb.readCurrent(link)).effect, 16);
  assert.equal(fake.sent.length, 1);
});

test('brightnessIgnored only for Breath with its colour on', () => {
  assert.equal(kb.brightnessIgnored({ effect: 2, colorOn: true }), true);
  assert.equal(kb.brightnessIgnored({ effect: 2, colorOn: false }), false);
  assert.equal(kb.brightnessIgnored({ effect: 1, colorOn: true }), false);
  assert.equal(kb.brightnessIgnored({ effect: 5, colorOn: true }), false);
});

test('decodeLight reads bytes 7-15', () => {
  assert.deepEqual(kb.decodeLight(lightReply()),
    { effect: 7, brightness: 4, speed: 2, direction: 0, colorOn: true, color: '#ff0000' });
});

// Seen 2026-12-19 after ICTUS wrote Breathing `02 00 00 00 01 00 59 ff 3d`: the keyboard answered
// the read with length 0A and `ff` where the colour flag and colour index belong.
test('decodeLight leaves the colour unknown when the reply is not the 11-byte layout', () => {
  const short = fromHex('aa0a0a00000100020000' + '00ff59ff3d00'.padEnd(108, '0'));
  assert.deepEqual(kb.decodeLight(short),
    { effect: 2, brightness: 0, speed: 0, direction: 0, colorOn: null, color: null });
});

test('isUnsolicited', () => {
  assert.equal(kb.isUnsolicited(Uint8Array.from([0xAA, 0xFA, 0x01])), true);
  assert.equal(kb.isUnsolicited(Uint8Array.from([0x06, 0x0A, 0x00])), false);
});

test('decodeLight reads the captured start-up reply', () => {
  const startup = FIXTURE.find((e) => e.note === 'read lighting at app start');
  assert.deepEqual(kb.decodeLight(fromHex(startup.reply)),
    { effect: 3, brightness: 4, speed: 2, direction: 3, colorOn: true, color: '#3c0000' });
});

test('fixture: captured packets pass the allow-list', () => {
  const ours = FIXTURE.filter((e) => [0x0A, 0x0B].includes(fromHex(e.sent)[1]));
  assert.ok(ours.length > 40, `expected the capture's 0A/0B packets, got ${ours.length}`);
  for (const e of ours) {
    assert.equal(isAllowed(kb.rules, { kind: 'output', reportId: 0, data: fromHex(e.sent) }), true, e.sent.slice(0, 32));
  }
});

test('fixture: encodeLight(expect) matches captured bytes', () => {
  const labelled = FIXTURE.filter((e) => e.expect);
  assert.equal(labelled.length, 5);
  for (const e of labelled) {
    const sent = fromHex(e.sent);
    const ours = kb.encodeLight(e.expect);
    assert.deepEqual(bytes(ours, 0, 13), bytes(sent, 0, 13), e.note);
    for (let i = 13; i < 16; i++) assert.ok(Math.abs(ours[i] - sent[i]) <= 3, `${e.note}: byte ${i}`);
    assert.deepEqual(bytes(ours, 16, 64), bytes(sent, 16, 64), e.note);
  }
});

test('read rejects a reply to another command', async () => {
  const fake = new FakeDevice();
  fake.onSend = () => fake.reply(Array.from(lightReply(0x0B)));
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  await assert.rejects(kb.read(link), /reply/i);
});

test('apply rejects a reply to another command', async () => {
  const fake = new FakeDevice();
  fake.onSend = () => fake.reply(Array.from(lightReply(0x0A)));
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  await assert.rejects(kb.apply(link, kb.defaults), /reply/i);
});

test('read and apply use one request each', async () => {
  const fake = keyboardLike();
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
