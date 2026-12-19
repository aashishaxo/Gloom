'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowed, HidLink } = require('../src/hid.js');
const kb = require('../src/drivers/ant-mk1300v2.js');
const { FakeDevice } = require('./fake-device.js');

const bytes = (data, from, to) => Array.from(data.subarray(from, to));
const zeros = (n) => new Array(n).fill(0);

const FIXTURE = require('./fixtures/mk1300v2-lighting.json');
const PERKEY = require('./fixtures/mk1300v2-perkey.json');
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
    'Bloom', 'Up-down wave', 'Cross', 'Rain', 'Meteor', 'TrigSpread', 'TrigSpreadReverse', 'TrigSingle', 'Sudoku', 'Tide',
    'Custom lighting']);
});

test('only Custom lighting is per-key', () => {
  for (const effect of kb.effects) assert.equal(effect.perKey, effect.value === 16, effect.name);
  const custom = kb.effects.find((e) => e.value === 16);
  assert.deepEqual(custom, { value: 16, name: 'Custom lighting', brightness: false, speed: false, color: false, maxSpeed: 4, perKey: true });
});

// Seen 2026-12-19, in ICTUS and in the vendor app: Rain at speed 4 leaves every key dark.
test('only Rain stops below speed 4', () => {
  for (const effect of kb.effects) assert.equal(effect.maxSpeed, effect.name === 'Rain' ? 3 : 4, effect.name);
});

test('encodeLight rejects', () => {
  assert.throws(() => kb.encodeLight({ ...kb.defaults, effect: 17 }), RangeError);
  assert.throws(() => kb.encodeLight({ ...kb.defaults, effect: 99 }), RangeError);
  assert.throws(() => kb.encodeLight({ ...kb.defaults, color: 'red' }), RangeError);
  assert.throws(() => kb.encodeLight({ ...kb.defaults, brightness: Number.NaN }), RangeError);
});

test('encodeLight of Custom lighting sends colour flag 0', () => {
  const data = kb.encodeLight({ ...kb.defaults, effect: 16, colorOn: true });
  assert.equal(data[7], 0x10);
  assert.equal(data[11], 0);
});

test('every encoded packet passes the allow-list', () => {
  for (let effect = 0; effect <= 16; effect++) {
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
  assert.deepEqual(bytes(kb.encodeReadEffect(16), 0, 8), [0x06, 0x16, 0x00, 0x00, 0x00, 0x01, 0x00, 0x10]);
  assert.throws(() => kb.encodeReadEffect(17), RangeError);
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
  fake.onSend = () => fake.reply(Array.from(fromHex('aa0a0b0000010011040203010800ff3c'.padEnd(128, '0'))));
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  assert.equal((await kb.readCurrent(link)).effect, 17);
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

// Per-key colours (Custom lighting). Read: 06 13 3A <offset lo> <offset hi>, seven pieces of 56 bytes.
// Write one key: 06 14 03 <3 × index lo> <hi> 00 00 00 R G B. Both seen in recordings of the vendor app.
test('encodeReadKeyColours asks for one 56-byte piece and nothing else', () => {
  const data = kb.encodeReadKeyColours(56);
  assert.deepEqual(bytes(data, 0, 5), [0x06, 0x13, 0x3A, 0x38, 0x00]);
  assert.deepEqual(bytes(data, 5, 64), zeros(59));
  assert.equal(isAllowed(kb.rules, { kind: 'output', reportId: 0, data }), true);
  assert.throws(() => kb.encodeReadKeyColours(5), RangeError);
  assert.throws(() => kb.encodeReadKeyColours(392), RangeError);
});

test('encodeKeyColour sets one key by 3 × its grid number', () => {
  const data = kb.encodeKeyColour(64, '#080CFE');
  assert.deepEqual(bytes(data, 0, 11), [0x06, 0x14, 0x03, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x08, 0x0C, 0xFE]);
  assert.deepEqual(bytes(data, 11, 64), zeros(53));
  assert.equal(isAllowed(kb.rules, { kind: 'output', reportId: 0, data }), true);
  assert.deepEqual(bytes(kb.encodeKeyColour(125, '#000000'), 3, 5), [0x77, 0x01]);
  for (const bad of [126, -1, 1.5]) assert.throws(() => kb.encodeKeyColour(bad, '#000000'), RangeError, String(bad));
  assert.throws(() => kb.encodeKeyColour(0, 'red'), RangeError);
});

test('fixture: the vendor app\'s key writes match encodeKeyColour', () => {
  const writes = PERKEY.filter((e) => fromHex(e.sent)[1] === 0x14);
  assert.equal(writes.length, 11);
  for (const e of writes) {
    const sent = fromHex(e.sent);
    const index = (sent[3] | (sent[4] << 8)) / 3;
    const colour = '#' + Array.from(sent.subarray(8, 11), (b) => b.toString(16).padStart(2, '0')).join('');
    assert.deepEqual(Array.from(kb.encodeKeyColour(index, colour)), Array.from(sent), e.sent.slice(0, 22));
  }
});

test('fixture: per-key packets pass the allow-list', () => {
  assert.equal(PERKEY.filter((e) => fromHex(e.sent)[1] === 0x13).length, 7);
  for (const e of PERKEY) {
    assert.equal(isAllowed(kb.rules, { kind: 'output', reportId: 0, data: fromHex(e.sent) }), true, e.sent.slice(0, 22));
  }
});

test('the allow-list refuses a key write with bytes 5-7 set', () => {
  const data = kb.encodeKeyColour(64, '#080CFE');
  data[6] = 1;
  assert.equal(isAllowed(kb.rules, { kind: 'output', reportId: 0, data }), false);
});

// A pretend keyboard holding 378 colour bytes (126 keys × RGB) that answers 13 like the real one:
// AA 13 3A <offset lo> <offset hi> 00 00 00, then 56 bytes from that offset.
function colourKeyboard(store, { offsetShift = 0 } = {}) {
  const fake = new FakeDevice();
  fake.onSend = (report) => {
    const d = report.data;
    const offset = d[3] | (d[4] << 8);
    const reply = new Uint8Array(64);
    const echoed = offset + offsetShift;
    reply.set([0xAA, 0x13, 0x3A, echoed & 0xFF, echoed >> 8]);
    reply.set(store.subarray(offset, offset + 56), 8);
    fake.reply(Array.from(reply));
  };
  return fake;
}

test('readKeyColours reads 7 pieces and places each colour at 3 × index', async () => {
  const store = new Uint8Array(392);
  store.set([0x08, 0x0C, 0xFE], 192); // key 64 (A): piece at offset 168, reply bytes 32-34
  const fake = colourKeyboard(store);
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  const colours = await kb.readKeyColours(link);
  assert.equal(colours.length, 126);
  assert.equal(colours[64], '#080cfe');
  assert.equal(colours[0], '#000000');
  assert.deepEqual(fake.sent.map((r) => r.data[3] | (r.data[4] << 8)), [0, 56, 112, 168, 224, 280, 336]);
  assert.deepEqual(bytes(fake.sent[3].data, 0, 5), [0x06, 0x13, 0x3A, 0xA8, 0x00]);
});

test('readKeyColours rejects a reply for another offset', async () => {
  const fake = colourKeyboard(new Uint8Array(392), { offsetShift: 56 });
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  await assert.rejects(kb.readKeyColours(link), /reply/i);
});

// The keyboard confirms a key write with AA 14 01, then the packet's bytes 3-10 echoed.
function keyWriteKeyboard({ failAt = -1 } = {}) {
  const fake = new FakeDevice();
  let n = 0;
  fake.onSend = (report) => {
    const reply = new Uint8Array(64);
    reply.set([0xAA, 0x14, 0x01]);
    reply.set(report.data.subarray(3, 11), 3);
    if (n++ === failAt) reply[9] ^= 0xFF; // a wrong colour echoed
    fake.reply(Array.from(reply));
  };
  return fake;
}

test('setKeyColours sends one 14 per write and counts confirmations', async () => {
  const fake = keyWriteKeyboard();
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  const confirmed = [];
  const replies = [];
  const writes = [{ index: 0, colour: '#ff0000' }, { index: 64, colour: '#080cfe' }];
  assert.equal(await kb.setKeyColours(link, writes, (w, reply) => { confirmed.push(w.index); replies.push(bytes(reply, 0, 4)); }), 2);
  assert.deepEqual(confirmed, [0, 64]);
  assert.deepEqual(replies, [[0xAA, 0x14, 0x01, 0x00], [0xAA, 0x14, 0x01, 0xC0]]);
  assert.deepEqual(fake.sent.map((r) => bytes(r.data, 0, 11)), [
    [0x06, 0x14, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0xFF, 0x00, 0x00],
    [0x06, 0x14, 0x03, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x08, 0x0C, 0xFE],
  ]);
});

test('setKeyColours rejects a reply that does not echo the key, with .saved = writes confirmed before it', async () => {
  const fake = keyWriteKeyboard({ failAt: 2 });
  const link = new HidLink(fake, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
  await link.open();
  const confirmed = [];
  const writes = [0, 1, 2, 3].map((index) => ({ index, colour: '#123456' }));
  const error = await kb.setKeyColours(link, writes, (w) => confirmed.push(w.index)).then(() => null, (e) => e);
  assert.ok(error instanceof Error);
  assert.match(error.message, /reply/i);
  assert.equal(error.saved, 2);
  assert.deepEqual(confirmed, [0, 1]);
  assert.equal(fake.sent.length, 3);
});
