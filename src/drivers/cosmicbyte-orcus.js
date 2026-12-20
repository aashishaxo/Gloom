// ICTUS driver: Cosmic Byte Orcus mouse (30FA:1440), lighting only.
// Protocol notes: docs/protocol/orcus.md ("Lighting map"). Everything goes through feature report 7
// (7-byte payload) on the vendor collection 0xFF01/1. The mouse can't be read back, so a save writes
// the lighting bytes in the same frame the Cosmic Byte app uses for its full uploads:
//   read report 7, 1 byte 03 at 0x0001, the lighting chunks, then 10 and a final 00.
(function () {
  'use strict';

  const match = { vendorId: 0x30FA, productId: 0x1440, usagePage: 0xFF01, usage: 0x0001 };

  const REPORT = 7;
  const HEAD = 0x18;
  const CMD_LOAD = 0x03; // 18 03 <i> <base lo> <base hi> <value> <len-1>
  const CMD_WRITE = 0x09; // 18 09 00 <base lo> <base hi> 00 <len-1>
  const CMD_AFTER = 0x00; // 18 00 00 <base lo> <base hi> 00 00, after every write; once more at 0x0000 to end
  const CMD_END = 0x10;
  const START_ADDR = 0x0001; // the app writes 03 here first in every upload
  const START_VALUE = 0x03;
  const WRITE_PAUSE_MS = 20; // the app waits about 16 ms after each write

  const NO = { brightness: false, speed: false, colours: false, symmetry: false, direction: [] };
  const fx = (name, controls = {}, extra = {}) => ({ name, controls: { ...NO, ...controls }, ...extra });
  const ALL = { brightness: true, speed: true, colours: true, symmetry: true };
  // The app's effect menu, in its order; value = LED_TYPE = position. Controls as the app shows them.
  const effects = [
    fx('DPI Breathing Effect', { speed: true }, { preview: 'breathe' }),
    fx('Cycle Breathing Effect', { speed: true, colours: true }, { preview: 'breathe' }),
    fx('Light On', { brightness: true }, { preview: 'static' }),
    fx('Flowing Water Effect', { ...ALL, direction: [0, 1, 2, 3] }, { preview: 'flow' }),
    fx('Mono Water Effect', { ...ALL, direction: [0, 1, 2] }, { preview: 'flow' }),
    fx('Comet Streak', { ...ALL, direction: [0, 1, 2] }, { preview: 'flow' }),
    fx('Neon', { speed: true }, { preview: 'cycle' }),
    fx('Ambilight', { speed: true, symmetry: true, direction: [0, 1] }, { preview: 'cycle' }),
    fx('Flicker', { speed: true }, { preview: 'cycle' }),
    fx('Star Trek', {}, { preview: 'cycle' }),
    fx('Ripple', { speed: true, direction: [0, 1] }, { preview: 'flow' }),
    fx('Enraptured', { speed: true }, { preview: 'cycle' }),
    fx('Button Response', {}, { preview: 'none', buttonResponse: true }),
    fx('LED Off', {}, { preview: 'off' }),
  ].map((e, value) => ({ value, buttonResponse: false, ...e }));

  const DIRECTIONS = ['Clockwise', 'Anti Clockwise', 'Two way', 'Overwrite'];
  const ranges = { brightness: [0, 6], speed: [0, 5] };

  // The app's colour dialog swatches (skins/color_normal.jpg), as the mouse's 0-15 levels.
  const swatches = [
    ['Red', [15, 0, 0]], ['Pink', [15, 0, 7]], ['Purple', [7, 0, 15]], ['Blue', [0, 2, 15]], ['Sky blue', [0, 7, 15]],
    ['Cyan', [0, 15, 15]], ['Teal', [0, 15, 10]], ['Green', [2, 15, 0]], ['Yellow', [15, 14, 0]], ['Orange', [15, 5, 0]],
  ].map(([name, rgb]) => ({ name, rgb }));

  // Factory lighting ([ShareData] in configReset.ini), colour levels un-inverted.
  const defaults = Object.freeze({
    effect: 7, brightness: 2, speed: 3,
    colours: [[15, 14, 0], [0, 7, 15], [15, 0, 7], [0, 15, 4], [15, 0, 0], [0, 15, 15], [7, 0, 15]],
    colourOn: 127, symmetry: 0, direction: 0,
  });

  // Factory DPI stage colours, stored (not inverted) in the low nibbles of 0x20-0x31. ICTUS leaves them
  // as they are (user, 2026-12-20), so every lighting save writes these values back unchanged.
  const DPI_COLOURS = [[0, 0, 15], [15, 15, 0], [0, 15, 0], [15, 0, 15], [0, 15, 15], [15, 0, 0]];

  // Lighting bytes: the bits that hold lighting, and the value every recording shows in the others.
  const FIXED = new Map([
    [0x1C, { mask: 0x7F, fixed: 0x80 }],
    [0x1D, { mask: 0x7F, fixed: 0x80 }],
    ...DPI_COLOURS.flat().map((v, i) => [0x20 + i, { mask: 0xF0, fixed: v }]),
    [0x33, { mask: 0x80, fixed: 0x7F }],
    [0x3A, { mask: 0x70, fixed: 0x07 }],
    [0x3E, { mask: 0xFF, fixed: 0x00 }],
    [0x3F, { mask: 0xFF, fixed: 0x00 }],
  ]);

  function effectByte(effect, speed) {
    if (effect === 13) return 0x87; // LED Off: the app writes 87 whatever the speed
    if (effect === 12) return 0x80 | (1 << 4) | 0x08 | speed; // Button Response
    return 0x80 | ((effect & 0x07) << 4) | speed; // 8-11 reuse codes 0-3, flagged in 0x33
  }

  function lightingBytes(s) {
    const inv = (level) => 15 - level;
    const out = new Map();
    out.set(0x1C, effectByte(s.effect, s.speed));
    out.set(0x1D, 0x80 | s.colourOn);
    for (let i = 0; i < 6; i++) {
      for (let c = 0; c < 3; c++) out.set(0x20 + 3 * i + c, (inv(s.colours[i][c]) << 4) | DPI_COLOURS[i][c]);
    }
    out.set(0x33, (s.effect >= 8 && s.effect <= 11 ? 0x80 : 0) | 0x7F);
    out.set(0x3A, (s.symmetry << 6) | (s.direction << 4) | 0x07);
    const [r, g, b] = s.colours[6];
    out.set(0x3E, (inv(r) << 4) | inv(g));
    out.set(0x3F, (s.brightness << 4) | inv(b));
    return out;
  }

  function chunks(bytes) {
    const out = [];
    for (const addr of [...bytes.keys()].sort((a, b) => a - b)) {
      const last = out[out.length - 1];
      const joins = last && last.base + last.values.length === addr && (last.base >> 3) === (addr >> 3);
      if (joins) last.values.push(bytes.get(addr));
      else out.push({ base: addr, values: [bytes.get(addr)] });
    }
    return out;
  }

  const lo = (addr) => addr & 0xFF;
  const hi = (addr) => addr >> 8;

  function chunkPackets({ base, values }) {
    const n = values.length - 1;
    return [
      ...values.map((v, i) => Uint8Array.of(HEAD, CMD_LOAD, i, lo(base), hi(base), v, n)),
      Uint8Array.of(HEAD, CMD_WRITE, 0, lo(base), hi(base), 0, n),
      Uint8Array.of(HEAD, CMD_AFTER, 0, lo(base), hi(base), 0, 0),
    ];
  }

  function savePackets(settings) {
    return [
      ...chunkPackets({ base: START_ADDR, values: [START_VALUE] }),
      ...chunks(lightingBytes(settings)).flatMap(chunkPackets),
      Uint8Array.of(HEAD, CMD_END, 0, 0, 0, 0, 0),
      Uint8Array.of(HEAD, CMD_AFTER, 0, 0, 0, 0, 0),
    ];
  }

  // A chunk ICTUS may write: inside one 8-byte block and made only of lighting bytes (or the start byte).
  function chunkAllowed(base, len) {
    if (len < 1 || len > 8 || (base >> 3) !== ((base + len - 1) >> 3)) return false;
    if (base === START_ADDR) return len === 1;
    for (let a = base; a < base + len; a++) if (!FIXED.has(a)) return false;
    return true;
  }

  function packetAllowed(d) {
    const base = d[3] | (d[4] << 8);
    switch (d[1]) {
      case CMD_LOAD: {
        const len = d[6] + 1;
        if (d[2] >= len || !chunkAllowed(base, len)) return false;
        if (base === START_ADDR) return d[5] === START_VALUE;
        const addr = base + d[2];
        const { mask, fixed } = FIXED.get(addr);
        if (addr === 0x1D && (d[5] & mask) === 0) return false; // no colour ticked: never seen from the app
        return (d[5] & ~mask & 0xFF) === fixed; // non-lighting bits keep their recorded value
      }
      case CMD_WRITE: return d[2] === 0 && d[5] === 0 && chunkAllowed(base, d[6] + 1);
      case CMD_AFTER: return d[2] === 0 && d[5] === 0 && d[6] === 0 && (base === 0 || chunkAllowed(base, 1));
      case CMD_END: return d.subarray(2).every((b) => b === 0);
      default: return false;
    }
  }

  const rules = [{ kind: 'feature', reportId: REPORT, length: 7, prefix: [HEAD], zeroFrom: 7, test: packetAllowed }];

  const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  const clamp = (v, min, max, fallback) =>
    (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);
  const validColours = (c) => Array.isArray(c) && c.length === 7 &&
    c.every((rgb) => Array.isArray(rgb) && rgb.length === 3 && rgb.every((v) => int(v, 0, 15)));

  function normalize(settings) {
    const s = settings && typeof settings === 'object' ? settings : {};
    return {
      effect: int(s.effect, 0, effects.length - 1) ? s.effect : defaults.effect,
      brightness: clamp(s.brightness, ...ranges.brightness, defaults.brightness),
      speed: clamp(s.speed, ...ranges.speed, defaults.speed),
      colours: validColours(s.colours) ? s.colours.map((rgb) => [...rgb]) : defaults.colours.map((rgb) => [...rgb]),
      colourOn: int(s.colourOn, 1, 127) ? s.colourOn : defaults.colourOn, // 0 (nothing ticked) was never seen from the app
      symmetry: s.symmetry === 0 || s.symmetry === 1 ? s.symmetry : defaults.symmetry,
      direction: int(s.direction, 0, 3) ? s.direction : defaults.direction,
    };
  }

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Save lighting to the mouse. Rejects with an error carrying sentCount (packets sent before the failure).
  async function apply(link, settings, { sleep = wait } = {}) {
    const packets = savePackets(normalize(settings));
    let sentCount = 0;
    try {
      await link.receiveFeature(REPORT);
      for (const data of packets) {
        await link.send({ kind: 'feature', reportId: REPORT, data });
        sentCount++;
        if (data[1] === CMD_WRITE) await sleep(WRITE_PAUSE_MS);
      }
    } catch (error) {
      error.sentCount = sentCount;
      error.total = packets.length;
      throw error;
    }
    return packets.length;
  }

  const api = {
    match, effects, ranges, swatches, defaults, DIRECTIONS,
    normalize, lightingBytes, chunks, savePackets, rules, apply,
  };
  const ns = (globalThis.ICTUS = globalThis.ICTUS || {});
  (ns.drivers = ns.drivers || {}).orcus = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
