'use strict';
// Test double for a WebHID HIDDevice: records what is sent and lets tests push input reports.

class FakeDevice extends EventTarget {
  constructor() {
    super();
    this.opened = false;
    this.sent = []; // [{ kind, reportId, data: Uint8Array }]
    this.onSend = null; // optional (report) => void, used to answer like a real device
  }

  async open() { this.opened = true; }

  async close() { this.opened = false; }

  async sendReport(reportId, data) { this._record('output', reportId, data); }

  async sendFeatureReport(reportId, data) { this._record('feature', reportId, data); }

  _record(kind, reportId, data) {
    const report = { kind, reportId, data: new Uint8Array(data) };
    this.sent.push(report);
    if (this.onSend) this.onSend(report);
  }

  // Deliver an input report the way WebHID does: report ID 0, 64 bytes, as a DataView.
  reply(bytes) {
    const buffer = new Uint8Array(64);
    buffer.set(bytes);
    const event = new Event('inputreport');
    event.reportId = 0;
    event.device = this;
    event.data = new DataView(buffer.buffer);
    this.dispatchEvent(event);
  }
}

module.exports = { FakeDevice };
