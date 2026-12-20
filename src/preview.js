// ICTUS preview: draws the keyboard and lights it with the chosen effect.
// Layers, back to front: light spilling on the desk, the case, the glow between keys (a blurred
// copy of the key colours), the colour behind each legend (sharp), the keycaps with their legends
// cut out (SVG mask), so the light shows through the legends as it does on a real board.
// In paint mode (Custom lighting) a click, a drag or Space on a key hands that key to the page.
(function () {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const PAD = 0.3; // case margin around the keys, in key units: a thin rim, as on the MK1300 V2 family
  const PX = 16; // canvas pixels per key unit (the canvases are scaled up and softened by CSS)
  const UNLIT = [0.54, 0.525, 0.5]; // legend plastic with the light off (#8a8680)
  const PRESS_IDLE = 2.5; // seconds without a real key press before the preview presses keys itself
  // Not connected: a key typed on the real keyboard lights on the drawing in plain white, as
  // TrigSingle draws it, so the page answers typing before any lighting is known.
  const TYPED = { colour: [1, 0.97, 0.93], speed: 2 };
  const XFADE = 400; // ms: a new effect, colour or brightness blends in from the frame on screen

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

  // A key's name for the live region: its KeyboardEvent.code without the Key/Digit prefix (Fn has none).
  const keyName = (k) => (k.code ? k.code.replace(/^(Key|Digit)/, '') : k.label);
  const ARROWS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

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
      // the plate's edge (0.1 outside the keys), where the light between the keys stops
      kb.style.setProperty('--plate-inset', `${((PAD - 0.1) / this.vbH) * 100}% ${((PAD - 0.1) / this.vbW) * 100}%`);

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
      this.frameBuf = new Float32Array(this.keys.length * 4); // the frame on screen: premultiplied rgb and coverage per key
      this.from = null; // the frame a change is blending from, while it does
      this.fromAt = 0;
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

      this.painting = false;
      this.onPaint = null;
      this.stroke = null; // the drag in progress: keys painted so far and the last pointer position
      this.focusKey = null;
      this.live = document.getElementById('kb-live');
      this.ambient = [...document.querySelectorAll('[data-ambient]')]; // page parts lit by the board's average colour
      this.listen();

      this.draw();
    }

    listen() {
      const kb = this.kb;
      const stop = () => { this.stroke = null; };
      kb.addEventListener('pointerdown', (e) => {
        if (!this.painting || e.button !== 0) return;
        e.preventDefault(); // no text selection while dragging across the keys
        this.stroke = { done: new Set(), x: e.clientX, y: e.clientY };
        this.paintAlong(e.clientX, e.clientY);
      });
      kb.addEventListener('pointermove', (e) => {
        if (!this.stroke) return;
        if (!(e.buttons & 1)) { stop(); return; }
        this.paintAlong(e.clientX, e.clientY);
      });
      // A drag that leaves the drawing, or a button released anywhere, ends the stroke.
      kb.addEventListener('pointerleave', stop);
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
      window.addEventListener('blur', stop);

      kb.addEventListener('keydown', (e) => {
        if (!this.painting) return;
        if (ARROWS[e.key]) {
          e.preventDefault();
          this.moveFocus(ARROWS[e.key]);
        } else if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          if (this.focusKey) this.paintKey(this.focusKey);
        }
      });
      kb.addEventListener('focus', () => {
        if (this.painting) this.showFocus(this.focusKey || this.keys[0]);
      });
      kb.addEventListener('blur', () => this.markFocus(null));
    }

    // The key under a point on the screen, or null (gaps between keys and the case are no key).
    keyAt(clientX, clientY) {
      const m = this.capsSvg.getScreenCTM();
      if (!m) return null;
      const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
      return this.keys.find((k) => p.x >= k.x && p.x < k.x + k.w && p.y >= k.y && p.y < k.y + k.h) || null;
    }

    // Paints every key the pointer passed over since the last event, each once per stroke, so a
    // fast drag does not skip keys between two pointer events.
    paintAlong(x, y) {
      const st = this.stroke;
      const unit = this.kb.getBoundingClientRect().width / this.vbW;
      const steps = Math.max(1, Math.ceil(Math.hypot(x - st.x, y - st.y) / Math.max(1, unit / 4)));
      for (let n = 1; n <= steps; n++) {
        const k = this.keyAt(st.x + ((x - st.x) * n) / steps, st.y + ((y - st.y) * n) / steps);
        if (k && !st.done.has(k)) {
          st.done.add(k);
          this.paintKey(k);
        }
      }
      if (this.stroke) Object.assign(this.stroke, { x, y });
    }

    paintKey(k) {
      if (!this.onPaint) return;
      this.onPaint(k);
      this.announce(k);
    }

    announce(k) {
      if (!this.live) return;
      const colour = this.settings && this.settings.keys ? this.settings.keys[k.index] : null;
      this.live.textContent = `${keyName(k)}, ${!colour || colour === '#000000' ? 'off' : colour.toUpperCase()}`;
    }

    // Arrow keys: the nearest key whose centre lies that way, sideways distance counting double.
    moveFocus([dx, dy]) {
      const from = this.focusKey || this.keys[0];
      const centre = (k) => [k.x + k.w / 2, k.y + k.h / 2];
      const [fx, fy] = centre(from);
      let best = null;
      let bestScore = Infinity;
      for (const k of this.keys) {
        const [x, y] = centre(k);
        const primary = (x - fx) * dx + (y - fy) * dy;
        if (k === from || primary <= 0.01) continue;
        const score = primary + 2 * Math.abs(dx ? y - fy : x - fx);
        if (score < bestScore) {
          best = k;
          bestScore = score;
        }
      }
      if (best) this.showFocus(best);
    }

    showFocus(k) {
      this.focusKey = k;
      this.markFocus(k);
      this.announce(k);
    }

    markFocus(k) {
      for (const cap of this.capEls) cap.classList.remove('is-focus');
      if (k) this.capEls[this.keys.indexOf(k)].classList.add('is-focus');
    }

    // Paint mode for Custom lighting: the drawing takes clicks, drags and keys; onPaint(key) is
    // called for each key painted. Off: the drawing is a picture again.
    setPaintMode(on, onPaint) {
      const kb = this.kb;
      this.painting = on;
      this.onPaint = on ? onPaint : null;
      kb.classList.toggle('is-painting', on);
      if (on) {
        kb.setAttribute('role', 'application');
        kb.tabIndex = 0;
      } else {
        this.stroke = null;
        this.focusKey = null;
        this.markFocus(null);
        kb.setAttribute('role', 'img');
        kb.removeAttribute('tabindex');
      }
    }

    buildCase() {
      const svg = el('svg', { class: 'kb__case', viewBox: `${-PAD} ${-PAD} ${this.vbW} ${this.vbH}`, 'aria-hidden': 'true' });
      el('rect', { x: -PAD + 0.01, y: -PAD + 0.01, width: this.vbW - 0.02, height: this.vbH - 0.02, rx: 0.14, class: 'case' }, svg);
      el('rect', { x: -PAD + 0.05, y: -PAD + 0.05, width: this.vbW - 0.1, height: this.vbH - 0.1, rx: 0.11, class: 'case__rim' }, svg);
      el('rect', { x: -0.1, y: -0.1, width: this.layout.width + 0.2, height: this.layout.height + 0.2, rx: 0.03, class: 'plate' }, svg);
      return svg;
    }

    buildCaps() {
      const svg = el('svg', { class: 'kb__caps', viewBox: `${-PAD} ${-PAD} ${this.vbW} ${this.vbH}`, 'aria-hidden': 'true' });
      this.capsSvg = svg;
      const defs = el('defs', {}, svg);
      const mask = el('mask', { id: 'ictus-legends', maskUnits: 'userSpaceOnUse', x: -PAD, y: -PAD, width: this.vbW, height: this.vbH }, defs);
      el('rect', { x: -PAD, y: -PAD, width: this.vbW, height: this.vbH, fill: 'white' }, mask);
      const legends = el('g', { class: 'legends', fill: 'black' }, mask);
      const caps = el('g', { mask: 'url(#ictus-legends)' }, svg);
      this.legendEls = [];
      this.capEls = this.keys.map((k) => {
        const g = el('g', { class: 'cap' }, caps);
        g.style.setProperty('--d', Math.round(k.x * 14 + k.y * 18)); // the load-in wave: left to right, top to bottom
        el('rect', { x: k.x + 0.04, y: k.y + 0.04, width: k.w - 0.08, height: k.h - 0.08, rx: 0.05, class: 'cap__skirt' }, g);
        el('rect', { x: k.x + 0.13, y: k.y + 0.08, width: k.w - 0.26, height: k.h - 0.27, rx: 0.035, class: 'cap__top' }, g);
        // The legend cut-outs are in the mask, apart from the cap: both sink to the key's centre when pressed.
        const lg = el('g', { class: 'legend' }, legends);
        g.style.transformOrigin = lg.style.transformOrigin = `${k.x + k.w / 2}px ${k.y + k.h / 2}px`;
        this.legendEls.push(lg);
        if (k.label) {
          // As on the MK1300 V2 family's caps: a bold legend at the top, the second one beside a
          // symbol (1 !) or under a numpad number (7, Home).
          const under = k.alt && k.code.startsWith('Numpad');
          const legend = (text, y, cls, max) => {
            const t = el('text', { x: k.x + k.w / 2, y: k.y + y, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: cls }, lg);
            t.textContent = text;
            // A glyph is about 0.62 em wide: shrink long legends to fit the keycap's top face.
            t.style.fontSize = `${Math.min(max, (k.w - 0.36) / ([...text].length * 0.62))}px`;
          };
          legend(k.alt && !under ? `${k.label} ${k.alt}` : k.label, 0.3, 'main', 0.24);
          if (under) legend(k.alt, 0.6, 'alt', 0.16);
        }
        return g;
      });
      return svg;
    }

    // settings: the driver's lighting settings, or null for an unlit board (not connected).
    setSettings(settings) {
      const prev = this.settings;
      this.settings = settings ? { ...settings } : null;
      // Painting keys (only the key colours change) shows at once; any other change blends in.
      const same = prev === settings || (prev && settings && Object.keys(settings).every((n) => n === 'keys' || prev[n] === settings[n]));
      if (!same && !this.reduced.matches) {
        this.from = this.frameBuf.slice();
        this.fromAt = performance.now();
      }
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
      this.setDown(k, true);
      this.lastRealPress = this.clock;
      this.addPress(k);
      this.schedule();
    }

    // A key let go on the real keyboard; no code: every key (the window lost focus).
    release(code) {
      for (const k of code ? [this.byCode.get(code)] : this.keys) if (k) this.setDown(k, false);
    }

    setDown(k, down) {
      const i = this.keys.indexOf(k);
      this.capEls[i].classList.toggle('is-down', down);
      this.legendEls[i].classList.toggle('is-down', down);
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
      const live = this.settings ? this.settings.effect !== 0 && !this.paused : this.presses.length > 0;
      return (live || this.from !== null) && !this.reduced.matches && this.visible;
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
      // A paused preview keeps its frame; frames still run while a change blends in.
      if (this.last !== null && !(this.paused && this.settings)) this.clock += Math.min(0.1, (now - this.last) / 1000);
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
      // Breath with a colour ignores brightness on the keyboard, so the drawing does too.
      const level = s && info.brightness && !kb.brightnessIgnored(s) ? fx.LEVEL[s.brightness] : 1;
      let mix = 1;
      if (this.from) {
        const p = this.reduced.matches ? 1 : (performance.now() - this.fromAt) / XFADE;
        if (p >= 1) this.from = null;
        else mix = p * p * (3 - 2 * p);
      }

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
        keys: s ? s.keys : undefined, // Custom lighting: one colour per grid number
      };

      const lit = this.lit.getContext('2d');
      const glow = this.glow.getContext('2d');
      lit.clearRect(0, 0, this.lit.width, this.lit.height);
      glow.clearRect(0, 0, this.glow.width, this.glow.height);
      let total = 0;
      const sum = [0, 0, 0];

      const typed = !s && !this.reduced.matches && this.presses.length ? { ...TYPED, presses: this.presses } : null;
      const buf = this.frameBuf;
      for (const [j, k] of this.keys.entries()) {
        const { rgb, i } = s ? fx.sample(effect, k, t, ctx) : typed ? fx.sample(13, k, t, typed) : { rgb: [0, 0, 0], i: 0 };
        let a = Math.min(1, Math.max(0, i * level));
        let c = rgb.map((v) => v * a); // premultiplied, so a blend between two frames stays true
        if (mix < 1) {
          const f = this.from.subarray(j * 4, j * 4 + 4);
          c = c.map((v, n) => f[n] + (v - f[n]) * mix);
          a = f[3] + (a - f[3]) * mix;
        }
        buf.set([c[0], c[1], c[2], a], j * 4);
        total += a;
        const legend = UNLIT.map((u, n) => u * (1 - a) + c[n] * 0.82 + 0.18 * a);
        const x = (k.x + PAD) * PX;
        const y = (k.y + PAD) * PX;
        lit.fillStyle = css(legend);
        // The keycap's top face (as drawn in buildCaps), so every legend the caps cut out is lit.
        lit.fillRect(x + 0.13 * PX, y + 0.08 * PX, (k.w - 0.26) * PX, (k.h - 0.27) * PX);
        if (a > 0.003) {
          c.forEach((v, n) => { sum[n] += v; });
          glow.fillStyle = css(c);
          glow.fillRect(x, y, k.w * PX, k.h * PX);
        }
      }

      const spill = this.spill.getContext('2d');
      spill.clearRect(0, 0, this.spill.width, this.spill.height);
      spill.drawImage(this.glow, 0, 0);
      this.kb.style.setProperty('--lit', (total / this.keys.length).toFixed(3));
      const peak = Math.max(...sum);
      for (const node of this.ambient) {
        node.style.setProperty('--amb', peak > 0 ? sum.map((c) => Math.round((c / peak) * 255)).join(' ') : '0 0 0');
        node.style.setProperty('--amb-a', (total / this.keys.length).toFixed(3));
      }

      if (this.presses.length && this.clock - this.presses[0].t > 3) {
        this.presses = this.presses.filter((p) => this.clock - p.t <= 3);
      }
    }
  }

  const ns = (globalThis.ICTUS = globalThis.ICTUS || {});
  ns.Preview = Preview;
})();
