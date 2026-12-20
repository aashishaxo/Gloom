'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isAllowed, HidLink, BlockedReportError, TimeoutError } = require('../src/hid.js');
const { FakeDevice } = require('./fake-device.js');

const RULES = [{ kind: 'output', reportId: 0, length: 64, prefix: [0x06, 0x0A], zeroFrom: 2 }];

function packet(head, length = 64) {
  const data = new Uint8Array(length);
  data.set(head);
  return data;
}

const readReport = () => ({ kind: 'output', reportId: 0, data: packet([0x06, 0x0A]) });

async function openLink(options = {}) {
  const fake = new FakeDevice();
  const link = new HidLink(fake, { rules: RULES, ...options });
  await link.open();
  return { fake, link };
}

test('isAllowed accepts a matching report', () => {
  assert.equal(isAllowed(RULES, readReport()), true);
});

test('isAllowed rejects wrong prefix, length, kind, reportId or a non-zero tail', () => {
  const tail = packet([0x06, 0x0A]);
  tail[40] = 0x01;
  const cases = {
    'wrong prefix': { kind: 'output', reportId: 0, data: packet([0x06, 0x0B]) },
    'wrong length': { kind: 'output', reportId: 0, data: packet([0x06, 0x0A], 63) },
    'wrong kind': { kind: 'feature', reportId: 0, data: packet([0x06, 0x0A]) },
    'wrong report id': { kind: 'output', reportId: 1, data: packet([0x06, 0x0A]) },
    'non-zero tail': { kind: 'output', reportId: 0, data: tail },
  };
  for (const [name, report] of Object.entries(cases)) {
    assert.equal(isAllowed(RULES, report), false, name);
  }
});

test('isAllowed honours zeroAt', () => {
  const rules = [{ kind: 'output', reportId: 0, length: 64, prefix: [0x06, 0x14, 0x03], zeroAt: [5, 6, 7], zeroFrom: 11 }];
  const ok = packet([0x06, 0x14, 0x03, 0xC0, 0x00, 0x00, 0x00, 0x00, 0x08, 0x0C, 0xFE]);
  assert.equal(isAllowed(rules, { kind: 'output', reportId: 0, data: ok }), true);
  const bad = packet([0x06, 0x14, 0x03, 0xC0, 0x00, 0x00, 0x01, 0x00, 0x08, 0x0C, 0xFE]);
  assert.equal(isAllowed(rules, { kind: 'output', reportId: 0, data: bad }), false);
});

test('send blocks a report not on the list', async () => {
  const { fake, link } = await openLink();
  await assert.rejects(link.send({ kind: 'output', reportId: 0, data: packet([0x06, 0x0B]) }), BlockedReportError);
  assert.equal(fake.sent.length, 0);
});

test('send routes output reports to sendReport and feature reports to sendFeatureReport', async () => {
  const rules = [...RULES, { kind: 'feature', reportId: 7, length: 7, prefix: [0x18], zeroFrom: 1 }];
  const { fake, link } = await openLink({ rules });
  await link.send(readReport());
  await link.send({ kind: 'feature', reportId: 7, data: packet([0x18], 7) });
  assert.deepEqual(fake.sent.map((r) => [r.kind, r.reportId, r.data[0]]), [['output', 0, 0x06], ['feature', 7, 0x18]]);
});

test('request skips earlier and unsolicited reports', async () => {
  const { fake, link } = await openLink({ isUnsolicited: (d) => d[0] === 0xAA && d[1] === 0xFA });
  fake.reply([0x11]); // stale report that arrived before the command
  fake.onSend = () => {
    fake.reply([0xAA, 0xFA]); // keyboard announcing a Fn-key lighting change
    fake.reply([0x06, 0x0A, 0x42]);
  };
  const reply = await link.request(readReport());
  assert.deepEqual([...reply.slice(0, 3)], [0x06, 0x0A, 0x42]);
});

test('request times out', async () => {
  const { link } = await openLink({ timeoutMs: 50 });
  await assert.rejects(link.request(readReport()), TimeoutError);
});

test('a failed request does not block the next one', async () => {
  const { fake, link } = await openLink({ timeoutMs: 50 });
  await assert.rejects(link.request(readReport()), TimeoutError);
  fake.onSend = () => fake.reply([0x06, 0x0A, 0x01]);
  const reply = await link.request(readReport());
  assert.equal(reply[2], 0x01);
});

test('concurrent requests are serialized', async () => {
  const { fake, link } = await openLink();
  const sentWhenAnswered = [];
  fake.onSend = () => setTimeout(() => {
    sentWhenAnswered.push(fake.sent.length);
    fake.reply([0x06, 0x0A]);
  }, 5);
  await Promise.all([link.request(readReport()), link.request(readReport())]);
  assert.deepEqual(sentWhenAnswered, [1, 2]);
  assert.equal(fake.sent.length, 2);
});

test('isAllowed applies a rule test after the prefix', () => {
  const rules = [{ kind: 'feature', reportId: 7, length: 7, prefix: [0x18], zeroFrom: 7, test: (d) => d[1] === 0x10 }];
  assert.equal(isAllowed(rules, { kind: 'feature', reportId: 7, data: Uint8Array.of(0x18, 0x10, 0, 0, 0, 0, 0) }), true);
  assert.equal(isAllowed(rules, { kind: 'feature', reportId: 7, data: Uint8Array.of(0x18, 0x11, 0, 0, 0, 0, 0) }), false);
});

test('receiveFeature reads an allowed feature report and blocks others', async () => {
  const fake = new FakeDevice();
  const link = new HidLink(fake, { rules: [{ kind: 'feature', reportId: 7, length: 7, prefix: [0x18], zeroFrom: 7 }] });
  await link.open();
  assert.deepEqual(Array.from(await link.receiveFeature(7)), [0x07, 0x00, 0x52, 0x09, 0x37, 0x00, 0x03, 0x77]);
  await assert.rejects(link.receiveFeature(6), BlockedReportError);
  assert.deepEqual(fake.sent.map((r) => [r.kind, r.reportId]), [['feature-read', 7]]);
});
