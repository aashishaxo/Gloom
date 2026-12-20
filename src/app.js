// ICTUS page wiring: connect to the keyboard, show its lighting on the drawing and in the controls,
// show the bytes Save will send, and save. Pure helpers are exported for tests; the DOM code runs
// only in a browser.
(function () {
  'use strict';

  function supportMessage(nav, isSecure) {
    if (!nav || !('hid' in nav)) {
      return 'ICTUS needs a desktop Chromium browser with WebHID, such as Chrome, Edge or Helium.';
    }
    if (!isSecure) return 'Open this page from a file or localhost, not a plain http address.';
    return null;
  }

  function findCollection(device, match) {
    return device.collections.find((c) => c.usagePage === match.usagePage && c.usage === match.usage) || null;
  }

  // The keyboard's read reply sometimes lacks the colour (decodeLight gives null): show the
  // default colour instead, and report it so the page can say so.
  function withColour(read, defaults) {
    if (read.color !== null) return { settings: read, colourRead: true };
    return { settings: { ...read, colorOn: defaults.colorOn, color: defaults.color }, colourRead: false };
  }

  // What Connect shows: the keyboard's current effect with its own saved settings, and every key's
  // colour for Custom lighting (read once here, as the vendor app does at start-up). On an effect
  // ICTUS does not offer, Static's own settings instead, so a Save never writes one effect with
  // another effect's values.
  async function connectSettings(kb, link) {
    let read = await kb.readCurrent(link);
    const offered = kb.effects.some((e) => e.value === read.effect);
    if (!offered) read = await kb.readEffect(link, kb.defaults.effect);
    const keys = await kb.readKeyColours(link);
    return { ...withColour(read, kb.defaults), offered, keys };
  }

  // Which setting groups the chosen effect uses, and the note shown in place of one it does not.
  function controlState(kb, settings) {
    const e = kb.effects.find((x) => x.value === settings.effect);
    const ignored = kb.brightnessIgnored(settings);
    let brightnessNote = '';
    if (!e.brightness) brightnessNote = `${e.name} has no brightness setting.`;
    else if (ignored) brightnessNote = `With a colour chosen, ${e.name} ignores brightness. Turn off Use this colour to change it.`;
    let speedNote = '';
    if (!e.speed) speedNote = `${e.name} has no speed setting.`;
    else if (e.maxSpeed < 4) speedNote = `Speed ${e.maxSpeed + 1} turns ${e.name}'s lights off, in the Ant Esports app too, so ICTUS does not offer it.`;
    let colour = { on: e.color, note: e.color ? '' : `${e.name} has no colour setting.` };
    if (e.perKey) colour = { on: true, note: 'Pick a colour, then click or drag across keys on the drawing.' };
    return {
      brightness: { on: e.brightness && !ignored, note: brightnessNote },
      speed: { on: e.speed, note: speedNote },
      colour,
    };
  }

  // A saved speed that leaves the keys dark (Rain at 4) is shown as the top speed that lights
  // them, so a Save fixes it; the note says so.
  function fitSpeed(kb, settings) {
    const e = kb.effects.find((x) => x.value === settings.effect);
    if (!e || settings.speed <= e.maxSpeed) return { settings, note: '' };
    return {
      settings: { ...settings, speed: e.maxSpeed },
      note: `${e.name} is saved at speed ${settings.speed}, which turns its lights off, so this shows speed ${e.maxSpeed}. Save to fix it.`,
    };
  }

  // Per-key colours are '#rrggbb' strings, one per grid number. The keys whose painted colour
  // differs from the stored one (case ignored), in index order; `stored` null means all dark.
  function keyWrites(stored, painted) {
    const writes = [];
    painted.forEach((colour, index) => {
      const now = colour.toLowerCase();
      if (now !== (stored ? stored[index].toLowerCase() : '#000000')) writes.push({ index, colour: now });
    });
    return writes;
  }

  function paintKeys(keys, indexes, colour) {
    const painted = [...keys];
    for (const i of indexes) painted[i] = colour.toLowerCase();
    return painted;
  }

  // What Save sends, in order: the lighting write (0B) when its bytes differ from what the keyboard
  // holds, then, on Custom lighting, one key write (14) per changed key. `held` is null when the
  // keyboard is on an effect ICTUS cannot show, so the lighting write always goes.
  function packetsToSend(kb, held, shown, stored) {
    if (!shown) return [];
    const packets = [];
    const light = kb.encodeLight(shown);
    if (!held || kb.encodeLight(held).some((byte, i) => byte !== light[i])) packets.push(light);
    const perKey = kb.effects.find((e) => e.value === shown.effect).perKey;
    if (perKey && shown.keys) {
      for (const w of keyWrites(stored, shown.keys)) packets.push(kb.encodeKeyColour(w.index, w.colour));
    }
    return packets;
  }

  // True when Save would send anything.
  function isDirty(kb, held, shown, stored = null) {
    return packetsToSend(kb, held, shown, stored).length > 0;
  }

  // The status after a save: what the keyboard confirmed, and what to do when it stopped part-way.
  // After an unplug the page has dropped the painting, so it asks for a new Connect, not a new Save.
  function saveMessage({ switched, total, saved, error, disconnected }) {
    const lead = switched ? 'Switched to Custom lighting and saved' : 'Saved';
    if (disconnected) {
      const left = total - saved;
      if (saved > 0) return `${lead} ${saved} of ${total} keys, then the keyboard was disconnected. Connect again; the other ${left === 1 ? 'key was' : `${left} keys were`} not saved.`;
      return `${switched ? 'Switched to Custom lighting, then the keyboard' : 'The keyboard'} was disconnected before any key was saved. Connect again.`;
    }
    if (error) {
      if (saved > 0) return `${lead} ${saved} of ${total} keys, then: ${error}. Save again to send the rest.`;
      if (switched) return `Switched to Custom lighting, then: ${error}. Save again to send the keys.`;
      return `Not saved: ${error}`;
    }
    if (total === 0) return switched ? 'Switched to Custom lighting. The keyboard confirmed it.' : 'Saved. The keyboard confirmed it.';
    return `${lead} ${total} key${total === 1 ? '' : 's'}. The keyboard confirmed ${total === 1 ? 'it' : 'each'}.`;
  }

  // The vendor app's preset swatches (docs/protocol/lighting.md), without its duplicate.
  const PRESETS = ['#F44E3B', '#00FE2F', '#1481FE', '#080CFE', '#FE00E9', '#FE2408'];
  const PRESET_NAMES = ['Red-orange', 'Green', 'Sky blue', 'Blue', 'Magenta', 'Red'];
  const BYTE_LABELS = { 0: 'Prefix', 1: 'Command', 2: 'Length', 5: 'Type', 7: 'Effect', 8: 'Brightness', 9: 'Speed', 10: 'Direction', 11: 'Colour', 12: 'Colour index', 13: 'Hue', 14: 'Saturation', 15: 'Value' };
  const KEY_BYTE_LABELS = { 0: 'Prefix', 1: 'Command', 2: 'Length', 3: 'Key ×3', 4: 'Key ×3 (high)', 8: 'Red', 9: 'Green', 10: 'Blue' };
  const PAINT_LABEL = 'Key colours. Arrow keys move between keys; Space paints the key with the chosen colour.';
  const OFF = '#000000';
  const NOT_REPORTED = ' The keyboard did not report its colour, so the colour shown is ICTUS\'s default. Check it before you save.';

  function init() {
    const ICTUS = globalThis.ICTUS;
    const kb = ICTUS.drivers.mk1300v2;
    const { HidLink } = ICTUS.hid;
    const $ = (id) => document.getElementById(id);
    const hex2 = (b) => b.toString(16).toUpperCase().padStart(2, '0');
    const effectOf = (value) => kb.effects.find((e) => e.value === value);
    const sameColour = (a, b) => kb.hexToHsvBytes(a).every((x, i) => x === kb.hexToHsvBytes(b)[i]);

    let device = null;
    let link = null;
    let held = null; // what the keyboard holds: read on Connect, then each confirmed save
    let shown = null; // what the page shows and Save would send; shown.keys: one colour per grid number
    let storedKeys = null; // the keys' colours on the keyboard: read on Connect, then each confirmed key
    let brush = PRESETS[0].toLowerCase(); // the colour Custom lighting paints with
    let lastBytes = null;
    let generation = 0; // bumped by Connect, an effect pick, Discard and a disconnect: older replies are dropped
    let busy = 0; // reads and saves in flight; Save and Discard wait for them
    const preview = new ICTUS.Preview($('kb'), ICTUS.layouts.mk1300v2);
    const fx = ICTUS.effects;
    const STRIP_ROW = ICTUS.layouts.mk1300v2.keys.filter((k) => k.y === 1.25); // the number row
    const STRIP_PX = 8; // strip canvas pixels per key unit
    const strips = new ICTUS.EffectStrips(drawStrip, ICTUS.layouts.mk1300v2.width * STRIP_PX);
    const blankKeys = () => new Array(kb.KEY_SLOTS).fill(OFF);
    const dirty = () => isDirty(kb, held, shown, storedKeys);
    const perKey = () => !!shown && effectOf(shown.effect).perKey;

    function setStatus(state, text) {
      document.querySelector('.status').dataset.state = state;
      $('status-text').textContent = text;
    }

    // Every change to what the page shows goes through here, so a speed that leaves the keys
    // dark is never shown; returns fitSpeed's note ('' when nothing was changed).
    // The key colours travel with every change: from `settings` when it has them, else what is shown.
    function show(settings) {
      const fit = fitSpeed(kb, settings);
      shown = { ...fit.settings, keys: settings.keys || (shown && shown.keys) || storedKeys || blankKeys() };
      return fit.note;
    }

    function settledStatus() {
      if (dirty()) setStatus('dirty', 'Unsaved changes. The keyboard still shows its old lighting.');
      else setStatus('idle', 'Showing the lighting the keyboard has now.');
    }

    // ------------------------------------------------------------ building the controls
    function radio(name, value, inner, cls) {
      const label = document.createElement('label');
      label.className = cls;
      label.innerHTML = `<input type="radio" name="${name}" value="${value}">${inner}`;
      return label;
    }

    function build() {
      for (const e of kb.effects) {
        const opt = radio('effect', e.value, `<span class="opt__n">${hex2(e.value)}</span><span class="opt__name">${e.name.replace(/([a-z])([A-Z])/g, '$1<wbr>$2')}</span>`, 'opt');
        strips.add(opt, e.value);
        $('effects').appendChild(opt);
      }
      for (const name of ['brightness', 'speed']) {
        for (let v = 0; v <= 4; v++) $(name).appendChild(radio(name, v, `<span>${v}</span>`, 'cell'));
      }
      PRESETS.forEach((hex, i) => {
        $('swatches').appendChild(radio('preset', hex, `<span class="sw" style="--c:${hex}"></span><span class="sr">${PRESET_NAMES[i]} ${hex}</span>`, 'swatch'));
      });
      const off = radio('preset', OFF, '<span class="sw"></span><span class="sr">Off (key dark)</span>', 'swatch swatch--off');
      off.id = 'swatch-off';
      off.hidden = true; // Custom lighting only
      $('swatches').appendChild(off);
      for (let i = 0; i < 64; i++) {
        const li = document.createElement('li');
        li.className = 'byte';
        li.innerHTML = '<code>00</code><span></span>';
        $('bytes-grid').appendChild(li);
      }
    }

    // ------------------------------------------------------------ effect strips
    // Each effect tile shows the number row lit with that effect (ICTUS's preview, in the chosen
    // colour and speed once connected).
    function drawStrip(canvas, effect, t) {
      const e = effectOf(effect);
      const ctx = {
        colour: shown && e.color && shown.colorOn ? fx.hexRgb(shown.color) : null,
        speed: shown ? shown.speed : 2,
        keys: shown ? shown.keys : undefined,
      };
      const g = canvas.getContext('2d');
      g.clearRect(0, 0, canvas.width, canvas.height);
      fx.strip(effect, STRIP_ROW, t, ctx).forEach((rgb, n) => {
        const k = STRIP_ROW[n];
        g.fillStyle = `rgb(${rgb.map((c) => Math.round(c * 255)).join(',')})`;
        g.fillRect((k.x + 0.08) * STRIP_PX, 0, (k.w - 0.16) * STRIP_PX, canvas.height);
      });
    }

    // ------------------------------------------------------------ the keys typed just now
    // A row of small keycaps over the drawing, newest last; cleared after a few quiet seconds.
    let echoTimer = 0;
    function echo(code) {
      const k = preview.byCode.get(code);
      if (!k) return;
      const cap = document.createElement('kbd');
      cap.textContent = k.label || 'Space';
      $('echo').append(cap);
      while ($('echo').children.length > 8) $('echo').firstChild.remove();
      clearTimeout(echoTimer);
      echoTimer = setTimeout(() => $('echo').replaceChildren(), 4000);
    }

    // ------------------------------------------------------------ showing the settings
    function check(name, value) {
      for (const input of document.querySelectorAll(`input[name="${name}"]`)) input.checked = input.value === String(value);
    }

    function updateButtons() {
      const changed = dirty();
      $('save').disabled = !link || busy > 0 || !changed;
      $('discard').disabled = !held || busy > 0 || !changed;
    }

    function render() {
      const e = effectOf(shown.effect);
      const controls = controlState(kb, shown);
      check('effect', shown.effect);
      check('brightness', shown.brightness);
      check('speed', shown.speed);
      for (const name of ['brightness', 'speed']) {
        [...$(name).children].forEach((cell, v) => {
          cell.classList.toggle('is-fill', v <= shown[name]);
          if (name === 'speed') cell.firstChild.disabled = v > e.maxSpeed;
        });
        $(`v-${name}`).textContent = controls[name].on ? `${shown[name]} of 4` : '';
      }
      for (const [name, { on, note }] of Object.entries(controls)) {
        $(`g-${name}`).disabled = !on;
        $(`g-${name}`).classList.toggle('is-off', !on);
        $(`n-${name}`).textContent = note;
      }

      // In Custom lighting the colour panel is the brush: Off and Fill all keys join it, and the
      // Use this colour switch goes (the keys carry their own colours).
      const painting = !!e.perKey;
      $('colour-body').classList.toggle('is-perkey', painting);
      $('color-on').closest('.switch').hidden = painting;
      $('swatch-off').hidden = !painting;
      $('fill-all').hidden = !painting;
      const current = painting ? brush : shown.color;
      $('color-on').checked = shown.colorOn;
      $('colour-body').classList.toggle('is-muted', !painting && !shown.colorOn);
      const preset = painting
        ? [...PRESETS, OFF].find((p) => p.toLowerCase() === brush)
        : PRESETS.find((p) => sameColour(p, shown.color));
      check('preset', preset || 'none');
      if (current !== OFF) $('custom').value = current.toLowerCase();
      $('custom').closest('.custom').classList.toggle('is-on', !preset);
      if (painting) $('v-colour').textContent = brush === OFF ? 'Off' : brush.toUpperCase();
      else $('v-colour').textContent = e.color ? (shown.colorOn ? shown.color.toUpperCase() : 'Off') : '';

      renderBytes();
      strips.drawAll();
      const colourText = e.color ? (shown.colorOn ? ` in ${shown.color.toUpperCase()}` : ', colour off') : '';
      const paintable = painting && !!link;
      $('kb').setAttribute('aria-label', paintable ? PAINT_LABEL : `Preview of ${e.name}${colourText}${controls.brightness.on ? `, brightness ${shown.brightness} of 4` : ''}${e.speed ? `, speed ${shown.speed} of 4` : ''}.`);
      preview.setPaintMode(paintable, paintKey);
      preview.setSettings(shown);
      updateButtons();
    }

    // The first packet Save will send (the lighting write when nothing is pending) and how many follow.
    function renderBytes() {
      const packets = packetsToSend(kb, held, shown, storedKeys);
      const bytes = packets[0] || kb.encodeLight(shown);
      const labels = bytes[1] === 0x14 ? KEY_BYTE_LABELS : BYTE_LABELS;
      const more = packets.length - 1;
      $('bytes-inline').textContent = Array.from(bytes.subarray(0, 16), hex2).join(' ');
      $('bytes-rest').textContent = more > 0 ? `+ 48 zero bytes, then ${more} more packet${more === 1 ? '' : 's'}` : '+ 48 zero bytes';
      [...$('bytes-grid').children].forEach((li, i) => {
        li.classList.toggle('byte--named', !!labels[i]);
        li.lastChild.textContent = labels[i] || '';
        li.firstChild.textContent = hex2(bytes[i]);
        if (lastBytes && lastBytes[i] !== bytes[i]) {
          li.classList.remove('is-changed');
          void li.offsetWidth; // restart the highlight
          li.classList.add('is-changed');
        }
      });
      lastBytes = bytes;
    }

    function setConnected(on) {
      document.body.classList.toggle('is-connected', on);
      $('fields').disabled = !on;
      $('pause').disabled = !on;
      $('connect').disabled = on;
    }

    // ------------------------------------------------------------ talking to the keyboard
    async function connect() {
      $('connect').disabled = true;
      setStatus('busy', 'Connecting…');
      let devices;
      try {
        devices = await navigator.hid.requestDevice({ filters: [kb.match] });
      } catch (error) {
        $('connect').disabled = false;
        setStatus('err', `Could not open the browser's device list: ${error.message}`);
        return;
      }
      const chosen = devices.find((d) => findCollection(d, kb.match));
      if (!chosen) {
        $('connect').disabled = false;
        setStatus('idle', devices.length === 0 ? 'No keyboard chosen.' : 'That is not the keyboard\'s settings interface. In the list, pick “Gaming Keyboard”.');
        return;
      }
      const next = new HidLink(chosen, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
      try {
        await next.open();
      } catch (error) {
        $('connect').disabled = false;
        setStatus('err', `Could not open the keyboard: ${error.message}`);
        return;
      }
      device = chosen;
      link = next;
      const mine = ++generation;
      setConnected(true);
      $('fields').disabled = true; // until the keyboard's lighting is read
      setStatus('busy', 'Reading the keyboard…');
      busy++;
      let state = 'idle';
      let message;
      try {
        const { settings, colourRead, offered, keys } = await connectSettings(kb, link);
        if (mine !== generation) return;
        held = offered ? { ...settings } : null;
        storedKeys = keys;
        const speedNote = show({ ...settings, keys: [...keys] });
        const note = colourRead ? '' : NOT_REPORTED;
        if (offered && speedNote) {
          state = 'dirty';
          message = `${speedNote}${note}`;
        } else if (offered) {
          message = `Showing the lighting the keyboard has now.${note}`;
        } else {
          state = 'dirty';
          message = `The keyboard is on an effect ICTUS does not offer, so this shows ${effectOf(shown.effect).name}'s saved settings. Saving switches the keyboard to it.${note}`;
        }
      } catch (error) {
        if (mine !== generation) return;
        held = null;
        storedKeys = null;
        show({ ...kb.defaults, keys: blankKeys() });
        state = 'err';
        message = `Could not read the keyboard (${error.message}). Showing ICTUS's defaults.`;
      } finally {
        busy--;
      }
      $('fields').disabled = false;
      render();
      setStatus(state, message);
    }

    // The keyboard keeps settings per effect, as the vendor app shows: load the picked effect's own.
    async function pickEffect(value) {
      const e = effectOf(value);
      const mine = ++generation;
      show({ ...shown, effect: value });
      busy++;
      render();
      setStatus('busy', `Reading ${e.name}'s saved settings…`);
      let result = null;
      let failure = null;
      try {
        result = withColour(await kb.readEffect(link, value), kb.defaults);
      } catch (error) {
        failure = error;
      }
      busy--;
      if (mine !== generation) { updateButtons(); return; }
      if (failure) {
        render();
        setStatus('err', `Could not read ${e.name}'s saved settings (${failure.message}). The other settings shown are from before.`);
        return;
      }
      const speedNote = show(result.settings);
      const colourNote = result.colourRead ? '' : NOT_REPORTED;
      render();
      if (!dirty()) setStatus('idle', 'Showing the lighting the keyboard has now.');
      else if (speedNote) setStatus('dirty', `${speedNote}${colourNote}`);
      else setStatus('dirty', `Showing ${e.name}'s saved settings. The keyboard keeps its old lighting until you save.${colourNote}`);
    }

    // Save sends what packetsToSend lists: the lighting write (0B) when it differs from what the
    // keyboard holds, then, in Custom lighting, one write per changed key. Each confirmed key is
    // stored at once, so after a failure Save sends only the keys still missing.
    async function save(event) {
      event.preventDefault();
      if (!link || busy > 0 || !dirty()) return;
      const usedLink = link;
      const sending = { ...shown };
      const custom = effectOf(sending.effect).perKey;
      const lightFirst = packetsToSend(kb, held, sending, storedKeys)[0][1] === 0x0B;
      const writes = custom ? keyWrites(storedKeys, sending.keys) : [];
      const showReply = (reply) => { $('reply').textContent = Array.from(reply.subarray(0, 16), hex2).join(' '); };
      busy++;
      $('fields').disabled = true; // no edits while the keyboard is being written
      preview.setPaintMode(false);
      updateButtons();
      setStatus('busy', 'Saving…');
      let switched = false;
      let saved = 0;
      let failure = null;
      try {
        if (lightFirst) {
          showReply(await kb.apply(link, sending));
          held = { ...sending };
          delete held.keys;
          switched = true;
        }
        if (writes.length) {
          saved = await kb.setKeyColours(link, writes, (w, reply) => {
            storedKeys = paintKeys(storedKeys || blankKeys(), [w.index], w.colour);
            showReply(reply);
          });
        }
      } catch (error) {
        failure = error;
        saved = error.saved || 0; // keys confirmed before the failure (none if the lighting write failed)
      } finally {
        busy--;
      }
      // Unplugged (or connected again) while saving: disconnected() has already reset the page, so
      // only say what the keyboard confirmed, and only while no newer connection owns the page.
      if (link !== usedLink) {
        if (!link && failure) {
          setStatus('err', custom
            ? saveMessage({ switched, total: writes.length, saved, disconnected: true })
            : 'Keyboard disconnected. The last change was not saved.');
        }
        return;
      }
      $('fields').disabled = false;
      if (!custom) {
        if (failure) setStatus('err', `Not saved: ${failure.message}`);
        else setStatus('ok', saveMessage({ switched: false, total: 0, saved: 0 }));
      } else {
        setStatus(failure ? 'err' : 'ok', saveMessage({ switched, total: writes.length, saved, error: failure && failure.message }));
      }
      if (!failure) preview.sweep();
      render();
    }

    function discard() {
      if (!held || busy > 0) return;
      generation++;
      const speedNote = show({ ...held, keys: [...(storedKeys || blankKeys())] });
      render();
      if (speedNote) setStatus('dirty', speedNote);
      else settledStatus();
    }

    function disconnected() {
      generation++;
      device = null;
      link = null;
      held = null;
      shown = null;
      storedKeys = null;
      setConnected(false);
      updateButtons();
      preview.setPaintMode(false);
      preview.setSettings(null);
      $('kb').setAttribute('aria-label', 'Drawing of the MK1300 V2. Not connected.');
      strips.drawAll();
      setStatus('err', 'Keyboard disconnected. Plug it back in and connect again.');
    }

    // ------------------------------------------------------------ painting keys (Custom lighting)
    function paintKey(key) {
      if (!link || busy > 0 || !perKey()) return;
      shown = { ...shown, keys: paintKeys(shown.keys, [key.index], brush) };
      render();
      settledStatus();
    }

    function fillAll() {
      if (!link || busy > 0 || !perKey()) return;
      shown = { ...shown, keys: paintKeys(shown.keys, ICTUS.layouts.mk1300v2.keys.map((k) => k.index), brush) };
      render();
      settledStatus();
    }

    // ------------------------------------------------------------ events
    build();
    strips.drawAll();
    $('fill-all').addEventListener('click', fillAll);
    $('connect').addEventListener('click', connect);
    $('form').addEventListener('submit', save);
    $('discard').addEventListener('click', discard);
    $('form').addEventListener('change', (event) => {
      const t = event.target;
      if (!shown) return;
      if (t.name === 'effect') { pickEffect(Number(t.value)); return; }
      if (perKey() && (t.name === 'preset' || t.id === 'custom')) {
        brush = t.value.toLowerCase(); // in Custom lighting the colours are the brush, not a setting
        render();
        return;
      }
      if (t.name === 'brightness' || t.name === 'speed') shown = { ...shown, [t.name]: Number(t.value) };
      else if (t.id === 'color-on') shown = { ...shown, colorOn: t.checked };
      else if (t.name === 'preset') shown = { ...shown, color: t.value, colorOn: true };
      else if (t.id === 'custom') shown = { ...shown, color: t.value.toUpperCase(), colorOn: true };
      else return;
      render();
      if (busy === 0) settledStatus();
    });
    $('custom').addEventListener('input', (event) => {
      if (!shown) return;
      if (perKey()) {
        brush = event.target.value.toLowerCase();
        render();
        return;
      }
      shown = { ...shown, color: event.target.value.toUpperCase(), colorOn: true };
      render();
      if (busy === 0) settledStatus();
    });
    $('pause').addEventListener('click', () => {
      const paused = $('pause').getAttribute('aria-pressed') !== 'true';
      $('pause').setAttribute('aria-pressed', String(paused));
      $('pause').textContent = paused ? 'Play preview' : 'Pause preview';
      preview.setPaused(paused);
    });
    // Keys pressed on the real keyboard answer on the drawing. Only the key's position is used.
    window.addEventListener('keydown', (event) => {
      if (event.repeat) return;
      preview.press(event.code);
      echo(event.code);
    });
    // The drawn key stays down while the real one is held.
    window.addEventListener('keyup', (event) => preview.release(event.code));
    window.addEventListener('blur', () => preview.release());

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

  const api = {
    supportMessage, findCollection, withColour, connectSettings, controlState, fitSpeed, isDirty,
    keyWrites, paintKeys, packetsToSend, saveMessage,
  };
  (globalThis.ICTUS = globalThis.ICTUS || {}).app = api;
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', init);
  if (typeof module !== 'undefined') module.exports = api;
})();
