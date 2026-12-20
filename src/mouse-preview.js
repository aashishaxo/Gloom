// Draws the Orcus from above (ICTUS's own drawing, no vendor art) and animates an approximation of
// each lighting effect on the lit area around the logo. Nothing here is read from the mouse.
(function () {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const CX = 150;
  const LOGO = { x: 150, y: 358, r: 21 };
  const GLOW = { a: 76, b: 68 }; // holes inside this ellipse round the logo are lit

  // Proportions taken from the Cosmic Byte app's top view of the Orcus (skins/led_normal.jpg),
  // measured, not traced: broad rounded front, near-straight sides, widest just behind the middle,
  // a wide U at the back.

  // Right half of the shell, top centre to bottom centre; the left half is its mirror.
  const RIGHT = [
    [[150, 20], [206, 20], [258, 32], [262, 96]],
    [[262, 96], [265, 150], [262, 220], [265, 260]],
    [[265, 260], [268, 300], [270, 340], [268, 380]],
    [[268, 380], [266, 430], [230, 462], [150, 462]],
  ];
  const fmt = (n) => +n.toFixed(2);
  const shellPath = (() => {
    const seg = (s) => `C${s[1].join(' ')} ${s[2].join(' ')} ${s[3].join(' ')}`;
    const mirror = (p) => [2 * CX - p[0], p[1]];
    const left = RIGHT.slice().reverse().map((s) => [mirror(s[3]), mirror(s[2]), mirror(s[1]), mirror(s[0])]);
    return `M${RIGHT[0][0].join(' ')} ${RIGHT.map(seg).join(' ')} ${left.map(seg).join(' ')}Z`;
  })();

  // half-width of the shell at height y, from the sampled outline
  const outline = RIGHT.flatMap((s) => Array.from({ length: 40 }, (_, i) => {
    const t = i / 40, u = 1 - t;
    const k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return [0, 1].map((a) => k.reduce((sum, w, j) => sum + w * s[j][a], 0));
  }));
  function halfWidth(y) {
    for (let i = 1; i < outline.length; i++) {
      const [x0, y0] = outline[i - 1], [x1, y1] = outline[i];
      if (y >= y0 && y <= y1) return (x0 + (x1 - x0) * ((y - y0) / (y1 - y0 || 1))) - CX;
    }
    return 0;
  }

  const hexPoints = (x, y, r) => Array.from({ length: 6 }, (_, k) => {
    const a = Math.PI / 180 * (60 * k - 90);
    return `${fmt(x + r * Math.cos(a))},${fmt(y + r * Math.sin(a))}`;
  }).join(' ');
  const angleOf = (dx, dy) => (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI); // 0 at the front, clockwise

  function buildHoles() {
    const r = 8.4, pitchX = Math.sqrt(3) * r + 4.8, pitchY = 1.5 * r + 4.2;
    const holes = [];
    for (let row = 0, y = 156; y < 462; row++, y += pitchY) {
      const offset = row % 2 ? pitchX / 2 : 0;
      for (let x = CX - 7 * pitchX + offset; x <= CX + 7 * pitchX; x += pitchX) {
        const ax = Math.abs(x - CX);
        if (ax + r + 9 > halfWidth(y) || y + r + 12 > 462) continue;
        const cluster = y < 228 && ax > 40 && ax < 94; // the small patches beside the DPI buttons
        const field = y >= 228 && !(ax < 34 && y < 266); // everything behind the buttons, round the channel's end
        if (!cluster && !field) continue;
        const dx = x - LOGO.x, dy = y - LOGO.y;
        if (Math.hypot(dx, dy) < LOGO.r + 11) continue; // the logo sits here
        const e = Math.hypot(dx / GLOW.a, dy / GLOW.b);
        holes.push({ x, y, r, lit: e < 1, theta: angleOf(dx, dy), d: e, seed: Math.random() });
      }
    }
    return holes;
  }

  function el(name, attrs, parent) {
    const node = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (parent) parent.appendChild(node);
    return node;
  }

  // ------------------------------------------------------------ effect approximations
  const frac = (v) => v - Math.floor(v);
  const hue = (h) => {
    const f = (n) => { const k = (n + h * 6) % 6; return 255 * (1 - Math.max(0, Math.min(k, 4 - k, 1))); };
    return [f(5), f(3), f(1)];
  };
  const hash = (a, b) => frac(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);
  const scale = (rgb, k) => rgb.map((v) => v * k);
  const level = (rgb) => rgb.map((v) => v * 17);
  const tri = (v) => { const f = frac(v); return f < 0.5 ? f * 2 : 2 - f * 2; };

  // Colour of one lit element at time t (seconds), before brightness; null = dark.
  function colourAt(e, t, s, fxInfo) {
    const rate = 1; // one pace for every speed: which end of the mouse's speed scale is faster isn't known
    const cols = s.colours.filter((_, i) => s.colourOn & (1 << i)).map(level);
    const n = cols.length;
    let u = e.theta / (2 * Math.PI);
    if (fxInfo.controls.symmetry && s.symmetry) u = u > 0.5 ? (1 - u) * 2 : u * 2;
    const sign = s.direction === 1 ? -1 : 1;
    const laps = t * rate * 0.35;
    const phase = s.direction === 2 ? tri(laps / 2) : laps * sign;
    switch (s.effect) {
      case 0: return scale([0, 0, 255], (1 - Math.cos(2 * Math.PI * t * rate * 0.4)) / 2);
      case 1: {
        if (!n) return null;
        const p = t * rate * 0.4;
        return scale(cols[Math.floor(p) % n], (1 - Math.cos(2 * Math.PI * frac(p))) / 2);
      }
      case 2: return [255, 250, 240];
      case 3: {
        if (!n) return null;
        if (s.direction === 3) {
          const p = t * rate * 0.5, k = Math.floor(p);
          return frac(u) < frac(p) ? cols[(k + 1) % n] : cols[k % n];
        }
        return cols[Math.floor(frac(u - phase) * n) % n];
      }
      case 4: {
        if (!n) return null;
        const x = frac(u - phase);
        return x < 0.5 ? scale(cols[Math.floor(Math.abs(laps)) % n], Math.sin(Math.PI * x / 0.5)) : null;
      }
      case 5: {
        if (!n) return null;
        const x = frac(phase - u);
        return x < 0.6 ? scale(cols[Math.floor(Math.abs(laps)) % n], (1 - x / 0.6) ** 2) : null;
      }
      case 6: return hue(frac(t * rate * 0.12));
      case 7: return hue(frac(u + phase));
      case 8: {
        const slot = Math.floor(t * rate * 4);
        return hash(e.seed, slot) < 0.45 ? hue(hash(slot, e.seed)) : null;
      }
      case 9: return scale([200, 225, 255], Math.max(0, Math.sin(2 * Math.PI * (t * 0.5 + e.seed))) ** 8);
      case 10: {
        const x = frac(e.d * 1.4 - sign * t * rate * 0.5);
        return scale(hue(frac(t * 0.08)), x < 0.4 ? Math.sin(Math.PI * x / 0.4) : 0);
      }
      case 11: return scale(hue(frac(u + 0.35 * Math.sin(t * rate * 0.8 + e.d * 4))), 0.65 + 0.35 * Math.sin(t * rate * 1.3 + e.seed * 6));
      default: return null; // Button Response (depends on per-button settings), LED Off
    }
  }

  // One lap round the lit area, for the strip on each effect's tile: n colours ([r, g, b], 0-255,
  // before brightness, or null where dark) at time t, drawn with `settings` but `effect`.
  function strip(driver, settings, effect, t, n) {
    const s = { ...settings, effect };
    const info = driver.effects[effect];
    return Array.from({ length: n }, (_, j) => colourAt({ theta: (2 * Math.PI * (j + 0.5)) / n, d: j / n, seed: hash(j, 7) }, t, s, info));
  }

  class MousePreview {
    constructor(container, driver) {
      this.driver = driver;
      this.paused = false;
      this.lit = false;
      this.settings = null;
      this.t = 1.3;
      this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.ambient = [...document.querySelectorAll('[data-ambient]')]; // page parts lit by the mouse's average colour
      this.build(container);
      this.tick = this.tick.bind(this);
      this.last = performance.now();
      requestAnimationFrame(this.tick);
    }

    build(container) {
      const svg = el('svg', { viewBox: '0 -34 300 510', 'aria-hidden': 'true', focusable: 'false' });
      const defs = el('defs', {}, svg);
      el('path', { d: shellPath }, el('clipPath', { id: 'm-shell' }, defs));
      const sheen = el('radialGradient', { id: 'm-sheen', cx: '50%', cy: '28%', r: '78%' }, defs);
      el('stop', { offset: '0', 'stop-color': '#1e1e1e' }, sheen);
      el('stop', { offset: '1', 'stop-color': '#0b0b0b' }, sheen);
      el('path', { class: 'm-cable', d: 'M150 22 L150 -34' }, svg);
      el('rect', { class: 'm-key', x: 145, y: 2, width: 10, height: 20, rx: 3 }, svg);
      // the two side buttons on the left show as slivers past the edge
      el('rect', { class: 'm-key', x: 32, y: 156, width: 10, height: 30, rx: 3 }, svg);
      el('rect', { class: 'm-key', x: 32, y: 194, width: 10, height: 34, rx: 3 }, svg);
      el('path', { class: 'm-shell', d: shellPath, style: 'fill: url(#m-sheen)' }, svg);
      el('path', { class: 'm-rim', d: shellPath, 'clip-path': 'url(#m-shell)', 'stroke-width': 4 }, svg);

      this.holes = buildHoles();
      const holes = el('g', { 'clip-path': 'url(#m-shell)' }, svg);
      this.litNodes = [];
      for (const h of this.holes) {
        const node = el('polygon', { class: h.lit ? 'm-hole m-lit' : 'm-hole', points: hexPoints(h.x, h.y, h.r) }, holes);
        if (h.lit) this.litNodes.push({ ...h, node });
      }

      // the logo: an abstract hexagon in six segments (not the Cosmic Byte mark)
      for (let k = 0; k < 6; k++) {
        const a0 = Math.PI / 180 * (60 * k - 90), a1 = Math.PI / 180 * (60 * k - 30);
        const p = (a, r) => `${fmt(LOGO.x + r * Math.cos(a))},${fmt(LOGO.y + r * Math.sin(a))}`;
        const node = el('polygon', { class: 'm-logo', points: `${p(a0, 6)} ${p(a0, LOGO.r)} ${p(a1, LOGO.r)} ${p(a1, 6)}` }, svg);
        this.litNodes.push({ node, theta: (a0 + a1) / 2 + Math.PI / 2, d: 0.18, seed: Math.random(), logo: true });
      }
      el('polygon', { points: hexPoints(LOGO.x, LOGO.y, 6), fill: '#050505' }, svg);

      // the split between the main buttons, then one long channel holding the wheel and DPI + and -
      el('path', { class: 'm-seam', d: 'M150 21 L150 37' }, svg);
      el('rect', { class: 'm-slot', x: 125, y: 37, width: 50, height: 222, rx: 22 }, svg);
      el('rect', { class: 'm-wheel', x: 136, y: 56, width: 28, height: 98, rx: 12 }, svg);
      for (let y = 62; y < 151; y += 6) el('line', { class: 'm-rib', x1: 139, x2: 161, y1: y, y2: y }, svg);
      el('rect', { class: 'm-key', x: 136, y: 164, width: 28, height: 36, rx: 7 }, svg);
      el('rect', { class: 'm-key', x: 136, y: 205, width: 28, height: 40, rx: 7 }, svg);
      el('path', { class: 'm-key__mark', d: 'M144 182h12M150 176v12M144 225h12' }, svg);

      this.glow = el('g', { class: 'm-glow' }, svg);
      for (const n of this.litNodes) {
        const at = n.logo ? [LOGO.x + 12 * Math.sin(n.theta), LOGO.y - 12 * Math.cos(n.theta)] : [n.x, n.y];
        n.glow = el('circle', { cx: fmt(at[0]), cy: fmt(at[1]), r: n.logo ? 12 : 10, fill: '#000', opacity: 0 }, this.glow);
      }
      container.appendChild(svg);
    }

    set(settings, lit) {
      this.settings = settings;
      this.lit = lit;
      this.paint();
    }

    setPaused(paused) { this.paused = paused; }

    get moving() {
      return this.lit && !this.reduced && this.settings && ![2, 12, 13].includes(this.settings.effect);
    }

    tick(now) {
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (this.moving && !this.paused) { this.t += dt; this.paint(); }
      requestAnimationFrame(this.tick);
    }

    paint() {
      const s = this.settings;
      const info = s && this.driver.effects[s.effect];
      const bright = info && info.controls.brightness ? 0.15 + 0.85 * s.brightness / 6 : 1;
      const sum = [0, 0, 0];
      let total = 0;
      for (const n of this.litNodes) {
        const c = this.lit && s ? colourAt(n, this.t, s, info) : null;
        const rgb = c ? c.map((v) => Math.round(v * bright)) : null;
        const peak = rgb ? Math.max(...rgb) / 255 : 0;
        n.node.style.fill = rgb && peak > 0.02 ? `rgb(${rgb.map((v) => Math.max(v, 6)).join(',')})` : (n.logo ? '#151515' : '#060606');
        n.glow.setAttribute('fill', rgb ? `rgb(${rgb.join(',')})` : '#000');
        n.glow.setAttribute('opacity', fmt(peak * 0.7));
        if (rgb) rgb.forEach((v, k) => { sum[k] += v; });
        total += peak;
      }
      const top = Math.max(...sum);
      for (const node of this.ambient) {
        node.style.setProperty('--amb', top > 0 ? sum.map((v) => Math.round((v / top) * 255)).join(' ') : '0 0 0');
        node.style.setProperty('--amb-a', (total / this.litNodes.length).toFixed(3));
      }
    }
  }

  const ns = (globalThis.ICTUS = globalThis.ICTUS || {});
  ns.MousePreview = MousePreview;
  MousePreview.strip = strip;
  if (typeof module !== 'undefined') module.exports = { MousePreview, strip };
})();
