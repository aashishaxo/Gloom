// ICTUS page wiring: the keyboard card. Pure helpers are exported for tests; the DOM code runs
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

  // The keyboard stores 0 or 1 once a direction is chosen, and 3 from the factory.
  function directionOption(direction) {
    return direction === 1 ? '1' : '0';
  }

  // The keyboard's read reply sometimes lacks the colour (decodeLight gives null): show the
  // default colour instead, and report it so the page can say so.
  function withColour(read, defaults) {
    if (read.color !== null) return { settings: read, colourRead: true };
    return { settings: { ...read, colorOn: defaults.colorOn, color: defaults.color }, colourRead: false };
  }

  const DIRECTION_LABELS = { 'left-right': ['Left', 'Right'], 'up-down': ['Up', 'Down'] };

  function init() {
    const ICTUS = globalThis.ICTUS;
    const kb = ICTUS.drivers.mk1300v2;
    const { HidLink } = ICTUS.hid;
    const $ = (id) => document.getElementById(id);

    const ui = {
      support: $('support'), connect: $('kb-connect'), status: $('kb-status'), form: $('kb-form'),
      fields: $('kb-fields'), effect: $('kb-effect'), brightness: $('kb-brightness'),
      brightnessOut: $('kb-brightness-out'), brightnessNote: $('kb-brightness-note'),
      speed: $('kb-speed'), speedOut: $('kb-speed-out'),
      direction: $('kb-direction'), colorOn: $('kb-color-on'), color: $('kb-color'), save: $('kb-save'),
    };
    let device = null;
    let link = null;
    let picks = 0; // counts effect picks, so a slow read for an earlier pick is dropped

    const say = (text) => { ui.status.textContent = text; };

    for (const effect of kb.effects) ui.effect.add(new Option(effect.name, String(effect.value)));

    function currentEffect() {
      return kb.effects.find((e) => e.value === Number(ui.effect.value));
    }

    // Show only the controls the chosen effect uses, as the vendor app does.
    function showControlsFor(effect) {
      for (const row of ui.form.querySelectorAll('[data-flag]')) {
        row.hidden = !effect[row.dataset.flag];
      }
      if (effect.direction) {
        const keep = ui.direction.value;
        ui.direction.replaceChildren(...DIRECTION_LABELS[effect.direction].map((label, i) => new Option(label, String(i))));
        if (keep === '0' || keep === '1') ui.direction.value = keep;
      }
      ui.color.disabled = !ui.colorOn.checked;
      updateBrightness();
    }

    // Breathing with a colour ignores brightness on this keyboard: grey the slider out and say why.
    function updateBrightness() {
      const ignored = kb.brightnessIgnored({ effect: Number(ui.effect.value), colorOn: ui.colorOn.checked });
      ui.brightness.disabled = ignored;
      ui.brightnessNote.hidden = !ignored;
    }

    function fill(settings) {
      ui.effect.value = String(settings.effect);
      ui.brightness.value = String(settings.brightness);
      ui.speed.value = String(settings.speed);
      ui.colorOn.checked = settings.colorOn;
      ui.color.value = settings.color;
      showControlsFor(currentEffect());
      ui.direction.value = directionOption(settings.direction);
      ui.brightnessOut.value = ui.brightness.value;
      ui.speedOut.value = ui.speed.value;
    }

    function readControls() {
      return {
        effect: Number(ui.effect.value),
        brightness: Number(ui.brightness.value),
        speed: Number(ui.speed.value),
        direction: currentEffect().direction ? Number(ui.direction.value) : 0,
        colorOn: ui.colorOn.checked,
        color: ui.color.value,
      };
    }

    function setConnected(on) {
      ui.fields.disabled = !on;
      ui.save.disabled = !on;
      ui.connect.textContent = on ? 'Reconnect' : 'Connect';
    }

    async function connect() {
      let devices;
      try {
        devices = await navigator.hid.requestDevice({ filters: [kb.match] });
      } catch (error) {
        say(`Could not open the device picker: ${error.message}`);
        return;
      }
      if (devices.length === 0) { say('No keyboard chosen.'); return; }
      const chosen = devices.find((d) => findCollection(d, kb.match));
      if (!chosen) { say('That is not the keyboard\'s settings interface. Pick "Gaming Keyboard".'); return; }

      if (link) await link.close().catch(() => {});
      device = chosen;
      link = new HidLink(device, { rules: kb.rules, isUnsolicited: kb.isUnsolicited });
      try {
        await link.open();
      } catch (error) {
        link = null;
        say(`Could not open the keyboard: ${error.message}`);
        return;
      }
      setConnected(true);

      try {
        const { settings: current, colourRead } = withColour(await kb.readCurrent(link), kb.defaults);
        if (kb.effects.some((e) => e.value === current.effect)) {
          fill(current);
          say(colourRead
            ? 'Connected. Showing the keyboard\'s current lighting.'
            : 'Connected. The keyboard did not report its colour, so the colour shown is ICTUS\'s default. Check it before you save.');
        } else {
          fill({ ...current, effect: kb.defaults.effect });
          say('Connected. The keyboard is on an effect ICTUS does not offer (such as per-key custom lighting); pick one to replace it.');
        }
      } catch (error) {
        fill(kb.defaults);
        say(`Connected, but the current lighting could not be read (${error.message}). Showing defaults.`);
      }
    }

    // The keyboard keeps settings per effect, as the vendor app shows: load the picked effect's own.
    async function pickEffect() {
      const effect = currentEffect();
      showControlsFor(effect);
      if (!link) return;
      const pick = ++picks;
      ui.save.disabled = true;
      say(`Reading ${effect.name}'s saved settings…`);
      try {
        const { settings, colourRead } = withColour(await kb.readEffect(link, effect.value), kb.defaults);
        if (pick !== picks) return;
        fill(settings);
        say(colourRead
          ? `Showing ${effect.name}'s saved settings. The keyboard changes when you save.`
          : `Showing ${effect.name}'s saved settings, but the keyboard did not report its colour, so the colour shown is ICTUS's default. Check it before you save.`);
      } catch (error) {
        if (pick !== picks) return;
        say(`Could not read ${effect.name}'s saved settings (${error.message}). Showing the values from before.`);
      } finally {
        if (pick === picks) ui.save.disabled = !link;
      }
    }

    async function save(event) {
      event.preventDefault();
      if (!link) return;
      ui.save.disabled = true;
      say('Saving…');
      try {
        await kb.apply(link, readControls());
        say('Saved.');
      } catch (error) {
        say(`Not saved: ${error.message}`);
      } finally {
        ui.save.disabled = !link;
      }
    }

    ui.effect.addEventListener('change', pickEffect);
    ui.colorOn.addEventListener('change', () => { ui.color.disabled = !ui.colorOn.checked; updateBrightness(); });
    ui.brightness.addEventListener('input', () => { ui.brightnessOut.value = ui.brightness.value; });
    ui.speed.addEventListener('input', () => { ui.speedOut.value = ui.speed.value; });
    ui.connect.addEventListener('click', connect);
    ui.form.addEventListener('submit', save);

    fill(kb.defaults);

    const problem = supportMessage(navigator, window.isSecureContext);
    if (problem) {
      ui.support.textContent = problem;
      ui.support.hidden = false;
      ui.connect.disabled = true;
      return;
    }

    navigator.hid.addEventListener('disconnect', (event) => {
      if (event.device !== device) return;
      device = null;
      link = null;
      setConnected(false);
      say('Keyboard disconnected.');
    });
  }

  const api = { supportMessage, findCollection, directionOption, withColour };
  (globalThis.ICTUS = globalThis.ICTUS || {}).app = api;
  if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', init);
  if (typeof module !== 'undefined') module.exports = api;
})();
