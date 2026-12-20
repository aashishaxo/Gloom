// ICTUS preview: how each of the keyboard's 16 built-in effects, and Custom lighting, is drawn on the page.
// These are ICTUS's own approximations from the effect names; the keyboard runs its own firmware
// animation, which may differ (the page says so next to the preview).
// sample(effect, key, t, ctx) returns { rgb: [r, g, b] in 0..1, i: intensity 0..1 }.
(function () {
  'use strict';

  const TAU = Math.PI * 2;
  const W = 23;
  const H = 6.25;
  const CX = 11.5;
  const CY = 3.1;

  // Speed 0-4 and brightness 0-4 as the preview reads them.
  const RATE = [0.35, 0.55, 0.8, 1.1, 1.5];
  const LEVEL = [0.22, 0.42, 0.62, 0.82, 1];

  function hsv(h, s, v) {
    h = ((h % 1) + 1) % 1;
    const i = Math.floor(h * 6);
    const f = h * 6 - i;
    const p = v * (1 - s);
    const q = v * (1 - f * s);
    const u = v * (1 - (1 - f) * s);
    return [[v, u, p], [q, v, p], [p, v, u], [p, q, v], [u, p, v], [v, p, q]][i % 6];
  }

  function hexRgb(hex) {
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  }

  // A small fixed pseudo-random number per integer, so rain and meteors repeat the same way.
  function rand(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  const frac = (x) => x - Math.floor(x);
  const bump = (d, width) => Math.exp(-((d / width) ** 2));

  // ctx: { colour: [r,g,b] or null for the effect's own colours, speed, presses: [{x, y, t}],
  //        keys: '#rrggbb' per grid number, for Custom lighting }
  // Returns { rgb, i } where i is the light's intensity 0..1 before brightness.
  function sample(effect, k, t, ctx) {
    const x = k.x + k.w / 2;
    const y = k.y + k.h / 2;
    const nx = x / W;
    const ny = y / H;
    const r = RATE[ctx.speed] ?? RATE[2];
    const own = (hue) => hsv(hue, 0.92, 1);
    const tint = (hue) => ctx.colour || own(hue);

    switch (effect) {
      case 0: return { rgb: [0, 0, 0], i: 0 };
      case 1: return { rgb: tint(nx), i: 1 };
      case 2: { // Breath
        const b = 0.5 - 0.5 * Math.cos(TAU * t * r * 0.45);
        return { rgb: tint(frac(t * r * 0.45 + 0.5) * 0.999), i: 0.06 + 0.94 * b };
      }
      case 3: { // Spin: a rainbow turning round the middle
        const a = Math.atan2(y - CY, (x - CX) * 0.45) / TAU;
        return { rgb: own(a + t * r * 0.3), i: 1 };
      }
      case 4: // Colour loop: the whole board steps through the colours together
        return { rgb: own(t * r * 0.12), i: 1 };
      case 5: // Stream: left to right
      case 7: { // Up-down wave: top to bottom (the keyboard runs both one way only, seen 2026-12-19)
        const pos = effect === 5 ? nx : ny * 0.5;
        const phase = pos - t * r * 0.35;
        if (ctx.colour) return { rgb: ctx.colour, i: 0.18 + 0.82 * (0.5 + 0.5 * Math.sin(TAU * phase * 2)) };
        return { rgb: own(phase), i: 1 };
      }
      case 6: { // Bloom: rings of colour opening out from the middle
        const d = Math.hypot((x - CX) * 0.5, y - CY);
        return { rgb: own(d / 7 - t * r * 0.35), i: 1 };
      }
      case 8: { // Cross: two bars sweeping past each other
        const span = W + 4;
        const p1 = frac(t * r * 0.28) * span - 2;
        const p2 = W - (frac(t * r * 0.28 + 0.5) * span - 2);
        const i = Math.max(bump(x - p1, 1.3), bump(x - p2, 1.3));
        return { rgb: tint(nx), i: 0.04 + 0.96 * i };
      }
      case 9: { // Rain: drops running down each column
        const col = Math.floor(x);
        const drop = frac(t * r * 0.5 + rand(col)) * (H + 3) - 1.5;
        const above = drop - y;
        const i = above >= 0 ? Math.exp(-above * 1.4) : bump(above, 0.35);
        return { rgb: tint(rand(col + 50)), i: Math.max(0, i) };
      }
      case 10: { // Meteor: streaks with a tail along each row
        const row = Math.round(k.y);
        const head = frac(t * r * 0.3 + rand(row)) * (W + 8) - 4;
        const behind = head - x;
        const i = behind >= 0 ? Math.exp(-behind * 0.45) : bump(behind, 0.4);
        return { rgb: own(row / 6 + t * 0.05), i };
      }
      case 11: // TrigSpread: rings from each key press, dark between
      case 12: { // TrigSpreadReverse: lit, with rings running out from each press
        let ring = 0;
        for (const p of ctx.presses) {
          const age = t - p.t;
          if (age < 0 || age > 1.8) continue;
          const d = Math.hypot(x - p.x, (y - p.y) * 1.2);
          ring = Math.max(ring, bump(d - age * r * 9, 0.9) * (1 - age / 1.8));
        }
        if (effect === 11) return { rgb: tint(nx), i: ring };
        return { rgb: tint(nx), i: 0.35 + 0.65 * ring };
      }
      case 13: { // TrigSingle: the pressed key lights, then fades
        let i = 0;
        for (const p of ctx.presses) {
          const age = t - p.t;
          if (age >= 0 && p.k === k) i = Math.max(i, 1 - age / (0.5 + 0.9 / r));
        }
        return { rgb: tint(nx), i: Math.max(0, i) };
      }
      case 14: { // Sudoku: nine zones (3 x 3) lighting in turn
        const zone = Math.min(2, Math.floor(nx * 3)) + 3 * Math.min(2, Math.floor(ny * 3));
        const step = t * r * 1.1;
        const on = Math.floor(step) % 9;
        const fade = 1 - frac(step);
        const prev = (on + 8) % 9;
        const i = zone === on ? 1 : zone === prev ? fade * 0.6 : 0.05;
        return { rgb: tint(zone / 9), i };
      }
      case 15: { // Tide: light rising from the front row and falling back
        const level = 0.5 + 0.5 * Math.sin(TAU * t * r * 0.22);
        const height = 1 - ny;
        return { rgb: tint(height * 0.5), i: 0.08 + 0.92 * Math.min(1, Math.max(0, (level - height) * 4 + 0.5)) };
      }
      case 16: { // Custom lighting: each key in its own colour; the brightest channel is its intensity
        const colour = ctx.keys?.[k.index];
        const c = colour ? hexRgb(colour) : [0, 0, 0];
        const i = Math.max(...c);
        return i === 0 ? { rgb: [0, 0, 0], i: 0 } : { rgb: c.map((v) => v / i), i };
      }
      default: return { rgb: [0, 0, 0], i: 0 };
    }
  }

  // One row of keys lit with an effect at time t, for the strip on each effect's tile: one [r, g, b]
  // in 0..1 per key, intensity applied. Press effects get a press on the row's middle key every 1.6 s,
  // timed so a still frame at t = 1.35 shows it 0.35 s after the press.
  function strip(effect, keys, t, ctx) {
    const mid = keys[Math.floor(keys.length / 2)];
    const age = (((t - 1) % 1.6) + 1.6) % 1.6;
    const presses = [{ k: mid, x: mid.x + mid.w / 2, y: mid.y + mid.h / 2, t: t - age }];
    return keys.map((k) => {
      const { rgb, i } = sample(effect, k, t, { ...ctx, presses });
      return rgb.map((c) => c * Math.min(1, Math.max(0, i)));
    });
  }

  const api = { sample, strip, hsv, hexRgb, LEVEL, RATE, PRESS_EFFECTS: new Set([11, 12, 13]) };
  const ns = (globalThis.ICTUS = globalThis.ICTUS || {});
  ns.effects = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
