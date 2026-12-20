// ICTUS WebHID link: the only place that sends bytes to a device.
// Every report is checked against the driver's allow-list before it leaves; commands go out one
// at a time, and each request takes the device's next reply (skipping unprompted reports).
(function () {
  'use strict';

  class BlockedReportError extends Error {
    constructor(message) { super(message); this.name = 'BlockedReportError'; }
  }

  class TimeoutError extends Error {
    constructor(message) { super(message); this.name = 'TimeoutError'; }
  }

  // report: { kind: 'output' | 'feature', reportId, data: Uint8Array }
  // rule:   { kind, reportId, length, prefix: number[], zeroAt?: number[], zeroFrom, test? }
  //         zeroAt lists byte positions inside the packet that must be 0 (e.g. between a key number
  //         and its colour); every byte from zeroFrom on must be 0 too. test(data), when given, must
  //         also return true (for checks a prefix can't express, such as allowed addresses).
  function isAllowed(rules, report) {
    const { kind, reportId, data } = report;
    return rules.some((rule) =>
      rule.kind === kind &&
      rule.reportId === reportId &&
      data.length === rule.length &&
      rule.prefix.every((byte, i) => data[i] === byte) &&
      (rule.zeroAt || []).every((i) => data[i] === 0) &&
      data.subarray(rule.zeroFrom).every((byte) => byte === 0) &&
      (!rule.test || rule.test(data) === true));
  }

  function describe(report) {
    const head = Array.from(report.data.subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join(' ');
    return `${report.kind} report ${report.reportId} (${report.data.length} bytes: ${head} ...)`;
  }

  class HidLink {
    constructor(device, { rules, isUnsolicited = () => false, timeoutMs = 1000 }) {
      this.device = device;
      this.rules = rules;
      this.isUnsolicited = isUnsolicited;
      this.timeoutMs = timeoutMs;
      this.waiter = null; // set only while a request waits for its reply
      this.queue = Promise.resolve();
      this.onInput = (event) => {
        const view = event.data;
        const data = new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength));
        if (!this.waiter || this.isUnsolicited(data)) return;
        const deliver = this.waiter;
        this.waiter = null;
        deliver(data);
      };
    }

    async open() {
      if (!this.device.opened) await this.device.open();
      this.device.removeEventListener('inputreport', this.onInput);
      this.device.addEventListener('inputreport', this.onInput);
    }

    async close() {
      this.device.removeEventListener('inputreport', this.onInput);
      if (this.device.opened) await this.device.close();
    }

    async send(report) {
      if (!isAllowed(this.rules, report)) throw new BlockedReportError(`Blocked ${describe(report)}`);
      if (report.kind === 'feature') await this.device.sendFeatureReport(report.reportId, report.data);
      else await this.device.sendReport(report.reportId, report.data);
    }

    // Read a feature report (GET_REPORT); only report IDs the driver's rules name may be read.
    async receiveFeature(reportId) {
      if (!this.rules.some((rule) => rule.kind === 'feature' && rule.reportId === reportId)) {
        throw new BlockedReportError(`Blocked reading feature report ${reportId}`);
      }
      const view = await this.device.receiveFeatureReport(reportId);
      return new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength));
    }

    // Send a report and resolve with the device's next reply. Requests run strictly in order.
    request(report) {
      const run = () => this.exchange(report);
      const result = this.queue.then(run, run);
      this.queue = result.catch(() => {});
      return result;
    }

    exchange(report) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.waiter = null;
          reject(new TimeoutError(`No reply from the device within ${this.timeoutMs} ms`));
        }, this.timeoutMs);
        // Armed before sending, so a reply that arrives while sendReport is still pending counts;
        // anything that arrived earlier was dropped because no waiter existed then.
        this.waiter = (data) => { clearTimeout(timer); resolve(data); };
        this.send(report).catch((error) => {
          clearTimeout(timer);
          this.waiter = null;
          reject(error);
        });
      });
    }
  }

  const api = { isAllowed, HidLink, BlockedReportError, TimeoutError };
  (globalThis.ICTUS = globalThis.ICTUS || {}).hid = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
