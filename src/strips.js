// The strip on each effect tile: a small canvas showing that effect's light, drawn still; the tile
// under the pointer plays it. paint(canvas, effect, t) draws one frame; each page supplies its own.
(function () {
  'use strict';

  const STILL = 1.35; // the still frame the previews also use when motion is reduced

  class EffectStrips {
    constructor(paint, width) {
      this.paint = paint;
      this.width = width;
      this.strips = [];
      this.playing = null;
      this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    }

    // Adds a strip to an effect's tile (the label holding its radio).
    add(tile, effect) {
      const canvas = document.createElement('canvas');
      canvas.className = 'opt__strip';
      canvas.width = this.width;
      canvas.height = 1;
      canvas.setAttribute('aria-hidden', 'true');
      tile.appendChild(canvas);
      const strip = { canvas, effect };
      this.strips.push(strip);
      tile.addEventListener('pointerenter', () => this.play(strip));
      tile.addEventListener('pointerleave', () => this.stop());
    }

    // Every strip's still frame, for when the settings they are drawn with change.
    drawAll() {
      for (const s of this.strips) if (!this.playing || this.playing.strip !== s) this.paint(s.canvas, s.effect, STILL);
    }

    play(strip) {
      this.stop();
      if (this.reduced.matches) return;
      const run = { strip, t: STILL, last: null, frame: 0 };
      const step = (now) => {
        if (run.last !== null) run.t += Math.min(0.1, (now - run.last) / 1000);
        run.last = now;
        this.paint(strip.canvas, strip.effect, run.t);
        run.frame = requestAnimationFrame(step);
      };
      run.frame = requestAnimationFrame(step);
      this.playing = run;
    }

    stop() {
      if (!this.playing) return;
      cancelAnimationFrame(this.playing.frame);
      const { strip } = this.playing;
      this.playing = null;
      this.paint(strip.canvas, strip.effect, STILL);
    }
  }

  (globalThis.ICTUS = globalThis.ICTUS || {}).EffectStrips = EffectStrips;
})();
