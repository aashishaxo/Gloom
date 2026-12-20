// Gloom Mouse page: set the Cosmic Byte Orcus's built-in lighting. The mouse can't report its
// lighting, so the page shows what Gloom saved last (kept in this browser), or the factory lighting.
// Pure helpers are exported for tests; the DOM code runs only in a browser.
(function () {
  'use strict';

  const STORAGE_KEY = 'gloom.orcus.lighting';
  const OLD_KEY = 'ictus.orcus.lighting'; // the key until 2026-12-20, when the project was called ICTUS

  function driver() {
    const ns = globalThis.Gloom;
    if (ns && ns.drivers && ns.drivers.orcus) return ns.drivers.orcus;
    return require('./drivers/cosmicbyte-orcus.js');
  }

  // A colour picker value as the mouse's 0-15 levels, rounded down as the Cosmic Byte app does.
  const toLevel = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) >> 4);
  const fromLevel = (rgb) => '#' + rgb.map((v) => (v * 17).toString(16).padStart(2, '0')).join('');

  // What Gloom saved last; any field that is missing or out of range falls back to the factory value.
  function loadSaved(storage) {
    const orcus = driver();
    let stored = null;
    try {
      // A save kept under the old key moves to the new one; a save under the new key wins.
      let raw = storage.getItem(STORAGE_KEY);
      const old = storage.getItem(OLD_KEY);
      if (old !== null) {
        if (raw === null) storage.setItem(STORAGE_KEY, (raw = old));
        storage.removeItem(OLD_KEY);
      }
      stored = JSON.parse(raw);
    } catch {
      stored = null;
    }
    if (!stored || typeof stored !== 'object') return { settings: orcus.normalize(orcus.defaults), fromGloom: false };
    return { settings: orcus.normalize(stored), fromGloom: true };
  }

  function rememberSaved(storage, settings) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(driver().normalize(settings)));
    } catch {
      // storage blocked or full: the mouse is saved, only the page's memory of it is lost
    }
  }

  // unplugged: the mouse went away during the save, so it has to be connected again first
  function saveMessage({ error, total, unplugged = false }) {
    if (!error) return 'Saved. The mouse doesn\'t confirm saves, so check that its lighting changed.';
    const sent = error.sentCount || 0;
    const again = unplugged ? 'Plug it back in, connect and save again.' : 'Save again.';
    if (sent === 0) return `Not saved: ${error.message}. Nothing was written to the mouse.${unplugged ? ' ' + again : ''}`;
    return `Save interrupted after ${sent} of ${total} packets. The mouse may show part of the change. ${again}`;
  }

  // What to say when the mouse goes away. failure: the last save that didn't finish ({ error, total }),
  // kept until a save succeeds, because Windows often rejects the write before the disconnect event.
  function disconnectMessage(failure) {
    if (failure) return saveMessage({ error: failure.error, total: failure.total, unplugged: true });
    return 'Mouse disconnected. Plug it back in and connect again.';
  }

  // Same check as the keyboard page (app.js isn't loaded here: it runs the keyboard page).
  function supportMessage(nav, isSecure) {
    if (!nav || !('hid' in nav)) {
      return 'Gloom needs a desktop Chromium browser with WebHID, such as Chrome, Edge or Helium.';
    }
    if (!isSecure) return 'Open this page from a file or localhost, not a plain http address.';
    return null;
  }

  const hasSettingsCollection = (device, match) =>
    device.collections.some((c) => c.usagePage === match.usagePage && c.usage === match.usage);

  // ------------------------------------------------------------ the page
  function init() {
    const orcus = driver();
    const { HidLink } = Gloom.hid;
    const $ = (id) => document.getElementById(id);
    const hex2 = (v) => v.toString(16).toUpperCase().padStart(2, '0');
    const same = (a, b) => a.every((v, i) => v === b[i]);
    const clone = (s) => ({ ...s, colours: s.colours.map((c) => [...c]) });
    const ADDR_NAMES = new Map([
      [0x1C, 'Effect'], [0x1D, 'Ticks'],
      ...Array.from({ length: 18 }, (_, i) => [0x20 + i, `${Math.floor(i / 3) + 1} ${'RGB'[i % 3]}`]),
      [0x33, 'Group'], [0x3A, 'Pattern'], [0x3E, '7 R G'], [0x3F, 'Bright, 7 B'],
    ]);
    const NOTES = {
      9: 'Star Trek has no settings in the Cosmic Byte app.',
      12: 'Each button lights up as set in the Cosmic Byte app\'s Button Response menus. Gloom leaves those per-button settings as they are.',
      13: 'The mouse\'s lights stay off.',
    };

    let device = null;
    let link = null;
    let held = null; // what the mouse has, as far as Gloom knows
    let shown = null; // what the controls show
    let fromGloom = false;
    let slot = 0;
    let saving = false;
    let failure = null; // the last save that didn't finish, until one succeeds
    let paused = false;
    let lastBytes = new Map();

    const preview = new Gloom.MousePreview($('mouse'), orcus);
    const STRIP_N = 28; // cells round the lit area on each effect tile's strip
    const strips = new Gloom.EffectStrips(drawStrip, STRIP_N * 6);
    const storage = (() => { try { return window.localStorage; } catch { return null; } })(); // blocked storage: nothing is remembered
    const fx = () => orcus.effects[shown.effect];
    const dirty = () => !!held && JSON.stringify(held) !== JSON.stringify(shown);

    function setStatus(state, text) {
      document.querySelector('.status').dataset.state = state;
      $('status-text').textContent = text;
    }

    function settledStatus() {
      if (dirty()) setStatus('dirty', 'Unsaved changes. The mouse keeps its old lighting until you save.');
      else if (fromGloom) setStatus('idle', 'Showing what Gloom saved last. The mouse can\'t report its own lighting.');
      else setStatus('idle', 'Showing the factory lighting. The mouse can\'t report its own, and this browser has no Gloom save yet.');
    }

    // ------------------------------------------------------------ building the controls
    function radio(name, value, inner, cls) {
      const label = document.createElement('label');
      label.className = cls;
      label.innerHTML = `<input type="radio" name="${name}" value="${value}">${inner}`;
      return label;
    }

    function build() {
      for (const e of orcus.effects) {
        const opt = radio('effect', e.value, `<span class="opt__n">${hex2(e.value)}</span><span class="opt__name">${e.name}</span>`, 'opt');
        strips.add(opt, e.value);
        $('effects').appendChild(opt);
      }
      for (const name of ['brightness', 'speed']) {
        const [min, max] = orcus.ranges[name];
        for (let v = min; v <= max; v++) $(name).appendChild(radio(name, v, `<span>${v}</span>`, 'cell'));
      }
      for (let i = 0; i < 7; i++) {
        const box = document.createElement('div');
        box.className = 'slot';
        box.innerHTML =
          `<label class="slot__pick"><input type="radio" name="slot" value="${i}"><span class="sw"></span><span class="sr">Slot ${i + 1}</span></label>` +
          `<label class="slot__tick"><input type="checkbox" name="tick" value="${i}"><span class="box" aria-hidden="true"></span><span>${i + 1}<span class="sr"> in the effect</span></span></label>`;
        $('slots').appendChild(box);
      }
      for (const sw of orcus.swatches) {
        const label = radio('swatch', sw.name, `<span class="sw" style="--c:${fromLevel(sw.rgb)}"></span>`, 'swatch');
        label.querySelector('input').setAttribute('aria-label', sw.name);
        label.title = sw.name;
        $('swatches').appendChild(label);
      }
      orcus.DIRECTIONS.forEach((name, v) => $('directions').appendChild(radio('direction', v, `<span class="opt__name">${name}</span>`, 'opt')));
    }

    // Each effect tile shows one lap round the lit area with that effect, in the colours shown (the
    // factory colours before connecting).
    function drawStrip(canvas, effect, t) {
      const cells = Gloom.MousePreview.strip(orcus, shown || orcus.normalize(orcus.defaults), effect, t, STRIP_N);
      const g = canvas.getContext('2d');
      const w = canvas.width / STRIP_N;
      g.clearRect(0, 0, canvas.width, canvas.height);
      cells.forEach((rgb, j) => {
        if (!rgb) return;
        g.fillStyle = `rgb(${rgb.map(Math.round).join(',')})`;
        g.fillRect(j * w + 0.5, 0, w - 1, canvas.height);
      });
    }

    // ------------------------------------------------------------ showing settings
    const nameOf = (rgb) => {
      const preset = orcus.swatches.find((sw) => same(sw.rgb, rgb));
      return preset ? preset.name : `custom colour ${fromLevel(rgb)}`;
    };

    // Before connecting, the controls show their layout but no values (as on the keyboard page).
    function renderBlank() {
      const form = $('form');
      form.querySelectorAll('input[type="radio"], input[type="checkbox"]').forEach((input) => { input.checked = false; });
      form.querySelectorAll('.is-fill, .is-out').forEach((node) => node.classList.remove('is-fill', 'is-out'));
      form.querySelectorAll('.group').forEach((group) => { group.hidden = false; });
      form.querySelectorAll('.group__value, #levels, #n-effect').forEach((node) => { node.textContent = ''; });
      form.querySelectorAll('.slot .sw').forEach((sw) => sw.style.setProperty('--c', 'var(--tint-2)'));
      form.querySelectorAll('input[name="direction"]').forEach((input) => { input.disabled = false; });
      document.querySelector('.custom').classList.remove('is-on');
      $('m-cap').hidden = true;
      preview.set(null, false);
      $('pause').disabled = true;
      $('bytes-inline').textContent = '';
      $('bytes-rest').textContent = 'Connect the mouse to see them';
      $('bytes-grid').innerHTML = '';
      $('bytes-note').textContent = '';
      lastBytes = new Map();
      strips.drawAll();
      updateButtons();
    }

    // keepPicker: leave the colour picker's own value alone while the user is still dragging in it
    function render({ keepPicker = false } = {}) {
      if (!shown) return renderBlank();
      const e = fx();
      const c = e.controls;
      const form = $('form');
      form.querySelector(`input[name="effect"][value="${shown.effect}"]`).checked = true;

      for (const name of ['brightness', 'speed']) {
        $(`g-${name}`).hidden = !c[name];
        $(`v-${name}`).textContent = `${shown[name]} of ${orcus.ranges[name][1]}`;
        form.querySelectorAll(`input[name="${name}"]`).forEach((input) => {
          input.checked = +input.value === shown[name];
          input.parentElement.classList.toggle('is-fill', +input.value < shown[name]);
        });
      }

      $('g-colours').hidden = !c.colours;
      const ticked = [0, 1, 2, 3, 4, 5, 6].filter((i) => shown.colourOn & (1 << i)).length;
      $('v-colours').textContent = `${ticked} of 7 ticked · editing slot ${slot + 1}`;
      form.querySelectorAll('.slot').forEach((box, i) => {
        box.querySelector('.sw').style.setProperty('--c', fromLevel(shown.colours[i]));
        box.querySelector('input[name="slot"]').checked = i === slot;
        box.querySelector('.slot__pick .sr').textContent = `Slot ${i + 1}, ${nameOf(shown.colours[i])}`;
        const tick = box.querySelector('input[name="tick"]');
        tick.checked = !!(shown.colourOn & (1 << i));
        tick.disabled = tick.checked && ticked === 1; // at least one colour stays ticked
        tick.closest('.slot__tick').title = tick.disabled ? 'At least one colour stays ticked' : '';
        box.classList.toggle('is-out', !tick.checked);
      });
      const current = shown.colours[slot];
      const preset = orcus.swatches.find((sw) => same(sw.rgb, current));
      form.querySelectorAll('input[name="swatch"]').forEach((input) => { input.checked = !!preset && input.value === preset.name; });
      if (!keepPicker) $('custom').value = fromLevel(current);
      document.querySelector('.custom').classList.toggle('is-on', !preset);
      $('levels').textContent = `R ${current[0]} · G ${current[1]} · B ${current[2]}, each 0 to 15`;

      $('g-direction').hidden = c.direction.length === 0;
      form.querySelectorAll('input[name="direction"]').forEach((input) => {
        input.disabled = !c.direction.includes(+input.value);
        input.checked = +input.value === shown.direction;
        input.parentElement.title = input.disabled ? `${e.name} does not have this direction` : '';
      });
      $('g-symmetry').hidden = !c.symmetry;
      $('symmetry').checked = shown.symmetry === 1;
      $('n-effect').textContent = NOTES[shown.effect] || '';

      $('m-cap').hidden = ![12, 13].includes(shown.effect);
      $('m-cap').textContent = shown.effect === 12 ? 'No preview: the light follows your button presses.' : 'Lights off.';
      preview.set(shown, true);
      $('mouse').setAttribute('aria-label', `Drawing of the Orcus from above, showing ${e.name}.`);
      $('pause').disabled = !preview.moving;
      renderBytes();
      strips.drawAll();
      updateButtons();
    }

    function renderBytes() {
      const settings = orcus.normalize(shown);
      const bytes = orcus.lightingBytes(settings);
      const writes = orcus.chunks(bytes).length;
      const packets = orcus.savePackets(settings).length;
      const grid = $('bytes-grid');
      grid.innerHTML = '';
      for (const [addr, value] of bytes) {
        const li = document.createElement('li');
        li.className = 'byte byte--named';
        if (lastBytes.size && lastBytes.get(addr) !== value) li.classList.add('is-changed');
        li.innerHTML = `<span class="byte__addr">${hex2(addr)}</span><code>${hex2(value)}</code><span>${ADDR_NAMES.get(addr)}</span>`;
        li.title = `Address 0x${hex2(addr)}: ${ADDR_NAMES.get(addr)}`;
        grid.appendChild(li);
      }
      lastBytes = bytes;
      $('bytes-inline').textContent = [...bytes.values()].map(hex2).join(' ');
      $('bytes-rest').textContent = `${bytes.size} bytes, ${writes} writes`;
      $('bytes-note').textContent =
        `Top row: memory address; middle: the value Gloom writes there. The bytes go in ${writes} writes of up to 8 bytes, ` +
        `the way the Cosmic Byte app writes them, after one byte 03 to address 01 and before an end command: ${packets} packets ` +
        'of feature report 7 in all. The low half of bytes 20 to 31 holds the DPI stage colours: Gloom writes the factory DPI colours there.';
    }

    function updateButtons() {
      $('save').disabled = !link || saving;
      $('discard').disabled = !link || saving || !dirty();
    }

    function setConnected(on) {
      document.body.classList.toggle('is-connected', on);
      $('fields').disabled = !on;
      $('connect').disabled = on;
    }

    // ------------------------------------------------------------ events
    function change(event) {
      const t = event.target;
      if (!shown || saving) return;
      let keepPicker = false;
      if (t.name === 'effect') {
        shown.effect = +t.value;
        const dirs = fx().controls.direction;
        if (dirs.length && !dirs.includes(shown.direction)) shown.direction = dirs[0];
      } else if (t.name === 'brightness' || t.name === 'speed' || t.name === 'direction') {
        shown[t.name] = +t.value;
      } else if (t.name === 'slot') {
        slot = +t.value;
      } else if (t.name === 'tick') {
        const bit = 1 << +t.value;
        const next = t.checked ? shown.colourOn | bit : shown.colourOn & ~bit;
        if (next) shown.colourOn = next;
      } else if (t.name === 'swatch') {
        shown.colours[slot] = [...orcus.swatches.find((sw) => sw.name === t.value).rgb];
      } else if (t.id === 'custom') {
        shown.colours[slot] = toLevel(t.value);
        keepPicker = event.type === 'input'; // snap the picker once it closes, not mid-drag
      } else if (t.id === 'symmetry') {
        shown.symmetry = t.checked ? 1 : 0;
      } else return;
      render({ keepPicker });
      settledStatus();
    }

    async function connect() {
      $('connect').disabled = true;
      setStatus('busy', 'Connecting…');
      let devices;
      try {
        devices = await navigator.hid.requestDevice({ filters: [orcus.match] });
      } catch (error) {
        $('connect').disabled = false;
        setStatus('err', `Could not open the browser's device list: ${error.message}`);
        return;
      }
      const chosen = devices.find((d) => hasSettingsCollection(d, orcus.match));
      if (!chosen) {
        $('connect').disabled = false;
        setStatus('idle', devices.length === 0 ? 'No mouse chosen.' : 'That is not the Orcus\'s settings interface. Nothing was sent.');
        return;
      }
      const next = new HidLink(chosen, { rules: orcus.rules });
      try {
        await next.open();
      } catch (error) {
        $('connect').disabled = false;
        setStatus('err', `Could not open the mouse: ${error.message}`);
        return;
      }
      device = chosen;
      link = next;
      const saved = loadSaved(storage);
      held = clone(saved.settings);
      shown = clone(saved.settings);
      fromGloom = saved.fromGloom;
      slot = 0;
      setConnected(true);
      render();
      settledStatus();
    }

    async function save(event) {
      if (event) event.preventDefault();
      if (!link || saving) return;
      const usedLink = link;
      const sending = orcus.normalize(shown);
      let total = orcus.savePackets(sending).length;
      saving = true;
      $('fields').disabled = true; // no edits while the mouse is being written
      updateButtons();
      setStatus('busy', 'Saving…');
      try {
        total = await orcus.apply(usedLink, sending);
        rememberSaved(storage, sending); // only once every packet went out
        failure = null;
        if (link === usedLink) {
          held = clone(sending);
          fromGloom = true;
        }
        setStatus('ok', saveMessage({ total }));
      } catch (error) {
        failure = { error, total: error.total || total };
        setStatus('err', saveMessage({ ...failure, unplugged: link !== usedLink }));
      } finally {
        saving = false;
        if (link === usedLink) $('fields').disabled = false;
        updateButtons();
      }
    }

    function discard() {
      if (!held || saving) return;
      shown = clone(held);
      render();
      settledStatus();
    }

    function disconnected() {
      device = null;
      link = null;
      held = null;
      shown = null;
      setConnected(false);
      render();
      $('mouse').setAttribute('aria-label', 'Drawing of the Orcus from above. Not connected.');
      if (!saving) setStatus('err', disconnectMessage(failure));
    }

    // ------------------------------------------------------------ start
    build();
    const note = document.createElement('p');
    note.className = 'm-note';
    note.id = 'n-effect';
    document.querySelector('.m-effect').appendChild(note);
    render();

    $('form').addEventListener('change', change);
    $('custom').addEventListener('input', change);
    $('form').addEventListener('submit', save);
    $('discard').addEventListener('click', discard);
    $('connect').addEventListener('click', connect);
    $('pause').addEventListener('click', () => {
      paused = !paused;
      $('pause').setAttribute('aria-pressed', String(paused));
      $('pause').textContent = paused ? 'Play preview' : 'Pause preview';
      preview.setPaused(paused);
    });

    const problem = supportMessage(navigator, window.isSecureContext);
    if (problem) {
      $('connect').hidden = true;
      $('connect-lead').textContent = problem;
      $('connect-hint').textContent = 'hid' in navigator ? '' : 'Firefox and Safari do not have WebHID.';
      setStatus('err', 'Not available in this browser.');
      return;
    }
    navigator.hid.addEventListener('disconnect', (event) => {
      if (event.device === device) disconnected();
    });
  }

  const api = { toLevel, fromLevel, loadSaved, rememberSaved, saveMessage, disconnectMessage, supportMessage, hasSettingsCollection };
  (globalThis.Gloom = globalThis.Gloom || {}).mouse = api;
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', init);
  if (typeof module !== 'undefined') module.exports = api;
})();
