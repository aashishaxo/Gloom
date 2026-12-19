// ICTUS driver: Ant Esports MK1300 V2 keyboard (36AE:FE9C), lighting: built-in effects and per-key colours.
// Protocol notes: docs/protocol/lighting.md. Commands are 64-byte output reports with no report ID
// on the vendor collection (usage page 0xFF00, usage 2): byte 0 = 0x06, byte 1 = command.
(function () {
  'use strict';

  const match = { vendorId: 0x36AE, productId: 0xFE9C, usagePage: 0xFF00, usage: 0x0002 };

  // The vendor app's effects, in its order (value = the byte the keyboard takes), under its English
  // names with the typos fixed (ColorLoop, UDWawe, Soduko), so people who know the app find them.
  const COLOR = new Set([1, 2, 5, 7, 8, 9, 11, 12, 13, 14, 15]);
  // Custom lighting (16, the app's "CustomLighting") gives every key its own colour; the app offers
  // no brightness, speed or single colour for it.
  const CUSTOM = 16;
  const NAMES = ['Off', 'Static', 'Breath', 'Spin', 'Colour loop', 'Stream', 'Bloom', 'Up-down wave', 'Cross',
    'Rain', 'Meteor', 'TrigSpread', 'TrigSpreadReverse', 'TrigSingle', 'Sudoku', 'Tide', 'Custom lighting'];
  const effects = NAMES.map((name, value) => ({
    value,
    name,
    brightness: value !== 0 && value !== CUSTOM,
    speed: value !== 0 && value !== 1 && value !== CUSTOM,
    color: COLOR.has(value),
    // Rain at speed 4 leaves every key dark, in the vendor app too (seen 2026-12-19).
    maxSpeed: value === 9 ? 3 : 4,
    perKey: value === CUSTOM,
  }));

  // Keys are numbered by grid position, row × 21 + column (the vendor device file): 6 rows of 21.
  const KEY_SLOTS = 126;

  const defaults = { effect: 1, brightness: 3, speed: 1, colorOn: true, color: '#F44E3B' };

  const CMD_READ_LIGHT = 0x0A;
  const CMD_WRITE_LIGHT = 0x0B;
  const CMD_READ_EFFECT = 0x16; // one effect's saved settings; the vendor app sends it on every effect switch
  const LIGHT_FIELDS = 0x0B; // the write command carries 11 bytes of lighting data
  const CMD_READ_KEYS = 0x13; // per-key colours, 56 bytes (RGB × key) per read
  const CMD_WRITE_KEY = 0x14; // one key's colour
  const KEYS_PIECE = 0x3A; // the read's length byte: 58 = 2 offset bytes + 56 colour bytes
  const PIECE = 56;

  const rules = [
    { kind: 'output', reportId: 0, length: 64, prefix: [0x06, CMD_READ_LIGHT], zeroFrom: 2 },
    { kind: 'output', reportId: 0, length: 64, prefix: [0x06, CMD_WRITE_LIGHT, LIGHT_FIELDS, 0x00, 0x00, 0x01, 0x00], zeroFrom: 16 },
    { kind: 'output', reportId: 0, length: 64, prefix: [0x06, CMD_READ_EFFECT, 0x00, 0x00, 0x00, 0x01, 0x00], zeroFrom: 8 },
    { kind: 'output', reportId: 0, length: 64, prefix: [0x06, CMD_READ_KEYS, KEYS_PIECE], zeroFrom: 5 },
    { kind: 'output', reportId: 0, length: 64, prefix: [0x06, CMD_WRITE_KEY, 0x03], zeroAt: [5, 6, 7], zeroFrom: 11 },
  ];

  function clamp(n, max) {
    if (typeof n !== 'number' || !Number.isFinite(n)) throw new RangeError(`Not a number: ${n}`);
    return Math.min(max, Math.max(0, Math.round(n)));
  }

  function effectFor(value) {
    const effect = effects.find((e) => e.value === value);
    if (!effect) throw new RangeError(`Unknown effect: ${value}`);
    return effect;
  }

  // Hue 0-360 degrees and saturation/value 0-1 scaled to 0-255, rounded down like the vendor app.
  // Multiplying before dividing keeps whole-number results exact (120 degrees -> 85, not 84).
  function hexToHsvBytes(hex) {
    if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) throw new RangeError(`Not a colour: ${hex}`);
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const max = Math.max(r, g, b);
    const delta = max - Math.min(r, g, b);
    let hue = 0;
    if (delta !== 0) {
      if (max === r) hue = 60 * (((g - b) / delta + 6) % 6);
      else if (max === g) hue = 60 * ((b - r) / delta + 2);
      else hue = 60 * ((r - g) / delta + 4);
    }
    const h = Math.floor((hue * 255) / 360);
    const s = max === 0 ? 0 : Math.floor((delta * 255) / max);
    return [h, s, max];
  }

  function hsvBytesToHex(h, s, v) {
    const hue = (h * 360) / 255;
    const sat = s / 255;
    const val = v / 255;
    const chroma = val * sat;
    const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
    const m = val - chroma;
    const sector = Math.floor(hue / 60) % 6;
    const [r, g, b] = [
      [chroma, x, 0], [x, chroma, 0], [0, chroma, x], [0, x, chroma], [x, 0, chroma], [chroma, 0, x],
    ][sector];
    const toHex = (c) => Math.round((c + m) * 255).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  function encodeReadLight() {
    const data = new Uint8Array(64);
    data.set([0x06, CMD_READ_LIGHT]);
    return data;
  }

  // Byte 7 is the effect; effectFor keeps it to the effects ICTUS offers.
  function encodeReadEffect(value) {
    const data = new Uint8Array(64);
    data.set([0x06, CMD_READ_EFFECT, 0x00, 0x00, 0x00, 0x01, 0x00, effectFor(value).value]);
    return data;
  }

  // Seen on the keyboard 2026-12-19: Breath with its colour flag on ignores brightness.
  function brightnessIgnored(settings) {
    return settings.effect === 2 && settings.colorOn === true;
  }

  function encodeLight(settings) {
    const effect = effectFor(settings.effect);
    const [h, s, v] = hexToHsvBytes(settings.color);
    const data = new Uint8Array(64);
    data.set([
      0x06, CMD_WRITE_LIGHT, LIGHT_FIELDS, 0x00, 0x00,
      0x01, // "type": always 1 in the vendor app
      0x00,
      effect.value,
      clamp(settings.brightness, 4),
      clamp(settings.speed, 4),
      // Direction. The vendor app's Stream/Wave arrows send 0 or 1, but this keyboard ignores the
      // byte (2026-12-19), so ICTUS offers no direction and sends the app's no-arrow value.
      0x01,
      // Only effects with a colour setting get the flag: on Meteor and the like it replaces their
      // own colours with one colour, which the vendor app never does.
      effect.color && settings.colorOn ? 1 : 0,
      0x00,
      h, s, v,
    ]);
    return data;
  }

  // Reply to the read command: byte 2 = field count, then the write's 11 fields from byte 5.
  // A 10-field reply was seen once (2026-12-19) with the colour bytes moved; its colour is
  // left unknown (null) instead of being read from the wrong bytes.
  function decodeLight(reply) {
    const full = reply[2] === LIGHT_FIELDS;
    return {
      effect: reply[7],
      brightness: reply[8],
      speed: reply[9],
      direction: reply[10],
      colorOn: full ? reply[11] === 1 : null,
      color: full ? hsvBytesToHex(reply[13], reply[14], reply[15]) : null,
    };
  }

  // The keyboard announces lighting changed on the keyboard itself (Fn keys) with an AA FA report.
  function isUnsolicited(data) {
    return data[0] === 0xAA && data[1] === 0xFA;
  }

  // The keyboard answers every command with AA followed by that command's number (seen in capture).
  function expectReply(reply, command) {
    if (reply[0] !== 0xAA || reply[1] !== command) {
      const head = Array.from(reply.subarray(0, 4), (b) => b.toString(16).padStart(2, '0')).join(' ');
      throw new Error(`Unexpected reply from the keyboard (${head} …) to command ${command.toString(16)}`);
    }
    return reply;
  }

  async function read(link) {
    const reply = await link.request({ kind: 'output', reportId: 0, data: encodeReadLight() });
    return decodeLight(expectReply(reply, CMD_READ_LIGHT));
  }

  // One effect's saved settings (the keyboard keeps them per effect). Reply: AA 16, same fields as 0A.
  async function readEffect(link, value) {
    const reply = expectReply(await link.request({ kind: 'output', reportId: 0, data: encodeReadEffect(value) }), CMD_READ_EFFECT);
    if (reply[7] !== value) throw new Error(`Unexpected reply from the keyboard: settings for effect ${reply[7]}, not ${value}`);
    return decodeLight(reply);
  }

  // What the keyboard shows now. 0A names the effect, but after a write its colour bytes can move
  // (seen 2026-12-19), so the settings come from that effect's own record, as after an effect pick.
  async function readCurrent(link) {
    const now = await read(link);
    if (!effects.some((e) => e.value === now.effect)) return now;
    return readEffect(link, now.effect);
  }

  async function apply(link, settings) {
    const reply = await link.request({ kind: 'output', reportId: 0, data: encodeLight(settings) });
    return expectReply(reply, CMD_WRITE_LIGHT);
  }

  // Per-key colours, as the vendor app reads them at start-up: 06 13 3A <offset lo> <offset hi>,
  // offsets 0, 56, … 336. Key i's colour is bytes 3i to 3i + 2 (R, G, B) of the joined pieces.
  function encodeReadKeyColours(offset) {
    if (!Number.isInteger(offset) || offset < 0 || offset > 6 * PIECE || offset % PIECE !== 0) {
      throw new RangeError(`Not a key-colour offset: ${offset}`);
    }
    const data = new Uint8Array(64);
    data.set([0x06, CMD_READ_KEYS, KEYS_PIECE, offset & 0xFF, offset >> 8]);
    return data;
  }

  function rgbBytes(hex) {
    if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) throw new RangeError(`Not a colour: ${hex}`);
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  }

  // One key: 06 14 03 <3 × index lo> <3 × index hi> 00 00 00 R G B (seen 2026-12-19).
  function encodeKeyColour(index, hex) {
    if (!Number.isInteger(index) || index < 0 || index >= KEY_SLOTS) throw new RangeError(`Not a key number: ${index}`);
    const at = 3 * index;
    const data = new Uint8Array(64);
    data.set([0x06, CMD_WRITE_KEY, 0x03, at & 0xFF, at >> 8, 0x00, 0x00, 0x00, ...rgbBytes(hex)]);
    return data;
  }

  // Reply: AA 13 3A <offset lo> <offset hi> 00 00 00, then 56 colour bytes from byte 8.
  async function readKeyColours(link) {
    const joined = new Uint8Array(7 * PIECE);
    for (let offset = 0; offset < joined.length; offset += PIECE) {
      const reply = expectReply(await link.request({ kind: 'output', reportId: 0, data: encodeReadKeyColours(offset) }), CMD_READ_KEYS);
      if (reply[2] !== KEYS_PIECE || (reply[3] | (reply[4] << 8)) !== offset) {
        throw new Error(`Unexpected reply from the keyboard: key colours at offset ${reply[3] | (reply[4] << 8)}, not ${offset}`);
      }
      joined.set(reply.subarray(8, 8 + PIECE), offset);
    }
    const hex = (b) => b.toString(16).padStart(2, '0');
    return Array.from({ length: KEY_SLOTS }, (_, i) => `#${hex(joined[3 * i])}${hex(joined[3 * i + 1])}${hex(joined[3 * i + 2])}`);
  }

  // One 14 per write, in the order given. The keyboard confirms each with AA 14 01 and the packet's
  // bytes 3-10 echoed; onConfirmed gets the write and that reply. On a failure the error carries
  // .saved, the writes confirmed before it.
  async function setKeyColours(link, writes, onConfirmed = () => {}) {
    let saved = 0;
    for (const write of writes) {
      let reply;
      try {
        const data = encodeKeyColour(write.index, write.colour);
        reply = expectReply(await link.request({ kind: 'output', reportId: 0, data }), CMD_WRITE_KEY);
        if (reply[2] !== 0x01 || !data.subarray(3, 11).every((b, i) => reply[3 + i] === b)) {
          throw new Error(`Unexpected reply from the keyboard: it did not confirm key ${write.index}`);
        }
      } catch (error) {
        error.saved = saved;
        throw error;
      }
      saved += 1;
      onConfirmed(write, reply);
    }
    return saved;
  }

  const api = {
    match, effects, defaults, rules, KEY_SLOTS,
    hexToHsvBytes, hsvBytesToHex, encodeLight, encodeReadLight, encodeReadEffect, decodeLight, isUnsolicited,
    brightnessIgnored, read, readEffect, readCurrent, apply,
    encodeReadKeyColours, encodeKeyColour, readKeyColours, setKeyColours,
  };
  const ns = (globalThis.ICTUS = globalThis.ICTUS || {});
  (ns.drivers = ns.drivers || {}).mk1300v2 = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
