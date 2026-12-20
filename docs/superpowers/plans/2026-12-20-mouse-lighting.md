# Mouse lighting (Cosmic Byte Orcus) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Mouse page in Gloom that sets the Orcus's built-in lighting exactly as the Cosmic Byte app offers it, writing only the lighting bytes of the mouse's memory.

**Architecture:** Research first: record what the app writes for every lighting control, mostly by editing its `config.ini` and relaunching it, and map each `[ShareData]` lighting key to memory bytes. Then a pure driver (`settings → lighting bytes → feature reports`) tested against those recordings, a hardware test of lighting-only writes, and a separate `mouse.html` page in the keyboard page's style.

**Tech Stack:** Plain JavaScript classic scripts (no build), WebHID feature reports, `node --test`; Python 3.14 + tshark + USBPcapCMD for research tools.

**Spec:** `docs/superpowers/specs/2026-12-20-mouse-lighting-design.md`

## Global Constraints

- Device `30FA:1440`, vendor collection usage page `0xFF01`, usage `1`, feature report ID `7`, 7-byte payload (WebHID `sendFeatureReport(7, data)` with `data.length === 7`).
- Write packets, exactly as recorded (payload shown without the report ID):
  - load byte: `18 03 <i> <base lo> <base hi> <value> <len-1>` (`base` is the chunk's start address, the same in every load of that chunk)
  - write chunk: `18 09 00 <base lo> <base hi> 00 <len-1>`
  - after each write: `18 00 00 <base lo> <base hi> 00 00`
  - end: `18 10 00 00 00 00 00`, then `18 00 00 00 00 00 00`
- The app's save, as recorded: `GET_REPORT` 7 → 1 byte `03` to `0x0001` → chunks → `10` → final `00`. A lighting save keeps this frame and drops only non-lighting chunks.
- Chunks are 1 to 8 bytes and never cover a byte outside the lighting set (spec, approach A).
- Only addresses in the lighting set from Task 3, plus `0x0001` (value `03`) and the closing `00` at `0x0000`, may be written. Everything else is blocked in `hid.js`.
- Values only from ranges the app's controls produce; colours 0–15 per channel.
- Shared-byte rule: a lighting byte that also moves with a non-lighting setting stops work for the user's decision.
- Per-button lighting (`LED_REACT_*`) is never written. Macros, DPI, buttons, polling, profiles and sync are out.
- Captures and screenshots stay in `captures/` (git-ignored) and are never committed.
- Any UI mockup goes to `D:\extra` first, with screenshots shown to the user before building (user's CLAUDE.md). Load the `landing-page-from-references` skill for it.
- Opening the Cosmic Byte app overwrites the mouse; it must be closed (not running) during Gloom tests.

## Review Focus

- Mouse unplugged mid-save: some chunks written, `10` never sent. Expect an error naming an interrupted save and "save again", and the remembered settings left at the last *successful* save.
- Remembered settings in `localStorage` that are missing, corrupt or out of range (older Gloom version, hand-edited): expect factory lighting per bad field, never a thrown error or an out-of-range byte.
- A custom colour between the mouse's 16 levels (`#808080`): expect it snapped to the nearest level (`8`, shown as `#888888`) in the picker, the preview and the bytes strip alike.
- The wrong device or collection picked in the browser's chooser: expect "this is not the Orcus's settings interface" and nothing sent.
- The Cosmic Byte app running while Gloom saves: the app rewrites everything at its next change. Expect the page's note about this to be visible before the first Save.

---

### Task 1: Research tools

**Files:**
- Modify: `tools/orcus_decode.py`
- Create: `tools/watch_ini.py`
- Create: `tools/orcus_sweep.py`

**Interfaces:**
- Produces:
  - `orcus_decode.py --uploads <pcap> [--json out.json]`: for each complete upload (ending with command `10`) prints its wall-clock start (`HH:MM:SS.s`, from `frame.time_epoch`), size, and the addresses that differ from the previous upload. `--json` writes `[{"start": epoch, "image": {"0x001c": "e4", ...}, "complete": true}]`.
  - `uploads(pcap) -> list[tuple[float, dict[int, int]]]` keeps its signature; start times become epoch seconds.
  - `watch_ini.py <path> [--interval 0.25]`: prints `HH:MM:SS.s [Section] KEY old -> new` for every value that changes in the file. Read-only.
  - `orcus_sweep.py --hub H --device D --steps steps.json --out captures/sweep-<name>`: for each step `{"label": str, "set": {"ShareData.LED_BRIGHT": "3", ...}}` writes `config.ini` (original values plus that step's changes only), records, starts `Gaming Mouse 3.0.exe`, waits 15 s, kills it, stops recording, decodes the last upload. Writes `<out>.json`: `[{"label", "set", "config": {lighting keys: values}, "image": {...}, "complete": bool}]` and prints each step's diff against the first step. Backs `config.ini` up to `captures/config.ini.bak` before the first step and restores it in a `finally`, then launches the app once more for 15 s so the mouse is back to the user's own lighting.

- [ ] **Step 1: Add `--uploads` and `--json` to `tools/orcus_decode.py`**

Read `frame.time_epoch` instead of `frame.time_relative`. An upload with no `10` at the end is reported as `incomplete`.

- [ ] **Step 2: Check `--uploads` against the known recording**

Run: `python -I tools/orcus_decode.py --uploads captures/orcus-brightness-2.pcap`
Expected: one full upload first, then three uploads whose diffs are exactly `0x001c f3→b3, 0x0033 7f→ff`; `0x001c b3→e3, 0x0033 ff→7f`; `0x001c e3→e4` (the table in `docs/protocol/orcus.md`).

- [ ] **Step 3: Write `tools/watch_ini.py`**

Parse with `configparser` (`strict=False`, `interpolation=None`) on text decoded as `latin-1`, so the Chinese profile names never break parsing.

- [ ] **Step 4: Check the watcher by hand**

Run it on a scratch copy of `config.ini` in the scratchpad, change one value in the copy. Expected: one line naming `[ShareData]`, the key, old and new value.

- [ ] **Step 5: Write `tools/orcus_sweep.py`**

Edit `config.ini` as `latin-1` text by replacing only the `KEY=value` line inside the named section, so every other byte stays as it was. Refuse to start if `Gaming Mouse 3.0.exe` is already running, if `captures/config.ini.bak` already exists (a previous sweep did not restore), or if a step sets a key outside `[ShareData]` and `[Config0]`. Reuse `uploads()` from `orcus_decode.py` (import it by path).

- [ ] **Step 6: Dry-run the sweep tool's file editing**

Run with `--dry-run` (writes the edited `config.ini` text for each step to the scratchpad and diffs it against the original, records nothing, launches nothing). Expected: each diff shows only that step's lines.

- [ ] **Step 7: Commit**

```bash
git add tools/orcus_decode.py tools/watch_ini.py tools/orcus_sweep.py
git commit -m "Add mouse lighting research tools"
```

### Task 2: Recording session in the Cosmic Byte app (needs the user)

**Files:**
- Create: `captures/gui-<group>.pcap`, `captures/gui-<group>.ini.log`, screenshots (all git-ignored, not committed)
- Modify: `docs/protocol/orcus.md` (new section "Lighting controls in the app")

**Interfaces:**
- Produces, in `docs/protocol/orcus.md`: the app's effect list in menu order with each effect's `LED_TYPE` value; for each effect, which controls it shows; the range of `LED_BRIGHT` and `LED_CYCTIME`; `LED_FEATURE_DIREC` value per direction option; the `LED_USERn` R/G/B levels stored by each of the 10 swatches; the key behind each colour tick (expected `CYC_7COL_EN`, a 7-bit mask).

- [ ] **Step 1: Find the mouse on USBPcap**

Run `USBPcapCMD --extcap-interface \\.\USBPcapN --extcap-config` for N = 1, 2 and match the Orcus (`30FA:1440`, see memory note `gloom-capture-setup`). Expected: one hub and device number for the mouse; the laptop keyboard and the MK1300 are never recorded.

- [ ] **Step 2: Start recording and the watcher, then the app**

Background: `tools/capture.ps1 -Hub H -Device D -Name gui-lighting -Seconds 900` and `watch_ini.py "C:\Program Files (x86)\Cosmic Byte\skins\config\config.ini" > captures/gui-lighting.ini.log`. Then start the app.

- [ ] **Step 3: The user's script (one message, numbered)**

Backlight tab → open the effect menu → Win+PrtScn. Pick each effect top to bottom: pick, press Apply, wait 3 s, Win+PrtScn. On an effect with sliders: brightness from far left to far right one step at a time (Apply, 3 s each), then speed the same way. On an effect with cycle colours: set colour 1 to each of the 10 swatches left to right (Apply, 3 s each); untick colour 2, Apply; tick it again, Apply. Symmetry on, Apply; each direction option, Apply. Finally set everything back the way it was, Apply, and close the app.

- [ ] **Step 4: Decode and line up**

Run `orcus_decode.py --uploads captures/gui-lighting.pcap` and line its upload times up with `gui-lighting.ini.log` and the screenshots in `%USERPROFILE%\Pictures\Screenshots`. Expected: each upload pairs with one config change. If the app writes `config.ini` only on exit, pair uploads with the user's step order instead.

- [ ] **Step 5: Write "Lighting controls in the app" in `docs/protocol/orcus.md` and commit**

```bash
git add docs/protocol/orcus.md
git commit -m "Record the Orcus lighting controls the app offers"
```

### Task 3: Sweeps and the lighting map

**Files:**
- Create: `captures/sweep-*.json` (git-ignored)
- Create: `tests/fixtures/orcus-lighting.json`
- Modify: `docs/protocol/orcus.md` (new section "Lighting map")

**Interfaces:**
- Consumes: Task 1 tools; Task 2's ranges and values.
- Produces:
  - `tests/fixtures/orcus-lighting.json`: `[{"note": str, "settings": Settings, "bytes": {"0x001c": "e4", ...}}]`, where `bytes` lists every lighting address with its recorded value.
  - `Settings` (used by every later task): `{ effect, brightness, speed, colours: [[r,g,b] × 7], colourOn, symmetry, direction, singleColour }`, all integers, from `[ShareData]` `LED_TYPE`, `LED_BRIGHT`, `LED_CYCTIME`, `LED_USER0..6_R/G/B`, `CYC_7COL_EN`, `LED_FEATURE_SYMMETRY`, `LED_FEATURE_DIREC`, `LED_FEATURE_SCOLOR`. A field the sweeps show never changes the upload is dropped here and in the driver.
  - The lighting set: every address any lighting key moved.

- [ ] **Step 1: Check the app uploads from `config.ini`**

Sweep 2 steps: original, then `ShareData.LED_CYCTIME` +1 within Task 2's range (`LED_CYC_TIME` set to the same value). Expected: the second upload differs from the first in the low nibble of `0x001c`. If nothing differs, retry with the `Config0` keys; if that also shows nothing, stop and tell the user the sweeps must be done in the app's GUI.

- [ ] **Step 2: Run the lighting sweep**

Steps: every `LED_TYPE` from Task 2; every brightness and speed step; `LED_USER0_R` at each level 0–15; `LED_USER0_G` and `LED_USER0_B` at 15; `LED_USERn_R` at 15 for n = 1–6; `CYC_7COL_EN` with each single bit cleared; symmetry on; each direction value; single colour on. Expected: every upload complete; diffs touch only a small set of addresses.

- [ ] **Step 3: Run the clean-byte check**

Steps, one key at a time, values the app's controls allow and close to the current ones: `USB_SPEED` 3→2, `WHEEL_SPEED` 2→3, `DPI_SPEED` 6→5, `DPI_LEVEL` 1→2, `DPI_SET0` 3→4, `DPI0_R` 0→15. Expected: none of them moves an address in the lighting set. If one does, stop: tell the user which byte and setting share space (shared-byte rule).

- [ ] **Step 4: Check a lighting key never moves a non-lighting byte's bits in a lighting address**

For each lighting address, list every bit that changed across Steps 2–3 and which key moved it. Expected: no bit is moved by both a lighting and a non-lighting key, and every bit of each lighting address is explained. An unexplained bit with a constant value across every recording is written as that constant and listed in the map as "constant, meaning unknown". If it varies, apply the shared-byte rule.

- [ ] **Step 5: Write the map**

In `docs/protocol/orcus.md` "Lighting map": a table of address, bits, `[ShareData]` key, and value encoding (with the colour formula), plus the lighting set. Generate `tests/fixtures/orcus-lighting.json` from the sweep JSON (one entry per step, `bytes` restricted to the lighting set).

- [ ] **Step 6: Restore and confirm**

Expected: `captures/config.ini.bak` is gone, `config.ini` is byte-identical to the copy taken before Task 3 (compare hashes), and the user confirms their mouse shows its usual lighting.

- [ ] **Step 7: Commit**

```bash
git add docs/protocol/orcus.md tests/fixtures/orcus-lighting.json
git commit -m "Map the Orcus lighting bytes from recordings"
```

### Task 4: `hid.js` support for the mouse

**Files:**
- Modify: `src/hid.js`, `tests/fake-device.js`
- Test: `tests/hid.test.js`

**Interfaces:**
- Produces:
  - Rule field `test?: (data: Uint8Array) => boolean`; `isAllowed` also requires `rule.test(data)` when present.
  - `HidLink#receiveFeature(reportId: number) -> Promise<Uint8Array>`; rejects with `BlockedReportError` unless some rule has `kind: 'feature'` and that `reportId`.
  - `FakeDevice#receiveFeatureReport(reportId)` resolves a `DataView` of `fake.featureReply` (default `[0x07, 0x00, 0x52, 0x09, 0x37, 0x00, 0x03, 0x77]`, the recorded answer) and records `{ kind: 'feature-read', reportId }` in `sent`.

- [ ] **Step 1: Write the failing tests**

```js
test('isAllowed applies a rule test after the prefix', () => {
  const rules = [{ kind: 'feature', reportId: 7, length: 7, prefix: [0x18], zeroFrom: 7, test: (d) => d[1] === 0x10 }];
  assert.equal(isAllowed(rules, { kind: 'feature', reportId: 7, data: Uint8Array.of(0x18, 0x10, 0, 0, 0, 0, 0) }), true);
  assert.equal(isAllowed(rules, { kind: 'feature', reportId: 7, data: Uint8Array.of(0x18, 0x11, 0, 0, 0, 0, 0) }), false);
});

test('receiveFeature reads an allowed feature report and blocks others', async () => {
  const fake = new FakeDevice();
  const link = new HidLink(fake, { rules: [{ kind: 'feature', reportId: 7, length: 7, prefix: [0x18], zeroFrom: 7 }] });
  await link.open();
  assert.deepEqual(Array.from(await link.receiveFeature(7)), [0x07, 0x00, 0x52, 0x09, 0x37, 0x00, 0x03, 0x77]);
  await assert.rejects(link.receiveFeature(6), BlockedReportError);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test tests/hid.test.js`
Expected: FAIL (`receiveFeature` is not a function; the `test` rule is ignored).

- [ ] **Step 3: Implement the rule `test` field, `receiveFeature`, and the fake's `receiveFeatureReport`**

- [ ] **Step 4: Run all tests**

Run: `node --test tests/`
Expected: PASS, the keyboard tests included.

- [ ] **Step 5: Commit**

```bash
git add src/hid.js tests/hid.test.js tests/fake-device.js
git commit -m "Let hid.js check packet contents and read a feature report"
```

### Task 5: Orcus driver

**Files:**
- Create: `src/drivers/cosmicbyte-orcus.js`
- Test: `tests/cosmicbyte-orcus.test.js`

**Interfaces:**
- Consumes: `Settings`, the lighting map, and fixtures (Task 3); rule `test` and `receiveFeature` (Task 4).
- Produces (`Gloom.drivers.orcus`, and `module.exports`):
  - `match = { vendorId: 0x30FA, productId: 0x1440, usagePage: 0xFF01, usage: 0x0001 }`
  - `effects: [{ value, name, controls: { brightness, speed, colours, symmetry, direction, singleColour }, preview: 'static'|'breathe'|'cycle'|'flow'|'off', buttonResponse: boolean }]` in the app's menu order, names as the app shows them (Task 2).
  - `ranges = { brightness: [min, max], speed: [min, max], direction: [values] }` (Task 2).
  - `swatches: [{ name, rgb: [r, g, b] }] × 10` in levels 0–15 (Task 2).
  - `defaults: Settings` = factory `[ShareData]` from `configReset.ini` (`LED_TYPE=7`, `LED_BRIGHT=2`, `LED_CYCTIME=3`, `CYC_7COL_EN=127`, colours `[0,1,15] [15,8,0] [0,15,8] [15,0,11] [0,15,15] [15,0,0] [8,15,0]`, symmetry, direction, single colour `0`).
  - `normalize(settings: unknown) -> Settings`: every missing or invalid field from `defaults`, numbers clamped to their ranges.
  - `lightingBytes(settings: Settings) -> Map<number, number>`: address → byte for every address in the lighting set.
  - `chunks(bytes: Map<number, number>) -> [{ base: number, values: number[] }]`: contiguous runs, at most 8 bytes, a run never crosses an 8-byte boundary (`base >> 3` equal for every byte).
  - `savePackets(settings: Settings) -> Uint8Array[]`: the full frame: `0x0001 = 03` chunk, the lighting chunks, end `10`, final `00`, each as 7-byte payloads in the Global Constraints format.
  - `rules`: one feature rule, report 7, length 7, prefix `[0x18]`, `test` allowing only the four packet shapes, addresses in the lighting set plus `0x0001` (value `03`) and the final `00` at `0x0000`.
  - `apply(link: HidLink, settings: Settings, { sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) -> Promise<void>`: `receiveFeature(7)`, then sends `savePackets` in order, waiting 20 ms after every `09` packet. Errors carry `.sentCount` (packets sent before the failure).

- [ ] **Step 1: Write the failing tests**

```js
const fixtures = require('./fixtures/orcus-lighting.json');

test('lightingBytes matches every recorded upload', () => {
  for (const f of fixtures) {
    const got = Object.fromEntries([...orcus.lightingBytes(f.settings)].map(([a, v]) => ['0x' + a.toString(16).padStart(4, '0'), v.toString(16).padStart(2, '0')]));
    assert.deepEqual(got, f.bytes, f.note);
  }
});

test('savePackets keeps the app frame and writes no byte outside the lighting set', () => {
  const p = orcus.savePackets(orcus.defaults).map((d) => Array.from(d));
  assert.deepEqual(p[0], [0x18, 0x03, 0x00, 0x01, 0x00, 0x03, 0x00]);
  assert.deepEqual(p.at(-2), [0x18, 0x10, 0, 0, 0, 0, 0]);
  assert.deepEqual(p.at(-1), [0x18, 0x00, 0, 0, 0, 0, 0]);
  for (const d of p) assert.equal(isAllowed(orcus.rules, { kind: 'feature', reportId: 7, data: Uint8Array.from(d) }), true);
});

test('rules block a write to a non-lighting address', () => {
  const dpi = Uint8Array.of(0x18, 0x03, 0x00, 0x08, 0x00, 0x21, 0x07); // 0x0008: button block
  assert.equal(isAllowed(orcus.rules, { kind: 'feature', reportId: 7, data: dpi }), false);
});

test('chunks splits runs at 8-byte boundaries and at gaps', () => {
  const m = new Map([[0x1c, 1], [0x1d, 2], [0x1e, 3], [0x1f, 4], [0x20, 5], [0x33, 6]]);
  assert.deepEqual(orcus.chunks(m), [{ base: 0x1c, values: [1, 2, 3, 4] }, { base: 0x20, values: [5] }, { base: 0x33, values: [6] }]);
});

test('normalize falls back per field and clamps', () => {
  assert.deepEqual(orcus.normalize(null), orcus.defaults);
  assert.deepEqual(orcus.normalize({ ...orcus.defaults, brightness: 999 }).brightness, orcus.ranges.brightness[1]);
  assert.deepEqual(orcus.normalize({ ...orcus.defaults, colours: 'x' }).colours, orcus.defaults.colours);
});

test('apply reads first, paces writes and reports how far an interrupted save got', async () => {
  const fake = new FakeDevice();
  const link = new HidLink(fake, { rules: orcus.rules });
  await link.open();
  const waits = [];
  await orcus.apply(link, orcus.defaults, { sleep: async (ms) => waits.push(ms) });
  assert.equal(fake.sent[0].kind, 'feature-read');
  assert.equal(waits.length, orcus.savePackets(orcus.defaults).filter((d) => d[1] === 0x09).length);
  fake.sent.length = 0;
  fake.onSend = () => { if (fake.sent.length === 4) throw new Error('unplugged'); };
  await assert.rejects(orcus.apply(link, orcus.defaults, { sleep: async () => {} }), (e) => e.sentCount >= 1);
});
```

- [ ] **Step 2: Run and see them fail**

Run: `node --test tests/cosmicbyte-orcus.test.js`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the driver from the "Lighting map"**

Effects table, swatches and ranges copied from `docs/protocol/orcus.md` (Task 2). `lightingBytes` encodes each field as the map says.

- [ ] **Step 4: Run all tests**

Run: `node --test tests/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/drivers/cosmicbyte-orcus.js tests/cosmicbyte-orcus.test.js
git commit -m "Add the Orcus lighting driver"
```

### Task 6: Lighting-only write test on the mouse (needs the user)

**Files:**
- Create: `spike/orcus-save-test.html` (throwaway, committed for the record like `spike/phase0.html`)

**Interfaces:**
- Consumes: `Gloom.hid.HidLink`, `Gloom.drivers.orcus` (`match`, `defaults`, `effects`, `apply`).

- [ ] **Step 1: Write the test page**

Connect button (picker filtered on `orcus.match`, collection checked), an effect menu, a Save button that calls `orcus.apply(link, { ...orcus.defaults, effect })`, and a log of every packet sent. Nothing is sent before Save.

- [ ] **Step 2: The user runs it with the Cosmic Byte app closed**

Save an effect visibly different from the current one. Expected, each confirmed by the user: (a) the lighting changes; (b) DPI button cycles the same stages as before and side buttons still go back/forward; (c) after unplugging and replugging, the new lighting is still there.

- [ ] **Step 3: Record the result**

In `docs/protocol/orcus.md` ("Lighting-only writes"). If any check fails: stop, tell the user, and wait for their decision on approach B (spec).

- [ ] **Step 4: Commit**

```bash
git add spike/orcus-save-test.html docs/protocol/orcus.md
git commit -m "Confirm lighting-only writes on the Orcus"
```

### Task 7: Mouse page mockup (needs the user's approval)

**Files:**
- Create: `D:\extra\gloom-mouse-mockup\` (outside the repo)

- [ ] **Step 1: Load the `landing-page-from-references` skill and build the mockup**

Same design system as the keyboard page (`src/style.css`, Manrope and JetBrains Mono from `fonts/`, the bar with the device switcher). Contents: drawing of the Orcus from above with the rear honeycomb and logo lit (`skins\led_normal.jpg` as the reference for where light shows; drawn fresh, no vendor art copied), effect list, the chosen effect's controls only, 10 swatches then the custom colour, colour ticks, bytes strip, Save, the "Gloom can't read the mouse" line, the Cosmic Byte app note, and the Button Response line.

- [ ] **Step 2: Screenshot it and show the user**

Expected: the user approves or asks for changes; repeat until approved.

### Task 8: The Mouse page

**Files:**
- Create: `mouse.html`, `src/mouse.js`, `src/mouse-preview.js`
- Modify: `index.html` (switcher: Mouse becomes a link to `mouse.html`), `src/style.css` (mouse drawing and swatch styles only)
- Test: `tests/mouse.test.js`

**Interfaces:**
- Consumes: Task 5 driver; Task 4 `HidLink`; approved mockup.
- Produces (pure helpers exported from `src/mouse.js` for tests):
  - `toLevel(hex: string) -> [r, g, b]` levels 0–15, `Math.round(channel / 17)`; `fromLevel([r, g, b]) -> '#rrggbb'` (`level × 17`).
  - `loadSaved(storage: Storage) -> { settings: Settings, fromGloom: boolean }` (key `gloom.orcus.lighting`; `fromGloom` false when nothing valid was stored).
  - `rememberSaved(storage: Storage, settings: Settings) -> void`.
  - `saveMessage({ error?: Error & { sentCount?: number }, total: number }) -> string`.
  - `hasSettingsCollection(device: { collections: { usagePage, usage }[] }, match) -> boolean`.

- [ ] **Step 1: Write the failing tests**

```js
test('toLevel snaps to the 16 levels the mouse stores', () => {
  assert.deepEqual(toLevel('#808080'), [8, 8, 8]);
  assert.equal(fromLevel([8, 8, 8]), '#888888');
  assert.deepEqual(toLevel('#ffffff'), [15, 15, 15]);
});

test('loadSaved falls back to the factory lighting', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.deepEqual(loadSaved(storage), { settings: orcus.defaults, fromGloom: false });
  store.set('gloom.orcus.lighting', '{not json');
  assert.deepEqual(loadSaved(storage), { settings: orcus.defaults, fromGloom: false });
  rememberSaved(storage, { ...orcus.defaults, brightness: orcus.ranges.brightness[0] });
  assert.equal(loadSaved(storage).fromGloom, true);
});

test('saveMessage names an interrupted save', () => {
  const error = Object.assign(new Error('unplugged'), { sentCount: 5 });
  assert.match(saveMessage({ error, total: 40 }), /interrupted.*save again/i);
  assert.match(saveMessage({ total: 40 }), /saved/i);
});

test('hasSettingsCollection accepts only the 0xFF01/1 collection', () => {
  assert.equal(hasSettingsCollection({ collections: [{ usagePage: 0x000C, usage: 1 }, { usagePage: 0xFF01, usage: 1 }] }, orcus.match), true);
  assert.equal(hasSettingsCollection({ collections: [{ usagePage: 0xFF00, usage: 1 }] }, orcus.match), false);
});
```

- [ ] **Step 2: Run and see them fail**

Run: `node --test tests/mouse.test.js`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the helpers, `mouse.html`, the wiring and `src/mouse-preview.js` to the approved mockup**

Remember settings only after `apply` resolves. Connect checks the chosen device has the `0xFF01`/`1` collection and refuses otherwise without sending. The bytes strip shows `savePackets(current)`.

- [ ] **Step 4: Run all tests**

Run: `node --test tests/`
Expected: PASS.

- [ ] **Step 5: Look at the page**

Open `file:///D:/Gloom/mouse.html` in Helium; screenshot it and compare with the approved mockup; check keyboard-only use (Tab, arrows, Space) and that `index.html` still works and links to the mouse page.

- [ ] **Step 6: Commit**

```bash
git add mouse.html src/mouse.js src/mouse-preview.js src/style.css index.html tests/mouse.test.js
git commit -m "Add the Mouse lighting page"
```

### Task 9: Check on the mouse and write it down (needs the user)

**Files:**
- Modify: `docs/protocol/orcus.md`, `docs/design.md`, `README.md`

- [ ] **Step 1: The user saves each effect from the page with the Cosmic Byte app closed**

Expected: each matches how it looked when set from the app (Task 2 screenshots); DPI and buttons unchanged; the last one survives unplugging and a restart.

- [ ] **Step 2: Write it down**

`docs/protocol/orcus.md`: the result. `docs/design.md`: a "Mouse scope (2026-12-20)" paragraph (lighting only; macros dropped; DPI, buttons, polling undecided; lighting-only writes). `README.md`: status line and the Orcus row ("Lighting (built-in effects)").

- [ ] **Step 3: Commit and open the PR**

```bash
git add docs/protocol/orcus.md docs/design.md README.md
git commit -m "Record the Orcus lighting result and scope"
git push -u origin mouse-lighting
```

Open a PR to `main`; do not merge.
