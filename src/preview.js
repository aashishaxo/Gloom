// ICTUS preview: draws the keyboard and lights it with the chosen effect.
// Layers, back to front: light spilling on the desk, the case, the glow between keys (a blurred
// copy of the key colours), the colour behind each legend (sharp), the keycaps with their legends
// cut out (SVG mask), so the light shows through the legends as it does on a real board.
(function () {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const PAD = 0.45; // case margin around the keys, in key units
  const PX = 16; // canvas pixels per key unit (the canvases are scaled up and softened by CSS)
  const UNLIT = [0.54, 0.525, 0.5]; // legend plastic with the light off (#8a8680)
  const PRESS_IDLE = 2.5; // seconds without a real key press before the preview presses keys itself

  function el(tag, attrs, parent) {
    const node = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (parent) parent.appendChild(node);
    return node;
  }

  function canvas(cls, w, h) {
    const c = document.createElement('canvas');
    c.className = cls;
    c.width = w;
    c.height = h;
    c.setAttribute('aria-hidden', 'true');
    return c;
  }

  const css = (rgb) => `rgb(${rgb.map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255)).join(',')})`;

  class Preview {
    constructor(kb, layout) {
      const fx = globalThis.ICTUS.effects;
      this.fx = fx;
      this.kb = kb;
      this.layout = layout;
      this.keys = layout.keys;
      this.byCode = new Map(this.keys.filter((k) => k.code).map((k) => [k.code, k]));
      this.vbW = layout.width + PAD * 2;
      this.vbH = layout.height + PAD * 2;
      kb.style.setProperty('--kb-ratio', `${this.vbW} / ${this.vbH}`);

      const cw = Math.round(this.vbW * PX);
      const ch = Math.round(this.vbH * PX);
      this.spill = canvas('kb__spill', cw, ch);
      this.glow = canvas('kb__glow', cw, ch);
      this.lit = canvas('kb__lit', cw, ch);
      kb.append(this.spill, this.buildCase(), this.glow, this.lit, this.buildCaps());
      // the light that runs across the keys after a confirmed save, clipped to the board
      const sweepBox = document.createElement('div');
      sweepBox.className = 'kb__sweepbox';
      this.sweepEl = document.createElement('div');
      this.sweepEl.className = 'kb__sweep';
      sweepBox.appendChild(this.sweepEl);
      kb.appendChild(sweepBox);

      this.settings = null;
      this.presses = [];
      this.lastRealPress = -Infinity;
      this.lastSimPress = -Infinity;
      this.paused = false;
      this.clock = 0;
      this.last = null;
      this.fadeFrom = -Infinity;
      this.visible = true;
      this.frame = 0;
      this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
      this.reduced.addEventListener('change', () => this.schedule());
      this.tick = this.tick.bind(this);

      new ResizeObserver(([entry]) => {
        kb.style.setProperty('--u', `${entry.contentRect.width / this.vbW}px`);
        kb.classList.toggle('is-small', entry.contentRect.width / this.vbW < 30);
      }).observe(kb);
      new IntersectionObserver(([entry]) => {
        this.visible = entry.isIntersecting;
        this.schedule();
      }).observe(kb);

      this.draw();
    }

    buildCase() {
      const svg = el('svg', { class: 'kb__case', viewBox: `${-PAD} ${-PAD} ${this.vbW} ${this.vbH}`, 'aria-hidden': 'true' });
      el('rect', { x: -PAD + 0.01, y: -PAD + 0.01, width: this.vbW - 0.02, height: this.vbH - 0.02, rx: 0.32, class: 'case' }, svg);
      el('rect', { x: -PAD + 0.07, y: -PAD + 0.07, width: this.vbW - 0.14, height: this.vbH - 0.14, rx: 0.27, class: 'case__rim' }, svg);
      el('rect', { x: -0.12, y: -0.12, width: this.layout.width + 0.24, height: this.layout.height + 0.24, rx: 0.08, class: 'plate' }, svg);
      return svg;
    }

    buildCaps() {
      const svg = el('svg', { class: 'kb__caps', viewBox: `${-PAD} ${-PAD} ${this.vbW} ${this.vbH}`, 'aria-hidden': 'true' });
      const defs = el('defs', {}, svg);
      const mask = el('mask', { id: 'ictus-legends', maskUnits: 'userSpaceOnUse', x: -PAD, y: -PAD, width: this.vbW, height: this.vbH }, defs);
      el('rect', { x: -PAD, y: -PAD, width: this.vbW, height: this.vbH, fill: 'white' }, mask);
      const legends = el('g', { class: 'legends', fill: 'black' }, mask);
      const caps = el('g', { mask: 'url(#ictus-legends)' }, svg);
      this.capEls = this.keys.map((k) => {
        const g = el('g', { class: 'cap' }, caps);
        el('rect', { x: k.x + 0.04, y: k.y + 0.04, width: k.w - 0.08, height: k.h - 0.08, rx: 0.09, class: 'cap__skirt' }, g);
        el('rect', { x: k.x + 0.13, y: k.y + 0.08, width: k.w - 0.26, height: k.h - 0.27, rx: 0.07, class: 'cap__top' }, g);
        if (k.label) {
          const t = el('text', { x: k.x + k.w / 2, y: k.y + (k.h - 0.19) / 2 + 0.04, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, legends);
          t.textContent = k.label;
          // A mono glyph is 0.6 em wide: shrink long legends to fit the keycap's top face.
          t.style.fontSize = `${Math.min(0.27, (k.w - 0.4) / ([...k.label].length * 0.6))}px`;
        }
        return g;
      });
      return svg;
    }

    // settings: the driver's lighting settings, or null for an unlit board (not connected).
    setSettings(settings, { fade = false } = {}) {
      this.settings = settings ? { ...settings } : null;
      if (fade) this.fadeFrom = this.clock;
      this.schedule();
    }

    setPaused(paused) {
      this.paused = paused;
      this.schedule();
    }

    // A key pressed on the real keyboard (KeyboardEvent.code).
    press(code) {
      const k = this.byCode.get(code);
      if (!k) return;
      const cap = this.capEls[this.keys.indexOf(k)];
      cap.classList.add('is-down');
      setTimeout(() => cap.classList.remove('is-down'), 140);
      this.lastRealPress = this.clock;
      this.addPress(k);
      this.schedule();
    }

    addPress(k) {
      this.presses.push({ k, x: k.x + k.w / 2, y: k.y + k.h / 2, t: this.clock });
      if (this.presses.length > 24) this.presses.shift();
    }

    // One sweep of light across the keys, after the keyboard confirmed a save.
    sweep() {
      if (this.reduced.matches) return;
      this.sweepEl.classList.remove('is-on');
      void this.sweepEl.offsetWidth; // restart the animation
      this.sweepEl.classList.add('is-on');
    }

    animating() {
      return !!this.settings && this.settings.effect !== 0 && !this.paused && !this.reduced.matches && this.visible;
    }

    schedule() {
      if (this.animating()) {
        if (!this.frame) {
          this.last = null;
          this.frame = requestAnimationFrame(this.tick);
        }
      } else {
        if (this.frame) cancelAnimationFrame(this.frame);
        this.frame = 0;
        this.draw();
      }
    }

    tick(now) {
      this.frame = 0;
      if (this.last !== null) this.clock += Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.draw();
      if (this.animating()) this.frame = requestAnimationFrame(this.tick);
    }

    draw() {
      const s = this.settings;
      const fx = this.fx;
      const t = this.reduced.matches ? 1.35 : this.clock; // a fixed frame when motion is reduced
      const effect = s ? s.effect : 0;
      const kb = globalThis.ICTUS.drivers.mk1300v2;
      const info = s && kb.effects.find((e) => e.value === effect);
      // Breathing with a colour ignores brightness on the keyboard, so the drawing does too.
      const level = s && info.brightness && !kb.brightnessIgnored(s) ? fx.LEVEL[s.brightness] : 1;
      const fade = this.reduced.matches ? 1 : Math.min(1, Math.max(0, (this.clock - this.fadeFrom) / 0.3));

      if (s && fx.PRESS_EFFECTS.has(effect) && !this.paused) {
        const gap = 1.2 / fx.RATE[s.speed];
        if (this.clock - this.lastRealPress > PRESS_IDLE && this.clock - this.lastSimPress > gap) {
          const pool = this.keys.filter((k) => k.y >= 1.25 && k.y <= 4.25 && k.x < 14);
          this.addPress(pool[Math.floor(Math.random() * pool.length)]);
          this.lastSimPress = this.clock;
        }
      }
      if (this.reduced.matches && s && fx.PRESS_EFFECTS.has(effect) && !this.presses.length) {
        const k = this.byCode.get('KeyG');
        this.presses.push({ k, x: k.x + k.w / 2, y: k.y + k.h / 2, t: t - 0.35 });
      }

      const ctx = {
        colour: s && info.color && s.colorOn ? fx.hexRgb(s.color) : null,
        speed: s ? s.speed : 2,
        presses: this.presses,
      };

      const lit = this.lit.getContext('2d');
      const glow = this.glow.getContext('2d');
      lit.clearRect(0, 0, this.lit.width, this.lit.height);
      glow.clearRect(0, 0, this.glow.width, this.glow.height);
      let total = 0;

      for (const k of this.keys) {
        const { rgb, i } = s ? fx.sample(effect, k, t, ctx) : { rgb: [0, 0, 0], i: 0 };
        const a = Math.min(1, Math.max(0, i * level * fade));
        total += a;
        const legend = UNLIT.map((u, n) => u * (1 - a) + (rgb[n] * 0.82 + 0.18) * a);
        const x = (k.x + PAD) * PX;
        const y = (k.y + PAD) * PX;
        lit.fillStyle = css(legend);
        // The keycap's top face (as drawn in buildCaps), so every legend the caps cut out is lit.
        lit.fillRect(x + 0.13 * PX, y + 0.08 * PX, (k.w - 0.26) * PX, (k.h - 0.27) * PX);
        if (a > 0.003) {
          glow.fillStyle = css(rgb.map((c) => c * a));
          glow.fillRect(x, y, k.w * PX, k.h * PX);
        }
      }

      const spill = this.spill.getContext('2d');
      spill.clearRect(0, 0, this.spill.width, this.spill.height);
      spill.drawImage(this.glow, 0, 0);
      this.kb.style.setProperty('--lit', (total / this.keys.length).toFixed(3));

      if (this.presses.length && this.clock - this.presses[0].t > 3) {
        this.presses = this.presses.filter((p) => this.clock - p.t <= 3);
      }
    }
  }

  const ns = (globalThis.ICTUS = globalThis.ICTUS || {});
  ns.Preview = Preview;
})();
